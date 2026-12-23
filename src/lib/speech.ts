// Listening: RepEcho's own engine when it is ready (voiceEngine.ts), else the browser's
// speech recognition. Both end every recording the same way.

import { judge } from '../../shared/voiceGrammar';
import { record, voiceState } from './voiceEngine';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Rec = any;

const browserSpeech = () => Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
export function speechSupported(): boolean {
  return typeof window !== 'undefined' && (browserSpeech() || voiceState() === 'ready' || voiceState() === 'loading');
}

let listening = false;
let active: { abort(): void } | null = null;

/** Close the mic without logging what it heard (e.g. when the user types instead). */
export function abortListening() {
  active?.abort();
}
/** True while the mic is open (used to stay quiet so we don't record ourselves). */
export const isListening = () => listening;

/* ---------- Mic report: what the phone's speech engine really did ---------- */

type TraceEvent = [ms: number, event: string, detail?: string];
interface Trace {
  at: string;
  events: TraceEvent[];
}
const TRACE_KEY = 'repecho.mic.v1';
let trace: Trace | null = null;
let traceStart = 0;

/** Note something that happened during the current recording. */
export function traceMic(event: string, detail?: string) {
  if (trace && trace.events.length < 80) trace.events.push([Date.now() - traceStart, event, ...(detail === undefined ? [] : [detail.slice(0, 200)])] as TraceEvent);
}
function loadTraces(): Trace[] {
  try {
    return JSON.parse(localStorage.getItem(TRACE_KEY) ?? '[]') as Trace[];
  } catch {
    return [];
  }
}
function saveTrace() {
  try {
    if (trace) localStorage.setItem(TRACE_KEY, JSON.stringify([...loadTraces().filter((t) => t.at !== trace!.at), trace].slice(-15)));
  } catch {
    /* storage blocked */
  }
}
/** The last recordings as text, for a bug report. Stays on the device until the user copies it. */
export function micReport(): string {
  const lines = loadTraces().map((t) => `${t.at}\n${t.events.map(([ms, e, d]) => `  ${String(ms).padStart(5)} ms  ${e}${d === undefined ? '' : `  "${d}"`}`).join('\n')}`);
  return [`RepEcho mic report`, navigator.userAgent, ...(lines.length ? lines : ['No recordings yet.'])].join('\n\n');
}
export function clearMicReport() {
  try {
    localStorage.removeItem(TRACE_KEY);
  } catch {
    /* storage blocked */
  }
}

/* ---------- Putting the pieces of a sentence together ---------- */

type Result = ArrayLike<{ transcript: string }> & { isFinal?: boolean };
const words = (s: string) => s.trim().replace(/\s+/g, ' ');

/**
 * Engines deliver a sentence in pieces, and differently: iPhones confirm the first part and leave
 * the rest unconfirmed ("leg press" + "77 kilos 10 reps"); Android may repeat everything so far in
 * every piece ("leg", "leg press", "leg press 77"). Returns the whole sentence, best guess first.
 */
export function assemble(results: ArrayLike<Result>): string[] {
  let parts: string[][] = [];
  for (const r of Array.from(results)) {
    const alts = Array.from(r).map((a) => words(a?.transcript ?? '')).filter(Boolean);
    if (!alts.length) continue;
    const soFar = words(parts.map((p) => p[0]).join(' ')).toLowerCase();
    const now = alts[0].toLowerCase();
    if (soFar && (now === soFar || now.startsWith(`${soFar} `))) parts = [alts];
    else parts.push(alts);
  }
  const best = parts.map((p) => p[0]).join(' ');
  if (!best) return [];
  const all = [best];
  // Second guesses, one piece at a time; the last piece first (numbers are usually there).
  for (let i = parts.length - 1; i >= 0; i--) for (const alt of parts[i].slice(1)) all.push(parts.map((p, k) => (k === i ? alt : p[0])).join(' '));
  return [...new Set(all)].slice(0, 10);
}

/* ---------- Listening ---------- */

export interface Listener {
  stop(): void;
  abort(): void;
}

export interface ListenHandlers {
  /** The phone is really recording now (after the permission dialog). */
  onStart?(): void;
  /** What was understood so far; only called when it changed. */
  onInterim(text: string): void;
  /** Best transcript plus the recognizer's other guesses (best first). */
  onFinal(text: string, alternatives: string[]): void;
  onError(code: string): void;
  /** Something was said, but not clearly enough to log anything. */
  onUnclear(text: string): void;
  onEnd(heard: boolean): void;
}

/** How long to wait for the engine's last words after stop(). iPhones sometimes never answer. */
const ANSWER_MS = 1500;
const FATAL = new Set(['not-allowed', 'service-not-allowed', 'network', 'language-not-supported']);

