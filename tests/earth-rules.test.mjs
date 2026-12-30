import test from 'node:test';
import assert from 'node:assert/strict';

import {
  resonanceBonus, energyCount, assignHeld, trapAffects, pathPoints, hexagon, buildCost, tallySave, parseOverchargeChanges, scaleChanges,
  parseRangeGrowth,
} from '../module/helpers/earthRules.mjs';

test('the pulse column adds one per destroyed construct, columns stay', () => {
  const constructs = [{ kind: 'spear' }, { kind: 'trap' }, { kind: 'energy' }, { kind: 'pulse' }];
  assert.equal(resonanceBonus(constructs), 2);
  assert.equal(resonanceBonus([{ kind: 'spear' }]), 0);
});

test('an energy column counts the constructs around it but not itself', () => {
  const column = { id: 'a', x: 0, y: 0 };
  const others = [column, { id: 'b', x: 5, y: 0 }, { id: 'c', x: 11, y: 0 }];
  assert.equal(energyCount(column, others, 10), 1);
});

test('a held creature belongs to the nearest construct of its spell', () => {
  const held = [{ actorUuid: 'x', itemUuid: 's', x: 9, y: 0 }, { actorUuid: 'y', itemUuid: 'other', x: 0, y: 0 }];
  const constructs = [{ id: '1', itemUuid: 's', x: 0, y: 0 }, { id: '2', itemUuid: 's', x: 10, y: 0 }];
  assert.deepEqual([...assignHeld(held, constructs)], [['2', ['x']]]);
});

test('traps go off by their filter', () => {
  assert.equal(trapAffects('enemies', 1, -1), true);
  assert.equal(trapAffects('enemies', 1, 0), false);
  assert.equal(trapAffects('enemies', 1, 1), false);
  assert.equal(trapAffects('notAllies', 1, 0), true);
  assert.equal(trapAffects('notAllies', 1, 1), false);
  assert.equal(trapAffects('all', 1, 1), true);
});

test('a path is sampled up to its end without gaps larger than the step', () => {
  const points = pathPoints({ x: 0, y: 0 }, { x: 100, y: 0 }, 30);
  assert.equal(points.length, 4);
  assert.deepEqual(points.at(-1), { x: 100, y: 0 });
});

test('the seal has six columns and six walls that close', () => {
  const { points, walls } = hexagon({ x: 0, y: 0 }, 100);
  assert.equal(points.length, 6);
  assert.deepEqual(walls[5].slice(2), [points[0].x, points[0].y]);
});

test('Erbauen: forming and the ritual', () => {
  assert.deepEqual(buildCost(3, 'stone', false), { volume: 3, mana: 90, ap: 18, minutes: 0 });
  assert.deepEqual(buildCost(3, 'earth', true), { volume: 10, mana: 250, ap: 0, minutes: 10 });
});

test('three passed or three failed saves end a tally', () => {
  assert.equal(tallySave({ need: 3, passed: 2, failed: 2 }, true).result, 'freed');
  assert.equal(tallySave({ need: 3, passed: 2, failed: 2 }, false).result, 'lost');
  assert.equal(tallySave({ need: 3 }, false).result, 'open');
});

test('Felsschild: Überladungen add, without armour the protection doubles but not the speed', () => {
  const changes = [
    { key: 'system.customArmorClassBonus', type: 'add', value: '4' },
    { key: 'system.customMagicResistanceBonus', type: 'add', value: '2' },
    { key: 'system.movementFactor', type: 'multiply', value: '0.5' },
  ];
  const perOvercharge = parseOverchargeChanges('system.customArmorClassBonus:2, system.customMagicResistanceBonus:1');
  assert.deepEqual(scaleChanges(changes, { overcharge: 2, perOvercharge, double: true }).map(change => change.value), ['16', '8', '0.5']);
});

test('each range may grow by its own metres per Überladung', () => {
  assert.deepEqual(parseRangeGrowth('8, 4'), [8, 4]);
  assert.deepEqual(parseRangeGrowth(', 6'), [undefined, 6]);
  assert.equal(parseRangeGrowth(''), null);
});
