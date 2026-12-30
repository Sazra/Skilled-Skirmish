import test from 'node:test';
import assert from 'node:assert/strict';
import { tierFormula, planCure, healCap, parseList, parseChangeLines } from '../module/helpers/spellRules.mjs';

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

test('healCap adds the limit once more for every Überladung', () => {
  assert.equal(healCap(16, 0), 16);
  assert.equal(healCap(16, 1), 32);
  assert.equal(healCap(8, 3), 32);
});

test('parseList and parseChangeLines', () => {
  assert.deepEqual(parseList('a, b\nc,'), ['a', 'b', 'c']);
  assert.deepEqual(parseChangeLines('system.x = {@skills.life}\nsystem.y={floor(@skills.life / 2)}; system.z = 1\nnothing'), [
    { key: 'system.x', value: '{@skills.life}' },
    { key: 'system.y', value: '{floor(@skills.life / 2)}' },
    { key: 'system.z', value: '1' },
  ]);
});
