import test from 'node:test';
import assert from 'node:assert/strict';

import { addAttributeShift, isDeadCreature, attributeModifierSum, runeCapacity, storeRune, parseStatusList, escalateStacks, auraBoosts } from '../module/helpers/specialRules.mjs';
import { combineBloodlineBoosts } from '../module/helpers/hexenmeisterRules.mjs';

test('attribute changes add up per attribute and leave out what cancels', () => {
  const first = addAttributeShift(undefined, 'str', 1);
  assert.deepEqual(first.totals, { str: 1 });
  assert.equal(first.changes[0].key, 'system.attributeBonuses.str.base');
  assert.equal(first.changes[0].value, '1');
  const second = addAttributeShift(first.totals, 'str', 1);
  assert.equal(second.changes[0].value, '2');
  const third = addAttributeShift(addAttributeShift(second.totals, 'str', -2).totals, 'con', -1);
  assert.deepEqual(third.changes.map(change => [change.key, change.value]), [['system.attributeBonuses.con.base', '-1']]);
});

test('dead means no Life and no Negative Life, or the status', () => {
  assert.equal(isDeadCreature({ life: { value: 0 }, negativeLife: { value: 0 } }), true);
  assert.equal(isDeadCreature({ life: { value: 0 }, negativeLife: { value: 3 } }), false);
  assert.equal(isDeadCreature({ life: { value: 5 }, negativeLife: { value: 0 } }), false);
  assert.equal(isDeadCreature({ life: { value: 5 } }, ['dead']), true);
});

test('the modifier sum of a creature is never negative', () => {
  assert.equal(attributeModifierSum({ str: { mod: 3 }, dex: { mod: -1 }, con: { mod: 2 } }), 4);
  assert.equal(attributeModifierSum({ str: { mod: -3 }, dex: { mod: -1 } }), 0);
});

test('runes are counted like Blutlinie charges', () => {
  assert.equal(runeCapacity(3), 3);
  assert.equal(runeCapacity(3, { chargeFactor: 3, extraScale: 2 }, 1), 11);
  assert.equal(runeCapacity(-1), 0);
});

test('the same spell replaces its rune, the oldest rune makes room', () => {
  const entries = [{ spellId: 'a' }, { spellId: 'b' }];
  assert.deepEqual(storeRune(entries, { spellId: 'a' }, 2), { entries: [{ spellId: 'b' }, { spellId: 'a' }], dropped: [] });
  assert.deepEqual(storeRune(entries, { spellId: 'c' }, 2), { entries: [{ spellId: 'b' }, { spellId: 'c' }], dropped: [{ spellId: 'a' }] });
  assert.deepEqual(storeRune(entries, { spellId: 'c' }, 1), { entries: [{ spellId: 'c' }], dropped: [{ spellId: 'a' }, { spellId: 'b' }] });
});

test('the resource factor of the best boost counts', () => {
  assert.equal(combineBloodlineBoosts([{ resourceFactor: 2 }, { resourceFactor: 3 }]).resourceFactor, 3);
  assert.equal(combineBloodlineBoosts([]).resourceFactor, 1);
});

test('a status list separates the removed from the only suppressed', () => {
  assert.deepEqual(parseStatusList('prone, charmed, crippled:5'), { remove: ['prone', 'charmed'], suppress: [{ id: 'crippled', rounds: 5 }] });
  assert.deepEqual(parseStatusList(''), { remove: [], suppress: [] });
});

test('stacks turn into the next status once there are enough', () => {
  assert.deepEqual(escalateStacks(3, 4), { keep: 3, gained: 0 });
  assert.deepEqual(escalateStacks(4, 4), { keep: 0, gained: 1 });
  assert.deepEqual(escalateStacks(9, 4), { keep: 1, gained: 2 });
  assert.deepEqual(escalateStacks(9, 0), { keep: 9, gained: 0 });
});

test('an aura only offers the radii the charge factor reaches', () => {
  assert.deepEqual(auraBoosts('5=30, 3=12', 1), []);
  assert.deepEqual(auraBoosts('5=30, 3=12', 3), [{ factor: 3, radius: 12 }]);
  assert.deepEqual(auraBoosts('5=30, 3=12', 5).map(boost => boost.radius), [12, 30]);
});
