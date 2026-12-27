import { buildMitigationField, MITIGATION_DEFAULTS } from "./mitigation.mjs";
import { buildConditionsField } from "./conditions.mjs";
import { buildAttributePointRulesField } from "./attributePointRules.mjs";
import { buildManaBoostField, MANA_BOOST_DEFAULTS } from "./manaBoost.mjs";
import { buildWeaponAttackField, WEAPON_ATTACK_DEFAULTS } from "./weaponAttack.mjs";
import { buildSelfEffectField, SELF_EFFECT_DEFAULTS } from "./selfEffect.mjs";
import { buildResourceUseField, buildResourceCostField, RESOURCE_USE_DEFAULTS, RESOURCE_COST_DEFAULTS } from "./resourceUse.mjs";

/**
 * The charge fields of an ability (maximum formula, spent charges, recovery rules) - shared by the "once" abilities and the
 * abilities of a Blutlinie.
 * @param {object} fields   foundry.data.fields
 * @param {object} requiredInteger
 * @return {Object<string, foundry.data.fields.DataField>}
 */
export function buildChargeFields(fields, requiredInteger) {
  return {
    chargesFormula: new fields.StringField({ required: true, blank: true, initial: "" }),
    chargesUsed: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
    chargeRecovery: new fields.ArrayField(new fields.SchemaField({
      // "turnStart": at the start of the ability owner's Combat turn.
      // "segments": per interval Abschnitte (30 min) of a Pause.
      // "day": at the change of day (Calendaria; without it after an
      //   Anpassungspause).
      // "rest": after an Anpassungspause or better, with or without Calendaria.
      // "genesung": after a Genesungspause only.
      // "time": per interval minutes/hours/days of passing world time.
      mode: new fields.StringField({ required: true, blank: false, initial: "turnStart", choices: ["turnStart", "segments", "day", "rest", "genesung", "time"] }),
      // Only while the owner's blood grade (0 none, 1 Starkes Blut, 2 Geerbte Macht, 3 Meister) is in this range.
      minGrade: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0, max: 3 }),
      maxGrade: new fields.NumberField({ ...requiredInteger, initial: 3, min: 0, max: 3 }),
      // Only for "segments" (that many Abschnitte) and "time" (that many units).
      interval: new fields.NumberField({ ...requiredInteger, initial: 1, min: 1 }),
      unit: new fields.StringField({ required: true, blank: false, initial: "hours", choices: ["minutes", "hours", "days"] }),
      // How many charges come back each time - a formula like chargesFormula,
      // so it may depend on an attribute modifier or a skill level.
      amountFormula: new fields.StringField({ required: true, blank: true, initial: "1" }),
      // Runtime state - not meant to be hand-edited: the world time (seconds)
      // a "time" recovery last ticked, and the Abschnitte of a "segments"
      // recovery not yet adding up to a whole interval.
      clock: new fields.NumberField({ required: true, nullable: false, initial: 0 }),
      carry: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
    })),
  };
}

/**
 * The extra fields of a Class/Species/Talent ability of the type "once"
 * ("Aktiv (einmaliger Effekt)": a one-off activation like casting a spell, see
 * helpers/abilityRolls.mjs#useOnceAbility). Shared by the Class/Species
 * ability array entries (plain names) and the Talent's own single ability
 * (the same names prefixed with "ability", see prefixOnceAbilityFields).
 *
 * - effectSpellUuid: a Spell item (anywhere, by UUID) whose effect (attack,
 *   damage, saving throws, status/Foundry effects, variants, ...) is rolled
 *   through the normal spell logic on activation - costs, charges and
 *   cooldown always come from the ability itself, never from that spell.
 * - chargesFormula: the maximum number of charges, a formula ("L / 2",
 *   "@attributes.str.mod * L", "@skills.adrenalin * @attributes.con.mod");
 *   blank = the ability has no charges.
 * - chargesUsed: how many of those charges are currently spent.
 * - chargeRecovery: how spent charges come back (see helpers/
 *   abilityCharges.mjs).
 *
 * @param {object} fields   foundry.data.fields
 * @param {object} requiredInteger
 * @return {Object<string, foundry.data.fields.DataField>}
 */
