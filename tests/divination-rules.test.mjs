import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseRequirements, missingRequirements, optionTotals, unitTotals, falseChance, attributeDc, analysisTiers, sensorSight, parseAnswers, durationFromText,
} from '../module/helpers/divinationRules.mjs';

const levels = table => key => table[key] ?? 0;

test('requirements: every group, one alternative of a group', () => {
  assert.deepEqual(parseRequirements('trickery:2, death'), [[{ key: 'trickery', level: 2 }], [{ key: 'death', level: 1 }]]);
  assert.equal(missingRequirements('trickery:2,death:2', levels({ trickery: 2, death: 2 })).length, 0);
  assert.equal(missingRequirements('trickery:2,death:2', levels({ trickery: 2, death: 1 })).length, 1);
  assert.equal(missingRequirements('survival:2|observation:5', levels({ observation: 5 })).length, 0);
  assert.equal(missingRequirements('survival:2|observation:5', levels({ survival: 1, observation: 4 })).length, 1);
  assert.equal(missingRequirements('', levels({})).length, 0);
});

test('cast options and units add up', () => {
  const options = [{ label: 'known', mana: 0, dc: 0 }, { label: 'vague', mana: 150, dc: 0 }, { label: 'hair', mana: 0, dc: 10 }];
  assert.deepEqual(optionTotals(options, [1, 2]), { mana: 150, dc: 10, labels: ['vague', 'hair'] });
  assert.deepEqual(unitTotals(3, 80, 1), { units: 3, mana: 160, dc: 3 });
  assert.deepEqual(unitTotals(0, 100, 0), { units: 1, mana: 0, dc: 0 });
});

test('the false omen grows with every further cast', () => {
  assert.equal(falseChance(1, 25), 0);
  assert.equal(falseChance(2, 25), 25);
  assert.equal(falseChance(4, 25), 75);
  assert.equal(falseChance(9, 25), 100);
});

test('a DC from several attribute values is rounded up', () => {
  assert.equal(attributeDc([14, 15], 0.5), 15);
  assert.equal(attributeDc([14, 16], 0.4), 12);
  assert.equal(attributeDc([15, 15], 0.4), 12);
  assert.equal(attributeDc([18], 0), 18);
});

test('an analysis tells more with a higher level', () => {
  assert.deepEqual(analysisTiers(0), []);
  assert.deepEqual(analysisTiers(4), ['level', 'pools']);
  assert.deepEqual(analysisTiers(10), ['level', 'pools', 'defense', 'origin', 'attributes', 'skills']);
});

test('the eye sees further with every paid step', () => {
  assert.deepEqual(sensorSight(0, 3, 2), { visionMode: 'basic', range: 0, detection: [] });
  assert.deepEqual(sensorSight(1, 3, 2), { visionMode: 'lightAmplification', range: 40, detection: [] });
  assert.deepEqual(sensorSight(3, 2, 1), { visionMode: 'darkvision', range: 25, detection: ['seeInvisibility'] });
  assert.equal(sensorSight(4, 2, 1).detection.length, 2);
});

test('answers are split at semicolons', () => {
  assert.deepEqual(parseAnswers(' ja; nein ;; vielleicht'), ['ja', 'nein', 'vielleicht']);
});

test('the duration of an effect from the text of a spell', () => {
  assert.deepEqual(durationFromText('10 Minuten'), { value: 10, units: 'minutes' });
  assert.deepEqual(durationFromText('Konzentration, bis zu einer Stunde'), { value: 1, units: 'hours' });
  assert.deepEqual(durationFromText('Konzentration, bis zu einer Minuten'), { value: 1, units: 'minutes' });
  assert.deepEqual(durationFromText(''), {});
});
