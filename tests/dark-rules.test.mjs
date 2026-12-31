import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSizeFactors, failedBy, bondShares, armorWardChanges, repeatCostAfterPause } from '../module/helpers/darkRules.mjs';
import { tierFormula } from '../module/helpers/spellRules.mjs';
import { entriesForCreature } from '../module/helpers/deathRules.mjs';

test('size factors are read from text', () => {
  assert.deepEqual(parseSizeFactors('large:1.5; huge:2; gigantic:3'), { large: 1.5, huge: 2, gigantic: 3 });
  assert.deepEqual(parseSizeFactors(''), {});
});

test('Dunkelspeerregen: the margin picks the dice', () => {
  const steps = '4: 4d10; 9: 8d10; 14: 12d10; 19: 16d10; : 24d10';
  const dice = (dc, total) => tierFormula(steps, failedBy(dc, total));
  assert.equal(dice(20, 19), '4d10');
  assert.equal(dice(20, 15), '8d10');
  assert.equal(dice(20, 10), '12d10');
  assert.equal(dice(25, 6), '16d10');
  assert.equal(dice(30, 5), '24d10');
});

test('Tötungsfluch: dice and reach by the level of Massaker', () => {
  const dice = '0: 1d6; 1: 2d8; 2: 3d8; 3: 4d10; 4: 5d10; : 6d12';
  assert.deepEqual([0, 1, 3, 5].map(level => tierFormula(dice, level)), ['1d6', '2d8', '4d10', '6d12']);
  const reach = '0: 0; 2: 10; 4: 20; : 50';
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(level => Number(tierFormula(reach, level))), [0, 10, 10, 20, 20, 50]);
});

test('Tötungsfluch passes over creatures of other categories', () => {
  const entries = [{ damageType: 'dark', amount: 5, onlyCategories: ['humanoid', 'undead'] }];
  const creature = categories => ({ categories: new Set(categories), painImmune: false, waterBeing: false });
  assert.equal(entriesForCreature(entries, creature(['construct'])).entries.length, 0);
  assert.equal(entriesForCreature(entries, creature(['humanoid'])).entries.length, 1);
  assert.equal(entriesForCreature(entries, creature([])).entries.length, 1);
});

test('a bond passes on lost Life and healing', () => {
  assert.deepEqual(bondShares({ lifeDelta: -7, negativeLifeDelta: 3 }), { lost: 10, healed: 0 });
  assert.deepEqual(bondShares({ lifeDelta: 4, negativeLifeDelta: -2 }), { lost: 0, healed: 6 });
  assert.deepEqual(bondShares(), { lost: 0, healed: 0 });
});

test('Unheilige Rüstung by the armor of the creature', () => {
  const values = options => Object.fromEntries(armorWardChanges(options).map(change => [change.key.split('.').pop(), change.value]));
  assert.deepEqual(values({ skillLevel: 7 }), { armorSkillDouble: 1, darkResistance: 5, lightResistance: 5 });
  assert.deepEqual(values({ skillLevel: 2 }), { armorSkillDouble: 1, darkResistance: 2, lightResistance: 2 });
  assert.deepEqual(values({ skillLevel: 0 }), { customArmorClassBonus: 3, darkResistance: 1, lightResistance: 1 });
  assert.deepEqual(values({ skillLevel: 4, naturalArmor: true }), { customArmorClassBonus: 3, darkResistance: 1, lightResistance: 1 });
});

test('Abschaum: a Pause takes the surcharge back', () => {
  assert.equal(repeatCostAfterPause(30, { longRest: true }), 0);
  assert.equal(repeatCostAfterPause(30, { hours: 2.5 }), 24);
  assert.equal(repeatCostAfterPause(5, { hours: 4 }), 0);
});
