/**
 * The "Ressource einsetzen" of a Class/Species/Talent ability of the type "once": the ability turns a
 * resource (a custom resource such as Heilkraft, see helpers/resourceDefinitions.mjs) into an effect, or
 * Mana into the resource (helpers/abilityRolls.mjs#useResourceAbility). Shared by the Class/Species
 * ability entries and the Talent's own ability (prefixed "ability", see data/abilityOnce.mjs).
 *
 * - kind: "none"; "heal" (the user chooses an amount, spends that many points and gets a "Heal" button
 *   for it - or picks one of the cures); "manaToResource" (the user chooses an amount of Mana and
 *   gets as many points).
 * - resource: the abbreviation (or name) of the custom resource.
 * - cures: for "heal", extra effects with a fixed price, one per line as "Name=Cost"
 *   ("Einfache Krankheit=5").
 */

export const RESOURCE_USE_KINDS = Object.freeze(["none", "heal", "manaToResource"]);

/**
 * @param {object} fields   foundry.data.fields
 * @return {foundry.data.fields.SchemaField}
 */
export function buildResourceUseField(fields) {
  return new fields.SchemaField({
    kind: new fields.StringField({ required: true, blank: false, initial: "none", choices: RESOURCE_USE_KINDS }),
    resource: new fields.StringField({ required: true, blank: true, initial: "" }),
    cures: new fields.StringField({ required: true, blank: true, initial: "" }),
  });
}

/** The blank values of the field (a Class's spelled-out default entries need them). */
export const RESOURCE_USE_DEFAULTS = Object.freeze({ kind: "none", resource: "", cures: "" });
