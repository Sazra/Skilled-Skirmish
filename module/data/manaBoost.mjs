/**
 * The "Mana-Verstärkung" of a Class/Species/Talent ability of the type "once": on use the player
 * chooses an amount X of Mana, pays it, and the next attack of the chosen kind deals extra damage
 * depending on X (helpers/manaBoost.mjs). Shared by the Class/Species ability entries and the
 * Talent's own ability (prefixed "ability", see data/abilityOnce.mjs).
 *
 * - enabled: the ability is a Mana-Verstärkung (it has no linked spell then).
 * - perMana: the extra damage per Mana - a formula like the charges formula ("1", "2", "L / 5").
 * - maxFormula: the most Mana one use may spend - a formula ("@attributes.wil.mod * L / 2"); blank = no
 *   limit besides the available Mana.
 * - target: which attacks the extra damage applies to (see MANA_BOOST_TARGETS).
 * - replaces: the name of another ability this one replaces (Tödliche Angriffe replaces Magische
 *   Angriffe): that ability cannot be used while this one counts.
 * - perManaReplacing: the extra damage per Mana (a formula) used instead of perMana while the replaced
 *   ability is owned; blank = no change.
 */

/** The attack kinds a Mana-Verstärkung can apply to, with the extra-damage keys they set. */
export const MANA_BOOST_TARGETS = Object.freeze({
  unarmedOrInfusion: ['system.extraDamage.martialArts', 'system.extraDamage.infusionWeapons'],
  martialArts: ['system.extraDamage.martialArts'],
  weapons: ['system.extraDamage.weapons'],
  martialArtsAndWeapons: ['system.extraDamage.martialArts', 'system.extraDamage.weapons'],
  weaponsAll: ['system.extraDamage.weaponsAll'],
});

/**
 * @param {object} fields   foundry.data.fields
 * @return {foundry.data.fields.SchemaField}
 */
export function buildManaBoostField(fields) {
  return new fields.SchemaField({
    enabled: new fields.BooleanField({ initial: false }),
    perMana: new fields.StringField({ required: true, blank: true, initial: "1" }),
    maxFormula: new fields.StringField({ required: true, blank: true, initial: "" }),
    target: new fields.StringField({ required: true, blank: false, initial: "unarmedOrInfusion", choices: Object.keys(MANA_BOOST_TARGETS) }),
    replaces: new fields.StringField({ required: true, blank: true, initial: "" }),
    perManaReplacing: new fields.StringField({ required: true, blank: true, initial: "" }),
  });
}

/** The blank values of the field (a Class's spelled-out default entries need them). */
export const MANA_BOOST_DEFAULTS = Object.freeze({ enabled: false, perMana: "1", maxFormula: "", target: "unarmedOrInfusion", replaces: "", perManaReplacing: "" });
