// Thin wrapper around the browser Web Speech API (Chrome, Edge, Safari).

/* eslint-disable @typescript-eslint/no-explicit-any */
type Rec = any;

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

let listening = false;
let active: { abort(): void } | null = null;

/** Close the mic without logging what it heard (e.g. when the user types instead). */
export function abortListening() {
  active?.abort();
}
/** True while the mic is open (used to stay quiet so we don't record ourselves). */
export const isListening = () => listening;

export interface Listener {
  stop(): void;
  abort(): void;
}

export interface ListenHandlers {
  onInterim(text: string): void;
  /** Best transcript plus the recognizer's other guesses (best first). */
  onFinal(text: string, alternatives: string[]): void;
  onError(code: string): void;
  onEnd(): void;
  /** Called whenever new speech arrives (for silence detection). */
  onActivity?(): void;
}

/**
 * Start listening. `continuous` keeps the mic open until stop() (push-to-talk);
 * otherwise recognition ends by itself after a pause (tap mode).
 */
export function listen(continuous: boolean, h: ListenHandlers): Listener {
  // Stop any spoken confirmation first, or the mic would record it.
  try {
    speechSynthesis?.cancel();
  } catch {
    /* ignore */
  }
  const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  const rec: Rec = new Ctor();
  rec.lang = 'en-US';
  rec.interimResults = true;
  rec.continuous = continuous;
  rec.maxAlternatives = 5;
  // Final results, each with its alternatives (best first).
  const finals: string[][] = [];
  let interim = '';
  let delivered = false;
  const deliver = () => {
    if (delivered) return;
    delivered = true;
    const best = finals.map((alts) => alts[0]).join(' ').trim() || interim.trim();
    if (!best) return;
    // Variants: swap in the alternatives of the last final result (where misheard words usually are).
    const alts = [best];
    const last = finals[finals.length - 1];
    if (last) {
      const head = finals.slice(0, -1).map((a) => a[0]).join(' ');
      for (const alt of last.slice(1)) alts.push(`${head} ${alt}`.trim());
    }
    h.onFinal(best, [...new Set(alts)]);
  };
  rec.onresult = (e: any) => {
    h.onActivity?.();
    interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) {
        const alts: string[] = [];
        for (let k = 0; k < r.length; k++) if (r[k]?.transcript) alts.push(String(r[k].transcript).trim());
        finals[i] = alts.length ? alts : [''];
      } else interim += r[0].transcript;
    }
    h.onInterim((finals.map((a) => a[0]).join(' ') + ' ' + interim).trim());
  };
  rec.onerror = (e: any) => {
    if (e.error !== 'no-speech' && e.error !== 'aborted') h.onError(e.error);
  };
  rec.onend = () => {
    listening = false;
    deliver();
    h.onEnd();
  };
  try {
    rec.start();
    listening = true;
  } catch {
    listening = false;
    h.onError('start-failed');
    h.onEnd();
  }
  const handle = {
    stop: () => {
      try { rec.stop(); } catch { /* already stopped */ }
    },
    abort: () => {
      delivered = true;
      listening = false;
      try { rec.abort(); } catch { /* already stopped */ }
    },
  };
  active = handle;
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
