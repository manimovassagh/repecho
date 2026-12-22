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

test('plan-first: routine sets are ticked with "done", corrected, skipped and auto-advance', async () => {
  const { addExercise: add, applyAction: apply, totalSets, completeSetById } = await import('../shared/workout.js');
  const { buildHevyWorkout: build } = await import('../shared/hevyPayload.js');
  const curl = byTitle('Bicep Curl (Dumbbell)');
  let w = newWorkout('Push', 'r1', new Date('2026-12-01T10:00:00Z'));
  w = add(w, bench, [
    { type: 'warmup', weight_kg: 40, reps: 10, duration_seconds: null, distance_meters: null },
    { type: 'normal', weight_kg: 80, reps: 8, duration_seconds: null, distance_meters: null },
    { type: 'normal', weight_kg: 80, reps: 8, duration_seconds: null, distance_meters: null },
  ]);
  w = add(w, curl, [
    { type: 'normal', weight_kg: 12, reps: 12, duration_seconds: null, distance_meters: null },
    { type: 'normal', weight_kg: 12, reps: 12, duration_seconds: null, distance_meters: null },
  ]);
  const go = (a: Action) => {
    const r = apply(w, a, { settings: S, transcript: 't', exercise: null });
    w = r.workout;
    return r;
  };
  assert.equal(totalSets(w), 0, 'planned sets are not done');
  assert.equal(go({ kind: 'complete_set' }).message, 'Bench Press: 40 kg, 10 reps, warm-up');
  assert.equal(go({ kind: 'complete_set', reps: 7 }).message, 'Bench Press: 80 kg, 7 reps — set 1');
  assert.equal(go({ kind: 'add_set', weight: 85, unit: 'kg', reps: 6 }).message, 'Bench Press: 85 kg, 6 reps — set 2. Next: Bicep Curl (Dumbbell), 2 × 12 at 12 kg');
  assert.equal(w.current, w.exercises[1].key, 'auto-advanced');
  assert.equal(go({ kind: 'repeat_last' }).message.startsWith('Bicep Curl (Dumbbell): 12 kg, 12 reps — set 1'), true);
  const skipped = go({ kind: 'skip_set' });
  assert.match(skipped.message, /^Skipped a set of Bicep Curl \(Dumbbell\)\. Plan complete/);
  assert.equal(totalSets(w), 4);
  const body = build(w, { title: 'Push', description: '', isPrivate: false, endTime: new Date('2026-12-01T11:00:00Z') });
  assert.deepEqual(body.workout.exercises.map((e) => e.sets.map((s) => [s.type, s.weight_kg, s.reps])), [
    [['warmup', 40, 10], ['normal', 80, 7], ['normal', 85, 6]],
    [['normal', 12, 12]],
  ]);
  // tapping a planned row ticks it as planned
  let w2 = add(newWorkout('x'), bench, [{ type: 'normal', weight_kg: 70, reps: 5, duration_seconds: null, distance_meters: null }]);
  const r = completeSetById(w2, w2.exercises[0].key, w2.exercises[0].sets[0].id, S);
  assert.equal(r.ok, true);
  assert.equal(r.workout.exercises[0].sets[0].pending, false);
  w2 = r.workout;
  assert.equal(totalSets(w2), 1);
});

test('plan-first: "all done" ticks the rest; "done" without a plan explains what to say', async () => {
  const { addExercise: add, applyAction: apply } = await import('../shared/workout.js');
  const treadmill = { id: 'TM', title: 'Treadmill', type: 'distance_duration' };
  let w = add(newWorkout('x'), bench, [1, 2, 3].map(() => ({ type: 'normal' as const, weight_kg: 60, reps: 10, duration_seconds: null, distance_meters: null })));
  const r = apply(w, { kind: 'complete_exercise' }, { settings: S, transcript: '', exercise: null });
  assert.equal(r.workout.exercises[0].sets.filter((s) => !s.pending).length, 3);
  assert.match(r.message, /×3 sets/);
  w = newWorkout('y');
  const t = apply(w, { kind: 'complete_set' }, { settings: S, transcript: 'treadmill done', exercise: treadmill });
  assert.equal(t.ok, false);
  assert.equal(t.message, 'How long? Say e.g. "treadmill 20 minutes".');
  const t2 = apply(t.workout, { kind: 'complete_set', duration_seconds: 1200 }, { settings: S, transcript: '', exercise: treadmill });
  assert.equal(t2.ok, true, t2.message);
  assert.equal(t2.workout.exercises[0].sets[0].duration_seconds, 1200);
});

