/**
 * The pure rules of the weapon styles of the Samurai (Waffenstil) and the Scharfschütze, kept apart so they can be tested.
 */

/**
 * The attribute bonus of a weapon's damage. Zweihandstil (key system.weaponDamageAttributeFactor): a melee weapon held with two hands
 * counts the bonus that many times, for the damage only.
 * @param {number} bonus   The attribute bonus.
 * @param {number} factor   The key's value (0 = off).
 * @param {{twoHanded?: boolean, melee?: boolean}} weapon   How the weapon is held.
 * @return {number}
 */
export function damageAttributeBonus(bonus, factor, { twoHanded = false, melee = true } = {}) {
  const times = Math.floor(Number(factor) || 0);
  return times > 1 && twoHanded && melee ? bonus * times : bonus;
}

/**
 * The AP an attack with a weapon costs. Zweiwaffenstil (key system.secondWeaponApCostMax): an attack with the second weapon of two
 * one-handed weapons costs at most that many AP.
 * @param {number} cost   The weapon's own AP cost.
 * @param {number} max   The key's value (0 = off).
 * @param {boolean} secondWeapon   It is the second weapon of a pair.
 * @return {number}
 */
export function secondWeaponCost(cost, max, secondWeapon) {
  const limit = Math.floor(Number(max) || 0);
  return limit > 0 && secondWeapon ? Math.min(cost, limit) : cost;
}

/**
 * The Mana a reaction costs when the price is the armor class of the target (Adlerauge).
 * @param {number|null|undefined} armorClass   The target's armor class (null = no target known).
 * @return {number|null}   null = no such price.
 */
export function manaFromArmorClass(armorClass) {
  return Number.isFinite(armorClass) ? Math.max(0, Math.floor(armorClass)) : null;
}
