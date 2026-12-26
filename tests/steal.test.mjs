import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stolenAmount, STEAL_KINDS } from '../module/helpers/stealRules.mjs';

test('takes what is wanted, at most what is there', () => {
  assert.equal(stolenAmount(2, 14), 2);
  assert.equal(stolenAmount(2, 1), 1);
  assert.equal(stolenAmount(8, 5), 5);
});

test('never takes from nothing', () => {
  assert.equal(stolenAmount(2, 0), 0);
  assert.equal(stolenAmount(2, -3), 0);
  assert.equal(stolenAmount(2, undefined), 0);
});

test('the four things that can be stolen', () => {
  assert.deepEqual(STEAL_KINDS, ['attribute', 'skill', 'life', 'mana']);
});
