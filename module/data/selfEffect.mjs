import { MANA_BOOST_TARGETS } from "./manaBoost.mjs";

/**
 * The "Selbsteffekt" of a Class/Species/Talent ability of the type "once" (Blutritus): using it
 * puts a timed Active Effect on the user - extra damage for its attacks and, if paid with Life,
 * a lower maximum Life - that a second use ends again (helpers/selfEffect.mjs). Shared by the
 * Class/Species ability entries and the Talent's own ability (prefixed "ability", see
 * data/abilityOnce.mjs).
 *
 * - enabled: the ability is such a self effect (it has no linked spell then).
 * - minutes: how long it lasts (minutes of world time); it also ends on a rest.
 * - rounds: instead of minutes it lasts this many rounds (0 = not used); outside a combat a round counts 6 seconds (Kriegsschrei).
 * - endless: has no duration at all; a second use ends it (Persona).
 * - canBeEndless: has no duration at all while the user's key system.selfEffectEndless is above 0 (Andauernde Wut: Rage only ends by the
 *   user's own choice, a rest or unconsciousness).
 * - minutesFormula: instead of minutes, a formula in minutes ("L" = the level; "floor(L / 2) * 60" = Level/2 hours).
 * - untilTurn: instead of minutes it lasts until the start of the user's next turn (Rücksichtsloser Angriff).
 * - target: which attacks the extra damage applies to (data/manaBoost.mjs#MANA_BOOST_TARGETS).
 * - damage: the extra damage formula of every hit, with a "[type]" flavor ("(1 + @bloodlines)d4[aether]");
 *   blank = no extra damage. @bloodlines = the number of the user's Blutlinien-Talente, @lvl = the level.
 * - lifeCost: a formula ("L" = the level): this much current Life is paid like damage (what Life cannot
 *   pay comes off the Negative Life) and the maximum Life is lowered by it while the effect lasts. The
 *   ability does not work if that would set the maximum Life to 0. Blank = no Life price.
 * - altCosts: other ways to pay instead of Life, one per line as "Resource=Amount" ("Seelenenergie=1",
 *   "BP=10"); only offered if the user has the resource and enough of it. Paying that way costs no Life
 *   and does not lower the maximum Life.
 * - changes: more Active Effect changes the effect carries, one per line as "key=value" (mode: add),
 *   e.g. "system.skillLevelBonus.bluntResistance=1 + floor(@lvl / 6)".
 * - untilUsed: the effect lasts until an attack uses it (its extra damage or attack bonus is "Bis Nutzung"), at most "minutes" minutes
 *   (Opportunist, Scharfer Schuss). Ignored with untilTurn.
 * - grantFp: skill points the user gets when the ability is used, one "skill=amount" ("assassination=1").
 * - size: the user is at least of this size category while it lasts ("huge", Baumverteidiger; blank = its own).
 * - barrier: a formula ("@lvl * 5"): this much Barrier for as long as the effect lasts.
 * - barrierRegen: a formula: at the start of the user's turn this much of that Barrier comes back, at most up to
 *   the amount it started with (Weltenbaumverteidiger).
 * - persistent: the effect survives a rest and ends when its owner dies (Das schwarze Buch).
 * - save: a saving throw of the user's own on every use ({attribute, dc formula, status}); a failure adds the status, the
 *   effect counts all the same.
 * - a variant's fpGain ("precision, faith=100"): percent more Fertigkeitspunkte of those skills while it lasts;
 *   spellPrice ("Senden, Nachricht=1"): those spells cost no Mana and that many AP; fpTransfer: after an Anpassungs- or
 *   Genesungspause that many Fertigkeitspunkte may be moved from one skill to another (helpers/fpTransfer.mjs).
 * - reminder: a text the effect carries as its description; the turn-start card of the user lists it every round
 *   (helpers/statusEffects.mjs#handleActiveEffectReminder), e.g. what a running aura still asks the user to do.
 * - variants: instead of one fixed effect the user picks one of several (Wilder Angreifer). Each variant has its own label, duration
 *   (untilTurn / untilUsed / minutes), damage, changes, target and reminder; askAmount (a formula, the highest value) makes the user
 *   enter a number X and askAttribute an attribute - "{x}" and "{attr}" in damage, changes and reminder stand for them
 *   ("system.weaponAttackBonusAll={x}", "system.damageBonusAll=-ceil({x} / 2)"). With variants a second use does not end the effect,
 *   it replaces it.
 * - pick: a formula ("max(0, @attributes.con.mod)"): with variants the user chooses up to that many of them at once and gets one
 *   effect with all their changes, reminders and attacks (Kampfwandlung). Using the ability again ends it, like without variants.
 * - a variant's attack: an unarmed attack the user has while the effect lasts (Schwanz): name, formula (blank = like the first
 *   unarmed attack), strikes (a formula, how many times one use strikes), noReaction (not outside the own turn).
 * - a variant's attackDie: another variant's attack uses this damage die (Stacheln: the tail deals 1d8).
 * - gainResource: the abbreviation of a resource the user gets as many points of as the extra damage
 *   the effect rolls (Blutschein); blank = none. Skipped if the user has no such resource.
 */

