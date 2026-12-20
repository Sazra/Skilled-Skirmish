/**
 * The percent damage reduction (Active Effect targets system.damageReductionPercentPhysical / ...Magical /
 * system.damageReductionPercent.<type>): every matching reduction multiplies the damage with (1 - percent / 100), on top of
 * (multiplied with) Resistance and Weakness. Aether (true damage) is never reduced. Pure, no Foundry access.
 */

/** The damage types counted as physical. */
export const PHYSICAL_DAMAGE_TYPES = ['blunt', 'sharp', 'piercing'];

/**
 * The factor of the damage reduction by size (system.sizeDamageReductionPercent): physical damage is reduced by that many percent
 * for every size category the defender is larger than the attacker, multiplied with itself per category.
 * @param {number} percentPerStep
 * @param {number} defenderSize   Index of the defender's size category.
 * @param {number} attackerSize   Index of the attacker's size category.
 * @param {string} damageType
 * @return {number}   1 = no reduction.
 */
export function sizeReductionFactor(percentPerStep, defenderSize, attackerSize, damageType) {
  if (!PHYSICAL_DAMAGE_TYPES.includes(damageType)) return 1;
  const steps = Math.max(0, defenderSize - attackerSize);
  const percent = Math.max(0, Math.min(100, Number(percentPerStep) || 0));
  return steps > 0 && percent > 0 ? Math.pow(1 - percent / 100, steps) : 1;
}

/**
 * The factor the damage of one type is multiplied with because of the percent reductions.
 * @param {{damageReductionPercentPhysical?: number, damageReductionPercentMagical?: number, damageReductionPercent?: Object<string, number>}|null} system   The actor's system data.
 * @param {string} damageType
 * @return {number}   1 = no reduction, 0 = no damage left.
 */
export function percentReductionFactor(system, damageType) {
  if (!system || damageType === 'aether') return 1;
  const group = PHYSICAL_DAMAGE_TYPES.includes(damageType) ? system.damageReductionPercentPhysical : system.damageReductionPercentMagical;
  const factor = value => Math.max(0, 1 - Math.min(100, Number(value) || 0) / 100);
  return factor(group) * factor(system.damageReductionPercent?.[damageType]);
}
