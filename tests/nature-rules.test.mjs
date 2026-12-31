import test from 'node:test';
import assert from 'node:assert/strict';
import {
  poisonUpgrade, isBreathless, doubleDice, summonPlan, dazedStacks, hasMaterial, lastPointOutside,
} from '../module/helpers/natureRules.mjs';

test('a new poison moves the strongest weaker one a step up', () => {
  const stacks = { poisonMild: 2, poisonMedium: 1 };
  const of = id => stacks[id] ?? 0;
  assert.deepEqual(poisonUpgrade('poisonSevere', of), { from: 'poisonMedium', to: 'poisonSevere' });
  assert.deepEqual(poisonUpgrade('poisonMedium', of), { from: 'poisonMild', to: 'poisonMedium' });
  assert.equal(poisonUpgrade('poisonMild', of), null);
  assert.equal(poisonUpgrade('poisonDeadly', () => 0), null);
});

test('undead, constructs and who does not breathe are not poisoned by a cloud', () => {
  assert.equal(isBreathless(new Set(['undead'])), true);
  assert.equal(isBreathless(new Set(['construct'])), true);
  assert.equal(isBreathless(new Set(['humanoid']), true), true);
  assert.equal(isBreathless(new Set(['humanoid']), false), false);
});

test('Natürlicher Strom: twice the dice, one more per Überladung', () => {
  assert.equal(doubleDice('3d4 + 5'), '6d4 + 5');
  assert.equal(doubleDice('3d4 + 1d6', 2), '8d4 + 2d6');
  assert.equal(doubleDice('(@skills.nature)d4'), '(2 * (@skills.nature))d4');
  assert.equal(doubleDice('(@skills.nature)d4', 1), '(2 * (@skills.nature) + 1)d4');
  assert.equal(doubleDice('7'), '7');
});

test('Zweigling: count and size by Überladung', () => {
  const steps = '1,1+,2,2+,3,3+';
  assert.deepEqual(summonPlan(steps, 0, 'small'), { count: 1, size: 'small' });
  assert.deepEqual(summonPlan(steps, 1, 'small'), { count: 1, size: 'medium' });
  assert.deepEqual(summonPlan(steps, 4, 'large'), { count: 3, size: 'large' });
  assert.deepEqual(summonPlan(steps, 9, 'huge'), { count: 3, size: 'huge' });
});

test('Gift der Lähmung leaves 2 AP', () => {
  assert.equal(dazedStacks(6), 4);
  assert.equal(dazedStacks(2), 0);
  assert.equal(dazedStacks(undefined), 0);
});

test('natural materials are matched by a part of their name', () => {
  const list = 'holz, hölz, knochen, leder, lebendmaterial';
  assert.equal(hasMaterial('Harthölzer', list), true);
  assert.equal(hasMaterial('Lebendmaterial', list), true);
  assert.equal(hasMaterial('Stahl', list), false);
  assert.equal(hasMaterial('', list), null);
});

test('a movement stops at the last point before the shape', () => {
  const inside = point => point.x >= 50;
  assert.deepEqual(lastPointOutside({ x: 0, y: 0 }, { x: 100, y: 0 }, inside), { x: 49, y: 0 });
  assert.equal(lastPointOutside({ x: 0, y: 0 }, { x: 40, y: 0 }, inside), null);
});
