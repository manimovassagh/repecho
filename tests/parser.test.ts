import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLocal, type LocalParseContext } from '../shared/localParser.js';
import { normaliseNumbers } from '../shared/numbers.js';

const ctx: LocalParseContext = { unit: 'kg', last: { weight_kg: 60, reps: 10 } };
const one = (t: string, c = ctx) => {
  const r = parseLocal(t, c);
  assert.equal(r.actions.length, 1, t);
  return { ...r.actions[0], confident: r.confident };
};

test('number words', () => {
  assert.equal(normaliseNumbers('twenty two and a half'), '22.5');
  assert.equal(normaliseNumbers('one hundred and twenty'), '120');
  assert.equal(normaliseNumbers('twelve reps'), '12 reps');
  assert.equal(normaliseNumbers('sixty two point five'), '62.5');
  assert.equal(normaliseNumbers('22,5 kg'), '22.5 kg');
});

const SETS: [string, Partial<ReturnType<typeof one>>][] = [
  ['bench press, 20 kilos, 12 reps', { kind: 'add_set', exercise_name: 'bench press', weight: 20, unit: 'kg', reps: 12 }],
  ['Bench Press 20kg 12 reps', { kind: 'add_set', weight: 20, reps: 12 }],
  ['squats 100 for 5', { exercise_name: 'squats', weight: 100, reps: 5 }],
  ['deadlift 140 x 3', { exercise_name: 'deadlift', weight: 140, reps: 3 }],
  ['lat pulldown 60 by 10', { exercise_name: 'lat pulldown', weight: 60, reps: 10 }],
  ['twenty two and a half kilos twelve reps', { exercise_name: null, weight: 22.5, reps: 12 }],
  ['warm up set 40 kilos 10 reps', { set_type: 'warmup', weight: 40, reps: 10 }],
  ['100 pounds 8 reps to failure', { unit: 'lb', weight: 100, reps: 8, set_type: 'failure' }],
  ['drop set 30 kg 12', { set_type: 'dropset', weight: 30, reps: 12 }],
  ['3 sets of 10 at 50 kilos', { count: 3, reps: 10, weight: 50 }],
  ['pull ups bodyweight 8 reps', { exercise_name: 'pull ups', weight: 0, reps: 8 }],
  ['plank 60 seconds', { exercise_name: 'plank', duration_seconds: 60 }],
  ['plank one minute thirty seconds', { duration_seconds: 90 }],
  ['RPE 8 bench 100 5', { rpe: 8, weight: 100, reps: 5, exercise_name: 'bench' }],
  ['one arm row 30 kg 10', { exercise_name: 'single arm row', weight: 30, reps: 10 }],
  ['12 reps', { kind: 'add_set', exercise_name: null, reps: 12, weight: null }],
  ['60 kilos', { kind: 'add_set', weight: 60, reps: null }],
  ['I did 8 reps with 70 kilos', { weight: 70, reps: 8, exercise_name: null }],
];

for (const [text, want] of SETS) {
  test(`set: ${text}`, () => {
    const got = one(text);
    for (const [k, v] of Object.entries(want)) assert.deepEqual(got[k as keyof typeof got], v, `${text} → ${k}`);
    assert.equal(got.confident, true, `${text} should be confident`);
  });
}

test('defaults to the user unit when none is said', () => {
  assert.equal(one('bench 135 8', { unit: 'lb', last: null }).unit, 'lb');
});

test('commands', () => {
  for (const t of ['undo', 'Undo that.', 'scratch that', 'delete last set', 'remove that']) assert.equal(one(t).kind, 'undo', t);
  for (const t of ["I'm done", 'I am done', 'finish workout', 'end session', "that's it for today", 'done for today']) assert.equal(one(t).kind, 'finish', t);
  for (const t of ['next exercise', 'next', 'move on']) assert.equal(one(t).kind, 'next_exercise', t);
  for (const t of ['same again', 'same', 'one more', 'another set', 'repeat that', 'again']) {
    const a = one(t);
    assert.equal(a.kind, 'repeat_last', t);
    assert.equal(a.count, 1, t);
  }
  assert.equal(one('same again twice').count, 2);
  assert.equal(one('same again 3 times').count, 3);
});

test('corrections pick reps or weight by closeness to the last set', () => {
  assert.deepEqual({ ...one('no, 11'), confident: undefined }, { kind: 'edit_last', set_type: null, reps: 11, confident: undefined });
  const w = one('no 62.5');
  assert.equal(w.kind, 'edit_last');
  assert.equal(w.weight, 62.5);
  assert.equal(w.reps, undefined);
  assert.equal(one('actually 12 reps').reps, 12);
  assert.equal(one('make that 65 kilos').weight, 65);
  const both = one('no, 50 kilos 8 reps');
  assert.equal(both.weight, 50);
  assert.equal(both.reps, 8);
  assert.equal(one('no that was a warm up').set_type, 'warmup');
});

test('switching exercise by name only', () => {
  const a = one('incline dumbbell press');
  assert.equal(a.kind, 'switch_exercise');
  assert.equal(a.exercise_name, 'incline dumbbell press');
});

