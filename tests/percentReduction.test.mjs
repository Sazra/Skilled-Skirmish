import test from 'node:test';
import assert from 'node:assert/strict';
import { percentReductionFactor } from '../module/helpers/percentReduction.mjs';

test('no reduction gives 1, aether is never reduced', () => {
  assert.equal(percentReductionFactor({}, 'fire'), 1);
  assert.equal(percentReductionFactor(null, 'fire'), 1);
  assert.equal(percentReductionFactor({ damageReductionPercentMagical: 50, damageReductionPercent: { aether: 50 } }, 'aether'), 1);
});

test('group and single type multiply with each other', () => {
  const system = { damageReductionPercentPhysical: 20, damageReductionPercentMagical: 10, damageReductionPercent: { fire: 50, blunt: 50 } };
  assert.ok(Math.abs(percentReductionFactor(system, 'fire') - 0.45) < 1e-9); // 0.9 * 0.5
  assert.ok(Math.abs(percentReductionFactor(system, 'blunt') - 0.4) < 1e-9); // 0.8 * 0.5
  assert.ok(Math.abs(percentReductionFactor(system, 'water') - 0.9) < 1e-9);
  assert.ok(Math.abs(percentReductionFactor(system, 'sharp') - 0.8) < 1e-9);
});

test('100% or more removes the damage, negative values raise it', () => {
  assert.equal(percentReductionFactor({ damageReductionPercent: { fire: 150 } }, 'fire'), 0);
  assert.ok(Math.abs(percentReductionFactor({ damageReductionPercentMagical: -20 }, 'water') - 1.2) < 1e-9);
});

test('size reduction: per size category larger than the attacker, physical only', async () => {
  const { sizeReductionFactor } = await import('../module/helpers/percentReduction.mjs');
  assert.equal(sizeReductionFactor(25, 4, 2, 'blunt'), 0.75 * 0.75);
  assert.equal(sizeReductionFactor(25, 2, 4, 'blunt'), 1);
  assert.equal(sizeReductionFactor(25, 4, 2, 'fire'), 1);
  assert.equal(sizeReductionFactor(0, 4, 2, 'blunt'), 1);
});
