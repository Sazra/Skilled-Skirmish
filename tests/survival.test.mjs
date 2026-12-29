// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

const rules = await import('../module/helpers/survivalRules.mjs');

test('daily need: attribute sum times 8, size, survival and multiplier together, rounded up', () => {
  assert.equal(rules.dailyNeed({ sum: 75 }), 600);
  assert.equal(rules.dailyNeed({ sum: 75, size: 'large' }), 780);
  assert.equal(rules.dailyNeed({ sum: 75, size: 'huge' }), 1200);
  assert.equal(rules.dailyNeed({ sum: 75, size: 'gigantic' }), 1800);
  assert.equal(rules.dailyNeed({ sum: 75, size: 'titanic' }), 3600);
  assert.equal(rules.dailyNeed({ sum: 75, size: 'small' }), 420);
  assert.equal(rules.dailyNeed({ sum: 75, size: 'tiny' }), 240);
  assert.equal(rules.dailyNeed({ sum: 75, survivalLevel: 4 }), 600);
  assert.equal(rules.dailyNeed({ sum: 75, survivalLevel: 5 }), 540);
  assert.equal(rules.dailyNeed({ sum: 75, survivalLevel: 10, multiplier: 0.5 }), 225);
  assert.equal(rules.dailyNeed({ sum: 75, noFood: true }), 0);
});

test('water limit: three days, survival and abilities add', () => {
  assert.equal(rules.waterLimit(), 3);
  assert.equal(rules.waterLimit({ survivalLevel: 5 }), 4);
  assert.equal(rules.waterLimit({ survivalLevel: 10, extraDays: 3 }), 9);
});

test('the store stays between minus and plus one day', () => {
  assert.equal(rules.clampBalance(-900, 600), -600);
  assert.equal(rules.clampBalance(900, 600), 600);
  assert.equal(rules.clampBalance(12, 0), 0);
});

test('unit costs of a Pause grow with the size', () => {
  assert.deepEqual(rules.pauseUnitCosts({ sum: 75, aura: 15 }), { regeneration: 38, meditation: 15, exhaustion: 150, adrenalin: 10 });
  assert.deepEqual(rules.pauseUnitCosts({ sum: 75, aura: 15, size: 'huge' }), { regeneration: 75, meditation: 30, exhaustion: 300, adrenalin: 20 });
});

test('Regeneration dice stop at the negative maximum, the last one may cross it', () => {
  assert.equal(rules.restorableDice(5, -600, 600, 40), 0);
  assert.equal(rules.restorableDice(5, -560, 600, 40), 1);
  assert.equal(rules.restorableDice(5, -590, 600, 40), 1);
  assert.equal(rules.restorableDice(5, 0, 600, 40), 5);
  assert.equal(rules.restorableDice(5, -600, 0, 0), 5);
});

test('a starved creature heals no Exhaustion, healing may take the store below zero', () => {
  const costs = rules.pauseUnitCosts({ sum: 75, aura: 15 });
  const starved = rules.planPauseCosts({ np: -100, available: 0, need: 600, costs, mana: 10, exhaustion: 1 });
  assert.equal(starved.starved, true);
  assert.equal(starved.exhaustion, 0);
  assert.equal(starved.total, 10);
  const fed = rules.planPauseCosts({ np: 20, available: 0, need: 600, costs, mana: 10, exhaustion: 1 });
  assert.equal(fed.starved, false);
  assert.equal(fed.exhaustion, 1);
  assert.equal(fed.total, 160);
  const withFood = rules.planPauseCosts({ np: -100, available: 600, need: 600, costs, meditation: 2, adrenalin: 3 });
  assert.equal(withFood.starved, false);
  assert.equal(withFood.total, 60);
});

test('eating takes stacks in order until the store is even', () => {
  const sources = [{ id: 'a', np: 10, quantity: 5 }, { id: 'b', np: 600, quantity: 2 }];
  const { balance, used } = rules.planEating(-700, sources);
  assert.equal(balance, 550);
  assert.deepEqual(used.map(u => [u.id, u.units]), [['a', 5], ['b', 2]]);
  assert.equal(sources[0].quantity, 5);
  assert.equal(rules.planEating(5, sources).used.length, 0);
  assert.equal(rules.planEating(-5000, sources).balance, -3750);
});

test('thirst sets in on the limit day and goes on', () => {
  assert.deepEqual(rules.thirstDay(0, false, 3), { dry: 1, thirsting: false });
  assert.deepEqual(rules.thirstDay(2, false, 3), { dry: 3, thirsting: true });
  assert.deepEqual(rules.thirstDay(3, false, 3), { dry: 4, thirsting: true });
  assert.deepEqual(rules.thirstDay(5, true, 3), { dry: 0, thirsting: false });
});

test('searches per Pause and day', () => {
  assert.equal(rules.searchesLeft('erholung', 0), 0);
  assert.equal(rules.searchesLeft('anpassung', 0), 1);
  assert.equal(rules.searchesLeft('genesung', 0), 3);
  assert.equal(rules.searchesLeft('genesung', 2), 1);
  assert.equal(rules.searchesLeft('anpassung', 3), 0);
});

test('search results: food needs no check, water and both do', () => {
  assert.deepEqual(rules.searchResult(7, 'food', 'barren'), { dc: 0, success: true, np: 35, water: false });
  assert.deepEqual(rules.searchResult(9, 'water', 'normal'), { dc: 10, success: false, np: 0, water: false });
  assert.deepEqual(rules.searchResult(2, 'water', 'rich'), { dc: 0, success: true, np: 0, water: true });
  assert.deepEqual(rules.searchResult(15, 'both', 'normal'), { dc: 15, success: true, np: 150, water: true });
  assert.deepEqual(rules.searchResult(24, 'both', 'barren'), { dc: 25, success: false, np: 0, water: false });
});

test('mana of a Pause never counts the clock twice', () => {
  const day = { segments: 16, baseRate: 5 };
  assert.equal(rules.restManaGain({ ...day, isPause: true, clock: false }), 160);
  assert.equal(rules.restManaGain({ ...day, isPause: true, clock: true }), 80);
  assert.equal(rules.restManaGain({ ...day, isPause: false, clock: false }), 80);
  assert.equal(rules.restManaGain({ ...day, isPause: false, clock: true }), 0);
  assert.equal(rules.restManaGain({ segments: 4, baseRate: -1, isPause: true, clock: false }), 4);
  assert.equal(rules.restManaGain({ segments: 4, baseRate: -1, isPause: false, clock: false }), 0);
});

test('200 ml of blood are worth a tenth of the attribute values, rounded up', () => {
  const creature = values => Object.fromEntries(rules.BLOOD_ATTRIBUTES.map((key, i) => [key, { value: values[i], mod: Math.floor((values[i] - 10) / 2) }]));
  assert.equal(rules.bloodPoints(creature([12, 12, 12, 12, 12, 12]), 0.1), 8);
  assert.equal(rules.bloodPoints(creature([14, 12, 12, 12, 10, 10]), 0.1), 7);
  // No modifier at all: 1 point.
  assert.equal(rules.bloodPoints(creature([10, 11, 10, 11, 10, 10]), 0.1), 1);
  // Negative modifiers count as modifiers.
  assert.equal(rules.bloodPoints(creature([8, 10, 10, 10, 10, 10]), 0.1), 6);
});

test('Pause price: formula value times factor, rounded up, never negative', () => {
  assert.equal(rules.tollCost(8), 8);
  assert.equal(rules.tollCost(7, 0.5), 4);
  assert.equal(rules.tollCost(8, 0.5), 4);
  assert.equal(rules.tollCost(-2), 0);
});
