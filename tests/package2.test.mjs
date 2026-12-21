import test from 'node:test';
import assert from 'node:assert/strict';
import { weaponSwapStep } from '../module/helpers/weaponSwapRules.mjs';
import { lifeSaveDc, wouldReachZeroLife, lifeAfterDamage } from '../module/helpers/lifeSaveRules.mjs';
import { resistedDamageEntries } from '../module/helpers/resistedDamage.mjs';

test('weapon swap: every step costs 1, Inventarmeister pays nothing', () => {
  const base = { free: false, pairs: false, direction: 'equip', pending: null, round: 1, turn: 0 };
  assert.equal(weaponSwapStep(base).cost, 1);
  assert.equal(weaponSwapStep({ ...base, free: true }).cost, 0);
});

test('weapon swap: Zweiwaffenkämpfer draws the second weapon of the same direction in the same turn for free', () => {
  const base = { free: false, pairs: true, direction: 'equip', pending: null, round: 2, turn: 1 };
  const first = weaponSwapStep(base);
  assert.equal(first.cost, 1);
  const second = weaponSwapStep({ ...base, pending: first.pending });
  assert.equal(second.cost, 0);
  assert.equal(second.pending.used, true);
  // a third weapon, the other direction or another turn pays again
  assert.equal(weaponSwapStep({ ...base, pending: second.pending }).cost, 1);
  assert.equal(weaponSwapStep({ ...base, direction: 'unequip', pending: first.pending }).cost, 1);
  assert.equal(weaponSwapStep({ ...base, turn: 2, pending: first.pending }).cost, 1);
});

test('life save: DC rises with every use, reaching 0 Life is detected', () => {
  assert.equal(lifeSaveDc(5, 3, 0), 5);
  assert.equal(lifeSaveDc(5, 3, 2), 11);
  assert.equal(wouldReachZeroLife(10, -10), true);
  assert.equal(wouldReachZeroLife(10, -9), false);
  assert.equal(wouldReachZeroLife(0, -5), false);
  assert.equal(wouldReachZeroLife(10, 5), false);
});

test('life floor: damage stops at the floor, a creature below it is not protected', () => {
  assert.equal(lifeAfterDamage(10, -50, 1), 1);
  assert.equal(lifeAfterDamage(10, -5, 1), 5);
  assert.equal(lifeAfterDamage(10, -50, 0), -40);
  assert.equal(lifeAfterDamage(0, -5, 1), -5);
});

test('Reflektieren: the half of a failed spell that is resisted, all of it with improved resistance', () => {
  const entries = [{ damageType: 'fire', amount: 21 }, { damageType: 'barrier', amount: 5 }, { damageType: 'cold', amount: 1 }];
  assert.deepEqual(resistedDamageEntries(entries, false), [{ damageType: 'fire', amount: 10 }]);
  assert.deepEqual(resistedDamageEntries(entries, true), [{ damageType: 'fire', amount: 21 }, { damageType: 'cold', amount: 1 }]);
});
