import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bestDualPair, ELEMENT_SCHOOLS, CHAOS_ELEMENTS, tableOrder, parseCastTiers, reachedTiers, rayFormula, stormDrift, waveBand,
  inBand, cageDuration, cageSeconds, summonCastTime, summonMana, parseSummonChoices,
} from '../module/helpers/chaosRules.mjs';

const levels = map => skill => map[skill] ?? 0;

test('dual schools: the weaker of a pair counts, the best pair wins', () => {
  assert.equal(bestDualPair(levels({ fire: 8, water: 2 })).level, 2);
  assert.deepEqual(bestDualPair(levels({ fire: 8, water: 2, light: 5, dark: 4 })), { level: 4, pair: ['light', 'dark'] });
  assert.equal(bestDualPair(levels({ fire: 8, earth: 8 })).level, 0);
});

test('element schools and the order of the D20 table', () => {
  assert.equal(ELEMENT_SCHOOLS.electricity, 'air');
  assert.equal(ELEMENT_SCHOOLS.aether, undefined);
  assert.equal(CHAOS_ELEMENTS.length, 20);
  assert.deepEqual(tableOrder(['aether', 'fire', 'life']), ['life', 'fire', 'aether']);
});

test('cast tiers', () => {
  const tiers = parseCastTiers('0:10:1, 3:15:2, 6:20:3');
  assert.deepEqual(reachedTiers(tiers, 5).map(t => t.value), ['1', '2']);
  assert.deepEqual(parseCastTiers('5:44:5d8, bad'), [{ level: 5, mana: 44, value: '5d8' }]);
  assert.equal(rayFormula('(1 + @steps)d4', 2), '(1 + 2)d4');
});

test('Chaossturm drift', () => {
  assert.equal(stormDrift(1, 3, 5).moves, false);
  const east = stormDrift(2, 3, 5);
  assert.deepEqual([east.dx, Math.round(east.dy), east.dz, east.metres], [10, 0, 0, 10]);
  const upNorth = stormDrift(3, 1, 4);
  assert.deepEqual([Math.round(upNorth.dx), upNorth.dy, upNorth.dz], [0, -8, 8]);
  assert.equal(stormDrift(4, 5, 2).dz, -4);
});

test('Chaoswelle bands', () => {
  assert.deepEqual(waveBand(1, 10, 100), { from: 0, to: 10 });
  assert.deepEqual(waveBand(10, 10, 100), { from: 90, to: 100 });
  assert.equal(waveBand(11, 10, 100), null);
  assert.equal(inBand(10, { from: 0, to: 10 }), true);
  assert.equal(inBand(10, { from: 10, to: 20 }), false);
});

test('Chaos cage duration and summoning time', () => {
  assert.deepEqual(cageDuration(3, 4, 12), { unit: 'days', formula: '12d10' });
  assert.equal(cageSeconds('weeks', 2), 14 * 86400);
  assert.deepEqual(summonCastTime(5), { apCost: 30, apCostUnit: 'ap' });
  assert.deepEqual(summonCastTime(12), { apCost: 6, apCostUnit: 'hours' });
  assert.deepEqual(summonCastTime(30), { apCost: 1, apCostUnit: 'days' });
});

test('summonMana adds up level by level; choices can fix level and price', () => {
  const steps = '12:50, 18:100, 24:200, 25:1000';
  assert.equal(summonMana(1, steps), 50);
  assert.equal(summonMana(12, steps), 600);
  assert.equal(summonMana(18, steps), 1200);
  assert.equal(summonMana(24, steps), 2400);
  assert.equal(summonMana(25, steps), 3400);
  assert.deepEqual(parseSummonChoices('Seher, Dreadnought:30:96000'), [
    { name: 'Seher', level: 0, mana: 0 }, { name: 'Dreadnought', level: 30, mana: 96000 },
  ]);
});
