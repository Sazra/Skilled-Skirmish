/**
 * The conditions of a Class/Species/Talent ability: a list of checks that must
 * ALL hold for the ability to count (helpers/conditions.mjs has the checks).
 * Each row compares the value of one check with a number:
 *
 * - check: the key of the check (helpers/conditions.mjs#CHECKS), e.g. the
 *   number of equipped weapons.
 * - param: what the check looks at, for checks that need one (a weapon type,
 *   a status, a resource, ...); blank otherwise.
 * - operator: "eq" (=), "gt" (>), "lt" (<), "ge" (>=), "le" (<=).
 * - value: the number to compare with (yes/no checks: 1 = yes, 0 = no).
 *
 * @param {object} fields   foundry.data.fields
 * @return {foundry.data.fields.ArrayField}
 */
export function buildConditionsField(fields) {
  return new fields.ArrayField(new fields.SchemaField({
    check: new fields.StringField({ required: true, blank: false, initial: "weaponCount" }),
    param: new fields.StringField({ required: true, blank: true, initial: "" }),
    operator: new fields.StringField({ required: true, blank: false, initial: "eq", choices: ["eq", "gt", "lt", "ge", "le"] }),
    value: new fields.NumberField({ required: true, nullable: false, initial: 1 }),
  }));
}
