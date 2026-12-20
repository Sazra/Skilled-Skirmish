/**
 * The percent damage reduction (Active Effect targets system.damageReductionPercentPhysical / ...Magical /
 * system.damageReductionPercent.<type>): every matching reduction multiplies the damage with (1 - percent / 100), on top of
 * (multiplied with) Resistance and Weakness. Aether (true damage) is never reduced. Pure, no Foundry access.
 */

/** The damage types counted as physical. */
export const PHYSICAL_DAMAGE_TYPES = ['blunt', 'sharp', 'piercing'];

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
