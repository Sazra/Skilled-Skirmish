/**
 * The pure rules of the Dark magic spells (no Foundry documents), see helpers/darkSpells.mjs.
 */

/**
 * "large:1.5; huge:2" → {large: 1.5, huge: 2}.
 * @param {string} text
 * @return {Object<string, number>}
 */
export function parseSizeFactors(text) {
  const factors = {};
  for (const part of String(text ?? '').split(';')) {
    const [size, factor] = part.split(':').map(value => value.trim());
    if (size && Number(factor) > 0) factors[size] = Number(factor);
  }
  return factors;
}

/**
 * How far a saving throw was missed (Dunkelspeerregen): at least 1 for a failed one.
 * @param {number} dc
 * @param {number} total
 */
export const failedBy = (dc, total) => Math.max(1, Math.floor(dc - total));

/**
 * What passes through a dark bond. The caster's lost Life (and Negative Life) reaches the target as Aether damage, the
 * Life the target really got back heals the caster.
 * @param {{lifeDelta: number, negativeLifeDelta: number}} change
 * @return {{lost: number, healed: number}}
 */
export function bondShares({ lifeDelta = 0, negativeLifeDelta = 0 } = {}) {
  return {
    lost: Math.max(0, -lifeDelta) + Math.max(0, negativeLifeDelta),
    healed: Math.max(0, lifeDelta) + Math.max(0, -negativeLifeDelta),
  };
}

/**
 * Unheilige Rüstung: with the skill of the worn armor the skill counts twice and gives Dark and Light resistance of its
 * level (at most 5); else +3 AC and resistance 1.
 * @param {{skillLevel: number, naturalArmor: boolean}} armor   skillLevel 0 without worn light/heavy armor.
 * @return {Array<{key: string, value: number}>}
 */
export function armorWardChanges({ skillLevel = 0, naturalArmor = false } = {}) {
  const worn = skillLevel >= 1 && !naturalArmor;
  const resistance = worn ? Math.min(5, Math.floor(skillLevel)) : 1;
  return [
    worn ? { key: 'system.armorSkillDouble', value: 1 } : { key: 'system.customArmorClassBonus', value: 3 },
    { key: 'system.skillLevelBonus.darkResistance', value: resistance },
    { key: 'system.skillLevelBonus.lightResistance', value: resistance },
  ];
}

/**
 * Abschaum: the surcharge of repeated casts after a Pause. A long one clears it, every other hour takes 3 Mana off.
 * @param {number} surcharge
 * @param {{longRest: boolean, hours: number}} pause
 */
export function repeatCostAfterPause(surcharge, { longRest = false, hours = 0 } = {}) {
  if (longRest) return 0;
  return Math.max(0, surcharge - 3 * Math.floor(hours));
}