test('ambiguous input is flagged for the LLM', () => {
  assert.equal(parseLocal('bench 12', ctx).confident, false);
  assert.equal(parseLocal('what is the weather', ctx).confident, true); // switch_exercise, but matching will fail and go to the LLM
  assert.equal(parseLocal('no', ctx).confident, false);
  assert.equal(parseLocal('5 10 15 20', ctx).confident, false);
});

test('a delete/undo word anywhere never logs a set (report bug 3)', () => {
  for (const t of ['delete', 'remove the last one', 'cancel that', 'delete that set please']) {
    assert.deepEqual(parseLocal(t, ctx).actions.map((a) => a.kind), ['undo'], t);
  }
  // Numbers + a cancel word: the sentence itself is cancelled, nothing is logged or removed.
  for (const t of ['bench press 20 kg 20 reps delete', '60 kilos 10 reps no wait cancel']) {
    const r = parseLocal(t, ctx);
    assert.equal(r.actions[0].kind, 'unknown', t);
    assert.equal(r.actions[0].exercise_name, 'cancelled', t);
  }
});

test('several sets in one utterance are refused, not merged (report bug 2)', () => {
  const echo = 'bench press 22.5 kg 10 mandon squad 60 kg 8 reps form squad 50 kilograms 10 reps times 3 sets set for';
  const r = parseLocal(echo, ctx);
  assert.equal(r.actions[0].kind, 'unknown');
  assert.equal(r.confident, true, 'no AI guess either');
  assert.equal(parseLocal('bench 60 kg 10 reps then 70 kg 8 reps', ctx).actions[0].kind, 'unknown');
  // a single set with both numbers still works
  assert.equal(parseLocal('bench 60 kg 10 reps', ctx).actions[0].kind, 'add_set');
});

test('warm-up phrasings, incl. common misrecognitions (manual test report)', () => {
  for (const t of ['bench press warm up 20 kilos 12 reps', 'warm-up bench press 20 kg 12 reps', 'bench press 20 kilos 12 reps warmup',
    'worm up 20 kilos 12 reps', 'warm app 20 kg 12 reps', 'bench press 20 kg 12 reps warm-up set', 'warming up set 20 kilos 12']) {
    const a = one(t);
    assert.equal(a.kind, 'add_set', t);
    assert.equal(a.set_type, 'warmup', t);
    assert.equal(a.weight, 20, t);
    assert.equal(a.reps, 12, t);
    assert.ok(a.exercise_name === null || a.exercise_name === 'bench press', `${t} → ${a.exercise_name}`);
  }
});

test('a set type on its own changes the last set', () => {
  for (const [t, type] of [['warm up', 'warmup'], ['Warm-up.', 'warmup'], ['warmup set', 'warmup'], ['worm up', 'warmup'],
    ['drop set', 'dropset'], ['dropped set', 'dropset'], ['to failure', 'failure'], ['that was a warm up', 'warmup']] as const) {
    const a = one(t);
    assert.equal(a.kind, 'edit_last', t);
    assert.equal(a.set_type, type, t);
    assert.equal(a.confident, true, t);
  }
});

test('plan-first: done / skip / all done', () => {
  const k = (t: string) => one(t);
  assert.equal(k('done').kind, 'complete_set');
  assert.equal(k('Done.').kind, 'complete_set');
  assert.equal(k('did it').kind, 'complete_set');
  assert.deepEqual([k('done, 8').kind, k('done, 8').reps], ['complete_set', 8]);
  assert.deepEqual([k('done 65 kilos').weight, k('done 65 kilos').unit], [65, 'kg']);
  assert.equal(k('done, warm up').set_type, 'warmup');
  assert.deepEqual([k('treadmill done').kind, k('treadmill done').exercise_name], ['complete_set', 'treadmill']);
  assert.equal(k('tread mill done').exercise_name, 'treadmill');
  assert.equal(k('skip').kind, 'skip_set');
  assert.equal(k('skip exercise').kind, 'skip_exercise');
  assert.deepEqual([k('skip curls').kind, k('skip curls').exercise_name], ['skip_exercise', 'curls']);
  for (const t of ['all done', 'all sets done']) assert.equal(k(t).kind, 'complete_exercise', t);
  for (const t of ['finished bench', 'done with bench', 'bench all done']) {
    assert.deepEqual([k(t).kind, k(t).exercise_name], ['complete_exercise', 'bench'], t);
  }
  assert.equal(k('only 8 reps').reps, 8);
  assert.equal(k('only 8 reps').exercise_name, null);
});

test('RPE / difficulty phrasings', () => {
  for (const t of ['rpe 9', 'RPE 9', 'difficulty 9', 'effort 9', '9 out of 10', 'nine out of ten', 'r p e 9', 'are pee 9']) {
    const a = one(t);
    assert.deepEqual([a.kind, a.rpe], ['edit_last', 9], t);
  }
  for (const t of ['bench 60 kilos 10 reps rpe 8', 'bench 60 kilos 10 reps at RP 8', 'bench 60 kg 10 reps eight out of ten', 'bench 60 kg 10 reps difficulty 8']) {
    const a = one(t);
    assert.deepEqual([a.kind, a.weight, a.reps, a.rpe], ['add_set', 60, 10, 8], t);
  }
  assert.equal(one('done rpe 8').rpe, 8);
});
