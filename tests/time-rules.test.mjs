import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveTimeEffect, apAfterLoss, speedWithBonus, movementDamage, restAgeing, newFullDays, frozenTurns, shieldShape,
} from '../module/helpers/timeRules.mjs';

const haste1 = { id: 'haste1', cancels: 'slow1', immune: 'haste2,haste3,haste4,slow2' };
const haste2 = { id: 'haste2', cancels: 'haste1,slow1,slow2', immune: 'haste3,haste4' };

test('a speed effect ends the ones it cancels and refreshes itself', () => {
  const running = [{ id: 'slow1' }, { id: 'haste1' }];
  assert.deepEqual(resolveTimeEffect(running, haste1), { blocked: null, remove: running });
  assert.deepEqual(resolveTimeEffect([{ id: 'slow2' }], haste2).remove, [{ id: 'slow2' }]);
});

test('a stronger one keeps it out', () => {
  assert.deepEqual(resolveTimeEffect([{ id: 'slow2' }], haste1), { blocked: { id: 'slow2' }, remove: [] });
  assert.equal(resolveTimeEffect([{ id: 'haste3' }], haste2).blocked.id, 'haste3');
});

test('a slow takes Action Points down to its floor, never up', () => {
  assert.equal(apAfterLoss(6, 2, 2), 4);
  assert.equal(apAfterLoss(3, 2, 2), 2);
  assert.equal(apAfterLoss(4, 4, 1), 1);
  assert.equal(apAfterLoss(1, 2, 2), 1);
  assert.equal(apAfterLoss(5, 0, 0), 5);
});

test('speed changes count only for the ways of movement a creature has', () => {
  assert.equal(speedWithBonus(0, 6), 0);
  assert.equal(speedWithBonus(10, 6), 16);
  assert.equal(speedWithBonus(10, -6), 4);
  assert.equal(speedWithBonus(10, -12), 2);
  assert.equal(speedWithBonus(1, -6), 1);
});

test('movement damage, resting and the frozen turns', () => {
  assert.equal(movementDamage(0), 0);
  assert.equal(movementDamage(2), 1);
  assert.equal(movementDamage(17), 4);
  assert.deepEqual([restAgeing(0), restAgeing(1), restAgeing(2)], [1, 2, 4]);
  assert.equal(newFullDays(20, 28), 1);
  assert.equal(newFullDays(24, 30), 0);
  assert.equal(newFullDays(0, 64), 2);
  assert.equal(frozenTurns(3, 7), 6);
  assert.equal(frozenTurns(1, 5, 2), 7);
});

test('the Zeitschild lies across the view, its centre so far in front', () => {
  const east = shieldShape({ x: 0, y: 0 }, { x: 50, y: 0 }, { distance: 2, width: 3, depth: 1 }, 100);
  assert.deepEqual([east.x, east.y, east.width, east.height, east.rotation], [200, 0, 100, 300, 0]);
  const south = shieldShape({ x: 0, y: 0 }, { x: 0, y: 9 }, { distance: 2, width: 3, depth: 1 }, 100);
  assert.equal(Math.round(south.y), 200);
  assert.equal(south.rotation, 90);
});
