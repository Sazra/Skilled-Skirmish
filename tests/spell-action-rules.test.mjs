import test from 'node:test';
import assert from 'node:assert/strict';
import {
  exceedsSize, actionApCost, enchantRangeBonus, targetCount, percentOf, halvingFactor, parseModes,
} from '../module/helpers/spellActionRules.mjs';
import { getWeaponReach, weaponSpellRange } from '../module/helpers/weaponReach.mjs';

test('size limits: categories and the caster\'s own size', () => {
  assert.equal(exceedsSize('huge', 'large'), true);
  assert.equal(exceedsSize('large', 'large'), false);
  assert.equal(exceedsSize('large', 'caster', 'medium'), true);
  assert.equal(exceedsSize('medium', 'caster', 'medium'), false);
  assert.equal(exceedsSize('titanic', ''), false);
});

test('action cost: fewer AP from the fast skill level on', () => {
  const gust = { apCost: 2, fastSkill: 'reflexes', fastLevel: 3, fastApCost: 1 };
  assert.equal(actionApCost(gust, 2), 2);
  assert.equal(actionApCost(gust, 3), 1);
  assert.equal(actionApCost({ apCost: 2, fastSkill: '' }, 5), 2);
});

test('weapon spell range: a percentage, at least so many metres', () => {
  // Level 2: 40 %, at least 2 m.
  assert.equal(enchantRangeBonus(2, 40, 2), 2);
  assert.equal(enchantRangeBonus(30, 40, 2), 12);
  assert.equal(enchantRangeBonus(3, 60, 3), 3);
  assert.equal(enchantRangeBonus(30, 0, 0), 0);
});

test('weapon spell range counts only for the enchanted weapon and adds to the reach', () => {
  const enchant = weaponId => ({ flags: { sksk: { enchant: { weaponId, rangePercent: 40, rangeMin: 2 } } } });
  const system = { parent: { id: 'sword' }, weaponType: 'sword', effectiveProperties: [] };
  const actor = { system: {}, effects: [enchant('sword'), enchant('sword')] };
  assert.equal(weaponSpellRange(actor, system, 2), 2);
  assert.equal(getWeaponReach(actor, system).base, 4);
  assert.equal(weaponSpellRange({ system: {}, effects: [enchant('axe'), enchant(null)] }, system, 2), 0);
  assert.equal(weaponSpellRange({ system: {}, effects: [{ ...enchant('sword'), disabled: true }] }, system, 2), 0);
});

test('target count, shares, halvings and modes', () => {
  assert.equal(targetCount(0, 0, 3), 0);
  assert.equal(targetCount(1, 1, 2), 3);
  assert.equal(targetCount(4, 0, 2), 4);
  assert.equal(percentOf(7, 50), 4);
  assert.equal(percentOf(7, 100), 7);
  assert.equal(halvingFactor(true, true), 0.25);
  assert.equal(halvingFactor(false, true), 0.5);
  assert.deepEqual(parseModes('calm=Ruhig; strong=Stark;;x'), [{ id: 'calm', label: 'Ruhig' }, { id: 'strong', label: 'Stark' }]);
});
