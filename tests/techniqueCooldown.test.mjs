import test from 'node:test';
import assert from 'node:assert/strict';
import { effectiveCooldownRounds } from '../module/helpers/techniqueCooldown.mjs';

const item = (rounds, factor) => ({ system: { cooldownRounds: rounds }, actor: factor === undefined ? null : { system: { techniqueCooldownFactor: factor } } });

test('technique cooldown without a factor stays', () => {
  assert.equal(effectiveCooldownRounds(item(3)), 3);
  assert.equal(effectiveCooldownRounds(item(3, 1)), 3);
});

test('technique cooldown halved is rounded up and never below 1', () => {
  assert.equal(effectiveCooldownRounds(item(3, 0.5)), 2);
  assert.equal(effectiveCooldownRounds(item(4, 0.5)), 2);
  assert.equal(effectiveCooldownRounds(item(1, 0.5)), 1);
  assert.equal(effectiveCooldownRounds(item(0, 0.5)), 0);
});
