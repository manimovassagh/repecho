import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLocal } from '../shared/localParser.js';
import { buildGrammar, judge, numberWords, spokenNames } from '../shared/voiceGrammar.js';

const words = (s: string, conf = 1) => s.split(' ').map((word) => ({ word, conf }));

test('numbers as spoken are read back as the same numbers', () => {
  assert.equal(numberWords(125), 'one hundred twenty five');
  for (let n = 1; n <= 300; n++) {
    const a = parseLocal(`bench press ${numberWords(n)} kilos ten reps`, { unit: 'kg', last: null }).actions[0];
    assert.deepEqual([a.weight, a.reps], [n, 10], numberWords(n));
  }
});

test('Hevy titles as people say them', () => {
  assert.deepEqual(spokenNames('Bench Press (Dumbbell)'), ['bench press', 'dumbbell bench press']);
  assert.deepEqual(spokenNames('Lat Pulldown (Cable)'), ['lat pull down', 'cable lat pull down']);
  assert.ok(spokenNames('Hammer Curl (Dumbbell)').includes('hammer curls'));
});

test('everything the engine may hear from the plan is understood by the parser', () => {
  const odd = buildGrammar(['Leg Press (Machine)', 'Bicep Curl (Dumbbell)', 'Deadlift (Barbell)'], []).filter((p) => {
    if (p === '[unk]' || /^(kilos|pounds|for|hundred|reps)|for$/.test(p)) return false; // connecting pieces
    return parseLocal(p, { unit: 'kg', last: { weight_kg: 60, reps: 10 } }).actions[0]?.kind === 'unknown';
  });
  assert.deepEqual(odd, []);
});

test('only clear sentences are acted on', () => {
  assert.equal(judge(words('leg press seventy seven kilos ten reps')).clear, true);
  assert.equal(judge(words('done')).clear, true);
  assert.equal(judge(words('done r p e eight')).clear, true);
  assert.equal(judge(words('done [unk]')).clear, false, 'something else was said too');
  assert.equal(judge(words('done', 0.4)).clear, false, 'the engine is not sure');
  assert.equal(judge(words('eight')).clear, false, 'a number alone');
  assert.equal(judge(words('nine r eight')).clear, false, 'stray letters');
  assert.equal(judge([]).clear, false);
});
