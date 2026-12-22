// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

const { updateNegatedList, isSpellNegated } = await import('../module/helpers/spellNegation.mjs');
const { getWeaponReach } = await import('../module/helpers/weaponReach.mjs');

test('Magiebann remembers a passed save and forgets it after a failed one', () => {
  const passed = updateNegatedList([], 'msg', 0, true);
  assert.deepEqual(passed, ['msg:0']);
  assert.deepEqual(updateNegatedList(passed, 'msg', 1, true), ['msg:0', 'msg:1']);
  assert.deepEqual(updateNegatedList(passed, 'msg', 0, false), []);
  assert.deepEqual(updateNegatedList(passed, 'msg', 0, true), ['msg:0']);
  const many = Array.from({ length: 40 }, (_, i) => `m${i}:0`);
  assert.equal(updateNegatedList(many, 'new', 0, true).length, 30);
});

test('only a creature with spellSaveNegates negates a spell it saved against', () => {
  const actor = negates => ({ system: { spellSaveNegates: negates }, getFlag: () => ['msg:0'] });
  assert.equal(isSpellNegated(actor(1), 'msg', 0), true);
  assert.equal(isSpellNegated(actor(1), 'msg', 1), false);
  assert.equal(isSpellNegated(actor(1), 'other', 0), false);
  assert.equal(isSpellNegated(actor(0), 'msg', 0), false);
  assert.equal(isSpellNegated(actor(1), undefined, 0), false);
});

test('extra reach adds to the own and to the Strahl reach', () => {
  const sword = { weaponType: 'sword', effectiveProperties: [] };
  const actor = (mult, bonus) => ({ system: { weaponReachMultiplier: { sword: mult }, weaponReachBonus: bonus } });
  assert.deepEqual(getWeaponReach(actor(1, 12), sword), { base: 14, extended: 14, bonus: 12 });
  assert.deepEqual(getWeaponReach(actor(5, 6), sword), { base: 8, extended: 16, bonus: 6 });
});
