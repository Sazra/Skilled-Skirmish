import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  decayHeat, combineTemperature, cauterizationValue, woundConversion, heatedWoundDamage, harvestPlan, cruelHandTier,
  vapourSteps, burnShrinkCost, fireShieldFormula,
} from '../module/helpers/fireRules.mjs';

test('a change of temperature wears off towards zero', () => {
  assert.equal(decayHeat(12, 1), 7);
  assert.equal(decayHeat(-12, 2), -2);
  assert.equal(decayHeat(5, 1), 0);
  assert.equal(decayHeat(-3, 4), 0);
  assert.equal(decayHeat(8, 0), 8);
});

test('zones add up, "at least" zones raise the result', () => {
  assert.equal(combineTemperature(17, []), 17);
  assert.equal(combineTemperature(17, [{ value: 5 }, { value: -10 }]), 12);
  assert.equal(combineTemperature(17, [{ value: 250, mode: 'atLeast' }, { value: 5 }]), 250);
  assert.equal(combineTemperature(300, [{ value: 250, mode: 'atLeast' }]), 300);
});

test('a cauterized Wound takes half the fire damage', () => {
  assert.equal(cauterizationValue(11), 5);
  assert.equal(cauterizationValue(1), 1);
  assert.equal(cauterizationValue(0), 0);
  assert.equal(cauterizationValue(20, 3), 30);
});

test('Kauterisiere Wunden', () => {
  assert.deepEqual(woundConversion(10), { value: 4, mana: 2 });
  assert.deepEqual(woundConversion(0), { value: 0, mana: 0 });
  assert.equal(heatedWoundDamage(4, 21), 12);
  assert.equal(heatedWoundDamage(-1, 21), 0);
});

test('Energie gewinnen', () => {
  assert.equal(harvestPlan({ temperature: 17, fireLevel: 4 }).possible, false);
  const plain = harvestPlan({ temperature: 45, fireLevel: 4 });
  assert.deepEqual(plain, { possible: true, max: 20, reduction: 20, mana: 20, dice: 2, dc: 12 });
  const twice = harvestPlan({ temperature: 45, fireLevel: 4, overcharge: 2, wanted: 12 });
  assert.equal(twice.reduction, 12);
  assert.equal(twice.mana, 12 * 64);
  assert.equal(twice.dice, 76);
  assert.equal(harvestPlan({ temperature: 45, fireLevel: 4, wanted: 3 }).reduction, 10);
  assert.equal(harvestPlan({ temperature: 25, fireLevel: 9 }).reduction, 15);
});

test('Grausame Hand tiers', () => {
  assert.equal(cruelHandTier(15, 15), 0);
  assert.equal(cruelHandTier(15, 14), 1);
  assert.equal(cruelHandTier(15, 12), 1);
  assert.equal(cruelHandTier(15, 11), 2);
  assert.equal(cruelHandTier(15, 8), 2);
  assert.equal(cruelHandTier(15, 7), 3);
});

test('Vaporisieren and Zauberkontrolle on a burning area', () => {
  assert.equal(vapourSteps(39), 0);
  assert.equal(vapourSteps(63), 2);
  assert.equal(burnShrinkCost(6, 6), 0);
  assert.equal(burnShrinkCost(6, 0), Math.ceil(Math.PI * 36) * 5);
  assert.equal(burnShrinkCost(6, 4), Math.ceil(Math.PI * 20) * 5);
});

test('the melee damage of the Feuerschild', () => {
  assert.equal(fireShieldFormula({}), '2d8');
  assert.equal(fireShieldFormula({ level: 2, overcharge: 1 }), '4d8 + 3');
  assert.equal(fireShieldFormula({ level: 1, hot: true, doubled: true }), '6d10');
});
