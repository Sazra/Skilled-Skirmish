/** The pure rule of a penalty aura (Tyrannische Aura, helpers/rollAura.mjs). */

/**
 * What an aura does to the d20 rolls of a creature, by its level compared with the owner's.
 * @param {number} ownerLevel
 * @param {number} level
 * @param {{lower: number, equal: number, higher: number}} aura
 * @return {number}
 */
export function rollAuraValue(ownerLevel, level, aura) {
  const [own, other] = [Number(ownerLevel) || 0, Number(level) || 0];
  if (other < own) return Number(aura.lower) || 0;
  if (other === own) return Number(aura.equal) || 0;
  return Number(aura.higher) || 0;
}
