import test from 'node:test';
import assert from 'node:assert/strict';
import {
  corruptionStage, corruptionPoints, targetTier, durationDc, tierHolds, noteUse, extraTurnCost, darkvisionMetres, parseDelays,
} from '../module/helpers/demonRules.mjs';

test('the corruption stages follow the thresholds of a 5-level skill', () => {
  const thresholds = [400, 1200, 2800, 6000, 12400];
  assert.equal(corruptionStage(0, thresholds), 0);
  assert.equal(corruptionStage(399, thresholds), 0);
  assert.equal(corruptionStage(400, thresholds), 1);
  assert.equal(corruptionStage(20000, thresholds), 5);
  assert.equal(corruptionPoints(64), 7);
  assert.equal(corruptionPoints(0), 0);
});

test('the price of a soul grows with the tier of the target', () => {
  const text = 'aur:1:10,10:20,20:40,30:80';
  const factor = aura => targetTier(text, () => aura).factor;
  assert.equal(factor(0), 0);
  assert.equal(factor(1), 10);
  assert.equal(factor(10), 20);
  assert.equal(factor(29), 40);
  assert.equal(factor(35), 80);
  assert.equal(targetTier('', () => 1), null);
});

test('the save after an effect follows its length', () => {
  const text = '1:10,60:12,360:15,720:19,1440:23,4320:28,*:30';
  assert.equal(durationDc(text, 30), 10);
  assert.equal(durationDc(text, 61), 12);
  assert.equal(durationDc(text, 3600), 12);
  assert.equal(durationDc(text, 86400), 23);
  assert.equal(durationDc(text, 400000), 30);
});

test('effect tiers hold between their bounds', () => {
  assert.equal(tierHolds({ from: 90, to: 119 }, 90), true);
  assert.equal(tierHolds({ from: 90, to: 119 }, 120), false);
  assert.equal(tierHolds({ from: 180 }, 300), true);
  assert.equal(tierHolds(undefined, 300), false);
});

test('uses count only within their window', () => {
  const rule = { count: 3, days: 14 };
  const day = 86400;
  const first = noteUse([], 0, rule);
  const second = noteUse(first.uses, day, rule);
  assert.equal(second.reached, false);
  assert.equal(noteUse(second.uses, 2 * day, rule).reached, true);
  assert.equal(noteUse(second.uses, 30 * day, rule).reached, false);
});

test('an extra turn costs Adrenalin points, Mana and Life', () => {
  assert.deepEqual(extraTurnCost(4, 10, 5), { points: 4, mana: 20, life: 8, short: false });
  assert.deepEqual(extraTurnCost(6, 2, 5), { points: 2, mana: 10, life: 4, short: true });
});

test('darkvision and delays', () => {
  assert.equal(darkvisionMetres(3, 2), 40);
  assert.equal(darkvisionMetres(-2, 1), 0);
  assert.deepEqual(parseDelays('Segnung:4, Unterstützung:2'), [{ label: 'Segnung', days: 4 }, { label: 'Unterstützung', days: 2 }]);
});
