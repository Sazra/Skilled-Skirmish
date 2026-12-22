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
 * - dieFaces: 0 = flat damage (perMana per Mana). Above 0 the extra damage is dice instead: every
 *   manaPerDie Mana buy "perMana" dice with this many faces (Zerschmettern: 5 Mana = 1d8).
 * - manaPerDie: the Mana that buys one step of dice (only with dieFaces).
 * - manaStep: flat boosts only - Mana is spent in steps of this many, each step gives perMana (Verlängerter Angriff: 4
 *   Mana = 6m).
 * - patronElement: the damage type is the element of the user's Patron (a choice if the Patron has
 *   several); without a Patron it is the damage type of the attack.
 * - gainResource: the abbreviation of a custom resource the user gets as many points of as the extra
 *   damage the boost rolls (Zerschmettern gives Heilkraft); blank = none. Skipped if the user has no such resource.
 * - costResource: the abbreviation of a custom resource paid instead of Mana (Blutmagie: BP); blank = Mana.
 *   The prompt, the maximum and the dice steps then count points of that resource.
 * - stacking: owning the ability several times (same name, e.g. Zerschmettern of Paladin and
 *   Tempelritter) multiplies the dice per step and adds up the maximum Mana.
 */

/** The attack kinds a Mana-Verstärkung can apply to, with the extra-damage keys they set. */
export const MANA_BOOST_TARGETS = Object.freeze({
  unarmedOrInfusion: ['system.extraDamage.martialArts', 'system.extraDamage.infusionWeapons'],
  martialArts: ['system.extraDamage.martialArts'],
  weapons: ['system.extraDamage.weapons'],
  rangedWeapons: ['system.extraDamage.rangedWeapons'],
  martialArtsAndWeapons: ['system.extraDamage.martialArts', 'system.extraDamage.weapons'],
  weaponsAll: ['system.extraDamage.weaponsAll'],
  allDamage: ['system.extraDamage.weapons', 'system.extraDamage.martialArts', 'system.extraDamage.spells'],
  // Only attacks with one weapon skill (the Meister-Fähigkeit of the Axt-/Keulen-/Lanzen-/Schwertmeister).
  weaponAxe: ['system.extraDamage.weaponSkills.axe'],
  weaponBluntWeapon: ['system.extraDamage.weaponSkills.bluntWeapon'],
  weaponPolearms: ['system.extraDamage.weaponSkills.polearms'],
  weaponSword: ['system.extraDamage.weaponSkills.sword'],
  // Not damage: metres of extra reach of the next weapon attack (Verlängerter Angriff).
  weaponReach: ['system.weaponReachBonus'],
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
    dieFaces: new fields.NumberField({ required: true, integer: true, min: 0, initial: 0 }),
    manaPerDie: new fields.NumberField({ required: true, integer: true, min: 1, initial: 5 }),
    manaStep: new fields.NumberField({ required: true, integer: true, min: 1, initial: 1 }),
    patronElement: new fields.BooleanField({ initial: false }),
    stacking: new fields.BooleanField({ initial: false }),
    gainResource: new fields.StringField({ required: true, blank: true, initial: "" }),
    costResource: new fields.StringField({ required: true, blank: true, initial: "" }),
  });
}

/** The blank values of the field (a Class's spelled-out default entries need them). */
export const MANA_BOOST_DEFAULTS = Object.freeze({ enabled: false, perMana: "1", maxFormula: "", target: "unarmedOrInfusion", replaces: "", perManaReplacing: "", dieFaces: 0, manaPerDie: 5, manaStep: 1, patronElement: false, stacking: false, gainResource: "", costResource: "" });
