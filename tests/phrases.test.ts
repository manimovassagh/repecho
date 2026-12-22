// Volume tests: every common way to say a set, crossed with exercises and numbers, plus random
// workouts checked against rules that must always hold. Random runs are seeded, so repeatable.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WorkoutBody } from '../api/_lib/workoutSchema.js';
import { confidentMatch, matchExercises } from '../shared/exerciseMatch.js';
import { buildHevyWorkout, payloadProblems } from '../shared/hevyPayload.js';
import { parseLocal } from '../shared/localParser.js';
import { DEFAULT_SETTINGS, type Action, type ExerciseTemplate, type Workout } from '../shared/types.js';
import { addExercise, applyAction, newWorkout, pendingSets, totalSets, type PlannedSet } from '../shared/workout.js';
import { TEMPLATES } from './fixtures.js';

const SPOKEN: [string, string][] = [
  ['bench press', 'Bench Press (Barbell)'],
  ['dumbbell bench press', 'Bench Press (Dumbbell)'],
  ['squats', 'Squat (Barbell)'],
  ['romanian deadlift', 'Romanian Deadlift (Barbell)'],
  ['lat pulldown', 'Lat Pulldown (Cable)'],
  ['leg press', 'Leg Press (Machine)'],
  ['hammer curls', 'Hammer Curl (Dumbbell)'],
  ['face pulls', 'Face Pull'],
];
const WAYS: ((x: string, w: string, r: number) => string)[] = [
  (x, w, r) => `${x} ${w} kilos ${r} reps`,
  (x, w, r) => `${x}, ${w} kg, ${r} reps.`,
  (x, w, r) => `${x} ${w} for ${r}`,
  (x, w, r) => `${x} ${w} by ${r}`,
  (x, w, r) => `${x} ${w} x ${r}`,
  (x, w, r) => `I did ${r} reps of ${x} with ${w} kilos`,
  (x, w, r) => `${r} reps ${x} at ${w} kilograms`,
];

test('every phrasing × exercise × number is understood exactly', () => {
  const wrong: string[] = [];
  let n = 0;
  for (const [x, title] of SPOKEN)
    for (const way of WAYS)
      for (const w of [7.5, 20, 62.5, 100, 142.5])
        for (const r of [1, 5, 8, 12, 20]) {
          n++;
          const text = way(x, String(w), r);
          const p = parseLocal(text, { unit: 'kg', last: null });
          const a = p.actions[0];
          const got = a.exercise_name ? confidentMatch(matchExercises(a.exercise_name, TEMPLATES))?.title : null;
          if (!p.confident || a.kind !== 'add_set' || a.weight !== w || a.reps !== r || got !== title) wrong.push(`${text} → ${a.kind} ${got} ${a.weight}x${a.reps}`);
        }
  assert.ok(n > 1000);
  assert.deepEqual(wrong.slice(0, 15), [], `${wrong.length} of ${n} wrong`);
});

/** Small seeded generator (mulberry32). */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('500 random workouts: undo is exact, plans never leak, Hevy always gets valid data', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const rand = rng(seed);
    const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
    const maybe = <T>(v: T) => (rand() < 0.5 ? v : null);
    let w: Workout = newWorkout('Random', null, new Date('2026-12-01T10:00:00Z'));
    for (let i = 0; i < 4; i++) {
      const plan: PlannedSet[] = Array.from({ length: 1 + Math.floor(rand() * 3) }, () => ({
        type: pick(['warmup', 'normal', 'dropset', 'failure'] as const),
        weight_kg: maybe(pick([10, 42.5, 100])),
        reps: maybe(pick([5, 12])),
        rep_min: maybe(8),
        rep_max: maybe(12),
        duration_seconds: maybe(300),
        distance_meters: maybe(1000),
      }));
      w = addExercise(w, pick(TEMPLATES), plan, rand() < 0.4 ? 1 : null);
    }
    const trail: string[] = [];
    for (let step = 0; step < 25; step++) {
      const exercise: ExerciseTemplate | null = rand() < 0.3 ? pick(TEMPLATES) : null;
      const a: Action = {
        kind: pick(['add_set', 'complete_set', 'complete_set', 'repeat_last', 'edit_last', 'complete_exercise', 'skip_set', 'skip_exercise', 'switch_exercise', 'next_exercise'] as const),
        weight: maybe(pick([0, 2.5, 60, 135])),
        unit: maybe(pick(['kg', 'lb'] as const)),
        reps: maybe(pick([1, 8, 15])),
        rpe: maybe(pick([3, 6, 7.4, 8.5, 10, 12])),
        set_type: maybe(pick(['warmup', 'normal', 'failure'] as const)),
        duration_seconds: maybe(pick([45, 90.5])),
        distance_meters: maybe(pick([400, 1500.7])),
        count: maybe(pick([1, 3, 50])),
      };
      trail.push(`${a.kind}${exercise ? ` ${exercise.title}` : ''}`);
      const where = `seed ${seed}: ${trail.join(', ')}`;
      const before = structuredClone(w);
      const r = applyAction(w, a, { settings: DEFAULT_SETTINGS, transcript: 't', exercise });
      assert.deepEqual(w, before, `${where} must not modify the previous state (undo relies on it)`);
      // A question back may move to the exercise it asks about, but never touches a set.
      const sets = (x: Workout) => x.exercises.flatMap((e) => e.sets);
      if (!r.ok) assert.deepEqual(sets(r.workout), sets(before), `${where} failed but changed a set`);
      if (a.kind === 'complete_set' && r.ok && pendingSets(before.exercises.find((e) => e.key === before.current)!).length && !exercise && !a.count) {
        assert.equal(totalSets(r.workout), totalSets(before) + 1, `${where} ticks exactly one set`);
      }
      const ids = r.workout.exercises.flatMap((e) => e.sets.map((s) => s.id));
      assert.equal(new Set(ids).size, ids.length, `${where} duplicate set ids`);
      w = r.workout;
    }
    if (totalSets(w) && !payloadProblems(w).length) {
      const body = buildHevyWorkout(w, { title: 'x', description: '', isPrivate: false, endTime: new Date('2026-12-01T11:00:00Z') });
      const parsed = WorkoutBody.safeParse(body);
      assert.ok(parsed.success, `seed ${seed}: our own server would reject it: ${parsed.success ? '' : JSON.stringify(parsed.error.issues[0])}\n${trail.join(', ')}`);
      assert.equal(body.workout.exercises.reduce((n, e) => n + e.sets.length, 0), totalSets(w), `seed ${seed}: planned sets leaked`);
    }
  }
});
