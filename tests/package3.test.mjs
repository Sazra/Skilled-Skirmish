import test from 'node:test';
import assert from 'node:assert/strict';
import { damageAttributeBonus, secondWeaponCost, manaFromArmorClass } from '../module/helpers/weaponStyleRules.mjs';

test('Zweihandstil: the attribute bonus of the damage counts twice with a two-handed melee weapon only', () => {
  assert.equal(damageAttributeBonus(4, 2, { twoHanded: true, melee: true }), 8);
  assert.equal(damageAttributeBonus(4, 2, { twoHanded: false, melee: true }), 4);
  assert.equal(damageAttributeBonus(4, 2, { twoHanded: true, melee: false }), 4);
  assert.equal(damageAttributeBonus(4, 0, { twoHanded: true, melee: true }), 4);
});

test('Zweiwaffenstil: the second weapon costs at most the key value', () => {
  assert.equal(secondWeaponCost(2, 1, true), 1);
  assert.equal(secondWeaponCost(2, 1, false), 2);
  assert.equal(secondWeaponCost(1, 1, true), 1);
  assert.equal(secondWeaponCost(2, 0, true), 2);
});

test('Adlerauge: the price is the armor class of the target', () => {
  assert.equal(manaFromArmorClass(17), 17);
  assert.equal(manaFromArmorClass(null), null);
  assert.equal(manaFromArmorClass(-3), 0);
});
