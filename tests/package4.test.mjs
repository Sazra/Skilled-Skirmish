import test from 'node:test';
import assert from 'node:assert/strict';
import { chantlessPossible, chantlessSavedAp, chantlessSurchargePercent, isChantlessFree } from '../module/helpers/chantlessRules.mjs';
import { attackKindMatches, attackStatusApplies } from '../module/helpers/attackStatusRules.mjs';

const spell = (extra = {}) => ({ apCost: 3, apCostUnit: 'ap', rpCost: 0, castingMethods: { vocal: true, ritual: false }, ...extra });

test('chantless casting needs the skill and no ritual, bardic or martial arts - a voice is not needed', () => {
  assert.equal(chantlessPossible(spell(), { level: 1, school: 'earth' }), true);
  assert.equal(chantlessPossible(spell({ castingMethods: { vocal: false } }), { level: 1, school: 'earth' }), true);
  assert.equal(chantlessPossible(spell({ apCostUnit: 'minutes' }), { level: 1, school: 'earth' }), true);
  assert.equal(chantlessPossible(spell(), { level: 0, school: 'earth' }), false);
  assert.equal(chantlessPossible(spell(), { level: 1, school: 'bardic' }), false);
  assert.equal(chantlessPossible(spell(), { level: 1, school: 'martialArts' }), false);
  assert.equal(chantlessPossible(spell(), { level: 1, school: 'earth', ritualCast: true }), false);
  assert.equal(chantlessPossible(spell(), { level: 1, school: 'earth', eligible: false }), false);
  assert.equal(chantlessPossible(spell({ castingMethods: { vocal: true, ritual: true } }), { level: 1 }), false);
});

test('chantless surcharge is 20 % per AP saved against the spell casting time and can be waived', () => {
  assert.equal(chantlessSavedAp(spell()), 2);
  assert.equal(chantlessSavedAp(spell({ apCost: 1 })), 0);
  assert.equal(chantlessSavedAp(spell({ apCostFixed: true })), 0);
  assert.equal(chantlessSavedAp(spell({ apCostUnit: 'rp' })), 0);
  assert.equal(chantlessSavedAp(spell({ rpCost: 2 }), { offTurn: true }), 0);
  assert.equal(chantlessSavedAp(spell({ apCostVariable: true, apCostMin: 2 }), { variableAp: 5 }), 4);
  assert.equal(chantlessSavedAp(spell({ apCost: 10, apCostUnit: 'minutes' })), 599);
  assert.equal(chantlessSavedAp(spell({ apCost: 1, apCostUnit: 'hours' })), 3599);
  assert.equal(chantlessSurchargePercent(599, false), 11980);
  assert.equal(chantlessSurchargePercent(2, false), 40);
  assert.equal(chantlessSurchargePercent(2, true), 0);
  assert.equal(isChantlessFree({ chantlessFreeSchools: { earth: 1 } }, 'earth'), true);
  assert.equal(isChantlessFree({ chantlessFreeSchools: { earth: 1 } }, 'fire'), false);
  assert.equal(isChantlessFree({ chantlessFreeAll: 1 }, 'fire'), true);
});

test('spell damage status rules only apply to spell damage of their type', () => {
  assert.equal(attackKindMatches('spellDamage', 'spellDamage'), true);
  assert.equal(attackKindMatches('spellDamage', 'meleeWeapon'), false);
  assert.equal(attackKindMatches('spellDamage', 'spell'), false);
  assert.equal(attackKindMatches('any', 'spellDamage'), false);
  const rule = { kind: 'spellDamage', damageType: 'earth' };
  assert.equal(attackStatusApplies(rule, 'spellDamage', { damageTypes: ['earth'] }), true);
  assert.equal(attackStatusApplies(rule, 'spellDamage', { damageTypes: ['fire'] }), false);
});
