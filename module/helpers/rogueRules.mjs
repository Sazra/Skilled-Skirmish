/**
 * The pure rules of the Schurken classes (Meisterdieb, Meister des Hinterhalts): no Foundry globals, see
 * tests/package8.test.mjs.
 */

/**
 * The skill roll variants (helpers/skillRolls.mjs#SKILL_ROLL_VARIANTS) that have their own effect keys
 * (system.skillVariantBonus / skillVariantAdvantage / skillVariantFumbleIgnored).
 */
export const SKILL_VARIANT_KEYS = Object.freeze(['lockPicked', 'pickpocket', 'trapSet', 'trapDisarmed']);

/**
 * The DCs of a trap set by a creature with Komplizierte Fallen.
 * @param {{dexMod: number, traps: number, stealth: number}} values   Skill levels and the dexterity modifier.
 * @return {{perception: number, disarm: number}}
 */
export function computeTrapDcs({ dexMod, traps, stealth }) {
  return { perception: 10 + dexMod + traps + stealth, disarm: 10 + dexMod + traps * 2 };
}

/**
 * The DC of selling something above its value (Schlangenzunge): 10, plus 1 for every started step of `step` percent.
 * @param {number} percent   How far above the value, in percent.
 * @param {number} step      Percent per point of the DC.
 * @return {number}
 */
export function computeSaleDc(percent, step) {
  return 10 + Math.ceil(Math.max(0, Number(percent) || 0) / Math.max(1, Number(step) || 1));
}