export function buildOnceAbilityFields(fields, requiredInteger) {
  return {
    effectSpellUuid: new fields.StringField({ required: true, blank: true, initial: "" }),
    // The spell comes from the actor's Patron instead (its "weaponSpellUuid", Paladin: Wissen der Paladine).
    effectSpellFromPatron: new fields.BooleanField({ initial: false }),
    ...buildChargeFields(fields, requiredInteger),
    // Checks that must all hold for the ability to count (data/conditions.mjs).
    conditions: buildConditionsField(fields),
    // Extra attribute points / bonuses for distributed points (data/attributePointRules.mjs).
    attributePoints: buildAttributePointRulesField(fields),
    // Spend Mana for extra damage on the next attack (data/manaBoost.mjs, helpers/manaBoost.mjs).
    manaBoost: buildManaBoostField(fields),
    // Spend a custom resource (Heilkraft) to heal, or turn Mana into it (data/resourceUse.mjs).
    resourceUse: buildResourceUseField(fields),
    // A custom resource as a price of the ability (data/resourceUse.mjs).
    resourceCost: buildResourceCostField(fields),
    // One or several weapon attacks with special rules (data/weaponAttack.mjs).
    weaponAttack: buildWeaponAttackField(fields),
    // A timed effect on the user - extra damage, lower maximum Life (data/selfEffect.mjs).
    selfEffect: buildSelfEffectField(fields),
    // While the conditions hold for an attack: recommend Vorteil (1) or Nachteil (-1) for it
    // (helpers/conditions.mjs#getAbilityAttackAdvantage, helpers/rollRecommendation.mjs).
    attackAdvantage: new fields.NumberField({ ...requiredInteger, initial: 0, min: -1, max: 2 }),
    // The ability is used by itself at the start of a combat (its card with the linked spell effect goes to the
    // chat, the GM takes the status over to the affected creatures) - Ritter Erregt Aufmerksamkeit.
    onCombatStart: new fields.BooleanField({ initial: false }),
    // Triggered use (see helpers/abilityTriggers.mjs): the ability offers its
    // effect at a fixed moment of combat, on top of its manual use.
    reaction: new fields.SchemaField({
      // When the button/question appears: "afterAttack" (own attack), "afterMiss"
      // (own attack missed), "afterCrit" (own weapon attack hit critically - Sternenklinge: extra attacks),
      // "whenHit" (an attack hit the owner), "afterEvaded" (a melee attack against the owner missed - Konter),
      // "afterResisted" (a spell attack against the owner failed against its Magieresistenz - Reflektieren),
      // "allyDamaged" (an ally is about to take damage - Beschützer, helpers/guardAlly.mjs).
      trigger: new fields.StringField({ required: true, blank: false, initial: "none", choices: ["none", "afterAttack", "afterMiss", "afterCrit", "whenHit", "afterEvaded", "afterResisted", "allyDamaged"] }),
      // For which kinds of attack; none checked = every kind.
      kinds: new fields.SchemaField({
        martialArts: new fields.BooleanField({ initial: false }),
        meleeWeapon: new fields.BooleanField({ initial: false }),
        rangedWeapon: new fields.BooleanField({ initial: false }),
        spell: new fields.BooleanField({ initial: false }),
      }),
      // "followUp": more attacks of the same kind (Schlaghagel); "forceHit": the
      // missed attack hits after all and cannot be averted (Zielsicher);
      // "mitigate": the damage of the hit is reduced; "counterAttack": the owner attacks the attacker back with its melee weapon
      // (Konter); "reflect": the resisted damage of the spell is thrown back at the caster (Reflektieren);
      // "castSpell" (after a weapon attack): cast a spell of at most 2 AP without AP (Resonante Magie),
      // "protect" (allyDamaged): take the ally's damage instead (Beschützer).
      effect: new fields.StringField({ required: true, blank: false, initial: "none", choices: ["none", "followUp", "forceHit", "mitigate", "parry", "counterAttack", "reflect", "castSpell", "protect"] }),
      // protect: the ally gets Barrier as high as the damage taken over; a formula for the bonus on the next attack
      // against the attacker.
      protectBarrier: new fields.BooleanField({ initial: true }),
      protectHitBonus: new fields.StringField({ required: true, blank: true, initial: "" }),
      // protect, formulas (blank = as Beschützer): the Barrier instead of the damage taken over, its rounds instead
      // of one, how far in metres the ally may be ("@walking" = the guardian's walking speed), and within which
      // distance at the end of the guardian's turns the Barrier is granted again while it lasts (Schildwächter).
      protectBarrierFormula: new fields.StringField({ required: true, blank: true, initial: "" }),
      protectRounds: new fields.StringField({ required: true, blank: true, initial: "" }),
      protectRange: new fields.StringField({ required: true, blank: true, initial: "" }),
      protectRefresh: new fields.StringField({ required: true, blank: true, initial: "" }),
      // parry: any equipped weapon will do (no refined/masterful weapon needed - Duellstil) and a guaranteed-hit counterattack follows the
      // parry if the owner has the Talent Parieren. forceHit: the Mana price is the armor class of the target (Adlerauge).
      parryAnyWeapon: new fields.BooleanField({ initial: false }),
      parryCounter: new fields.BooleanField({ initial: false }),
      manaFromTargetAc: new fields.BooleanField({ initial: false }),
      // followUp: how many attacks, whether they cost no AP, and whether they cannot hit critically.
      followUpCount: new fields.NumberField({ ...requiredInteger, initial: 1, min: 1 }),
      // A formula for the count instead of the fixed number ("1 + floor(@lvl / 6)"); blank = the number.
      followUpCountFormula: new fields.StringField({ required: true, blank: true, initial: "" }),
      followUpFree: new fields.BooleanField({ initial: true }),
      followUpNoCrit: new fields.BooleanField({ initial: false }),
      // mitigate: what is reduced and how (data/mitigation.mjs).
      mitigation: buildMitigationField(fields, requiredInteger),
    }),
  };
}

