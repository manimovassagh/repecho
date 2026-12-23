// How different phones deliver one sentence. Real traces from the microphone report go here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assemble } from '../src/lib/speech.js';

const part = (isFinal: boolean, ...alts: string[]) => Object.assign(alts.map((transcript) => ({ transcript })), { isFinal });

test('iPhone: a confirmed start plus an unconfirmed rest is one sentence', () => {
  assert.equal(assemble([part(true, 'leg press'), part(false, ' 77 kilos'), part(false, ' 10 reps')])[0], 'leg press 77 kilos 10 reps');
});
test('Android: pieces that repeat everything so far are not doubled', () => {
  assert.equal(assemble([part(true, 'leg'), part(true, 'leg press'), part(true, 'Leg press 77 kilos'), part(true, 'leg press 77 kilos 10 reps')])[0], 'leg press 77 kilos 10 reps');
  assert.equal(assemble([part(true, 'done'), part(true, 'done')])[0], 'done');
});
test('separate pieces and empty ones', () => {
  assert.equal(assemble([part(true, 'bench press'), part(true, ''), part(true, ' 60 kilos 10 reps')])[0], 'bench press 60 kilos 10 reps');
  assert.deepEqual(assemble([part(false, '  ')]), []);
});
test('second guesses are kept for every piece', () => {
  assert.deepEqual(assemble([part(true, 'bandana', 'bench'), part(true, '60 kilos tender', '60 kilos 10')]), ['bandana 60 kilos tender', 'bandana 60 kilos 10', 'bench 60 kilos tender']);
});
