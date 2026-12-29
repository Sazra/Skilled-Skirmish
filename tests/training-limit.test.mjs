import test from 'node:test';
import assert from 'node:assert/strict';
import { computeTrainingLimit, RESISTANCE_TRAINING_STEPS as steps } from '../module/helpers/trainingRules.mjs';

test('a Resistance can be trained 3 levels above its permanent level', () => {
  assert.equal(computeTrainingLimit({ maxLevel: 10, permanent: 0, steps }), 3);
  assert.equal(computeTrainingLimit({ maxLevel: 10, permanent: 5, steps }), 8);
  assert.equal(computeTrainingLimit({ maxLevel: 10, permanent: 9, steps }), 10);
  assert.equal(computeTrainingLimit({ maxLevel: 10, permanent: -2, steps }), 3);
  assert.equal(computeTrainingLimit({ maxLevel: 10, permanent: 14, steps }), 10);
});

test('other skills have no limit, an own limit replaces the rule', () => {
  assert.equal(computeTrainingLimit({ maxLevel: 10, permanent: 2 }), 10);
  // Raised, removed and bought beyond the limit.
  assert.equal(computeTrainingLimit({ maxLevel: 10, permanent: 2, steps, raise: 2 }), 7);
  assert.equal(computeTrainingLimit({ maxLevel: 10, permanent: 2, ownLimit: 4, steps, raise: 3 }), 7);
  assert.equal(computeTrainingLimit({ maxLevel: 10, permanent: 8, steps, raise: 5 }), 10);
  assert.equal(computeTrainingLimit({ maxLevel: 10, permanent: 2, steps, raise: -9 }), 2);
  assert.equal(computeTrainingLimit({ maxLevel: 10, permanent: 0, steps, unlimited: true }), 10);
  assert.equal(computeTrainingLimit({ maxLevel: 10, permanent: 0, steps, reached: 6 }), 6);
  assert.equal(computeTrainingLimit({ maxLevel: 10, permanent: 5, steps, reached: 6 }), 8);
  assert.equal(computeTrainingLimit({ maxLevel: 10, permanent: 2, ownLimit: 7, steps }), 7);
  assert.equal(computeTrainingLimit({ maxLevel: 10, permanent: 2, ownLimit: 4, steps }), 4);
  assert.equal(computeTrainingLimit({ maxLevel: 10, permanent: 6, ownLimit: 4, steps }), 6);
  assert.equal(computeTrainingLimit({ maxLevel: 5, permanent: 1, ownLimit: 8 }), 5);
});
