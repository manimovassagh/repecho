import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildHevyWorkout, payloadProblems } from '../shared/hevyPayload.js';
import { DEFAULT_SETTINGS, type Action, type Settings } from '../shared/types.js';
import { addExercise, applyAction, newWorkout } from '../shared/workout.js';
import { byTitle } from './fixtures.js';

const S: Settings = { ...DEFAULT_SETTINGS };
const bench = byTitle('Bench Press (Barbell)');
const db = byTitle('Bench Press (Dumbbell)');
const pullup = byTitle('Pull Up');
const plank = byTitle('Plank');

function run(actions: [Action, typeof bench | null][], settings = S) {
  let w = newWorkout('Test', null, new Date('2026-12-01T10:00:00Z'));
  const results = [];
  for (const [a, ex] of actions) {
    const r = applyAction(w, a, { settings, transcript: 't', exercise: ex });
    w = r.workout;
    results.push(r);
  }
  return { w, results };
}

test('add, repeat and correct sets', () => {
  const { w, results } = run([
    [{ kind: 'add_set', weight: 60, unit: 'kg', reps: 10 }, bench],
    [{ kind: 'repeat_last', count: 2 }, null],
    [{ kind: 'edit_last', reps: 8 }, null],
    [{ kind: 'add_set', reps: 6 }, null], // weight carried over
  ]);
  assert.ok(results.every((r) => r.ok));
  const sets = w.exercises[0].sets;
  assert.deepEqual(sets.map((s) => [s.weight_kg, s.reps]), [[60, 10], [60, 10], [60, 8], [60, 6]]);
});

test('pounds are converted to kg', () => {
  const { w } = run([[{ kind: 'add_set', weight: 225, unit: 'lb', reps: 5 }, bench]]);
  assert.equal(w.exercises[0].sets[0].weight_kg, 102.058);
});

test('dumbbell total setting doubles dumbbell weights only', () => {
  const on = { ...S, dumbbellTotal: true };
  const { w } = run(
    [
      [{ kind: 'add_set', weight: 20, unit: 'kg', reps: 10 }, db],
      [{ kind: 'add_set', weight: 60, unit: 'kg', reps: 10 }, bench],
    ],
    on,
  );
  assert.equal(w.exercises[0].sets[0].weight_kg, 40);
  assert.equal(w.exercises[1].sets[0].weight_kg, 60);
});

test('errors instead of guessing', () => {
  const { results } = run([[{ kind: 'add_set', reps: 10 }, null]]);
  assert.equal(results[0].ok, false);
  const r2 = run([[{ kind: 'add_set', weight: 60, unit: 'kg' }, bench]]);
  assert.equal(r2.results[0].ok, false); // reps unknown
  const r3 = run([[{ kind: 'edit_last', reps: 5 }, null]]);
  assert.equal(r3.results[0].ok, false);
});

test('switching and next exercise with a routine', () => {
  let w = newWorkout('Push');
  w = addExercise(w, bench, 3);
  w = addExercise(w, db, 3);
  let r = applyAction(w, { kind: 'add_set', weight: 60, unit: 'kg', reps: 10 }, { settings: S, transcript: '', exercise: null });
  assert.equal(r.workout.exercises[0].sets.length, 1, 'first routine exercise is current');
  r = applyAction(r.workout, { kind: 'next_exercise' }, { settings: S, transcript: '', exercise: null });
  assert.equal(r.workout.current, r.workout.exercises[1].key);
  r = applyAction(r.workout, { kind: 'switch_exercise' }, { settings: S, transcript: '', exercise: bench });
  assert.equal(r.workout.current, r.workout.exercises[0].key);
});

test('bodyweight and duration exercises', () => {
  const { w, results } = run([
    [{ kind: 'add_set', reps: 8, weight: 0 }, pullup],
    [{ kind: 'add_set', duration_seconds: 60 }, plank],
  ]);
  assert.ok(results.every((r) => r.ok), results.map((r) => r.message).join('; '));
  const body = buildHevyWorkout(w, { title: 'T', description: '', isPrivate: false, endTime: new Date('2026-12-01T11:00:00Z') });
  assert.deepEqual(body.workout.exercises[1].sets[0], {
    type: 'normal', weight_kg: null, reps: null, distance_meters: null, duration_seconds: 60, custom_metric: null, rpe: null,
  });
  assert.equal(body.workout.exercises[0].sets[0].reps, 8);
});

test('payload shape', () => {
  const { w } = run([
    [{ kind: 'add_set', weight: 60, unit: 'kg', reps: 10, set_type: 'warmup', rpe: 7.4 }, bench],
  ]);
  const body = buildHevyWorkout(w, { title: '  Push day ', description: 'x', isPrivate: true, endTime: new Date('2026-12-01T11:00:00Z') });
  assert.equal(body.workout.title, 'Push day');
  assert.equal(body.workout.start_time, '2026-12-01T10:00:00.000Z');
  assert.equal(body.workout.end_time, '2026-12-01T11:00:00.000Z');
  assert.equal(body.workout.is_private, true);
  assert.deepEqual(body.workout.exercises[0], {
    exercise_template_id: bench.id,
    superset_id: null,
    sets: [{ type: 'warmup', weight_kg: 60, reps: 10, distance_meters: null, duration_seconds: null, custom_metric: null, rpe: 7.5 }],
  });
  assert.deepEqual(payloadProblems(w), []);
  assert.deepEqual(payloadProblems(newWorkout('x')), ['No sets logged yet.']);
});

test('feedback numbering skips warm-ups like the list does, and undo says what it removed', async () => {
  const { describeUndo } = await import('../shared/workout.js');
  const { w, results } = run([
    [{ kind: 'add_set', weight: 40, unit: 'kg', reps: 10, set_type: 'warmup' }, bench],
    [{ kind: 'add_set', weight: 60, unit: 'kg', reps: 10 }, bench],
  ]);
  assert.equal(results[0].message, 'Bench Press: 40 kg, 10 reps, warm-up');
  assert.equal(results[1].message, 'Bench Press: 60 kg, 10 reps — set 1');
  const before = w;
  const r = applyAction(before, { kind: 'repeat_last', count: 2 }, { settings: S, transcript: '', exercise: null });
  assert.equal(describeUndo(r.workout, before, 'kg'), 'Removed: Bench Press 60 kg, 10 reps ×2');
  const e = applyAction(before, { kind: 'edit_last', reps: 8 }, { settings: S, transcript: '', exercise: null });
  assert.equal(describeUndo(e.workout, before, 'kg'), 'Undid change: Bench Press back to 60 kg, 10 reps');
});
