/**
 * Custom resources (Heilkraft, Seelenenergie, Glaube, ...) in the abilities of a Class/Species/Talent
 * of the type "once". Shared by the Class/Species ability entries and the Talent's own ability
 * (prefixed "ability", see data/abilityOnce.mjs).
 *
 * resourceUse - the ability turns a resource into an effect, or Mana into the resource
 * (helpers/abilityRolls.mjs#useResourceAbility):
 * - kind: "none"; "heal" (a "Heal" button with Life), "damage" (a damage button of one damage type),
 *   "barrier" (a button granting Barrier) - for all three the user chooses how many points to spend
 *   and the effect is points x rate (or one of the fixed-price cures); "manaToResource" (the user
 *   chooses an amount of Mana and gets Mana x rate points); "resourceToMana" (spent points give
 *   points x rate Mana back to the user); "manaToLife" (no resource: Mana x rate Life as a heal
 *   button); "healHitDice" (a heal button that rolls points x rate hit dice - Regeneration dice -
 *   of whoever is healed); "cure" (only the fixed-price cures below); "restoreRegen" (points x rate
 *   Regeneration charges - Trefferwürfel - back); "healNegativeLife" (a heal button for points x rate
 *   Negative Life); "freeSpell" (the user casts a spell they know without paying Mana: the points spent
 *   are the spell's level, the spell's own AP cost stays - helpers/abilityRolls.mjs#useFreeSpellAbility).
 * - resource: the abbreviation (or name) of the custom resource.
 * - rate: a formula (decimals allowed, "L" = the level): the effect per point spent, or for
 *   "manaToResource" the points gained per Mana. Blank = 1. With dice ("1d4", "1d(4+2*min(floor(L/6),4))")
 *   every point rolls them: the points x dice, rolled when used.
 * - damageType: for "damage": a damage type; blank = an element of the user's Patron; "known" = the elements of
 *   the simple magic schools the user has at least on level 1 (Kampfalchemist: Elementare Bombe).
 * - bonus: for "damage": a formula added once to the damage ("@school" = the user's level in the chosen element's
 *   magic school, "@lvl", "@attributes.wil.mod", "@skills.<skill>").
 * - saveDc: for "damage": a formula; with it the chat card names a saving throw DC (half the damage on a success)
 *   of the attribute saveAttribute. Nothing is rolled for the targets.
 * - "gain" (no dialog): the ability gives its user `rate` points of the resource (a formula, "@skills.alchemy * 2"),
 *   paid by the ability's own cost - Essenz erschaffen (IE).
 * - "fullHeal" (no resource, no dialog): the user's Life is set to its maximum (the Negative Life stays as it is) and the
 *   status effects that are not permanent (Wunden and effects from items stay) end - Zweiter Wind (Krieger).
 * - "infuseWeapon" (no resource): a dagger or sword gets an elemental infusion until the next rest
 *   (helpers/bladeInfusion.mjs) - Klingentänzer Infusion.
 * - cures: for "heal", extra effects with a fixed price, one per line as "Name=Cost"
 *   ("Einfache Krankheit=5"); they only post a note in the chat.
 *
 * resourceCost - the resource is a price of the ability, paid on top of its AP/RP/Mana cost:
 * - resource: the abbreviation (or name); blank = no such price.
 * - amount: a formula for the points ("1", "L / 2").
 */

export const RESOURCE_USE_KINDS = Object.freeze(["none", "heal", "damage", "barrier", "manaToResource", "resourceToMana", "manaToLife", "healHitDice", "cure", "restoreRegen", "healNegativeLife", "freeSpell", "absorbLife", "gain", "fullHeal", "infuseWeapon"]);

/**
 * @param {object} fields   foundry.data.fields
 * @return {foundry.data.fields.SchemaField}
 */
export function buildResourceUseField(fields) {
  return new fields.SchemaField({
    kind: new fields.StringField({ required: true, blank: false, initial: "none", choices: RESOURCE_USE_KINDS }),
    resource: new fields.StringField({ required: true, blank: true, initial: "" }),
    rate: new fields.StringField({ required: true, blank: true, initial: "1" }),
    damageType: new fields.StringField({ required: true, blank: true, initial: "" }),
    cures: new fields.StringField({ required: true, blank: true, initial: "" }),
    bonus: new fields.StringField({ required: true, blank: true, initial: "" }),
    saveDc: new fields.StringField({ required: true, blank: true, initial: "" }),
    saveAttribute: new fields.StringField({ required: true, blank: true, initial: "" }),
  });
}

/**
 * @param {object} fields   foundry.data.fields
 * @return {foundry.data.fields.SchemaField}
 */
export function buildResourceCostField(fields) {
  return new fields.SchemaField({
    resource: new fields.StringField({ required: true, blank: true, initial: "" }),
    amount: new fields.StringField({ required: true, blank: true, initial: "1" }),
  });
}

/** The blank values of the fields (a Class's spelled-out default entries need them). */
export const RESOURCE_USE_DEFAULTS = Object.freeze({ kind: "none", resource: "", rate: "1", damageType: "", cures: "", bonus: "", saveDc: "", saveAttribute: "" });
export const RESOURCE_COST_DEFAULTS = Object.freeze({ resource: "", amount: "1" });
