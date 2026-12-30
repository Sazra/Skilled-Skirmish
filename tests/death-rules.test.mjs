import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  adjustHealing, manaGain, manaCostWith, isManaBlocked, decayPeriods, championTiers, energyIllness, entriesForCreature,
  extinctionTakes, deathToAllOutcome,
} from '../module/helpers/deathRules.mjs';

test('healing: fixed points off, and Verfall turns it around', () => {
  assert.deepEqual(adjustHealing({ healingReductionFlat: 3 }, 10), { amount: 7, reducedBy: 3, harms: false });
  assert.deepEqual(adjustHealing({ healingReductionFlat: 12 }, 10), { amount: 0, reducedBy: 10, harms: false });
  assert.equal(adjustHealing({ healingHarms: 1 }, 5).harms, true);
});

test('Mana: gains halved rounded down, prices raised rounded up, Sperre blocks', () => {
  assert.equal(manaGain({ manaGainHalved: 1 }, 7), 3);
  assert.equal(manaGain({}, 7), 7);
  assert.equal(manaCostWith({ manaCostIncreasePercent: 50 }, 5), 8);
  assert.equal(manaCostWith({ manaCostIncreasePercent: 50 }, 4), 6);
  assert.equal(manaCostWith({ manaCostIncreasePercent: 50 }, 0), 0);
  assert.equal(isManaBlocked({ manaBlocked: 1 }), true);
  assert.equal(isManaBlocked({}), false);
});

test('Pein counts whole periods, champion tiers follow the Mana steps', () => {
  assert.equal(decayPeriods(0, 13, 6), 2);
  assert.equal(decayPeriods(10, 5, 6), 0);
  assert.deepEqual(championTiers(0), { regenDice: 1, meleeDice: 1, magicDice: 1, saveBonus: 2 });
  assert.deepEqual(championTiers(6), { regenDice: 7, meleeDice: 7, magicDice: 4, saveBonus: 8 });
});

test('Energie des Todes makes ill above half at once or 200 % in a day', () => {
  assert.equal(energyIllness(100, 50), false);
  assert.equal(energyIllness(100, 51), true);
  assert.equal(energyIllness(100, 40, 161), true);
  assert.equal(energyIllness(100, 0, 500), false);
});

test('what a creature is decides which Death damage reaches it', () => {
  const entries = [{ damageType: 'necrotic', amount: 4, pain: true }, { damageType: 'necrotic', amount: 3, livingOnly: true }, { damageType: 'fire', amount: 2, doubleVsPlantsWater: true }];
  const undead = entriesForCreature(entries, { categories: new Set(['undead']), painImmune: true, waterBeing: false });
  assert.deepEqual(undead.entries.map(entry => entry.amount), [2]);
  assert.equal(undead.spared, true);
  const plant = entriesForCreature(entries, { categories: new Set(['plant']), painImmune: false, waterBeing: false });
  assert.deepEqual(plant.entries.map(entry => entry.amount), [4, 3, 4]);
  assert.equal(plant.spared, false);
});

test('Auslöschung and Tod allem', () => {
  assert.equal(extinctionTakes(20, 14, new Set()), true);
  assert.equal(extinctionTakes(20, 15, new Set()), false);
  assert.equal(extinctionTakes(20, 1, new Set(['construct'])), false);
  assert.equal(deathToAllOutcome(new Set(['demon'])), 'zero');
  assert.equal(deathToAllOutcome(new Set(['undead'])), 'kill');
});
