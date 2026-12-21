/**
 * The melee reach of a weapon with the Strahl abilities of its wielder (Schwertstrahl, Axtstrahl, Lanzenstrahl) - pure, so it can be
 * tested; helpers/weaponProperties.mjs adds the distance check.
 */

/** The distance (m) up to which an attack counts as a melee attack. */
export const MELEE_RANGE = 2;

/**
 * The melee reach of a weapon: its own (Reach value, or 2m times 2 for Long / 3 for Very Long, at least 2m) and the extended one
 * of its wielder's Strahl abilities (system.weaponReachMultiplier.<skill> times the own reach, or system.weaponReachFixed.<skill> if
 * higher). A Ranged weapon has none.
 * @param {Actor|null} actor
 * @param {object} weaponSystem   The weapon's system data (effectiveProperties, weaponType).
 * @return {{base: number, extended: number}|null}
 */
export function getWeaponReach(actor, weaponSystem) {
  if (!weaponSystem) return null;
  const find = key => (weaponSystem.effectiveProperties ?? []).find(entry => entry.property === key);
  if (find('ranged')) return null;
  const reach = Number(find('reach')?.value) || 0;
  const rangeFactor = find('veryLong') ? 3 : (find('long') ? 2 : 1);
  const base = Math.max(reach, MELEE_RANGE * rangeFactor);
  const skill = weaponSystem.weaponType;
  const factor = Math.max(1, Number(actor?.system?.weaponReachMultiplier?.[skill]) || 1);
  const fixed = Math.max(0, Number(actor?.system?.weaponReachFixed?.[skill]) || 0);
  return { base, extended: Math.max(base, base * factor, fixed) };
}
