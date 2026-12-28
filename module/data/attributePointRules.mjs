/**
 * The attribute point rules of a Class/Species/Talent ability (helpers/attributePoints.mjs): extra
 * attribute points, or bonuses for the points a creature distributes. Counts while the ability
 * counts (chosen option, unlocked, its conditions met). Each entry:
 *
 * - kind "earned": more points by level.
 *   - mode "add": formula = number of points (a formula with L, e.g. "1", "L >= 12", "floor(L / 6)").
 *     No attribute checked: free points. One attribute: that attribute simply gets them. Two or
 *     more: points the player puts into one of those attributes.
 *   - mode "replace": formula = the number of points at level L instead of the usual floor(L / 2)
 *     (the highest of several wins).
 * In a Blutlinie "@tier" in the formula is the line's tier.
 *
 * speciesOnly: the points may only go into the attributes the owner's Species raise (instead of the checked ones);
 * without such a Species the rule gives nothing. In a Blutlinie "@tier" in the formula is the line's tier.
 *
 * - kind "perPoint": a bonus for EVERY attribute point distributed (Archetyp: "+1 Stärke per
 *   Attributspunkt"). formula = the amount (may be negative). Not "choose": every checked attribute
 *   gets it. "choose": after each point the player puts the amount into ONE of the checked attributes.
 *
 * @param {object} fields   foundry.data.fields
 * @return {foundry.data.fields.ArrayField}
 */
export function buildAttributePointRulesField(fields) {
  const attributeKeys = ["str", "dex", "con", "per", "wil", "aur", "cha", "app"];
  return new fields.ArrayField(new fields.SchemaField({
    kind: new fields.StringField({ required: true, blank: false, initial: "earned", choices: ["earned", "perPoint"] }),
    mode: new fields.StringField({ required: true, blank: false, initial: "add", choices: ["add", "replace"] }),
    formula: new fields.StringField({ required: true, blank: true, initial: "1" }),
    attributes: new fields.SchemaField(Object.fromEntries(attributeKeys.map(key => [key, new fields.BooleanField({ initial: false })]))),
    choose: new fields.BooleanField({ initial: false }),
    speciesOnly: new fields.BooleanField({ initial: false }),
  }));
}

/** The attribute keys of the rules' checkboxes, in order. */
export const ATTRIBUTE_POINT_RULE_KEYS = Object.freeze(["str", "dex", "con", "per", "wil", "aur", "cha", "app"]);
