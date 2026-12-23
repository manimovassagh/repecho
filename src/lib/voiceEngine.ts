// RepEcho's own speech recognition, running on the phone (Vosk, WebAssembly). It behaves the same
// in every browser, needs no signal once downloaded, and audio never leaves the device.

import type { KaldiRecognizer, RecognizerMessage, VoskClient } from '@lichess-org/vosk-browser';
import type { HeardWord } from '../../shared/voiceGrammar';

export type VoiceState = 'off' | 'loading' | 'ready' | 'failed';
let state: VoiceState = 'off';
const listeners = new Set<() => void>();
function setState(s: VoiceState) {
  state = s;
  listeners.forEach((l) => l());
}
export const voiceState = () => state;
export function onVoiceState(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

const RATE = 16_000;
const MODEL = '/speech/en-us-0.15.tar.gz';
let client: VoskClient | null = null;
let recognizer: KaldiRecognizer | null = null;
let grammar = '';

/** The engine answers every request with exactly one message, in order. */
interface Pending {
  session: object | null;
  last: boolean;
  reply(words: HeardWord[], partial: string, last: boolean): void;
}
let queue: Pending[] = [];

function openRecognizer() {
  recognizer?.remove();
  queue = [];
  if (!client || !grammar) return;
  recognizer = new client.KaldiRecognizer(RATE, grammar);
  recognizer.setWords(true);
  const mine = recognizer;
  const answer = (m: RecognizerMessage) => {
    if (mine !== recognizer) return;
    const p = queue.shift();
    if (!p) return;
    if (m.event === 'result') p.reply(m.result.result ?? [], '', p.last);
    else if (m.event === 'partialresult') p.reply([], m.result.partial ?? '', p.last);
    else p.reply([], '', p.last);
  };
  recognizer.on('result', answer);
  recognizer.on('partialresult', answer);
  recognizer.on('error', answer);
}

/** Download (first time, ~40 MB, then kept on the phone) and start the engine. */
export async function loadVoice(): Promise<void> {
  if (state !== 'off' && state !== 'failed') return;
  if (typeof WebAssembly === 'undefined' || typeof Worker === 'undefined' || !navigator.mediaDevices) return;
  setState('loading');
  // The engine doesn't always report a failed start; never stay on "preparing" for good.
  const giveUp = window.setTimeout(() => state === 'loading' && setState('failed'), 180_000);
  try {
    // Offline is fine: the engine keeps its own copy after the first download.
    const there = await fetch(MODEL, { method: 'HEAD' }).catch(() => null);
    if (there && !there.ok) throw new Error(`model ${there.status}`);
    const { createVoskClient } = await import('@lichess-org/vosk-browser');
    client = await createVoskClient({ modelUrl: MODEL, workerUrl: '/speech/vosk.worker.js', wasmUrl: '/speech/vosk.wasm', logLevel: -1 });
    openRecognizer();
    setState('ready');
  } catch (e) {
    console.warn('voice engine unavailable', e);
    setState('failed');
  } finally {
    window.clearTimeout(giveUp);
  }
}

export function setVoiceGrammar(phrases: string[]) {
  const next = JSON.stringify(phrases);
  if (next === grammar) return;
  grammar = next;
  openRecognizer();
}

export interface Recording {
  /** Stop recording; what was said until now is still recognized. */
  stop(): void;
  /** Throw everything away. */
  cancel(): void;
}

/** Record from the microphone into the engine. */
export function record(h: { onStart(): void; onText(text: string): void; onDone(words: HeardWord[]): void; onError(code: string): void }): Recording {
  const session = {};
  const words: HeardWord[] = [];
  let over = false;
  let stopping = false;
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;

  const release = () => {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    void ctx?.close().catch(() => undefined);
    ctx = null;
  };
  const reply = (final: HeardWord[], partial: string, last: boolean) => {
    if (over) return;
    words.push(...final);
    const text = [...words.map((w) => w.word), partial].join(' ').replace(/\[unk\]/g, '…').replace(/\s+/g, ' ').trim();
    if (text) h.onText(text);
    if (last) {
      over = true;
      h.onDone(words);
    }
  };
  const send = (samples: Float32Array | null) => {
    if (!recognizer) return;
    queue.push({ session, last: samples === null, reply });
    if (samples) recognizer.acceptWaveformFloat(samples, RATE);
    else recognizer.retrieveFinalResult();
  };
  const finish = () => {
    if (stopping) return;
    stopping = true;
    release();
    send(new Float32Array(RATE / 4)); // a little silence lets the engine settle on the last word
    send(null);
  };

  // iPhone: the audio context has to be created during the touch.
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  ctx = new Ctx();
  void ctx.resume().catch(() => undefined);
  navigator.mediaDevices
    .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
    .then(async (s) => {
      stream = s;
      if (over || stopping || !ctx) return release();
      await ctx.resume().catch(() => undefined);
      const source = ctx.createMediaStreamSource(s);
      const node = ctx.createScriptProcessor(4096, 1, 1);
      const down = downsampler(ctx.sampleRate);
      let started = false;
      node.onaudioprocess = (e) => {
        if (stopping || over) return;
        if (!started) {
          started = true;
          h.onStart();
        }
        send(down(e.inputBuffer.getChannelData(0)));
      };
      source.connect(node);
      node.connect(ctx.destination); // silent, but without it iPhones deliver no audio
    })
    .catch((e: DOMException) => {
      release();
      if (over) return;
      over = true;
      h.onError(e?.name === 'NotAllowedError' ? 'not-allowed' : e?.name === 'NotFoundError' ? 'no-microphone' : 'audio-capture');
    });

  return {
    stop: finish,
    cancel: () => {
      if (over) return;
      over = true;
      release();
      if (!stopping) send(null); // forget what the engine has heard so far
    },
  };
}

/** To 16 kHz by averaging, which also filters what a lower rate can't hold. */
function downsampler(from: number) {
  const step = from / RATE;
  let rest = new Float32Array(0);
  return (input: Float32Array): Float32Array => {
    const all = new Float32Array(rest.length + input.length);
    all.set(rest);
    all.set(input, rest.length);
    const n = Math.floor(all.length / step);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * step);
      const b = Math.max(a + 1, Math.floor((i + 1) * step));
      let sum = 0;
      for (let k = a; k < b; k++) sum += all[k];
      out[i] = sum / (b - a);
    }
    rest = all.slice(Math.floor(n * step));
    return out;
  };
}