test('real-routine shapes: warm-up treadmill first, rep ranges, supersets (manual test report)', async () => {
  const { addExercise: add, applyAction: apply } = await import('../shared/workout.js');
  const treadmill = { id: 'TM', title: 'Treadmill', type: 'duration' };
  const legPress = { id: 'LP', title: 'Leg Press Horizontal (Machine)', type: 'weight_reps' };
  const lat = byTitle('Lateral Raise (Dumbbell)');
  const fly = byTitle('Rear Delt Reverse Fly (Dumbbell)');
  const ps = (w: number | null, min: number, max: number) => ({ type: 'normal' as const, weight_kg: w, reps: null, rep_min: min, rep_max: max, duration_seconds: null, distance_meters: null });
  let w = newWorkout('Drop In');
  w = add(w, treadmill, [{ type: 'warmup', weight_kg: null, reps: null, duration_seconds: 480, distance_meters: null }]);
  w = add(w, legPress, [ps(150, 10, 14), ps(150, 10, 14)]);
  w = add(w, lat, [ps(15, 12, 25), ps(15, 12, 25)], 1);
  w = add(w, fly, [ps(15, 12, 25), ps(15, 12, 25)], 1);
  const go = (a: Action, settings = S) => {
    const r = apply(w, a, { settings, transcript: 't', exercise: null });
    w = r.workout;
    return r;
  };
  // Weights said while the treadmill is current go to the next strength exercise, not the treadmill.
  const r1 = go({ kind: 'add_set', weight: 150, unit: 'kg', reps: 12 });
  assert.equal(r1.ok, true, r1.message);
  assert.match(r1.message, /^Leg Press Horizontal: 150 kg, 12 reps — set 1/);
  assert.equal(w.exercises[0].sets[0].pending, true, 'treadmill untouched');
  assert.equal(w.exercises[0].sets[0].weight_kg, null);
  // "done" on a 10–14 range logs the lowest by default, the highest if chosen.
  assert.match(go({ kind: 'complete_set' }).message, /150 kg, 10 reps — set 2/);
  // superset alternates: lateral 1 → fly 1 → lateral 2 → fly 2
  assert.match(go({ kind: 'complete_set' }, { ...S, rangeReps: 'max' }).message, /^Lateral Raise \(Dumbbell\): 15 kg, 25 reps — set 1\. Superset, next: Rear Delt Reverse Fly/);
  assert.match(go({ kind: 'complete_set' }).message, /^Rear Delt Reverse Fly \(Dumbbell\): 15 kg, 12 reps — set 1\. Superset, next: Lateral Raise/);
  assert.match(go({ kind: 'complete_set' }).message, /^Lateral Raise \(Dumbbell\): .* set 2\. Superset, next: Rear Delt/);
  const last = go({ kind: 'complete_set' });
  assert.match(last.message, /^Rear Delt Reverse Fly \(Dumbbell\): .* set 2\. Next: Treadmill/);
  // the treadmill is still open and can be ticked with "done"
  assert.match(go({ kind: 'complete_set' }).message, /^Treadmill: 8:00 min/);
});

test('same exercise twice in a routine: the one that is still open gets ticked', () => {
  const tm = { id: 'TM', title: 'Treadmill', type: 'duration' };
  const plan = (d: number) => [{ type: 'normal' as const, weight_kg: null, reps: null, duration_seconds: d, distance_meters: null }];
  let w = addExercise(addExercise(newWorkout('x'), tm, plan(480)), tm, plan(600));
  const done = () => applyAction(w, { kind: 'complete_set' }, { settings: S, transcript: '', exercise: tm });
  w = done().workout;
  w = { ...w, current: w.exercises[0].key };
  const r = done();
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(r.workout.exercises.map((e) => e.sets[0].pending), [false, false]);
});

test('spoken text never contains a command the mic could act on', async () => {
  const { spokenText } = await import('../src/lib/speech.js');
  assert.equal(spokenText('First: Treadmill, 1 × 8:00 min. Say “done” after each set.'), 'First: Treadmill, 1 times 8:00 min.');
  assert.equal(spokenText('How long? Say e.g. "treadmill 20 minutes".'), 'How long?');
  assert.equal(spokenText('Squat: 80 kg, 5 reps — set 1. Plan complete! Say "I\'m done" to finish'), 'Squat: 80 kg, 5 reps , set 1. Plan complete!');
  assert.equal(spokenText('Squat: 80 kg, 5 reps — set 1'), 'Squat: 80 kg, 5 reps , set 1');
});
