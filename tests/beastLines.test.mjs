import test from 'node:test';
import assert from 'node:assert/strict';
import { leveledStatus, buildNaturalAttacks, parseRetaliationSave } from '../module/helpers/abilityAttackRules.mjs';
import { addFormEntry } from '../module/helpers/shapeRules.mjs';
import { stackIsLost } from '../module/helpers/attackStackRules.mjs';

test('the poison of a bite grows with the level', () => {
  const text = 'poisonMild, poisonMedium@12, poisonSevere@24';
  assert.equal(leveledStatus(text, 1), 'poisonMild');
  assert.equal(leveledStatus(text, 12), 'poisonMedium');
  assert.equal(leveledStatus(text, 30), 'poisonSevere');
  assert.equal(leveledStatus('', 5), '');
});

test('a granted bite uses the own unarmed attack and takes the riders', () => {
  const base = { name: 'Haupthand', formula: '1d6', apCost: 2, attributes: ['str'], damageType: 'blunt', wounds: 2 };
  const [bite] = buildNaturalAttacks(base,
    [{ name: 'Giftbiss', formula: '', damage: '1d4[poison]', damageType: 'piercing', apCost: 3, saveStatus: 'poisonMild', saveDc: '10' }],
    [{ attack: 'Giftbiss', hitStatus: 'dazed', tickStatus: 'dazed' }, { attack: 'Schwanz', hitStatus: 'prone' }], 5);
  assert.equal(bite.formula, '1d6');
  assert.equal(bite.apCost, 3);
  assert.equal(bite.damageType, 'piercing');
  assert.equal(bite.extraFormula, '1d4[poison]');
  assert.deepEqual(bite.hitStatuses, ['dazed']);
  assert.equal(bite.tickStatus, 'dazed');
  assert.equal(bite.saveStatus, 'poisonMild');
  assert.equal(bite.wounds, 0);
  assert.deepEqual(buildNaturalAttacks(undefined, [{ name: 'Giftbiss' }], [], 1), []);
});

test('the attack bonus is lost after the rounds it is kept', () => {
  assert.equal(stackIsLost(3, 4, 1), false);
  assert.equal(stackIsLost(3, 5, 1), true);
  assert.equal(stackIsLost(3, 8, 5), false);
});

test('a dropped NPC joins the form list by name, by uuid if the name is not unique', () => {
  const actors = [{ id: 'a', name: 'Wolf' }, { id: 'b', name: 'Bär' }, { id: 'c', name: 'Bär' }];
  assert.equal(addFormEntry('', actors[0], actors), 'Wolf');
  assert.equal(addFormEntry('Wolf', actors[0], actors), 'Wolf');
  assert.equal(addFormEntry('Wolf', actors[1], actors), 'Wolf, Actor.b');
});

test('a retaliation save is read from its text', () => {
  assert.deepEqual(parseRetaliationSave('con 15 poisonMild 10'), { attribute: 'con', dc: 15, status: 'poisonMild', rounds: 10, stacks: 1 });
  assert.equal(parseRetaliationSave(''), null);
  assert.equal(parseRetaliationSave('con'), null);
});
