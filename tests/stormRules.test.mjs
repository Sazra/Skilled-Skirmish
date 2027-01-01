import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseSpec, combinedScaling, parseHeat, chainDice, nextJump, segmentDistance, immuneReplacement, stormShieldValues, isHarmfulSpell,
} from '../module/helpers/stormRules.mjs';

test('parseSpec reads keys with and without a value', () => {
  assert.deepEqual(parseSpec('factor:2, heat:5x1d6, autoFail'), { factor: '2', heat: '5x1d6', autoFail: '1' });
  assert.deepEqual(parseSpec(''), {});
});

test('combinedScaling adds equal levels, otherwise takes the highest', () => {
  assert.equal(combinedScaling([3, 3, 3]), 9);
  assert.equal(combinedScaling([2, 4]), 4);
  assert.equal(combinedScaling([]), 0);
});

test('parseHeat reads phases of heated armour', () => {
  assert.deepEqual(parseHeat('2x12d6+cauter|5x1d6'), [
    { rounds: 2, formula: '12d6', cauter: true },
    { rounds: 5, formula: '1d6', cauter: false },
  ]);
});

test('chainDice takes the dice of the step reached', () => {
  assert.equal(chainDice('2=5d6|5=3d6', 1), '');
  assert.equal(chainDice('2=5d6|5=3d6', 2), '5d6');
  assert.equal(chainDice('2=5d6|5=3d6', 7), '3d6');
});

test('nextJump takes the nearest in range, metal first among equally far ones', () => {
  const list = [{ id: 'a', distance: 4 }, { id: 'b', distance: 4.1, metal: true }, { id: 'c', distance: 2 }];
  assert.equal(nextJump(list, 50).id, 'c');
  assert.equal(nextJump(list.slice(0, 2), 50).id, 'b');
  assert.equal(nextJump(list, 1), null);
  assert.equal(nextJump(list, 50, { metalOnly: true }).id, 'b');
});

test('segmentDistance measures to the flight path, not to its line beyond the ends', () => {
  const from = { x: 0, y: 0 }, to = { x: 10, y: 0 };
  assert.deepEqual(segmentDistance({ x: 5, y: 3 }, from, to), { distance: 3, along: 5 });
  assert.equal(segmentDistance({ x: 14, y: 3 }, from, to).distance, 5);
});

test('immuneReplacement swaps the dice of the other types', () => {
  const entries = [{ damageType: 'electricity' }, { damageType: 'light' }, { damageType: 'dark' }];
  assert.equal(immuneReplacement(entries, () => false).swapped, '');
  const one = immuneReplacement(entries, type => type === 'light');
  assert.equal(one.swapped, '18d12');
  assert.deepEqual(one.entries.map(entry => entry.damageType), ['electricity', 'dark']);
  assert.equal(immuneReplacement(entries, type => type !== 'dark').swapped, '35d20');
});

test('stormShieldValues grows with the level', () => {
  assert.deepEqual(stormShieldValues(0), { formula: '(2)d8', dc: 10 });
  assert.deepEqual(stormShieldValues(3, 10), { formula: '(5)d10', dc: 13 });
});

test('isHarmfulSpell: attack, save or damage', () => {
  assert.equal(isHarmfulSpell({ attackRoll: { enabled: true } }), true);
  assert.equal(isHarmfulSpell({ savingThrows: [{}] }), true);
  assert.equal(isHarmfulSpell({ damages: [{ damageType: 'life' }] }), false);
  assert.equal(isHarmfulSpell({ damages: [{ damageType: 'fire' }] }), true);
});
