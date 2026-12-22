/**
 * The pure rules of the skill "Spruchlose Magie" (magic.chantless): a spell is cast without voice and in 1 AP, each AP saved
 * against the spell's own casting time costs 20 % more Mana. It works with or without the Vocal casting method, but not for
 * Rituals, Bardic Magic and Martial Arts. A casting time of minutes or longer counts as 60 AP per minute. Chant Shortening
 * plays no part. Active Effect keys waive the surcharge (chantlessFreeSchools.<school> / chantlessFreeAll: Schnelle Erde,
 * Meister der Magie).
 */

export const CHANTLESS_MANA_PERCENT_PER_AP = 20;
export const CHANTLESS_AP_PER_MINUTE = 60;
export const CHANTLESS_EXCLUDED_SCHOOLS = Object.freeze(['bardic', 'martialArts']);
const MINUTES_PER_UNIT = Object.freeze({ minutes: 1, hours: 60, days: 1440 });

/**
 * Whether a spell can be cast with Spruchlose Magie at all.
 * @param {object} spell   A spell's system data.
 * @param {{level?: number, school?: string, eligible?: boolean, ritualCast?: boolean}} [context]   level: the caster's skill
 *   level of Spruchlose Magie; school: the spell's school key; eligible: the caster meets the spell's prerequisites (AP can
 *   only be reduced then); ritualCast: the spell is cast as a Ritual.
 * @return {boolean}
 */
export function chantlessPossible(spell, { level = 0, school = '', eligible = true, ritualCast = false } = {}) {
  if (level < 1 || !eligible || ritualCast) return false;
  if (spell?.castingMethods?.ritual) return false;
  return !CHANTLESS_EXCLUDED_SCHOOLS.includes(school);
}

/**
 * The AP the chantless cast saves against the spell's own casting time (the surcharge is based on it). Nothing is saved for a
 * reaction-only spell, a spell whose AP cannot be reduced, or an off-turn cast that pays the spell's own RP cost.
 * @param {object} spell
 * @param {{variableAp?: number|null, offTurn?: boolean}} [context]
 * @return {number}
 */
export function chantlessSavedAp(spell, { variableAp = null, offTurn = false } = {}) {
  const unit = spell.apCostUnit ?? 'ap';
  if (unit === 'rp' || spell.apCostFixed) return 0;
  let original;
  if (unit === 'ap') {
    if (offTurn && (spell.rpCost ?? 0) > 0) return 0;
    original = spell.apCostVariable
      ? Math.max(spell.apCostMin ?? 0, Number(variableAp ?? spell.variableApPaid ?? 0) || 0)
      : (spell.apCost ?? 1);
  } else {
    original = Math.max(1, spell.apCost ?? 1) * (MINUTES_PER_UNIT[unit] ?? 1) * CHANTLESS_AP_PER_MINUTE;
  }
  return Math.max(0, original - 1);
}

/**
 * Whether the caster pays no surcharge for chantless spells of this school.
 * @param {object|undefined} actorSystem
 * @param {string} school
 * @return {boolean}
 */
export function isChantlessFree(actorSystem, school) {
  return (actorSystem?.chantlessFreeAll ?? 0) > 0 || (actorSystem?.chantlessFreeSchools?.[school] ?? 0) > 0;
}

/**
 * @param {number} savedAp
 * @param {boolean} free
 * @return {number}   The Mana surcharge in percent.
 */
export function chantlessSurchargePercent(savedAp, free) {
  return free ? 0 : Math.max(0, savedAp) * CHANTLESS_MANA_PERCENT_PER_AP;
}
