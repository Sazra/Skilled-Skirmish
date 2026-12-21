// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

const { stepDamageDice } = await import('../module/helpers/unarmedDice.mjs');

test('stepDamageDice raises every die one step, d12 and odd dice stay', () => {
  assert.equal(stepDamageDice('1d4+2', 1), '1d6+2');
  assert.equal(stepDamageDice('2d12', 1), '2d12');
  assert.equal(stepDamageDice('1d6 + 1d10', 1), '1d8 + 1d12');
  assert.equal(stepDamageDice('1d3', 1), '1d3');
  assert.equal(stepDamageDice('1d4', 3), '1d10');
  assert.equal(stepDamageDice('1d4', 0), '1d4');
});