/**
 * @param {object} fields   foundry.data.fields
 * @return {foundry.data.fields.SchemaField}
 */
export function buildSelfEffectField(fields) {
  return new fields.SchemaField({
    enabled: new fields.BooleanField({ initial: false }),
    minutes: new fields.NumberField({ required: true, nullable: false, integer: true, min: 1, initial: 5 }),
    minutesFormula: new fields.StringField({ required: true, blank: true, initial: "" }),
    rounds: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
    endless: new fields.BooleanField({ initial: false }),
    canBeEndless: new fields.BooleanField({ initial: false }),
    // What ending the running effect by a second use costs (Naturform: 1 AP).
    endApCost: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
    untilTurn: new fields.BooleanField({ initial: false }),
    untilUsed: new fields.BooleanField({ initial: false }),
    grantFp: new fields.StringField({ required: true, blank: true, initial: "" }),
    target: new fields.StringField({ required: true, blank: false, initial: "martialArtsAndWeapons", choices: Object.keys(MANA_BOOST_TARGETS) }),
    damage: new fields.StringField({ required: true, blank: true, initial: "" }),
    lifeCost: new fields.StringField({ required: true, blank: true, initial: "" }),
    altCosts: new fields.StringField({ required: true, blank: true, initial: "" }),
    gainResource: new fields.StringField({ required: true, blank: true, initial: "" }),
    changes: new fields.StringField({ required: true, blank: true, initial: "" }),
    // Status effects the self effect carries, comma separated ("blind", Marionettenspieler).
    statuses: new fields.StringField({ required: true, blank: true, initial: "" }),
    // Given once the effect ends: that many stacks (a formula, worked out when the effect starts) of this status.
    endStatus: new fields.StringField({ required: true, blank: true, initial: "" }),
    endStacks: new fields.StringField({ required: true, blank: true, initial: "" }),
    reminder: new fields.StringField({ required: true, blank: true, initial: "" }),
    size: new fields.StringField({ required: true, blank: true, initial: "" }),
    barrier: new fields.StringField({ required: true, blank: true, initial: "" }),
    barrierRegen: new fields.StringField({ required: true, blank: true, initial: "" }),
    pick: new fields.StringField({ required: true, blank: true, initial: "" }),
    persistent: new fields.BooleanField({ initial: false }),
    save: new fields.SchemaField({
      attribute: new fields.StringField({ required: true, blank: true, initial: "" }),
      dc: new fields.StringField({ required: true, blank: true, initial: "" }),
      status: new fields.StringField({ required: true, blank: true, initial: "" }),
    }),
    variants: new fields.ArrayField(new fields.SchemaField({
      label: new fields.StringField({ required: true, blank: true, initial: "" }),
      askAmount: new fields.StringField({ required: true, blank: true, initial: "" }),
      askAttribute: new fields.BooleanField({ initial: false }),
      untilTurn: new fields.BooleanField({ initial: false }),
      untilUsed: new fields.BooleanField({ initial: false }),
      minutes: new fields.NumberField({ required: true, nullable: false, integer: true, min: 1, initial: 1 }),
      minutesFormula: new fields.StringField({ required: true, blank: true, initial: "" }),
      // The effects of different variants run side by side; only the same variant used again replaces its own (Scharfe Sinne: one tracked
      // creature category per use).
      stackable: new fields.BooleanField({ initial: false }),
      target: new fields.StringField({ required: true, blank: false, initial: "martialArtsAndWeapons", choices: Object.keys(MANA_BOOST_TARGETS) }),
      damage: new fields.StringField({ required: true, blank: true, initial: "" }),
      changes: new fields.StringField({ required: true, blank: true, initial: "" }),
      reminder: new fields.StringField({ required: true, blank: true, initial: "" }),
      fpGain: new fields.StringField({ required: true, blank: true, initial: "" }),
      spellPrice: new fields.StringField({ required: true, blank: true, initial: "" }),
      fpTransfer: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      attack: new fields.SchemaField({
        name: new fields.StringField({ required: true, blank: true, initial: "" }),
        formula: new fields.StringField({ required: true, blank: true, initial: "" }),
        strikes: new fields.StringField({ required: true, blank: true, initial: "" }),
        noReaction: new fields.BooleanField({ initial: false }),
      }),
      attackDie: new fields.SchemaField({
        attack: new fields.StringField({ required: true, blank: true, initial: "" }),
        formula: new fields.StringField({ required: true, blank: true, initial: "" }),
      }),
    })),
  });
}

/** The blank values of the field (a Class's spelled-out default entries need them). */
export const SELF_EFFECT_DEFAULTS = Object.freeze({ enabled: false, minutes: 5, minutesFormula: "", rounds: 0, endless: false, canBeEndless: false, endApCost: 0, untilTurn: false, untilUsed: false, grantFp: "", target: "martialArtsAndWeapons", damage: "", lifeCost: "", altCosts: "", gainResource: "", changes: "", reminder: "", size: "", barrier: "", barrierRegen: "", pick: "", persistent: false, save: Object.freeze({ attribute: "", dc: "", status: "" }), variants: [] });
