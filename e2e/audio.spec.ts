// The one job of the app, tested with real sound: recorded sentences go through the microphone
// path and our own speech engine, and must end up as the right sets. No fakes in between.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { confidentMatch, matchExercises } from '../shared/exerciseMatch.js';
import { parseLocal } from '../shared/localParser.js';
import { COMMON_EXERCISES, buildGrammar, judge, type HeardWord } from '../shared/voiceGrammar.js';
import { TEMPLATES } from '../tests/fixtures.js';
import { expect, test } from './support/app.js';

const { sets: SETS, chatter: CHATTER } = JSON.parse(readFileSync('e2e/audio/sentences.json', 'utf8')) as Record<string, string[]>;
const clip = (voice: string, i: number) => readFileSync(`e2e/audio/${voice}-${String(i).padStart(2, '0')}.ogg`).toString('base64');

test.use({ fakeMic: false });

/** A microphone that plays recordings. */
function recordedMic() {
  const w = window as any;
  w.__spoken = [];
  w.speechSynthesis.speak = (u: SpeechSynthesisUtterance) => w.__spoken.push({ text: u.text });
  delete w.SpeechRecognition;
  delete w.webkitSpeechRecognition;
  w.SpeechRecognition = w.webkitSpeechRecognition = undefined; // our engine or nothing
  let play: ((b64: string) => Promise<void>) | null = null;
  navigator.mediaDevices.getUserMedia = async () => {
    const ctx = new AudioContext();
    const out = ctx.createMediaStreamDestination();
    play = async (b64) => {
      const node = ctx.createBufferSource();
      node.buffer = await ctx.decodeAudioData(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer);
      node.connect(out);
      node.start();
      await new Promise((r) => (node.onended = r));
    };
    return out.stream;
  };
  w.__play = (b64: string) => play!(b64);
}

const speak = async (page: Page, voice: string, i: number) => {
  const mic = page.locator('button.mic');
  await mic.dispatchEvent('pointerdown');
  await mic.dispatchEvent('pointerup'); // tap mode: a pause ends the sentence
  await expect(page.locator('.mic-label')).toContainText('Listening');
  await page.waitForTimeout(400);
  await page.evaluate((b) => (window as any).__play(b), clip(voice, i));
  await expect(mic).toHaveAccessibleName('Hold to talk', { timeout: 10_000 });
};