/** The blank values of the reaction field (a Class's spelled-out default entries need them). */
export const REACTION_DEFAULTS = Object.freeze({
  trigger: "none",
  kinds: Object.freeze({ martialArts: false, meleeWeapon: false, rangedWeapon: false, spell: false }),
  effect: "none", parryAnyWeapon: false, parryCounter: false, manaFromTargetAc: false, followUpCount: 1, followUpCountFormula: "", followUpFree: true, followUpNoCrit: false, protectBarrier: true, protectHitBonus: "",
  protectBarrierFormula: "", protectRounds: "", protectRange: "", protectRefresh: "",
  mitigation: MITIGATION_DEFAULTS,
});

/**
 * The same fields for the Talent, whose single ability lives directly on the
 * item's root with an "ability" prefix (abilityEffectSpellUuid, ...).
 * @param {object} fields
 * @param {object} requiredInteger
 * @return {Object<string, foundry.data.fields.DataField>}
 */
export function buildTalentOnceAbilityFields(fields, requiredInteger) {
  return Object.fromEntries(Object.entries(buildOnceAbilityFields(fields, requiredInteger))
    .map(([key, field]) => [`ability${key[0].toUpperCase()}${key.slice(1)}`, field]));
}

/**
 * The blank values of those fields, for a Class's spelled-out default
 * ability entries (a partial entry fails validation, see data/class.mjs).
 */
export const ONCE_ABILITY_DEFAULTS = Object.freeze({
  effectSpellUuid: "", effectSpellFromPatron: false, chargesFormula: "", chargesUsed: 0, chargeRecovery: [], conditions: [], attributePoints: [], manaBoost: MANA_BOOST_DEFAULTS, resourceUse: RESOURCE_USE_DEFAULTS, resourceCost: RESOURCE_COST_DEFAULTS, weaponAttack: WEAPON_ATTACK_DEFAULTS, selfEffect: SELF_EFFECT_DEFAULTS, attackAdvantage: 0, onCombatStart: false, reaction: REACTION_DEFAULTS,
});
