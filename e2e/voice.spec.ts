import { expect, test } from './support/app.js';

test.beforeEach(({ app }) => app.connect());

test('tap once, speak, pause: the mic closes by itself and logs the set', async ({ app }) => {
  await app.startEmpty();
  await app.mic.dispatchEvent('pointerdown');
  await app.mic.dispatchEvent('pointerup');
  await expect(app.mic).toHaveAccessibleName('Stop listening');
  await app.hear(['bench press 60 kilos 10 reps']);
  await expect(app.feedback).toContainText('Bench Press: 60 kg, 10 reps');
  await expect(app.mic).toHaveAccessibleName('Hold to talk');
});

test('uses the guess that makes sense, not the first one', async ({ app }) => {
  await app.startEmpty();
  await app.say(['bandana 60 kilos tender', 'bench 60 kilos 10 reps'], /^Bench Press: 60 kg, 10 reps/, 'bench 60 kilos 10 reps');
});

test('never talks while listening and never says a command aloud', async ({ app }) => {
  await app.startRoutine('Drop In');
  await app.say('done', /^Treadmill/);
  await app.say('done', /warm-up$/);
  await app.say('done', /set 1$/);
  await app.say('done', /set 2\. Next/);
  await app.type('all done', /^Lateral Raise.*×2 sets/);
  await app.type('no weight at all', /./);
  const spoken = await app.spoken();
  expect(spoken.length).toBeGreaterThan(4);
  for (const s of spoken) {
    expect(s.micOpen, s.text).toBe(false);
    expect(s.text).not.toMatch(/\b(done|skip|undo|same again)\b/i);
  }
});

test('typing closes an open mic and drops what it heard', async ({ app }) => {
  await app.startEmpty();
  await app.mic.dispatchEvent('pointerdown');
  await app.mic.dispatchEvent('pointerup');
  await app.hear(['squats 100 kilos 5 reps']);
  await app.type('bench press 60 kilos 10 reps', /^Bench Press/);
  await expect(app.done).toHaveCount(1);
});

test('a blocked microphone says what to do, and typing still works', async ({ app, page }) => {
  await app.startEmpty();
  await page.evaluate(() => ((window as any).__micError = 'not-allowed'));
  await app.mic.dispatchEvent('pointerdown');
  await expect(page.getByText(/Microphone blocked/)).toBeVisible();
  await app.type('bench press 60 kilos 10 reps', /^Bench Press/);
});

test('browsers without speech recognition get the text box', async ({ app, page }) => {
  await page.addInitScript(() => {
    (window as any).SpeechRecognition = (window as any).webkitSpeechRecognition = undefined;
  });
  await page.reload();
  await app.startEmpty();
  await expect(page.getByText(/Voice input isn't supported/)).toBeVisible();
  await app.type('bench press 60 kilos 10 reps', /^Bench Press/);
});
