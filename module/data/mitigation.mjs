/**
 * The setting of a damage mitigation (helpers/damageMitigation.mjs): which
 * incoming damage is reduced, how, and by what - usable by anything that can
 * reduce damage (today the "mitigate" effect of a triggered ability, see
 * data/abilityOnce.mjs#reaction; later also passive abilities or effects).
 *
 * - mode: "negate" (the damage is averted completely), "flat" (reduced by the
 *   amount) or "percent" (reduced by the amount in percent).
 * - amount: a formula for flat/percent: dice, "L" (level), "@attributes.dex.mod",
 *   "@skills.martialArts" and - with a bound item - "@item.materialBonus"
 *   (the item's Material bonus, as on its sheet).
 * - damageTypes: only these damage types are reduced (none = all).
 * - itemType: "none", or "weapon"/"armor": the mitigation needs an equipped
 *   item of that type, which supplies "@item.*" and loses durability.
 * - weaponTypes / armorTypes: which items of that type count (none = all).
 * - properties: effective item properties the item needs (comma separated, all).
 * - durabilityLoss: durability the item loses per use (with Durability on).
 * - zeroNote: a note for the chat card if no damage is left.
 * - payMana: the user chooses how much Mana to sacrifice when using it (at most what the user has); the amount
 *   formula can use "@mana" for it ("2 * @mana", Klingenschild).
 *
 * @param {object} fields   foundry.data.fields
 * @param {object} requiredInteger
 * @return {foundry.data.fields.SchemaField}
 */
export function buildMitigationField(fields, requiredInteger) {
  return new fields.SchemaField({
    mode: new fields.StringField({ required: true, blank: false, initial: "flat", choices: ["negate", "flat", "percent"] }),
    amount: new fields.StringField({ required: true, blank: true, initial: "" }),
    damageTypes: new fields.ArrayField(new fields.StringField({ required: true, blank: false })),
    itemType: new fields.StringField({ required: true, blank: false, initial: "none", choices: ["none", "weapon", "armor"] }),
    weaponTypes: new fields.ArrayField(new fields.StringField({ required: true, blank: false })),
    armorTypes: new fields.ArrayField(new fields.StringField({ required: true, blank: false })),
    properties: new fields.StringField({ required: true, blank: true, initial: "" }),
    durabilityLoss: new fields.NumberField({ ...requiredInteger, initial: 1, min: 0 }),
    zeroNote: new fields.StringField({ required: true, blank: true, initial: "" }),
    payMana: new fields.BooleanField({ initial: false }),
  });
}

/** The blank values of that field (see data/abilityOnce.mjs#REACTION_DEFAULTS). */
export const MITIGATION_DEFAULTS = Object.freeze({
  mode: "flat", amount: "", damageTypes: Object.freeze([]), itemType: "none", weaponTypes: Object.freeze([]),
  armorTypes: Object.freeze([]), properties: "", durabilityLoss: 1, zeroNote: "", payMana: false,
});
