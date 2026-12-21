/**
 * Auslöser-Aktionen ("trigger actions"): an ability that does something by itself whenever something happens to or around its owner.
 * Every entry names an event (the trigger) and an action; helpers/triggerActions.mjs fires them. Talents carry them in
 * system.abilityTriggerActions.
 *
 * - label: a name for the chat line.
 * - trigger: "spellCast" (the owner cast a spell, not an ability's effect spell), "attackMade" (the owner made a weapon or
 *   Kampfkunst attack), "targetedByWeaponAttack" (a weapon or Kampfkunst attack was made against the owner, hit or miss),
 *   "targetedByAnyAttack" (any attack, spells too), "manaSpent" (the owner paid Mana for a spell, technique or ability).
 * - action: "counterRoll", "applyEffect", "chatNote" or "offerMeditation" (Arkane Quelle: the owner may use a Meditation die as a
 *   free action - asked with a dialog, only if a die is left).
 *   - counterRoll (Wilder Magier): every trigger rolls `counterDie` with the success threshold (counterStart - counter), the counter
 *     being the number of failed rolls since the last success (at least 1 as threshold). On a success the RollTable `counterTable`
 *     (name or UUID) is rolled and the counter starts again; a failure raises it by one.
 *   - applyEffect: the owner gets an Active Effect "effectName" of the changes lines ("key=value", added) for `effectMinutes`
 *     minutes; with `effectMaxStacks` above 0 the oldest one ends when more would stack.
 *   - chatNote: only the text `note` goes to the chat.
 */

/**
 * @param {object} fields   foundry.data.fields
 * @return {foundry.data.fields.ArrayField}
 */
export function buildTriggerActionsField(fields) {
  return new fields.ArrayField(new fields.SchemaField({
    label: new fields.StringField({ required: true, blank: true, initial: "" }),
    trigger: new fields.StringField({ required: true, blank: false, initial: "spellCast", choices: TRIGGER_EVENTS }),
    action: new fields.StringField({ required: true, blank: false, initial: "chatNote", choices: TRIGGER_ACTIONS }),
    counterDie: new fields.StringField({ required: true, blank: true, initial: "1d10" }),
    counterStart: new fields.NumberField({ required: true, nullable: false, integer: true, min: 1, initial: 10 }),
    counterTable: new fields.StringField({ required: true, blank: true, initial: "" }),
    effectName: new fields.StringField({ required: true, blank: true, initial: "" }),
    effectChanges: new fields.StringField({ required: true, blank: true, initial: "" }),
    effectMinutes: new fields.NumberField({ required: true, nullable: false, integer: true, min: 1, initial: 10 }),
    effectMaxStacks: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
    note: new fields.StringField({ required: true, blank: true, initial: "" }),
  }));
}

export const TRIGGER_EVENTS = ["spellCast", "attackMade", "targetedByWeaponAttack", "targetedByAnyAttack", "manaSpent"];
export const TRIGGER_ACTIONS = ["counterRoll", "applyEffect", "chatNote", "offerMeditation"];
