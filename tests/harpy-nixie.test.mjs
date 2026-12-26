import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diveValues } from '../module/helpers/diveRules.mjs';
import { applyUnarmedBase } from '../module/helpers/unarmedDice.mjs';
import { applyBloodlineMovementRules, computeBloodlineBonus, movementEntryActive } from '../module/helpers/bloodlines.mjs';

const use = { rate: '2', bonus: '1d6', count: '6', cures: '1, 1d4' };

test('Sturmflug: dice, attack bonus and own damage grow with the height', () => {
  assert.deepEqual(diveValues(20, use), { height: 20, steps: 10, damage: '10d6', attackBonus: 3, selfHit: '10', selfMiss: '10d4' });
  assert.equal(diveValues(1, use).steps, 0);
});

test('Langkrallen: the base only raises weaker attacks, the damage type always changes', () => {
  assert.deepEqual(applyUnarmedBase({ formula: '1d4', damageType: 'blunt' }, '1d8', 'sharp'), { formula: '1d8', damageType: 'sharp' });
  assert.equal(applyUnarmedBase({ formula: '2d6', damageType: 'blunt' }, '1d8', 'sharp').formula, '2d6');
  const attack = { formula: '1d4', damageType: 'blunt' };
  assert.equal(applyUnarmedBase(attack, '', ''), attack);
});

test('byShare movement rules take the share of the value', () => {
  const speeds = share => {
    const values = { walking: 5, flying: 10 };
    applyBloodlineMovementRules(values, [{ movementType: 'flying', mode: 'add', source: 'self', factor: 2, byShare: true, share }]);
    return values.flying;
  };
  assert.equal(speeds(100), 30);
  assert.equal(speeds(50), 20);
  assert.equal(speeds(20), 14);
});

test('a movement entry can ask for an ability being off and for a blood grade', () => {
  const item = (active, factor) => ({ system: { abilities: [{ key: 'feet', active }] }, actor: { system: { bloodlineBoost: factor ? { chargeFactor: factor } : null } } });
  assert.equal(movementEntryActive({ abilityKey: '!feet' }, item(false)), true);
  assert.equal(movementEntryActive({ abilityKey: '!feet' }, item(true)), false);
  assert.equal(movementEntryActive({ abilityKey: 'feet', minGrade: 3 }, item(true, 3)), false);
  assert.equal(movementEntryActive({ abilityKey: 'feet', minGrade: 3 }, item(true, 5)), true);
});

test('a bonus entry with classes only counts for one of them', () => {
  const line = { type: 'bloodline', name: 'L', system: { share: 100, skillBonuses: [{ skill: 'water', bonus: 5 }, { skill: 'water', bonus: 5, classes: 'Hexer/Hexe, Hexenmeister' }] } };
  assert.equal(computeBloodlineBonus([line], 'skillBonuses', 'skill', 'water'), 5);
  assert.equal(computeBloodlineBonus([line, { type: 'class', name: 'Hexenmeister' }], 'skillBonuses', 'skill', 'water'), 10);
});
