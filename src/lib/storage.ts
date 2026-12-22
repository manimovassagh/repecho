import { DEFAULT_SETTINGS, type Settings, type Workout } from '../../shared/types';
import type { Me } from './api';

const K = {
  settings: 'repecho.settings.v1',
  workout: 'repecho.workout.v1',
  undo: 'repecho.undo.v1',
  onboarded: 'repecho.onboarded.v1',
  me: 'repecho.me.v1',
};

function read<T>(key: string): T | null {
  try {
    const s = localStorage.getItem(key);
    return s ? (JSON.parse(s) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the workout still lives in memory.
  }
}

export const loadSettings = (): Settings => ({ ...DEFAULT_SETTINGS, ...read<Partial<Settings>>(K.settings) });
export const saveSettings = (s: Settings) => write(K.settings, s);

export const loadWorkout = () => read<Workout>(K.workout);
export const saveWorkout = (w: Workout | null) => write(K.workout, w);

/** Last known account, so the app opens without a signal (no tokens, just name and picture). */
export const loadMe = () => read<Me>(K.me);
export const saveMe = (me: Me | null) => write(K.me, me?.connected ? me : null);

const UNDO_LIMIT = 40;
export const loadUndo = () => read<Workout[]>(K.undo) ?? [];
export const saveUndo = (stack: Workout[]) => write(K.undo, stack.slice(-UNDO_LIMIT));

export const isOnboarded = () => read<boolean>(K.onboarded) === true;
export const setOnboarded = () => write(K.onboarded, true);

export function cacheGet<T>(key: string, maxAgeMs: number): T | null {
  const v = read<{ at: number; data: T }>(`repecho.cache.${key}`);
  return v && Date.now() - v.at < maxAgeMs ? v.data : null;
}
export function cacheSet(key: string, data: unknown) {
  write(`repecho.cache.${key}`, { at: Date.now(), data });
}
export function cacheClear(prefix: string) {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (k?.startsWith(`repecho.cache.${prefix}`)) localStorage.removeItem(k);
  }
}
