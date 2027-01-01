import test from 'node:test';
import assert from 'node:assert/strict';
import { attackCount, attackTargets, multiAttackSetting, shotsPossible, spreadEvenly } from '../module/helpers/multiAttackRules.mjs';

test('multiAttackSetting: the weapon overrides its model, "inherit" takes the model', () => {
  const model = { multiAttackMode: 'fixed', multiAttackCount: '3', multiAttackHitBonus: -2 };
  assert.deepEqual(multiAttackSetting({ mode: 'inherit', count: '5' }, model), { mode: 'fixed', formula: '3', hitBonus: -2, inherited: true });
  assert.deepEqual(multiAttackSetting({ mode: 'choice', count: '5', hitBonus: 1 }, model), { mode: 'choice', formula: '5', hitBonus: 1, inherited: false });
  assert.equal(multiAttackSetting({ mode: 'single' }, model).mode, 'single');
  assert.equal(multiAttackSetting({}, null).mode, 'single');
  assert.equal(multiAttackSetting(undefined, { multiAttackMode: 'nonsense' }).mode, 'single');
});

test('attackCount: by mode', () => {
  assert.equal(attackCount({ mode: 'single', max: 4 }), 1);
  assert.equal(attackCount({ mode: 'fixed', max: 4 }), 4);
  assert.equal(attackCount({ mode: 'fixed', max: 0 }), 1);
  assert.equal(attackCount({ mode: 'toggle', max: 3 }), 1);
  assert.equal(attackCount({ mode: 'toggle', max: 3, active: true }), 3);
  assert.equal(attackCount({ mode: 'choice', max: 3, chosen: 2 }), 2);
  assert.equal(attackCount({ mode: 'choice', max: 3, chosen: 9 }), 3);
  assert.equal(attackCount({ mode: 'choice', max: 3, chosen: null }), 1);
});

test('shotsPossible: magazine and stock limit the attacks', () => {
  assert.equal(shotsPossible(3), 3);
  assert.equal(shotsPossible(3, { magazine: 2, stock: 10 }), 2);
  assert.equal(shotsPossible(3, { magazine: 6, stock: 1 }), 1);
  assert.equal(shotsPossible(3, { stock: 0 }), 0);
});

test('spreadEvenly and attackTargets', () => {
  assert.deepEqual(spreadEvenly(5, 2), [3, 2]);
  assert.deepEqual(spreadEvenly(2, 3), [1, 1, 0]);
  assert.deepEqual(spreadEvenly(2, 0), []);
  assert.deepEqual(attackTargets([2, 0, 1]), [0, 0, 2]);
  assert.deepEqual(attackTargets([3, 3], 4), [0, 0, 0, 1]);
});