/** The same contract with our own engine: nothing unclear is ever passed on as a sentence. */
function listenOwn(h: ListenHandlers): Listener {
  let ended = false;
  let watchdog: number | undefined;
  let seen = '';
  const end = (why: string, heard: boolean) => {
    if (ended) return false;
    ended = true;
    window.clearTimeout(watchdog);
    listening = false;
    active = null;
    traceMic(why, seen);
    saveTrace();
    queueMicrotask(() => h.onEnd(heard));
    return true;
  };
  listening = true;
  traceMic('open', 'own engine');
  const rec = record({
    onStart: () => {
      traceMic('start');
      h.onStart?.();
    },
    onText: (t) => {
      if (ended || t === seen) return;
      seen = t;
      traceMic('interim', t);
      h.onInterim(t);
    },
    onDone: (words) => {
      const { text, clear } = judge(words);
      traceMic('words', words.map((w) => `${w.word}:${w.conf.toFixed(2)}`).join(' '));
      if (!end(clear ? 'end' : 'unclear', words.length > 0)) return;
      if (clear) h.onFinal(text, [text]);
      else if (words.length) h.onUnclear(text);
    },
    onError: (code) => {
      traceMic('error', code);
      if (end('failed', true)) h.onError(code);
    },
  });
  const handle = {
    stop: () => {
      if (ended || watchdog !== undefined) return;
      traceMic('stop');
      rec.stop();
      watchdog = window.setTimeout(() => {
        rec.cancel();
        end('no answer', false);
      }, 5000);
    },
    abort: () => {
      rec.cancel();
      end('abort', true);
    },
  };
  active = handle;
  return handle;
}

/** Record until stop(). Always ends with onEnd, whatever the phone's speech engine does. */
export function listen(h: ListenHandlers): Listener {
  // Stop any spoken confirmation first, or the mic would record it.
  try {
    speechSynthesis?.cancel();
  } catch {
    /* ignore */
  }
  traceStart = Date.now();
  trace = { at: new Date().toISOString(), events: [] };
  if (voiceState() === 'ready') return listenOwn(h);
  const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  let rec: Rec = null;
  let heard: string[] = [];
  let stopping = false;
  let ended = false;
  let failed = false;
  let restarts = 0;
  let watchdog: number | undefined;

  const finish = (why: string) => {
    if (ended) return;
    ended = true;
    window.clearTimeout(watchdog);
    listening = false;
    active = null;
    traceMic(why, heard[0]);
    saveTrace();
    const old = rec;
    rec = null;
    if (old) {
      old.onresult = old.onend = old.onerror = old.onstart = null;
      try { old.abort(); } catch { /* already stopped */ }
    }
    if (heard.length) h.onFinal(heard[0], heard);
    h.onEnd(heard.length > 0 || failed);
  };

  const open = () => {
    const r: Rec = new Ctor();
    rec = r;
    r.lang = 'en-US';
    r.interimResults = true;
    r.continuous = true;
    r.maxAlternatives = 5;
    r.onstart = () => {
      traceMic('start');
      h.onStart?.();
    };
    r.onresult = (e: any) => {
      const next = assemble(e.results);
      const changed = next[0] !== heard[0];
      if (next.length) heard = next;
      if (changed && next.length) {
        traceMic(Array.from(e.results as ArrayLike<Result>).every((x) => x.isFinal) ? 'final' : 'interim', next[0]);
        h.onInterim(next[0]);
      }
    };
    r.onerror = (e: any) => {
      traceMic('error', String(e.error));
      if (FATAL.has(e.error)) {
        failed = true;
        h.onError(e.error);
      }
    };
    r.onend = () => {
      if (stopping || heard.length || failed) return finish('end');
      // The engine gave up by itself before hearing anything (common on phones right after the
      // app has spoken): open the mic again while the user is still talking to us.
      if (restarts >= 3) return finish('gave up');
      restarts++;
      traceMic('restart');
      window.setTimeout(() => {
        if (ended) return;
        if (stopping) return finish('end');
        open();
      }, 200);
    };
    try {
      r.start();
      traceMic('open');
    } catch {
      failed = true;
      h.onError('start-failed');
      finish('start failed');
    }
  };

  listening = true;
  const handle = {
    stop: () => {
      if (stopping || ended) return;
      stopping = true;
      traceMic('stop');
      watchdog = window.setTimeout(() => finish('no answer'), ANSWER_MS);
      try { rec?.stop(); } catch { /* already stopped */ }
    },
    abort: () => {
      heard = [];
      failed = true; // cancelled on purpose: no "didn't hear you"
      finish('abort');
    },
  };
  active = handle;
  open();
  return handle;
}

let voice: SpeechSynthesisVoice | null = null;

/**
 * What to read aloud. Hints that quote a command (Say “done” …) stay on screen only:
 * spoken, the mic could pick them up and carry them out.
 */
export function spokenText(text: string): string {
  return text
    .replace(/([.?!])\s+Say\b[^"“]*["“].*$/, '$1')
    .replace(/×/g, 'times')
    .replace(/—/g, ',');
}

/** Speak a short confirmation ("Bench press, 60 kg, 10 reps"). */
export function say(text: string) {
  if (typeof speechSynthesis === 'undefined') return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(spokenText(text));
    voice ??= speechSynthesis.getVoices().find((v) => v.lang.startsWith('en')) ?? null;
    if (voice) u.voice = voice;
    u.lang = 'en-US';
    u.rate = 1.1;
    speechSynthesis.speak(u);
  } catch {
    /* ignore */
  }
}

export function buzz(ok: boolean) {
  try {
    navigator.vibrate?.(ok ? 30 : [60, 60, 60]);
  } catch {
    /* ignore */
  }
}
