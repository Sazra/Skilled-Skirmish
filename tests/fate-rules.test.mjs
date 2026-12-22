import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replaceDie, subtractFromDie, isWorseRoll, parseQuickSpells, findQuickCast } from '../module/helpers/fateRules.mjs';

test('an Omen value replaces the d20 and keeps the bonus', () => {
  assert.deepEqual(replaceDie(4, 16, 17), { natural: 17, total: 29 });
  assert.deepEqual(replaceDie(20, 25, 1), { natural: 1, total: 6 });
});

test('a sabotage die is taken off the roll, the die stops at 1', () => {
  assert.deepEqual(subtractFromDie(15, 22, 6), { natural: 9, total: 16 });
  assert.deepEqual(subtractFromDie(5, 12, 9), { natural: 1, total: 3 });
});

test('a reroll is worse when the sum of the dice falls', () => {
  assert.equal(isWorseRoll([14], [9]), true);
  assert.equal(isWorseRoll([14], [14]), false);
  assert.equal(isWorseRoll([10, 12], [15, 6]), true);
});

test('quick casting spells are read line by line', () => {
  assert.deepEqual(parseQuickSpells('Beobachten (Gebiet)=1\n Prophezeiung \n\n'), [
    { name: 'Beobachten (Gebiet)', rounds: 1 },
    { name: 'Prophezeiung', rounds: 0 },
  ]);
});

test('the cheapest quick casting offer for a spell counts', () => {
  const offers = [{ apCost: 3, spells: 'Prophezeiung' }, { apCost: 2, spells: 'prophezeiung=2' }];
  assert.deepEqual(findQuickCast(offers, 'Prophezeiung'), { apCost: 2, rounds: 2 });
  assert.equal(findQuickCast(offers, 'Feuerball'), null);
});
