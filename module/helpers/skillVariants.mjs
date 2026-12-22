/**
 * The effect keys of single skill roll variants (Schloss knacken, Taschendiebstahl, Falle stellen, ...):
 * system.skillVariantBonus.<variant>, system.skillVariantAdvantage.<variant> (helpers/rollRecommendation.mjs),
 * system.skillVariantFumbleIgnored.<variant> and system.trapDcFromSkills. Used by the roll itself
 * (helpers/skillRolls.mjs) and by its repetition (helpers/luck.mjs).
 */

import { getActorSkillLevel } from './skills.mjs';
import { SKILL_VARIANT_KEYS, computeTrapDcs } from './rogueRules.mjs';

/**
 * @param {string|null|undefined} trigger   The trigger of a chosen skill roll variant.
 * @return {string|null}   The variant key, if it has effect keys of its own.
 */
export function skillVariantKey(trigger) {
  return SKILL_VARIANT_KEYS.includes(trigger) ? trigger : null;
}

/**
 * A critical failure that does not count for this actor's variant (Universalschlüssel).
 * @param {Actor} actor
 * @param {string|null} variant
 * @param {string|null} criticalType
 * @return {{criticalType: string|null, note: string}}
 */
export function applyVariantFumbleIgnored(actor, variant, criticalType) {
  if (criticalType !== 'failure' || !variant || !((actor.system.skillVariantFumbleIgnored?.[variant] ?? 0) > 0)) {
    return { criticalType, note: '' };
  }
  return { criticalType: null, note: `<div class="sksk-roll-line">${game.i18n.localize('SKSK.Rogue.FumbleIgnored')}</div>` };
}

/**
 * Extra lines of a variant's roll card: the DCs of a complicated trap (Komplizierte Fallen).
 * @param {Actor} actor
 * @param {string|null} variant
 * @return {string}
 */
export function variantNotesHTML(actor, variant) {
  if (variant !== 'trapSet' || !((actor.system.trapDcFromSkills ?? 0) > 0)) return '';
  const dcs = computeTrapDcs({
    dexMod: actor.system.attributes?.dex?.mod ?? 0,
    traps: getActorSkillLevel(actor, 'traps'),
    stealth: getActorSkillLevel(actor, 'stealth'),
  });
  return `<div class="sksk-roll-line">${game.i18n.format('SKSK.Rogue.TrapPerceptionDc', { dc: dcs.perception })}</div>`
    + `<div class="sksk-roll-line">${game.i18n.format('SKSK.Rogue.TrapDisarmDc', { dc: dcs.disarm })}</div>`;
}
