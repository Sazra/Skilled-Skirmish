import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseSpec, teleportCost, messageMana, sizeMana, pointAway, pointToward, firstPointInside, reflects,
} from '../module/helpers/spaceRules.mjs';

test('spec: numbers and words', () => {
  assert.deepEqual(parseSpec('mana:9, apPer:10, move:1'), { mana: 9, apPer: 10, move: 1 });
  assert.deepEqual(parseSpec(''), {});
});

test('short range teleport: cheaper above level 5, at least 25 Mana, AP per started 10 m', () => {
  const spec = parseSpec('mana:9, discountAbove:5, minMana:25, apPer:10, apStep:2, minAp:2');
  assert.deepEqual(teleportCost(spec, 20, 5), { mana: 180, ap: 4 });
  assert.deepEqual(teleportCost(spec, 20, 8), { mana: 120, ap: 4 });
  assert.deepEqual(teleportCost(spec, 2, 1), { mana: 25, ap: 2 });
  assert.deepEqual(teleportCost(spec, 41, 1), { mana: 369, ap: 10 });
});

test('teleport: capped Mana, one AP per started 10 Mana', () => {
  const spec = parseSpec('mana:3, maxMana:3000, apPerMana:10, minAp:2');
  assert.deepEqual(teleportCost(spec, 1000), { mana: 3000, ap: 300 });
  assert.deepEqual(teleportCost(spec, 4), { mana: 12, ap: 2 });
  assert.deepEqual(teleportCost(spec, 41), { mana: 123, ap: 13 });
});

test('portal: temporary and permanent', () => {
  const spec = parseSpec('mana:1, manaPermanent:3, apPerMetre:0.5, apPerMetrePermanent:1');
  assert.deepEqual(teleportCost(spec, 101, 1, false), { mana: 101, ap: 51 });
  assert.deepEqual(teleportCost(spec, 101, 1, true), { mana: 303, ap: 101 });
});

test('a fixed teleport keeps the cost of the spell', () => {
  assert.deepEqual(teleportCost(parseSpec('move:1'), 8), { mana: null, ap: null });
});

test('messages and sizes', () => {
  const rune = parseSpec('letter:1, minLetter:5, duration:20, minDuration:10');
  assert.equal(messageMana(rune, 2, 0.5), 15);
  assert.equal(messageMana(rune, 30, 3), 90);
  const far = parseSpec('base:250, letter:1, minLetter:5, duration:200, minDuration:100');
  assert.equal(messageMana(far, 10, 0.5), 360);
  assert.equal(sizeMana('tiny:20, medium:80', 'medium'), 80);
  assert.equal(sizeMana('tiny:20', 'huge'), 0);
});

test('points: away, toward, first inside', () => {
  assert.deepEqual(pointAway({ x: 10, y: 0 }, { x: 0, y: 0 }, 5), { x: 15, y: 0 });
  assert.deepEqual(pointAway({ x: 0, y: 0 }, { x: 0, y: 0 }, 5), { x: 5, y: 0 });
  assert.deepEqual(pointToward({ x: 0, y: 0 }, { x: 10, y: 0 }, 25, 4), { x: 6, y: 0 });
  assert.deepEqual(firstPointInside({ x: 0, y: 0 }, { x: 10, y: 0 }, point => point.x >= 4, 1), { x: 4, y: 0 });
  assert.equal(firstPointInside({ x: 0, y: 0 }, { x: 10, y: 0 }, () => false, 1), null);
});

test('reflecting needs twice the distance as range', () => {
  assert.equal(reflects(20, 10), true);
  assert.equal(reflects(19, 10), false);
});
