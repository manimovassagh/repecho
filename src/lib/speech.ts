// Thin wrapper around the browser Web Speech API (Chrome, Edge, Safari).

/* eslint-disable @typescript-eslint/no-explicit-any */
type Rec = any;

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

export interface Listener {
  stop(): void;
  abort(): void;
}

export interface ListenHandlers {
  onInterim(text: string): void;
  onFinal(text: string): void;
  onError(code: string): void;
  onEnd(): void;
}

/**
 * Start listening. `continuous` keeps the mic open until stop() (push-to-talk);
 * otherwise recognition ends by itself after a pause (tap mode).
 */
export function listen(continuous: boolean, h: ListenHandlers): Listener {
  const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  const rec: Rec = new Ctor();
  rec.lang = 'en-US';
  rec.interimResults = true;
  rec.continuous = continuous;
  rec.maxAlternatives = 1;
  let finalText = '';
  let interim = '';
  let delivered = false;
  const deliver = () => {
    if (delivered) return;
    delivered = true;
    const text = (finalText + ' ' + (finalText ? '' : interim)).trim();
    if (text) h.onFinal(text);
  };
  rec.onresult = (e: any) => {
    interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += ' ' + r[0].transcript;
      else interim += r[0].transcript;
    }
    h.onInterim((finalText + ' ' + interim).trim());
  };
  rec.onerror = (e: any) => {
    if (e.error !== 'no-speech' && e.error !== 'aborted') h.onError(e.error);
  };
  rec.onend = () => {
    deliver();
    h.onEnd();
  };
  try {
    rec.start();
  } catch {
    h.onError('start-failed');
    h.onEnd();
  }
  return {
    stop: () => {
      try { rec.stop(); } catch { /* already stopped */ }
    },
    abort: () => {
      delivered = true;
      try { rec.abort(); } catch { /* already stopped */ }
    },
  };
}

let voice: SpeechSynthesisVoice | null = null;

/** Speak a short confirmation ("Bench press, 60 kg, 10 reps"). */
export function say(text: string) {
  if (typeof speechSynthesis === 'undefined') return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/×/g, 'times').replace(/—/g, ','));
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
