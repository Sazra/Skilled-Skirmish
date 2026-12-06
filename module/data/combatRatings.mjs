import { COMBAT_RATING_TIERS } from "../helpers/combatRatings.mjs";

/**
 * The "Kampfstärke" ratings a Class/Species/Talent item gives (see helpers/
 * combatRatings.mjs for how they combine, helpers/combatStrength.mjs for
 * how an actor's own strength is computed from them): a list of one grade
 * per attribute or skill. "target" is "attr:<key>" (CONFIG.SKSK.attributes)
 * or "skill:<key>" (CONFIG.SKSK.skills); "tier" one of COMBAT_RATING_TIERS.
 * Purely informational - nothing in the game rules reads these.
 * @param {object} fields   foundry.data.fields
 * @return {foundry.data.fields.ArrayField}
 */
export function buildCombatRatingsField(fields) {
  return new fields.ArrayField(new fields.SchemaField({
    target: new fields.StringField({ required: true, blank: false, initial: "attr:str" }),
    tier: new fields.StringField({ required: true, blank: false, initial: "advantage", choices: COMBAT_RATING_TIERS }),
  }));
}
