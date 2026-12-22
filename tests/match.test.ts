import assert from 'node:assert/strict';
import { test } from 'node:test';
import { confidentMatch, matchExercises } from '../shared/exerciseMatch.js';
import { TEMPLATES, byTitle } from './fixtures.js';

const best = (q: string, preferred?: Set<string>) => confidentMatch(matchExercises(q, TEMPLATES, { preferred }), preferred)?.title ?? null;

const CASES: [string, string][] = [
  ['bench press', 'Bench Press (Barbell)'],
  ['bench', 'Bench Press (Barbell)'],
  ['dumbbell bench press', 'Bench Press (Dumbbell)'],
  ['db bench', 'Bench Press (Dumbbell)'],
  ['incline dumbbell press', 'Incline Bench Press (Dumbbell)'],
  ['squats', 'Squat (Barbell)'],
  ['deadlift', 'Deadlift (Barbell)'],
  ['deadlifts', 'Deadlift (Barbell)'],
  ['rdl', 'Romanian Deadlift (Barbell)'],
  ['lat pulldown', 'Lat Pulldown (Cable)'],
  ['lap pull down', 'Lat Pulldown (Cable)'],
  ['pull ups', 'Pull Up'],
  ['chin ups', 'Chin Up'],
  ['dumbbell curls', 'Bicep Curl (Dumbbell)'],
  ['hammer curls', 'Hammer Curl (Dumbbell)'],
  ['lateral raises', 'Lateral Raise (Dumbbell)'],
  ['side raises', 'Lateral Raise (Dumbbell)'],
  ['skull crushers', 'Skullcrusher (Barbell)'],
  ['leg press', 'Leg Press (Machine)'],
  ['leg extensions', 'Leg Extension (Machine)'],
  ['ohp', 'Overhead Press (Barbell)'],
  ['hip thrusts', 'Hip Thrust (Barbell)'],
  ['face pulls', 'Face Pull'],
  ['plank', 'Plank'],
];

for (const [q, want] of CASES) test(`match: ${q}`, () => assert.equal(best(q), want));

test('routine exercises win ties', () => {
  const pref = new Set([byTitle('Bicep Curl (Cable)').id]);
  assert.equal(best('bicep curl', pref), 'Bicep Curl (Cable)');
});

test('nonsense does not match confidently', () => {
  assert.equal(best('what is the weather'), null);
  assert.equal(best('banana'), null);
});

test('speech alternatives: the one that makes sense wins', async () => {
  const { chooseTranscript } = await import('../src/lib/interpret.js');
  const { newWorkout } = await import('../shared/workout.js');
  const { DEFAULT_SETTINGS } = await import('../shared/types.js');
  const w = newWorkout('x');
  const pick = (alts: string[]) => chooseTranscript(alts, w, DEFAULT_SETTINGS, TEMPLATES);
  assert.equal(pick(['bench press 60 kilos tender reps', 'bench press 60 kilos 10 reps']), 'bench press 60 kilos 10 reps');
  assert.equal(pick(['lap pull down 40 by 12', 'lab pull down 40 by 12']), 'lap pull down 40 by 12');
  assert.equal(pick(['done']), 'done');
  assert.equal(pick(['bandana 60 kilos 10 reps', 'bench 60 kilos 10 reps']), 'bench 60 kilos 10 reps');
});
