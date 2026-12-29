import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAutomation, resolveAutomation, stanceMatches, stanceDurationFactor, multiplies, adjustDefense, splitPair,
  splitConversion, flag,
} from '../module/helpers/techniqueRules.mjs';

const TEXT = `
# comment
attacks = 3
extraDamage = 5[fire]
selfStatus = exhaustion
[Auf alles vorbereitet]
hitBonusAmount = 5
selfStatus =
[Salve]
extraDamage += 2[poison]
attacks = 4
`;

test('sections apply only while their stance is active', () => {
  assert.deepEqual(resolveAutomation(TEXT), { attacks: '3', extraDamage: ['5[fire]'], selfStatus: ['exhaustion'] });
  const prepared = resolveAutomation(TEXT, ['Haltung: Auf alles vorbereitet']);
  assert.equal(prepared.hitBonusAmount, '5');
  assert.equal(prepared.selfStatus, undefined);
  const salve = resolveAutomation(TEXT, ['Haltung: Salve']);
  assert.equal(salve.attacks, '4');
  assert.deepEqual(salve.extraDamage, ['5[fire]', '2[poison]']);
});

test('unknown lines are reported, keys are case-insensitive', () => {
  const { sections, errors } = parseAutomation('NOCRIT = true\nnonsense = 1\njust text');
  assert.equal(sections[0].lines[0].key, 'noCrit');
  assert.deepEqual(errors, ['nonsense = 1', 'just text']);
});

test('stance names match with or without the "Haltung: " part', () => {
  assert.ok(stanceMatches('Haltung: Kämpfen', 'Kämpfen'));
  assert.ok(stanceMatches('Haltung: Kämpfen', 'Haltung: Kämpfen'));
  assert.ok(!stanceMatches('Haltung: Salve', 'Kämpfen'));
});

test('a stance lasts longer with the Technik skill', () => {
  assert.deepEqual([0, 2, 3, 4, 5, 7].map(stanceDurationFactor), [1, 1, 5, 5, 20, 20]);
});

test('multiplier scope', () => {
  assert.ok(multiplies('', 'sharp', true));
  assert.ok(!multiplies('', 'fire', false));
  assert.ok(multiplies('all', 'fire', false));
  assert.ok(!multiplies('magic', 'sharp', true));
  assert.ok(multiplies('magic', 'fire', false));
  assert.ok(!multiplies('physical', 'fire', false));
});

test('defense rules of a technique', () => {
  const values = { stat: 30, ground: 14, armor: 8, shield: 4 };
  assert.equal(adjustDefense(values, null, false), 30);
  assert.equal(adjustDefense(values, { ac: 'base' }, false), 14);
  assert.equal(adjustDefense(values, { ac: 'noArmor' }, false), 18);
  assert.equal(adjustDefense(values, { ac: 'noShield' }, false), 26);
  assert.equal(adjustDefense(values, { acIgnore: 5 }, false), 25);
  assert.equal(adjustDefense({ stat: 30 }, { mrMax: 10 }, true), 10);
});

test('small helpers', () => {
  assert.deepEqual(splitPair('dazed: @attributes.con.mod'), { name: 'dazed', rest: '@attributes.con.mod' });
  assert.deepEqual(splitPair('con 20'), { name: 'con', rest: '20' });
  assert.deepEqual(splitPair('prone'), { name: 'prone', rest: '' });
  assert.deepEqual(splitConversion('poisonMild > dazed'), { from: 'poisonMild', to: 'dazed' });
  assert.equal(splitConversion('poisonMild'), null);
  assert.ok(flag('True') && flag('ja') && !flag('') && !flag('0'));
});
