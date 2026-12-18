/**
 * How many charges of each general resource (CONFIG.SKSK.chargeResources: Meditation, Regeneration, Inspiration,
 * Adrenalin, Luck) a Pause (helpers/rest.mjs) gives back.
 *
 * Every resource has a default amount per Pause tier (Erholungspause, Anpassungspause, Genesungspause) and an
 * amount per full hour spent in a Pause ("perHour"). An Actor's Active Effects change them with the keys
 * `system.chargeRestoreBonus.<resource>.<erholung|anpassung|genesung|perHour>` (added to the default; 999 = all
 * charges). A higher tier always restores at least what the lower tiers restore, tiers do not add up
 * (Genesungspause: 2 + 2 * Meditation level, not that plus the Anpassungspause amount). The "per hour" amount
 * comes on top of the tier's amount.
 */

import { getActorSkillLevel } from './skills.mjs';

export const CHARGE_RESTORE_TIERS = ['erholung', 'anpassung', 'genesung'];

/** The keys of one resource's restore settings (the tiers and "per hour of Pause"). */
export const CHARGE_RESTORE_KEYS = [...CHARGE_RESTORE_TIERS, 'perHour'];

/** An amount so high that it always means "all charges". */
export const CHARGE_RESTORE_FULL = 999;

const none = () => 0;
const full = () => CHARGE_RESTORE_FULL;
const conMod = actor => actor.system.attributes?.con?.baseMod ?? 0;

/** The default restore settings: functions of the Actor (the resource's own level, modifiers, ...). */
export const CHARGE_RESTORE_DEFAULTS = {
  meditation: {
    erholung: none,
    anpassung: actor => getActorSkillLevel(actor, 'meditation') + 1,
    genesung: actor => 2 + getActorSkillLevel(actor, 'meditation') * 2,
    perHour: none,
  },
  regeneration: {
    erholung: none,
    anpassung: none,
    genesung: actor => Math.min(1 + conMod(actor), actor.system.resources.level.value),
    perHour: none,
  },
  inspiration: { erholung: none, anpassung: full, genesung: full, perHour: none },
  adrenalin: { erholung: none, anpassung: full, genesung: full, perHour: none },
  luck: { erholung: none, anpassung: full, genesung: full, perHour: none },
};

/**
 * The amount of charges a Pause gives back to one resource (before the cap of its maximum).
 * @param {Actor} actor
 * @param {string} resource   A CONFIG.SKSK.chargeResources key.
 * @param {string|null} tier   The Pause's tier ("erholung", "anpassung", "genesung"), null = no Pause at all.
 * @param {number} hours   The hours spent in the Pause (only whole hours count for the "per hour" amount).
 * @return {number}
 */
export function computeChargeRestore(actor, resource, tier, hours) {
  const defaults = CHARGE_RESTORE_DEFAULTS[resource];
  const tierIndex = CHARGE_RESTORE_TIERS.indexOf(tier);
  if (!defaults || tierIndex < 0) return 0;
  const bonus = actor.system.chargeRestoreBonus?.[resource] ?? {};
  let amount = 0;
  for (const key of CHARGE_RESTORE_TIERS.slice(0, tierIndex + 1)) {
    amount = Math.max(amount, defaults[key](actor) + (bonus[key] ?? 0));
  }
  amount += Math.floor(Math.max(0, hours)) * (defaults.perHour(actor) + (bonus.perHour ?? 0));
  // Meister der einfachen Kleidung: a Pause gives back more Meditationswürfel (system.meditationRestoreMultiplier).
  if (resource === 'meditation') amount *= Math.max(1, Number(actor.system.meditationRestoreMultiplier) || 1);
  return Math.max(0, Math.round(amount));
}
