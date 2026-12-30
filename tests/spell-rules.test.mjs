import test from 'node:test';
import assert from 'node:assert/strict';
import { tierFormula, planCure, overchargedAmount, parseList, parseChangeLines } from '../module/helpers/spellRules.mjs';

const REVIVE = '12: 200 * @targetLevel; 24: 400 * @targetLevel; : 20000 + 5000 * (@targetLevel - 25)';

test('tierFormula picks the first tier the level does not exceed', () => {
  assert.equal(tierFormula(REVIVE, 12), '200 * @targetLevel');
  assert.equal(tierFormula(REVIVE, 13), '400 * @targetLevel');
  assert.equal(tierFormula(REVIVE, 25), '20000 + 5000 * (@targetLevel - 25)');
  assert.equal(tierFormula('5 * @targetLevel * @targetLevel', 7), '5 * @targetLevel * @targetLevel');
});

test('planCure takes the listed statuses in order', () => {
  const have = { severe: 0, medium: 1, mild: 3 };
  assert.deepEqual(planCure(['severe', 'medium', 'mild'], id => have[id], 3), [
    { id: 'medium', take: 1, left: 0 },
    { id: 'mild', take: 2, left: 1 },
  ]);
  assert.deepEqual(planCure(['severe'], id => have[id], 1), []);
});

test('overchargedAmount grows like the Mana of the Überladung', () => {
  assert.equal(overchargedAmount(10, 20, 0), 10);
  assert.equal(overchargedAmount(10, 20, 1), 12);
  assert.equal(overchargedAmount(4, 20, 1), 5);
  assert.equal(overchargedAmount(10, 20, 3), 16);
});

test('parseList and parseChangeLines', () => {
  assert.deepEqual(parseList('a, b\nc,'), ['a', 'b', 'c']);
  assert.deepEqual(parseChangeLines('system.x = {@skills.life}\nsystem.y={floor(@skills.life / 2)}; system.z = 1\nnothing'), [
    { key: 'system.x', value: '{@skills.life}' },
    { key: 'system.y', value: '{floor(@skills.life / 2)}' },
    { key: 'system.z', value: '1' },
  ]);
});
