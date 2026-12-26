/**
 * The "Waffenangriff" of a Class/Species/Talent ability of the type "once": the ability makes one or
 * several normal weapon attacks (helpers/actions.mjs#rollWeaponItem) with special rules - Barrage,
 * Durchschuss, Herzschuss (helpers/abilityRolls.mjs#useWeaponAttackAbility). Shared by the Class/Species
 * ability entries and the Talent's own ability (prefixed "ability", see data/abilityOnce.mjs).
 *
 * - enabled: the ability is a weapon attack (it has no linked spell then).
 * - weaponKind: "ranged" = only equipped weapons with the Ranged property, "melee" = equipped weapons without it,
 *   "any" = every equipped weapon,
 *   "martialArts" = the actor's own Martial Arts attacks (Leerenschläger Mutation: unarmed attacks).
 * - perTarget: one attack per targeted creature, each rolled separately against its own target (Ranger Wirbelwindangriff,
 *   Salve); attacksFormula is not used then.
 * - noCrit: none of the attacks can hit critically.
 * - fpOnce: the whole use gives skill points once (the attack once, a kill once) instead of per attack (Pfeil des Windsängers).
 * - autoHit: no attack roll, the attack always hits (Durchschuss).
 * - attacksFormula: how many attacks, a formula like the charges formula ("1", "@attributes.dex.mod").
 *   With several equipped weapons the attacks alternate between them.
 * - payWeaponAp: the AP of the weapon (its own "use" cost) are paid on top of the ability's AP, once per attack.
 * - hitBonusStep (martialArts only, Kratz-Fu): every hit raises the attack bonus of the following attacks by this
 *   much; needs exactly one target.
 * - damageStep: the damage of every further targeted creature is lower by this much per creature before it,
 *   the creatures sorted by their distance (Durchschuss: 1). 0 = off.
 * - save: a saving throw of the target after a hit - the attack is then not applied automatically but
 *   offers a "Rettungswurf" button: on a failed save the target dies (failKills: Life and Negative Life
 *   0), on a success it takes successMultiplier x the damage (Herzschuss: DC 16 Konstitution, x3).
 * - sprint: a Sturmangriff (Breche die Linie, helpers/sprintAttack.mjs): the user says how far it moved, at most
 *   speedFactor x its walking speed (0 = no limit). `damage` (a formula with "@distance") is added to the damage; the
 *   target makes a saving throw of `attribute` against `dc` or gets the status - whether the attack hits or not.
 */

export const WEAPON_ATTACK_KINDS = Object.freeze(["ranged", "melee", "any", "martialArts"]);

/**
 * @param {object} fields   foundry.data.fields
 * @return {foundry.data.fields.SchemaField}
 */
export function buildWeaponAttackField(fields) {
  return new fields.SchemaField({
    enabled: new fields.BooleanField({ initial: false }),
    weaponKind: new fields.StringField({ required: true, blank: false, initial: "ranged", choices: WEAPON_ATTACK_KINDS }),
    autoHit: new fields.BooleanField({ initial: false }),
    noCrit: new fields.BooleanField({ initial: false }),
    fpOnce: new fields.BooleanField({ initial: false }),
    perTarget: new fields.BooleanField({ initial: false }),
    payWeaponAp: new fields.BooleanField({ initial: false }),
    attacksFormula: new fields.StringField({ required: true, blank: true, initial: "1" }),
    damageStep: new fields.NumberField({ required: true, integer: true, min: 0, initial: 0 }),
    hitBonusStep: new fields.NumberField({ required: true, integer: true, min: 0, initial: 0 }),
    save: new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      attribute: new fields.StringField({ required: true, blank: false, initial: "con" }),
      dc: new fields.NumberField({ required: true, integer: true, min: 0, initial: 16 }),
      failKills: new fields.BooleanField({ initial: true }),
      successMultiplier: new fields.NumberField({ required: true, integer: true, min: 1, initial: 3 }),
    }),
    sprint: new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      speedFactor: new fields.NumberField({ required: true, nullable: false, min: 0, initial: 2 }),
      damage: new fields.StringField({ required: true, blank: true, initial: "@distance" }),
      status: new fields.StringField({ required: true, blank: true, initial: "prone" }),
      attribute: new fields.StringField({ required: true, blank: false, initial: "str" }),
      dc: new fields.StringField({ required: true, blank: true, initial: "@distance" }),
    }),
  });
}

/** The blank values of the field (a Class's spelled-out default entries need them). */
export const WEAPON_ATTACK_DEFAULTS = Object.freeze({
  enabled: false, weaponKind: "ranged", autoHit: false, noCrit: false, fpOnce: false, perTarget: false, payWeaponAp: false, attacksFormula: "1", damageStep: 0, hitBonusStep: 0,
  save: Object.freeze({ enabled: false, attribute: "con", dc: 16, failKills: true, successMultiplier: 3 }),
  sprint: Object.freeze({ enabled: false, speedFactor: 2, damage: "@distance", status: "prone", attribute: "str", dc: "@distance" }),
});
