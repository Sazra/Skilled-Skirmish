/**
 * The melee reach of a weapon with the Strahl abilities of its wielder (Schwertstrahl, Axtstrahl, Lanzenstrahl) - pure, so it can be
 * tested; helpers/weaponProperties.mjs adds the distance check.
 */
import { enchantRangeBonus } from './spellActionRules.mjs';

/** The distance (m) up to which an attack counts as a melee attack. */
export const MELEE_RANGE = 2;

/**
 * The metres a weapon spell on this weapon adds to its reach or range (Windwaffe); the longest of several counts.
 * @param {Actor|null} actor
 * @param {object} weaponSystem
 * @param {number} base   The own reach or range in metres.
 * @return {number}
 */
export function weaponSpellRange(actor, weaponSystem, base) {
  const weaponId = weaponSystem?.parent?.id;
  if (!weaponId) return 0;
  let best = 0;
  for (const effect of actor?.effects ?? []) {
    const enchant = effect.flags?.sksk?.enchant;
    if (!enchant || enchant.weaponId !== weaponId || effect.disabled || effect.duration?.expired) continue;
    best = Math.max(best, enchantRangeBonus(base, enchant.rangePercent, enchant.rangeMin));
  }
  return best;
}

/**
 * The melee reach of a weapon: its own (Reach value, or 2m times 2 for Long / 3 for Very Long, at least 2m) and the extended one
 * of its wielder's Strahl abilities (system.weaponReachMultiplier.<skill> times the own reach, or system.weaponReachFixed.<skill> if
 * higher). system.weaponReachBonus (Verlängerter Angriff) adds its metres to both - the whole reach deals full damage.
 * A Ranged weapon has none.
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
  const bonus = Math.max(0, Number(actor?.system?.weaponReachBonus) || 0) + weaponSpellRange(actor, weaponSystem, base);
  return { base: base + bonus, extended: Math.max(base, base * factor, fixed) + bonus, ...(bonus ? { bonus } : {}) };
}