test('spoken sentences become the right sets in Hevy', async ({ app, page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(recordedMic);
  await app.connect();
  await app.startRoutine('Drop In');
  await expect(page.locator('.mic-label')).toContainText('Tap or hold to talk', { timeout: 40_000 }); // engine loaded
  const said = (s: string) => {
    const i = SETS.indexOf(s);
    expect(i, s).toBeGreaterThanOrEqual(0);
    return i;
  };
  const answer = page.locator('.feedback .fb-text > span');
  await speak(page, 'us-quiet', said('treadmill done'));
  await expect(answer).toHaveText(/^Treadmill: 8:00 min/);
  await speak(page, 'us-gym', said('leg press, seventy seven kilos, ten reps'));
  await expect(answer).toHaveText(/^Leg Press: 77 kg, 10 reps, warm-up/);
  await speak(page, 'uk-gym', said('one hundred twenty five kilos, five reps'));
  await expect(answer).toHaveText(/^Leg Press: 125 kg, 5 reps — set 1/);
  await speak(page, 'us-quiet', said('no, eleven'));
  await expect(answer).toHaveText(/^Changed: Leg Press: 125 kg, 11 reps/);
  await speak(page, 'uk-quiet', said('done, R P E eight'));
  await expect(answer).toHaveText(/RPE 8/);
  // people talking nearby must not log anything
  await expect(app.done).toHaveCount(4);
  await speak(page, 'chatter', 1);
  await expect(answer).toHaveText(/didn't catch that/);
  await expect(app.done).toHaveCount(4);
  await speak(page, 'us-gym', said('same again'));
  await expect(answer).toHaveText(/^Lateral Raise/);
  await app.finish();
  await app.save();
  expect((await app.saved()).sets).toEqual([
    'TREAD warmup 480s',
    'LEGPRESS warmup 77x10',
    'LEGPRESS normal 125x11',
    'LEGPRESS normal 150x10 @8',
    'LATRAISE normal 15x12',
  ]);
});

/** Feeds clips to the engine directly, faster than real time. */
async function recognizeAll(page: Page, clips: string[], grammar: string[]): Promise<HeardWord[][]> {
  return page.evaluate(
    async ({ clips, grammar }) => {
      const worker = new Worker('/speech/vosk.worker.js', { type: 'module' });
      const waiting: ((m: any) => void)[] = [];
      worker.onmessage = (e) => e.data && waiting.shift()?.(e.data); // some commands are answered with nothing
      const ask = (m: unknown) => new Promise<any>((r) => (waiting.push(r), worker.postMessage(m)));
      const loaded = await ask({ action: 'load', modelUrl: '/speech/en-us-0.15.tar.gz', wasmUrl: '/speech/vosk.wasm' });
      if (!loaded.result) throw new Error('model did not load');
      const recognizerId = 'bench';
      worker.postMessage({ action: 'create', recognizerId, sampleRate: 16000, grammar: JSON.stringify(grammar) });
      worker.postMessage({ action: 'set', recognizerId, key: 'words', value: true });
      const all = [];
      for (const b64 of clips) {
        const offline = new OfflineAudioContext(1, 16000, 16000);
        const pcm = (await offline.decodeAudioData(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer)).getChannelData(0);
        const padded = new Float32Array(pcm.length + 12000);
        padded.set(pcm.map((x) => x * 32768), 4000);
        const words: any[] = [];
        for (let i = 0; i < padded.length; i += 4000) {
          const m = await ask({ action: 'audioChunk', recognizerId, data: padded.slice(i, i + 4000), sampleRate: 16000 });
          if (m.event === 'result') words.push(...(m.result.result ?? []));
        }
        words.push(...((await ask({ action: 'retrieveFinalResult', recognizerId })).result.result ?? []));
        all.push(words);
      }
      worker.terminate();
      return all;
    },
    { clips, grammar },
  );
}

test('speech accuracy: measured on 96 recordings and 20 bits of small talk', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  const library = [...TEMPLATES, { id: 'tm', title: 'Treadmill', type: 'duration' }, { id: 'cp', title: 'Chest Press (Machine)', type: 'weight_reps' }, { id: 'sr', title: 'Seated Row (Machine)', type: 'weight_reps' }];
  const grammar = buildGrammar(['Treadmill', 'Leg Press (Machine)', 'Chest Press (Machine)', 'Lat Pulldown (Cable)', 'Seated Row (Machine)'], [...COMMON_EXERCISES, ...library.map((t) => t.title)]);
  const meaning = (text: string) => {
    const a = parseLocal(text, { unit: 'kg', last: { weight_kg: 60, reps: 10 } }).actions[0];
    const m = a.exercise_name ? matchExercises(a.exercise_name, library) : [];
    return [a.kind, (confidentMatch(m) ?? m[0]?.template)?.title, a.weight, a.reps, a.rpe, a.set_type, a.duration_seconds].map((x) => x ?? '').join('|');
  };
  const voices = ['us-quiet', 'uk-quiet', 'us-gym', 'uk-gym'];
  const jobs = voices.flatMap((voice) => SETS.map((text, i) => ({ voice, text, i })));
  const heard = await recognizeAll(page, [...jobs.map((j) => clip(j.voice, j.i)), ...CHATTER.map((_, i) => clip('chatter', i))], grammar);

  const tally = { right: 0, again: 0, wrong: 0 };
  const notes: string[] = [];
  jobs.forEach((j, k) => {
    const { text, clear } = judge(heard[k]);
    const r = !clear ? 'again' : meaning(text) === meaning(j.text) ? 'right' : 'wrong';
    tally[r]++;
    if (r !== 'right') notes.push(`${r}: ${j.voice} "${j.text}" → "${text}"`);
  });
  const chatty = CHATTER.filter((c, i) => {
    const { text, clear } = judge(heard[jobs.length + i]);
    const a = parseLocal(text, { unit: 'kg', last: { weight_kg: 60, reps: 10 } }).actions[0];
    // Unknown exercise names are refused by the app, so they can't log anything either.
    const logs = clear && a.kind !== 'unknown' && a.kind !== 'switch_exercise' && (!a.exercise_name || (matchExercises(a.exercise_name, library)[0]?.score ?? 0) >= 0.6);
    if (logs) notes.push(`small talk: "${c}" → "${text}"`);
    return logs;
  });
  console.log(`speech: ${tally.right}/${jobs.length} right, ${tally.again} asked again, ${tally.wrong} wrong; small talk logged ${chatty.length}/${CHATTER.length}\n  ${notes.join('\n  ')}`);
  expect(tally.right / jobs.length, 'understood').toBeGreaterThanOrEqual(0.94);
  expect(tally.wrong / jobs.length, 'logged wrongly').toBeLessThanOrEqual(0.02);
  expect(chatty.length / CHATTER.length, 'small talk taken for a set').toBeLessThanOrEqual(0.15);
});
