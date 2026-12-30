import test from 'node:test';
import assert from 'node:assert/strict';
import {
  temporaryExcess, profileFraction, soakLayers, compassDirection, lifeDiceFormula, journeyCosts, journeyOutcome,
  curseLiftCost, judgementEntries, parseStatusBonus,
} from '../module/helpers/lightRules.mjs';

test('only the strongest temporary resistance bonus counts', () => {
  assert.equal(temporaryExcess([5, 2]), 2);
  assert.equal(temporaryExcess([5]), 0);
  assert.equal(temporaryExcess([5, 5, 3]), 8);
  assert.equal(temporaryExcess([5, -2]), 0);
});

test('a barrier takes the defenses of its caster', () => {
  const profile = { immune: ['fire'], resist: { cold: 5 }, weak: { dark: 1 } };
  assert.equal(profileFraction(profile, 'fire'), 0);
  assert.equal(profileFraction(profile, 'cold'), 0.5);
  assert.equal(profileFraction(profile, 'dark'), 2);
  assert.equal(profileFraction(profile, 'blunt'), 1);
  assert.equal(profileFraction({ immune: ['aether'] }, 'aether'), 1);
});

test('damage drains a profiled barrier and what is left stays raw', () => {
  const layers = [{ id: 'a', amount: 10, profile: { resist: { cold: 5 } } }];
  assert.deepEqual(soakLayers(layers, 'cold', 30), { left: 10, absorbed: 10, blocked: false });
  assert.equal(layers[0].amount, 0);

  const enough = [{ id: 'b', amount: 40, profile: {} }];
  assert.deepEqual(soakLayers(enough, 'blunt', 15), { left: 0, absorbed: 15, blocked: false });
  assert.equal(enough[0].amount, 25);
});

test('an immune barrier blocks without losing points', () => {
  const layers = [{ id: 'a', amount: 3, profile: { immune: ['life'] } }];
  assert.deepEqual(soakLayers(layers, 'life', 50), { left: 0, absorbed: 0, blocked: true });
  assert.equal(layers[0].amount, 3);
});

test('a barrier breaker makes each point of damage cost more', () => {
  const layers = [{ id: 'a', amount: 10, profile: {} }];
  assert.deepEqual(soakLayers(layers, 'blunt', 8, 2), { left: 3, absorbed: 5, blocked: false });
});

test('directions on the canvas', () => {
  assert.equal(compassDirection(100, 0), 'e');
  assert.equal(compassDirection(0, -100), 'n');
  assert.equal(compassDirection(-100, 100), 'sw');
  assert.equal(compassDirection(0, 0), 'here');
});

test('Heiliger Hammer rolls ten dice of every class die', () => {
  assert.equal(lifeDiceFormula([8, 10], 10), '10d8 + 10d10');
  assert.equal(lifeDiceFormula([], 10), '');
});

test('a Lichtreise costs both ends and the way per target', () => {
  const costs = journeyCosts(['medium', 'large'], 1000);
  assert.deepEqual(costs, { start: 500, travel: 20, end: 500, total: 1020, blocks: 1 });
  assert.equal(journeyCosts(['medium'], 600001).travel, 30);
  assert.deepEqual(journeyOutcome(costs, 499), { outcome: 'fail', paid: 0 });
  assert.deepEqual(journeyOutcome(costs, 800), { outcome: 'destroyed', paid: 800 });
  assert.deepEqual(journeyOutcome(costs, 2000), { outcome: 'arrived', paid: 1020 });
});

test('lifting a curse', () => {
  assert.deepEqual(curseLiftCost({ base: 40, mode: 'creature', level: 3, skill: 3 }), { mana: 80, saveBonus: 0, level: 3, missing: 0 });
  assert.deepEqual(curseLiftCost({ base: 40, mode: 'creature', level: 4, skill: 2, helpers: 2 }), { mana: 640, saveBonus: 4, level: 4, missing: 2 });
  assert.equal(curseLiftCost({ base: 40, mode: 'creature', level: 3, skill: 3, helpers: 2, circle: true }).mana, 80);
  assert.equal(curseLiftCost({ base: 10, mode: 'suspend', rounds: 5, level: 1, skill: 1 }).mana, 50);
  assert.equal(curseLiftCost({ base: 10, mode: 'remove', skill: 10 }).mana, 200);
});

test('Richten kills a weak creature on a failed save', () => {
  const entries = [{ damageType: 'light', amount: 100, onSave: 'half', judgement: true }];
  const failed = judgementEntries(entries, true, false);
  assert.equal(failed.some(entry => entry.damageType === 'kill'), true);
  assert.equal(failed[0].skipIfKilled, true);
  assert.equal(judgementEntries(entries, true, true)[0].onSave, 'full');
  assert.equal(judgementEntries(entries, false, false)[0].onSave, 'half');
  assert.equal(judgementEntries(entries, false, false).length, 1);
});

test('a status bonus is read from its text', () => {
  assert.deepEqual(parseStatusBonus('restrained:50'), { status: 'restrained', percent: 50 });
  assert.equal(parseStatusBonus(''), null);
});

test('a barrier of a caster with life absorption stops life and takes death magic', () => {
  // Also what would heal the creature behind it (death magic on an Undead) only wears the Barrier down.
  const layers = [{ id: 'a', amount: 30, profile: { immune: ['life'] } }];
  assert.deepEqual(soakLayers(layers, 'life', 20), { left: 0, absorbed: 0, blocked: true });
  assert.equal(layers[0].amount, 30);
  assert.deepEqual(soakLayers(layers, 'death', 20), { left: 0, absorbed: 20, blocked: false });
  assert.equal(layers[0].amount, 10);
  assert.deepEqual(soakLayers(layers, 'death', 25), { left: 15, absorbed: 10, blocked: false });
});

test('a barrier also has the defenses against non-magical attacks', () => {
  const profile = { nonMagicalImmune: ['blunt'], resist: { sharp: 2 }, nonMagicalResist: { sharp: 3 } };
  assert.equal(profileFraction(profile, 'blunt'), 1);
  assert.equal(profileFraction(profile, 'blunt', 1, true), 0);
  assert.equal(profileFraction(profile, 'sharp'), 0.8);
  assert.equal(profileFraction(profile, 'sharp', 1, true), 0.5);
});
