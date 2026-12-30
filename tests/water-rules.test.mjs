import test from 'node:test';
import assert from 'node:assert/strict';
import { lineCrosses, pullOffset, parseHelperLevels, circleCastRounds, addEffectChanges } from '../module/helpers/waterRules.mjs';

const wall = ({ x }) => x >= 40 && x <= 60;

test('a line through a wall crosses it, one beside it does not', () => {
  assert.equal(lineCrosses(wall, { x: 0, y: 0 }, { x: 100, y: 0 }, 10), true);
  assert.equal(lineCrosses(wall, { x: 0, y: 0 }, { x: 30, y: 0 }, 10), false);
  assert.equal(lineCrosses(wall, { x: 70, y: 0 }, { x: 100, y: 50 }, 10), false);
});

test('a pull never goes past the centre', () => {
  assert.deepEqual(pullOffset({ x: 100, y: 0 }, { x: 0, y: 0 }, 40), { dx: -40, dy: 0 });
  assert.deepEqual(pullOffset({ x: 30, y: 0 }, { x: 0, y: 0 }, 400), { dx: -30, dy: 0 });
  assert.deepEqual(pullOffset({ x: 0, y: 0 }, { x: 0, y: 0 }, 40), { dx: 0, dy: 0 });
});

test('helper levels are read from a list', () => {
  assert.deepEqual(parseHelperLevels('10, 8;5'), [10, 8, 5]);
  assert.deepEqual(parseHelperLevels(''), []);
  assert.deepEqual(parseHelperLevels('x, 0, -2, 3'), [3]);
});

test('a circle shortens the casting by twice each level in rounds', () => {
  assert.deepEqual(circleCastRounds(30, [10]), { rounds: 280, saved: 20 });
  assert.deepEqual(circleCastRounds(30, [10, 10]), { rounds: 260, saved: 40 });
  assert.deepEqual(circleCastRounds(1, [10]), { rounds: 10, saved: 0 });
});

test('further values join the change with the same key', () => {
  const changes = [{ key: 'system.customArmorClassBonus', type: 'add', value: 2 }];
  assert.equal(addEffectChanges(changes, [{ key: 'system.customArmorClassBonus', value: 1 }])[0].value, '3');
  const added = addEffectChanges([], [{ key: 'system.skillLevelBonus.waterResistance', value: 5 }]);
  assert.equal(added[0].value, '5');
  assert.equal(changes[0].value, 2);
});
