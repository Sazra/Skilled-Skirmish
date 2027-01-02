import SKSKItemBase from "./item-base.mjs";
import { SUMMON_KINDS } from "./summonKinds.mjs";

/** What a passed save does to a damage entry, and what else the arriving damage takes (helpers/ongoingRules.mjs). */
function outcomeFields() {
  const fields = foundry.data.fields;
  return {
    onSave: new fields.StringField({ required: true, blank: false, initial: "none", choices: ["none", "half", "full", "only"] }),
    negativeLifeShare: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    manaShare: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
  };
}

export default class SKSKSpell extends SKSKItemBase {

  static defineSchema() {
    const fields = foundry.data.fields;
    const requiredInteger = { required: true, nullable: false, integer: true };
    const schema = super.defineSchema();

    // Simple/Advanced spells belong to a single magic school (see
    // CONFIG.SKSK.simpleMagicSchools / advancedMagicSchools); Combined
    // spells instead require levels in a combination of skills; Systemless
    // spells belong to no school at all.
    schema.spellType = new fields.StringField({
      required: true, blank: false, initial: "simple",
      choices: ["simple", "advanced", "combined", "systemless"]
    });

    // Drives sort order on the actor sheet's Spells tab (level first, then
    // alphabetically) - not tied to character level or anything else.
    schema.spellLevel = new fields.NumberField({ ...requiredInteger, initial: 1, min: 1, max: 10 });

    // Only meaningful for spellType "simple" or "advanced" - a skill key
    // from that tier's magic-school list.
    schema.magicSchool = new fields.StringField({ required: true, blank: false, initial: "fire" });

    // Only meaningful for spellType "combined": the skills (any category,
    // not just magic schools) and levels required to cast this spell.
    schema.combinedSkills = new fields.ArrayField(new fields.SchemaField({
      skill: new fields.StringField({ required: true, blank: false, initial: "axe" }),
      level: new fields.NumberField({ ...requiredInteger, initial: 1, min: 1 })
    }));

    // Only meaningful for spellType "combined" - one of CONFIG.SKSK.
    // combinedMagicSchools, purely for organizing the actor sheet's Spells
    // tab (independent of the actual combinedSkills requirements above).
    schema.combinedSchool = new fields.StringField({ required: true, blank: false, initial: "stormancy" });

    // Only meaningful for spellType "systemless" - one of CONFIG.SKSK.
    // systemlessMagicCategories, likewise only for actor-sheet organization.
    schema.systemlessCategory = new fields.StringField({ required: true, blank: false, initial: "general" });

    // Pure lore/flavor flags from the design sheet ("verlorene Kunst"/
    // "verbotene Kunst") - not mechanically enforced by anything, just GM-
    // facing categorization (e.g. for filtering which spells are common
    // knowledge vs. rare/taboo).
    schema.isLostArt = new fields.BooleanField({ initial: false });
    // The kind of creature this spell creates or binds (data/summonKinds.mjs): abilities act on it (Beschwörer: half the
    // upkeep for Elementare). Blank = no summoning spell.
    schema.summonKind = new fields.StringField({ required: true, blank: true, initial: "", choices: ["", ...SUMMON_KINDS] });
    schema.isForbiddenArt = new fields.BooleanField({ initial: false });

    schema.manaCost = new fields.NumberField({ ...requiredInteger, initial: 1, min: 0 });
    // "?" as Mana cost: the caster picks the base Mana amount every time the
    // spell is cast (helpers/spell-rolls.mjs#rollSpellItem asks for it; the
    // Mana Cost field's own "?" is converted to this switch by the item
    // sheet). manaCost itself is ignored while this is on. Extra-cost tiers,
    // reductions and Überladen still apply on top of the chosen amount.
    schema.manaCostVariable = new fields.BooleanField({ required: true, initial: false });
    // The base amount chosen at the last cast - the default of the next
    // prompt, and the per-round amount while a manaCostPerRound spell is
    // being sustained.
    schema.variableManaPaid = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Whether manaCost is drained every round (from the caster's CURRENT
    // mana) for as long as this spell is sustaining, instead of only once
    // at cast time - same per-round-drain/auto-deactivate-on-insufficient-
    // mana pattern as Totem (see helpers/statusEffects.mjs#
    // handleTotemTurnStart/handleSpellUpkeepTurnStart), just reusing
    // manaCost itself as the per-round amount rather than a separate field.
    schema.manaCostPerRound = new fields.BooleanField({ initial: false });
    // A continuous mana-CAPACITY cost while this spell is sustaining -
    // reduces the caster's MAXIMUM mana for as long as it's active (not a
    // per-round drain from current mana), summed across every sustaining
    // spell on the actor and capped so it can never push max mana below 0.
    // See helpers/mana.mjs#computeMaxMana.
    schema.upkeep = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // "?" as Unterhalt: the amount is entered every time the spell is
    // switched to "sustaining" (helpers/spell-rolls.mjs#setSpellSustaining
    // asks for it; the Upkeep field's own "?" is converted to this switch by
    // the item sheet). upkeep itself is ignored while this is on -
    // variableUpkeepPaid is the amount entered at the last activation (the
    // default of the next prompt, and what is currently reducing maximum
    // mana while the spell sustains). See helpers/spells.mjs#getSpellUpkeep.
    schema.upkeepVariable = new fields.BooleanField({ required: true, initial: false });
    schema.variableUpkeepPaid = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Unterhalt that scales with the "?" Mana cost: this many Unterhalt per
    // Mana of the base amount chosen at cast time (e.g. 3 = "3 Unterhalt pro
    // Mana", 0.5 = "50 % der Kosten"); added to upkeep / the amount entered
    // for a "?" Unterhalt, rounded up. Only counts with a "?" Mana cost
    // (manaCostVariable). See helpers/spells.mjs#getSpellUpkeep.
    schema.upkeepPerMana = new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 });
    // Unterhalt added by the extra-cost steps (extraManaCosts[].upkeepBonus)
    // paid at the last cast - stored at cast time (helpers/spell-rolls.mjs#
    // rollSpellItem), because the spell is only switched to "sustaining"
    // afterwards and the chosen steps would be forgotten by then.
    schema.extraUpkeepPaid = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Whether this spell's ongoing effect (and therefore its
    // manaCostPerRound/upkeep, if either is set) is currently active on its
    // owning actor. Toggled manually - e.g. once a spell's own stated
    // Duration has run out and the caster chooses to keep sustaining it,
    // per a "kann aufrecht erhalten werden" ("can be sustained") duration -
    // since Duration below is freeform text, not a tracked countdown, this
    // transition isn't automatic.
    schema.sustaining = new fields.BooleanField({ initial: false });
    // Favorite: listed in the Actions window (apps/actions-dialog.mjs) for quick casting.
    schema.favorite = new fields.BooleanField({ initial: false });
    // min 0 (not 1): a spell that also has its own rpCost set below may
    // have this dropped all the way to 0, signaling it has no real AP
    // payment path of its own at all - it's meant to only ever actually be
    // cast via that RP cost instead (see helpers/spells.mjs#
    // computeSpellApCost, which enforces the usual floor of 1 for every
    // other spell).
    schema.apCost = new fields.NumberField({ ...requiredInteger, initial: 1, min: 0 });
    // "?" as AP cost (apCostUnit "ap" only): the caster picks the AP amount
    // every time the spell is cast (helpers/spell-rolls.mjs#rollSpellItem
    // asks for it; the AP Cost field's own "?" is converted to this switch
    // by the item sheet). apCost itself is ignored while this is on -
    // apCostMin is the lowest amount the caster may pick, and
    // variableApPaid the amount chosen at the last cast (the default of the
    // next prompt). AP reductions still apply on top of the chosen amount.
    schema.apCostVariable = new fields.BooleanField({ required: true, initial: false });
    schema.apCostMin = new fields.NumberField({ ...requiredInteger, initial: 1, min: 0 });
    schema.variableApPaid = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Switch: this spell's AP cost can't be reduced - neither by the school/
    // Active-Effect AP reductions nor by Chant Shortening (see helpers/
    // spells.mjs#computeSpellApCost). Überladen's surcharge still applies.
    schema.apCostFixed = new fields.BooleanField({ required: true, initial: false });
    // Exception to the level 1 AP discount of Meister der Anfängermagie (actor key levelOneSpellApCost): Eldritsch-Strahl.
    schema.levelOneApExempt = new fields.BooleanField({ required: true, initial: false });
    // The spell can only be cast while the caster has an equipped weapon with
    // the Infusion (Infusion) property - see helpers/spell-rolls.mjs#rollSpellItem.
    schema.requiresInfusionWeapon = new fields.BooleanField({ required: true, initial: false });
    // What apCost's own number actually counts - a flat AP amount (the
    // default), a casting time in minutes/hours/days, or a flat RP amount
    // (unit "rp" - see rpCost below for the different, additive-RP case).
    // Minutes drains all of the caster's AP every Combat round for
    // apCost*10 rounds (see helpers/spell-rolls.mjs#rollSpellItem/
    // handlePendingSpellTurnStart), outside Combat it takes effect at once;
    // hours/days are pure downtime - no AP cost, no Combat-round tie-in. Only ever affects Ritualism's
    // own "hours spent" FP once a "Ritual" casting-method spell resolves
    // (see helpers/spells.mjs#computeRitualHours) for non-"ap" units. Unit
    // "rp" makes apCost a pure Reaction Point cost instead - such a spell
    // has no AP payment path at all, so it can only ever be cast outside
    // the caster's own turn (see helpers/spell-rolls.mjs#rollSpellItem).
    schema.apCostUnit = new fields.StringField({
      required: true, blank: false, initial: "ap",
      choices: ["ap", "minutes", "hours", "days", "rp"]
    });
    // An additional, independent RP cost - only meaningful alongside
    // apCostUnit "ap" (a spell that costs AP on the caster's own turn, but
    // a separately-priced RP amount when cast as a reaction outside it). 0
    // means "not set", which mirrors apCost above instead. RP is never
    // spent on the caster's own turn, and AP is never spent off it -
    // alternate payment paths, not a combined cost.
    schema.rpCost = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });

    // "Es kann mehr Mana gezahlt werden" - a cumulative list of extra-cost
    // tiers a caster may additionally pay when casting, on top of manaCost.
    // Paying tier N (1-based) implies every tier below it (1..N-1) is paid
    // too - see helpers/spells.mjs#computeExtraManaCostSum, which sums
    // tiers[0..tier-1]. Chosen at cast time via the same dialog as Überladen
    // (Overcharge) - see helpers/spell-rolls.mjs#chooseSpellCastOptions. A
    // damages entry can gate on a specific tier via trigger "extraCost" +
    // extraCostIndex below (0-based, i.e. extraCostIndex 0 = tier 1).
    // Buttons on the spell's chat card that gain or pay points of a custom resource from a number the caster enters
    // (helpers/spellResourceActions.mjs): amount = formula(@value), optional healing of the caster = healFormula(@value, @amount).
    schema.resourceActions = new fields.ArrayField(new fields.SchemaField({
      label: new fields.StringField({ required: true, blank: true, initial: "" }),
      resource: new fields.StringField({ required: true, blank: true, initial: "" }),
      mode: new fields.StringField({ required: true, blank: false, initial: "gain", choices: ["gain", "spend"] }),
      prompt: new fields.StringField({ required: true, blank: true, initial: "" }),
      formula: new fields.StringField({ required: true, blank: true, initial: "@value" }),
      healFormula: new fields.StringField({ required: true, blank: true, initial: "" }),
    }));
    schema.extraManaCosts = new fields.ArrayField(new fields.SchemaField({
      label: new fields.StringField({ required: true, blank: true }),
      manaCost: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // "Kann mehrfach gewählt werden": the step may be paid several times in
      // one cast (its cost then counts that many times in the cumulative
      // sum, see helpers/spells.mjs#computeExtraManaCostSum), up to
      // maxRepeats uses in total. Only the cost scales - tier-gated damage
      // entries still depend on the tier reached, not on the repeat count.
      repeatable: new fields.BooleanField({ required: true, initial: false }),
      maxRepeats: new fields.NumberField({ ...requiredInteger, initial: 2, min: 1 }),
      // What else paying this step (or a higher one - cumulative like the
      // cost) changes about the spell, see helpers/spells.mjs#
      // computeExtraCostEffects. All of it counts once per time a
      // repeatable step was chosen.
      // - extraAttacks: additional attack rolls (turns the attack roll on
      //   if the spell has none of its own).
      // - rangeChanges: adds distance to / replaces the indicator of one of
      //   the spell's ranges (rangeIndex is 0-based into "ranges"; a blank
      //   indicator keeps the existing one).
      // - saveDcChanges: raises/lowers the DC of one saving throw
      //   (savingThrowIndex is 0-based into "savingThrows").
      extraAttacks: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // Additional Unterhalt (maximum-Mana reduction while sustaining) per
      // time this step was chosen - see computeExtraUpkeep.
      upkeepBonus: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      rangeChanges: new fields.ArrayField(new fields.SchemaField({
        rangeIndex: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
        // Fractions allowed (e.g. 0.5 m, or 0.25 m³ for a cuboid).
        distanceBonus: new fields.NumberField({ required: true, nullable: false, initial: 0 }),
        indicator: new fields.StringField({ required: true, blank: true, initial: "" }),
      })),
      saveDcChanges: new fields.ArrayField(new fields.SchemaField({
        savingThrowIndex: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
        dcBonus: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      })),
      // Extra stacks of one of the spell's own statusEffects entries
      // (statusIndex is 0-based into "statusEffects") - on top of that
      // entry's own stacks, once per time this step was chosen.
      statusStackBonuses: new fields.ArrayField(new fields.SchemaField({
        statusIndex: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
        stacks: new fields.NumberField({ ...requiredInteger, initial: 1 }),
      })),
    }));

    // Manakern's own flat FP grant (to the "manaCore" skill) whenever this
    // spell is cast - a designer-set value on the item itself, not a GM-
    // configured rate. See helpers/skillFp.mjs#grantFlatSkillFp.
    schema.manaCoreFpGrant = new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 });

    // One or more ranges, each paired with the indicator describing how
    // that leg of the spell travels/applies (e.g. a fireball is a 30m
    // Projectile followed by a 6m Radius explosion).
    // distance is in metres - fractions allowed (e.g. 2.5) - except for the
    // "cuboid" indicator (Quader), where it is a volume in m³ (also with
    // fractions); "sphere" (Kugel) is a radius in metres.
    schema.ranges = new fields.ArrayField(new fields.SchemaField({
      distance: new fields.NumberField({ required: true, nullable: false, initial: 10, min: 0 }),
      indicator: new fields.StringField({
        required: true, blank: false, initial: "projectile",
        choices: ["self", "touch", "targeted", "sight", "hearing", "projectile", "line", "radius", "sphere", "cuboid", "cone", "square", "ring"]
      }),
      // Only used by a spell with a "?" Mana cost (manaCostVariable): extra
      // metres (m³ for a cuboid) per Mana of the base amount chosen at cast
      // time (e.g. 2 = "2 m per Mana"), added on top of distance. Fractions
      // allowed; a fractional product keeps up to 2 decimals (rounded
      // down), a whole-number coefficient still yields whole metres.
      distancePerMana: new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
      // Metres; only a line that is broader than the usual 1 m (the template on the map).
      width: new fields.NumberField({ required: true, nullable: true, initial: null, min: 0 })
    }), {
      // Every field of the entry: Foundry does not fill the initial value of an array, and a new spell would not validate.
      initial: [{ distance: 10, indicator: "projectile", distancePerMana: 0, width: null }]
    });

    schema.duration = new fields.StringField({ required: true, blank: true });

    // How the spell is cast; multiple methods can be selected at once.
    schema.castingMethods = new fields.SchemaField({
      vocal: new fields.BooleanField({ initial: false }),
      runes: new fields.BooleanField({ initial: false }),
      movement: new fields.BooleanField({ initial: false }),
      sacrifice: new fields.BooleanField({ initial: false }),
      medium: new fields.BooleanField({ initial: false }),
      ritual: new fields.BooleanField({ initial: false }),
      concentration: new fields.BooleanField({ initial: false }),
    });
    schema.sacrificeDescription = new fields.StringField({ required: true, blank: true });
    schema.mediumDescription = new fields.StringField({ required: true, blank: true });

    // A Mastered spell bypasses every casting prerequisite outright - for
    // Combined spells that means both its own combinedSkills requirement
    // and any Class/Species/Talent combinedSchoolOverrides check (see
    // helpers/spells.mjs#checkCombinedSpellPrerequisite).
    schema.mastered = new fields.BooleanField({ initial: false });

    // Whether Überladen (Overcharge)'s automatic effect scaling (saving
    // throw DC +1, ranges +20%, damage +50%, all per Überladung - see
    // helpers/spell-rolls.mjs#renderSpellEffectParts) applies to this
    // spell. On by default; turn off for a spell whose Overcharge effect
    // is custom/hand-written (e.g. a status effect with no clean formula)
    // - the caster still pays Overcharge's increased AP/Mana cost either
    // way (see helpers/spells.mjs#computeSpellApCost/computeSpellManaCost),
    // just without any automatic scaling - the GM adjusts it manually.
    schema.overchargeAutoEffects = new fields.BooleanField({ initial: true });

    // Per-spell Überladen (Overcharge) rules - see helpers/spells.mjs#
    // getOverchargeSettings. The defaults are the general rules, so a spell
    // that never touches these behaves exactly as before.
    // - effect "scaling": each Überladung scales saving-throw DC, ranges and
    //   damage (gated by overchargeAutoEffects above). "extraAttack":
    //   instead, each Überladung adds one more attack roll (with the
    //   attack's own damage; no additional FP) and none of that scaling
    //   applies.
    // - The costs (extra Mana, extra AP) always apply, whatever the effect.
    // - durationText: shown as an extra "Dauer (überladen)" chat line; "{n}"
    //   is the number of Überladungen, "{...}" may hold a small formula in n
    //   (e.g. "{2+n} Runden").
    schema.overcharge = new fields.SchemaField({
      effect: new fields.StringField({ required: true, blank: false, initial: "scaling", choices: ["scaling", "extraAttack"] }),
      manaPercent: new fields.NumberField({ required: true, nullable: false, initial: 20, min: 0 }),
      manaFlat: new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
      apCost: new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 }),
      dcBonus: new fields.NumberField({ required: true, nullable: false, initial: 1 }),
      rangePercent: new fields.NumberField({ required: true, nullable: false, initial: 20, min: 0 }),
      rangeFlat: new fields.NumberField({ required: true, nullable: false, initial: 0 }),
      damagePercent: new fields.NumberField({ required: true, nullable: false, initial: 50, min: 0 }),
      durationText: new fields.StringField({ required: true, blank: true, initial: "" }),
      // A fixed amount per Überladung added to every damage/healing roll (a formula of the caster, e.g. the Willpower
      // modifier "@attributes.wil.mod") - next to the percentage above.
      bonusFormula: new fields.StringField({ required: true, blank: true, initial: "" }),
      // With "extraAttack": the saving throw DC and the ranges still grow per Überladung (Lufthammer).
      keepDcRange: new fields.BooleanField({ initial: false }),
    });

    // Erhöhe (Metamagie) adds this many dice per level to the spell's dice instead of using its table (0 = table).
    schema.raiseDicePerLevel = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });

    // A computed cost of a "?" spell (helpers/spellTreatment.mjs#computeFormulaMana): a formula of the caster, or one
    // with "@targetLevel" for every targeted creature; tiers "12: a; 24: b; : c". Blank = the caster chooses.
    schema.manaFormula = new fields.StringField({ required: true, blank: true, initial: "" });
    // The casting time of such a spell in hours per level of the target (shown on the card).
    schema.castHoursPerLevel = new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 });

    // What the spell does besides damage and statuses (helpers/spellTreatment.mjs), by a button on the cast card.
    schema.treatment = new fields.SchemaField({
      kind: new fields.StringField({
        required: true, blank: true, initial: "",
        choices: ["", "cureStatus", "woundDamage", "cauterization", "maxNegativeHeal", "deathWard", "revive", "cauterizeWounds"]
      }),
      // cureStatus: the statuses it can cure, strongest first. revive: the statuses it takes away.
      statuses: new fields.StringField({ required: true, blank: true, initial: "" }),
      // cureStatus: how many stacks, plus perExtra for every paid extra cost step.
      count: new fields.NumberField({ ...requiredInteger, initial: 1, min: 0 }),
      perExtra: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // woundDamage/cauterization: the Mana per healed point.
      manaPerPoint: new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0.1 }),
      // Formula: the most one cast heals (woundDamage/cauterization), empty = no limit; every Überladung adds it again.
      maxPerCast: new fields.StringField({ required: true, blank: true, initial: '' }),
      // revive: levels of Exhaustion it leaves, and whether all resources come back.
      exhaustion: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      fullRestore: new fields.BooleanField({ initial: false }),
    });

    // Items the spell creates in the caster's inventory (essences), with a number of uses per day.
    schema.createItems = new fields.SchemaField({
      // Comma separated; with more than one the caster splits the count.
      names: new fields.StringField({ required: true, blank: true, initial: "" }),
      count: new fields.StringField({ required: true, blank: true, initial: "1" }),
      weight: new fields.NumberField({ required: true, nullable: false, initial: 0.1, min: 0 }),
      // A formula of the caster; blank = no limit.
      perDay: new fields.StringField({ required: true, blank: true, initial: "" }),
    });

    // An element picked (or rolled) for every single cast, which the spell's
    // effect then adapts to - see helpers/spells.mjs#SPELL_ELEMENT/
    // resolveSpellDamages and helpers/damageApplication.mjs#
    // applySpellEffectGroup:
    // - Damage entries whose type is "Gewähltes Element" deal that element.
    // - "{element}" in the key/value/name of a Foundry effect's changes is
    //   replaced by the element's key when it is applied (e.g. key
    //   "system.skillLevelBonus.{element}Resistance" = a resistance to
    //   whichever element was chosen).
    // mode: "none" (off), "choice" (the caster picks one of the allowed
    // elements at cast time - optionally with a "random" option too, for
    // spells where choosing is gated by a check) or "random" (rolled by the
    // system, 1dN over the allowed elements, again for every cast).
    schema.elementChoice = new fields.SchemaField({
      mode: new fields.StringField({ required: true, blank: false, initial: "none", choices: ["none", "choice", "random"] }),
      allowRandom: new fields.BooleanField({ required: true, initial: false }),
      // Which elements may be chosen/rolled (a damage type each, see
      // CONFIG.SKSK.damageTypes) - all of them by default.
      allowed: new fields.SchemaField(Object.fromEntries(
        Object.keys(CONFIG.SKSK.damageTypes).map(key => [key, new fields.BooleanField({ required: true, initial: true })])
      )),
    });

    // Switch: this spell's damage ignores the target's Barrier and goes
    // straight to Life - see helpers/damageApplication.mjs#
    // applyResolvedDamageEntries (damage entries carry it as ignoresBarrier).
    schema.ignoresBarrier = new fields.BooleanField({ initial: false });

    // Whether the spell needs an attack roll at all, against the target's
    // Magic Resistance - independent of, and combinable with, the saving
    // throws below (see helpers/spell-rolls.mjs#renderSpellEffectParts,
    // helpers/attackRolls.mjs#computeSpellAttackBonus/rollAttackPair). Some
    // spells fire more than one separate attack (e.g. multiple bolts),
    // hence a count rather than a plain toggle.
    schema.attackRoll = new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      count: new fields.NumberField({ ...requiredInteger, initial: 1, min: 1 }),
    });

    // Zero or more saving throws the target must beat. Each starts from a
    // flat base (usually 10) plus any number of attribute- and skill-based
    // bonuses. Every bonus is scaled by its own formula, where "@value"
    // stands for the chosen attribute's value/modifier or the chosen
    // skill's current level - e.g. a base of 10, an attribute bonus of the
    // Willpower modifier (formula "@value"), and a skill bonus of half the
    // Magic Control level (formula "@value / 2").
    schema.savingThrows = new fields.ArrayField(new fields.SchemaField({
      label: new fields.StringField({ required: true, blank: true }),
      baseValue: new fields.NumberField({ ...requiredInteger, initial: 10 }),
      // Set (0-based extra-cost step): this saving throw only exists once
      // that step (or a higher one) was paid at cast time - an additional
      // save an "Es kann mehr Mana gezahlt werden" step makes necessary.
      // null = always.
      extraCostIndex: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
      // "Wettstreit" (contest): instead of resolving against a fixed DC
      // (baseValue, ignored while this is on), the caster's own d20 + this
      // save's attribute-/skill-bonuses is rolled once, right when the
      // saving-throw button is rendered in chat, and whoever clicks that
      // button rolls their own d20 + testAttributes/testSkills against
      // that fixed roll instead of a DC - see helpers/spell-rolls.mjs#
      // renderSavingThrowButton/resolveAndRollSavingThrow.
      contest: new fields.BooleanField({ initial: false }),
      // A Concentration check: the skill Konzentration and the bonus on such checks count on top of the attribute.
      concentration: new fields.BooleanField({ initial: false }),
      // Comma separated statuses of the creature that recommend Nachteil for this save ("fly,hover").
      disadvantageStatuses: new fields.StringField({ required: true, blank: true, initial: "" }),
      // Creatures with one of these statuses fail without a chance (Kontinentalbeben: prone creatures are caught).
      autoFailStatuses: new fields.StringField({ required: true, blank: true, initial: "" }),
      // The roller adds this attribute's modifier on top of what it tests (Fluch der Machtketten: Aura + Konstitution).
      extraTargetAttribute: new fields.StringField({ required: true, blank: true, initial: "" }),
      attributeBonuses: new fields.ArrayField(new fields.SchemaField({
        attribute: new fields.StringField({ required: true, blank: false, initial: "wil" }),
        // true: the attribute's modifier: false: its full value.
        useModifier: new fields.BooleanField({ initial: true }),
        formula: new fields.StringField({ required: true, blank: true, initial: "@value" }),
      })),
      skillBonuses: new fields.ArrayField(new fields.SchemaField({
        skill: new fields.StringField({ required: true, blank: false, initial: "magicControl" }),
        formula: new fields.StringField({ required: true, blank: true, initial: "@value" }),
      })),
      // What the TARGET rolls to resist this saving throw (d20 + that
      // attribute's modifier, or that skill's level, vs. the value above).
      // Any number of either may be set - the target may use whichever
      // they have. Attributes are a fixed checkbox set (only 8); skills
      // are an open list since there are 100+.
      testAttributes: new fields.SchemaField({
        str: new fields.BooleanField({ initial: false }),
        dex: new fields.BooleanField({ initial: false }),
        con: new fields.BooleanField({ initial: false }),
        per: new fields.BooleanField({ initial: false }),
        wil: new fields.BooleanField({ initial: false }),
        aur: new fields.BooleanField({ initial: false }),
        cha: new fields.BooleanField({ initial: false }),
        app: new fields.BooleanField({ initial: false }),
      }),
      testSkills: new fields.ArrayField(new fields.StringField({ required: true, blank: false, initial: "stealth" })),
    }));

    // Zero or more damage instances. Each is independently tied to the
    // attack roll, to one specific saving throw (by index into
    // savingThrows above), or applied unconditionally. attributeBonuses/
    // skillBonuses scale the damage the same way a saving throw's bonuses
    // scale its value - a flat number to add once the formula is actually
    // rolled, each independently scaled by its own "@value" formula.
    // Festhalten: the Strength DC (a formula of the caster) to get free of the restraint this spell applies.
    schema.restrainedEscapeDc = new fields.StringField({ required: true, blank: true, initial: "" });
    // A mental effect: its effects do not reach a mentally immune creature (Dominante Immunität).
    schema.mentalEffect = new fields.BooleanField({ initial: false });
    // The caster gets back this percentage of the damage the spell does (Grüntalisman).
    schema.drainPercent = new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0, max: 100 });
    schema.damages = new fields.ArrayField(new fields.SchemaField({
      // Only the creature hit directly takes it, not the others in the area (Feuerball).
      // Only for a caster with these skills ("divination:4", see helpers/divinationRules.mjs#parseRequirements).
      requiresSkills: new fields.StringField({ required: true, blank: true, initial: "" }),
      primaryOnly: new fields.BooleanField({ initial: false }),
      // A heal of this element: it never damages; only Barriers and an immunity against the element stop it.
      heal: new fields.BooleanField({ initial: false }),
      // Only for creatures that had a poison before this cast.
      vsPoisoned: new fields.BooleanField({ initial: false }),
      // Only for creatures that were wounded before (Blutdorn), or once per started so many points of the target's
      // Wound value before the hit (Blutreißerwaffe; 0 = once).
      onlyWounded: new fields.BooleanField({ initial: false }),
      woundSteps: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
      formula: new fields.StringField({ required: true, blank: true, initial: "1d6" }),
      damageType: new fields.StringField({ required: true, blank: false, initial: "fire" }),
      // "extraCost": gated on extraManaCosts (see above) instead of the
      // attack roll/a saving throw/nothing - applies whenever the tier paid
      // at cast time is at least extraCostIndex + 1 (cumulative, so a higher
      // paid tier also includes every lower-indexed "extraCost" entry).
      // "ongoing": dealt by the after-effect number ongoingIndex (see "ongoing" below), once per tick.
      // "action": dealt by the action number actionIndex (see "actions" below). "enchant": what the spell adds to a
      // weapon it is cast on (helpers/weaponEnchant.mjs).
      trigger: new fields.StringField({
        required: true, blank: false, initial: "unconditional",
        choices: ["attack", "save", "unconditional", "extraCost", "ongoing", "action", "enchant"]
      }),
      ongoingIndex: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
      actionIndex: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
      ...outcomeFields(),
      savingThrowIndex: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
      extraCostIndex: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
      // Only for damageType "@barrier" ("Barriere": the roll is not damage
      // but Barrier this spell grants, see helpers/barrier.mjs): whether it
      // stacks with other stackable Barrier (default: no), and how long it
      // lasts - barrierDuration 0 = unlimited, else that many
      // barrierDurationUnit ("rounds", "minutes", "hours", "days").
      barrierStackable: new fields.BooleanField({ initial: false }),
      barrierDuration: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      barrierDurationUnit: new fields.StringField({
        required: true, blank: false, initial: "rounds", choices: ["rounds", "minutes", "hours", "days"]
      }),
      attributeBonuses: new fields.ArrayField(new fields.SchemaField({
        attribute: new fields.StringField({ required: true, blank: false, initial: "str" }),
        useModifier: new fields.BooleanField({ initial: true }),
        formula: new fields.StringField({ required: true, blank: true, initial: "@value" }),
      })),
      skillBonuses: new fields.ArrayField(new fields.SchemaField({
        skill: new fields.StringField({ required: true, blank: false, initial: "axe" }),
        formula: new fields.StringField({ required: true, blank: true, initial: "@value" }),
      })),
    }));

    // Zero or more predefined status effects (from the world's Status
    // Effects list) this spell applies - each independently tied to the
    // attack roll, a specific saving throw (by index into savingThrows
    // above), or unconditional, same trigger coupling as Damage above. See
    // helpers/damageApplication.mjs#applySpellEffectGroup - entries sharing
    // the same trigger+savingThrowIndex are applied together via one
    // button (see helpers/spell-rolls.mjs#renderSpellEffectSaveButtonHTML
    // for "save", renderSpellEffectApplyButtonHTML for "attack"/
    // "unconditional").
    schema.statusEffects = new fields.ArrayField(new fields.SchemaField({
      statusId: new fields.StringField({ required: true, blank: true, initial: "" }),
      stacks: new fields.NumberField({ ...requiredInteger, initial: 1, min: 1 }),
      // As many stacks as a formula of the caster says instead (Drachenbrecher: Wounds by Magiekontrolle).
      stacksFormula: new fields.StringField({ required: true, blank: true, initial: "" }),
      // Set (0-based extra-cost step): this entry is only applied once that
      // step (or a higher one) was paid at cast time, and its stacks count
      // once per time that step was chosen. null = always.
      extraCostIndex: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
      // "ongoing": given by the after-effect number ongoingIndex, on every tick (after a failed save, if it has one).
      trigger: new fields.StringField({
        required: true, blank: false, initial: "unconditional",
        choices: ["attack", "save", "unconditional", "ongoing"]
      }),
      savingThrowIndex: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
      ongoingIndex: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
      // Only creatures up to this size get it: a size category, "caster" (the caster's own size) or blank for all.
      maxSize: new fields.StringField({ required: true, blank: true, initial: "" }),
    }));

    // Zero or more freeform Active Effects this spell applies - each its
    // own linked ActiveEffect (effectId, bind-then-toggle pattern like
    // Technique's own effectId - see helpers/spell-rolls.mjs#
    // ensureLinkedSpellEffect), living as a disabled template on the
    // CASTER's own actor until copied onto whoever it lands on. Same
    // trigger coupling as statusEffects above; "name" is just a friendly
    // label for the GM's own list (also the copied effect's default name
    // until renamed in Foundry's own effect editor).
    schema.foundryEffects = new fields.ArrayField(new fields.SchemaField({
      name: new fields.StringField({ required: true, blank: true, initial: "" }),
      effectId: new fields.StringField({ required: true, blank: true, initial: "" }),
      // Same gate as statusEffects.extraCostIndex above.
      extraCostIndex: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
      trigger: new fields.StringField({
        required: true, blank: false, initial: "unconditional",
        choices: ["attack", "save", "saveSuccess", "unconditional"]
      }),
      savingThrowIndex: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
      // Picked at the cast (rules.choiceExtraMana): entries of one group are the alternatives. 0 = always.
      choiceGroup: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // Magic schools the caster needs at level 1 to pick it.
      requiresSkills: new fields.StringField({ required: true, blank: true, initial: "" }),
    }));

    // Nachwirkungen (helpers/ongoing.mjs): what the spell keeps doing to a creature (or to everyone in its area) after
    // the cast. It is put on like a status effect (trigger attack/save/unconditional) or lies in the spell's template
    // ("area"). What a tick deals are the damage and status entries with trigger "ongoing" and this entry's index.
    schema.ongoing = new fields.ArrayField(new fields.SchemaField({
      label: new fields.StringField({ required: true, blank: true, initial: "" }),
      trigger: new fields.StringField({
        required: true, blank: false, initial: "save", choices: ["attack", "save", "unconditional", "area", "follow"]
      }),
      savingThrowIndex: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
      extraCostIndex: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
      // Only an area: damage for who stands on its very centre instead (Fackellicht), a share of the temperature there as
      // damage (Inferno: temperature / heatDivisor), a skill that takes one point off per level (Hitzeresistenz), and
      // "side": the entry belongs to the strip beside the area (Feuerwand), not to the area itself.
      centreFormula: new fields.StringField({ required: true, blank: true, initial: "" }),
      // Only for who stands in the middle of the area (Splittersturm: the occupied squares), see rules.centreRadius.
      centreOnly: new fields.BooleanField({ initial: false }),
      heatDivisor: new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
      resistSkill: new fields.StringField({ required: true, blank: true, initial: "" }),
      zone: new fields.StringField({ required: true, blank: true, initial: "", choices: ["", "side"] }),
      // When it ticks: at the start/end of the affected creature's turn, or at the start of the caster's.
      timing: new fields.StringField({
        required: true, blank: false, initial: "turnStart", // "enter" never ticks at a turn: only whoever moves into (or through) the area takes it.
        choices: ["turnStart", "turnEnd", "casterTurnStart", "enter"]
      }),
      // How many ticks (a formula of the caster); blank = until it is removed.
      rounds: new fields.StringField({ required: true, blank: true, initial: "10" }),
      // "end": a passed save ends it. "each": a save on every tick decides what that tick does.
      repeatSave: new fields.StringField({ required: true, blank: false, initial: "none", choices: ["none", "end", "each"] }),
      repeatSaveIndex: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // When the repeated save is rolled; blank = together with the tick.
      saveTiming: new fields.StringField({ required: true, blank: true, initial: "", choices: ["", "turnStart", "turnEnd", "ap"] }),
      // What the save costs when it is bought (saveTiming "ap").
      saveApCost: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 1, min: 0 }),
      // Its end also takes away the statuses and effects this spell put on the creature.
      endsEffects: new fields.BooleanField({ initial: false }),
      // With repeatSave "each": a passed save also ends it (Illusionärer Tod).
      endOnSuccess: new fields.BooleanField({ initial: false }),
      stackable: new fields.BooleanField({ initial: false }),
      // Ends when the caster loses Concentration.
      concentration: new fields.BooleanField({ initial: false }),
      // Of all after-effects with the same group only the newest stays on a creature (the pulse heals).
      group: new fields.StringField({ required: true, blank: true, initial: "" }),
      // Ends when the caster has no Life left, is unconscious or dead.
      casterBound: new fields.BooleanField({ initial: false }),
      // Changes its Active Effect carries while it lasts, "key = value" per line; "{formula}" is worked out at cast time.
      changes: new fields.StringField({ required: true, blank: true, initial: "" }),
      // A status the creature gets when the after-effect runs out (Innere Kraft: Exhaustion).
      expireStatusId: new fields.StringField({ required: true, blank: true, initial: "" }),
      // An area ("area" trigger) also ticks for whoever moves into it (once per round, shared with the turn tick).
      onEnter: new fields.BooleanField({ initial: false }),
      // Switched off until a variant switches it on ("ongoing.1.disabled" = false, "Wasser sammeln").
      disabled: new fields.BooleanField({ initial: false }),
      // An area: a creature that fails the save (or has none) is pulled so many metres towards its middle; "outerOnly":
      // not those that are in the middle already.
      pull: new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
      outerOnly: new fields.BooleanField({ initial: false }),
      // What it gives lasts only while the creature stays in the area; a passed save ends it.
      hold: new fields.BooleanField({ initial: false }),
      // The item effect of the spell a failed save puts on the creature, and a note for the chat.
      failEffectId: new fields.StringField({ required: true, blank: true, initial: "" }),
      failNote: new fields.StringField({ required: true, blank: true, initial: "" }),
      // An area with modes: this entry only acts while that mode is chosen; only creatures with one of these statuses.
      areaMode: new fields.StringField({ required: true, blank: true, initial: "" }),
      onlyStatuses: new fields.StringField({ required: true, blank: true, initial: "" }),
      // "breathe": at the turn start the creature chooses to breathe (it takes the tick) or to hold its breath.
      choice: new fields.StringField({ required: true, blank: true, initial: "", choices: ["", "breathe"] }),
      // Elektrisches Feld: once per turn of whoever's turn it is; a second save after a failed one, whose failure stacks a
      // status and brings the damage back at the next turn.
      perTurn: new fields.BooleanField({ initial: false }),
      followSaveIndex: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
      followStatus: new fields.StringField({ required: true, blank: true, initial: "" }),
      followStacks: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
      followRepeat: new fields.BooleanField({ initial: false }),
      // The caster gets the Life (and Mana) taken.
      drainToCaster: new fields.BooleanField({ initial: false }),
      // Outside of Combat it only ticks every so many minutes (0 = every round), then with this formula (blank = as usual).
      outsideMinutes: new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
      outsideFormula: new fields.StringField({ required: true, blank: true, initial: "" }),
      // ... and only for characters; others are not gnawed at outside Combat.
      outsideCharactersOnly: new fields.BooleanField({ initial: false }),
      // Säuredusche: freeing a sprayed creature costs so many AP (0 = it cannot), with the save "repeatSaveIndex".
      washApCost: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
      // Wurm: the damage also takes maximum Life as a curse ("640:320": Mana to break, to redirect); it ends once the
      // status is gone; with this status the second save ("followSaveIndex") is due after every tick, and a failed one
      // removes "followCure" and puts the entry "followOngoing" (trigger "follow") in the place of this one.
      maxLifeCurse: new fields.StringField({ required: true, blank: true, initial: "" }),
      whileStatus: new fields.StringField({ required: true, blank: true, initial: "" }),
      followWhenStatus: new fields.StringField({ required: true, blank: true, initial: "" }),
      followOngoing: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
      followCure: new fields.StringField({ required: true, blank: true, initial: "" }),
      // Höllengreifer: at the end of every turn the creature is pulled so many metres down.
      sink: new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
    }));

    // Actions a spell grants (helpers/spellActions.mjs): a button on its card ("card") or an entry in the Actions
    // window while the spell holds ("temporary": its effect or area carries it).
    schema.actions = new fields.ArrayField(new fields.SchemaField({
      label: new fields.StringField({ required: true, blank: true, initial: "" }),
      where: new fields.StringField({ required: true, blank: false, initial: "temporary", choices: ["card", "temporary"] }),
      // Lebendreich: offered as a button at every turn of the caster while the area of the spell lasts.
      atTurn: new fields.BooleanField({ initial: false }),
      // roll: its damage entries and saving throw. move: place the area anew. mode: choose the mode of the area.
      // attack: the attack of the cast again (Vampirische Berührung); scythe: conjure the scythe of Tod's Sense.
      kind: new fields.StringField({ required: true, blank: false, initial: "roll", choices: ["roll", "move", "mode", "attack", "scythe", "cast", "reinforce", "lower", "explode", "control", "detect", "release", "dismiss"] }),
      // "control": the AP it costs the controlled creature and the item effect it gets (Puppenspieler).
      targetApCost: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      targetEffectId: new fields.StringField({ required: true, blank: true, initial: "" }),
      // Mana the action costs on top, once per round only, and the spell a "cast" action casts for free.
      manaCost: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      oncePerRound: new fields.BooleanField({ initial: false }),
      spell: new fields.StringField({ required: true, blank: true, initial: "" }),
      // "cast": other dice than the spell's own (Blitzhagel: 2d12).
      formula: new fields.StringField({ required: true, blank: true, initial: "" }),
      // Only after a cast with this variant (its number from 1), negative: only without it (Blitzhagel, Ladung).
      onlyVariant: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
      apCost: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      rpCost: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // Fewer AP from this skill level on (Investitur: Reflexe 3 -> 1 AP).
      fastSkill: new fields.StringField({ required: true, blank: true, initial: "" }),
      fastLevel: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      fastApCost: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // A template to place for it.
      indicator: new fields.StringField({ required: true, blank: true, initial: "" }),
      distance: new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
      savingThrowIndex: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
      // The modes of a "mode" action: "id=Label; id=Label".
      modes: new fields.StringField({ required: true, blank: true, initial: "" }),
      // How far "move" may go (a formula of the caster, metres).
      moveDistance: new fields.StringField({ required: true, blank: true, initial: "" }),
      note: new fields.StringField({ required: true, blank: true, initial: "" }),
    }));

    // "For X AP again": a button on the chat card repeats the effect of the cast, without its Mana cost.
    schema.retrigger = new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      apCost: new fields.NumberField({ ...requiredInteger, initial: 1, min: 0 }),
      rpCost: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
    });

    // Varianten: extra effects this spell triggers when a marker is present
    // on the caster - e.g. the Trickkunst "Infusion" spells or "Wasser
    // sammeln" (which merely put a status/effect on the caster) change the
    // NEXT spell cast. A variant is active while ALL its conditions are met
    // by the caster's active effects/statuses; its changes then apply to
    // this cast only (see helpers/spellVariants.mjs):
    // - changes: edits of any option of the spell, addressed by a path into
    //   its system data (e.g. "manaCost", "ranges.0.distance",
    //   "damages.0.formula", "duration") - set / add / multiply / append.
    // - addDamages/addStatusEffects: extra Damage/Status Effect entries.
    // - note: a free text line shown on the chat card.
    // A matching marker with the duration option "Bis Nutzung" is removed
    // once it was used by a cast; one with any other duration triggers the
    // variant on every cast while it lasts.
    // Metamagie: the rule this spell stands for when it changes the NEXT spell
    // its caster casts, whatever that is (see helpers/metamagic.mjs). Blank for
    // an ordinary spell.
    // Special behaviour that only some spells have (helpers/spellLinks.mjs, spellSpecials.mjs). Every value has a default,
    // so that a variant may change it through "rules.…".
    const number = (initial = 0) => new fields.NumberField({ required: true, nullable: false, initial, min: 0 });
    const text = (initial = "") => new fields.StringField({ required: true, blank: true, initial });
    const flag = () => new fields.BooleanField({ initial: false });
    schema.rules = new fields.SchemaField({
      // A charm: damage by the caster or an ally ends it.
      endsOnDamage: flag(),
      // Once it ends (or the save succeeds) the creature is immune to this spell for so long.
      immunityMinutes: number(),
      // A contest lost by this much turns the spell on the caster (0 = never).
      reverseMargin: number(),
      // An invisibility: an attack, a spell or an action of so many AP ends it, after "breakCount" such actions.
      breaksOnAttack: flag(), breaksOnSpell: flag(), breaksOnAp: number(), breakCount: number(1),
      // Unerkannt: the other stealth bonuses from spells count half while it holds.
      halveStealth: flag(),
      // Further targets for extra Mana (and AP) each, beyond the "included" ones of the base cost.
      targets: new fields.SchemaField({ included: number(), extraMana: number(), extraAp: number(), min: number(), max: number() }),
      // Damage of this spell: disadvantage on the Concentration check, or it fails by itself; extra damage when it fails.
      concentrationDisadvantage: flag(), concentrationAutoFail: flag(),
      concentrationFailFormula: text(), concentrationFailType: text("dark"),
      // Damage a target takes on top while it concentrates, which also ends the Concentration.
      breakConcentrationFormula: text(),
      // A share of this spell's damage for everyone around the target (a button on the card).
      splashPercent: number(), splashRadius: number(), splashType: text("dark"),
      // A failed contest notes the caster's roll for the later Aura roll against it.
      memory: flag(),
      simulacrum: flag(), simulacrumManaRegen: flag(),
      // Duplicates that may take an attack: how many, their AC/MR (a formula of the caster) and a flat bonus on it.
      mirrorCount: number(), mirrorValue: text(), mirrorBonus: number(),
      // Whoever still sleeps after so many minutes gets a Pause, this often until the next Anpassungspause.
      napMinutes: number(), napUses: number(1),
      // Weapons the spell conjures ("label | dice | damage type | properties | number" per line) and their note.
      conjure: text(), conjureNote: text(),
      // Lines per Überladung ("1,2,4,8"): each one is placed and rolled on its own.
      lines: text(),
      // Unterhalt worked out for the target (as manaFormula).
      upkeepFormula: text(),
      // How many creatures it may affect, and how many more per Überladung (card line).
      targetLimit: number(), overchargeTargets: number(),
      // Within so many metres of the caster: this much more damage, and only then a saving throw (Lufthammer).
      nearRange: number(), nearBonus: number(),
      // A weapon spell: range +percent per level of the school (at least so many metres per level), and the share of the
      // extra damage when it is cast on the body (Kampfkunst); 0 = not on the body.
      enchantRangePercent: number(), enchantRangeMin: number(), enchantBodyPercent: number(),
      // A hit bonus of the weapon spell (a formula of the caster, Fließende Waffe).
      enchantHit: text(),
      // Halved Mana once each: with this skill at level 1, and when a Patron of the caster has this element.
      halveManaSkill: text(), halveManaElement: text(),
      // Its effect counts double on a creature without light or heavy armor.
      doubleUnarmored: flag(),
      // Effects of the same group do not stack: a new one removes the others (the element shields).
      shieldGroup: text(),
      // An element immunity the creature already has becomes absorption.
      upgradeImmunity: flag(),
      // A button to pass the Concentration on to the creature that carries the effect (Fliegen).
      transferConcentration: flag(),
      // The area: rounds it lasts without after-effects (a formula; blank = until removed), a second circle around it
      // (metres) for the effects flagged "aura", and its first mode.
      areaRounds: text(), auraRadius: number(), areaMode: text(),
      // A weapon spell lasts this many minutes, plus so many per Überladung.
      enchantMinutes: number(), enchantOverchargeMinutes: number(),
      // A check the caster rolls from the card: d20 + attribute modifier + skill level against a DC.
      checkLabel: text(), checkDc: number(), checkAttribute: text(), checkSkill: text(),
      // Death magic (helpers/curses.mjs, helpers/deathSpells.mjs).
      // A curse: its after-effect can be broken or redirected with Zauberkontrolle (at this Mana, times 1 + paid
      // extra-cost tier) and the save is repeated after a Genesungspause.
      curse: flag(), curseBreakMana: number(), curseRedirectMana: number(),
      // Pain (Schmerz, Qual, Pein): creatures that feel no pain are not affected.
      pain: flag(),
      // Hexfluch: an attribute is chosen at cast, and the target takes extra necrotic damage (helpers/curses.mjs); a new
      // one may be laid for so many RP when the target dies.
      hex: flag(), chooseAttribute: flag(), recurseRp: number(),
      // Pein: the damage per tick drops by 1d4 every so many days, down to this much; then Concentration is possible again.
      decayDays: number(), decayMin: number(),
      // Only living creatures (not undead or constructs) are hurt or healed by it.
      livingOnly: flag(),
      // Trockenheit: double damage to plants and water beings.
      doubleVsPlantsWater: flag(),
      // Verwesende Waffe: each hit takes this much off the target's healing for a round.
      healCut: number(),
      // The effects of the cast (trigger "unconditional") go onto the caster by themselves (Vampirische Berührung).
      selfEffects: flag(),
      // Vampirische Berührung: the damage of the cast also rides on every unarmed attack while it lasts.
      enchantSelf: flag(),
      // Nekrotischer Puls: undead are healed by this many times the damage.
      undeadHeal: number(),
      // Ring des Todes: the save is rolled against the caster's attack roll; Negative Life only on a failed save.
      contestIsAttack: flag(), negativeLifeOnFail: flag(),
      // Tod: the save adds all tested attributes and is rolled against the value of this attribute of the caster; a
      // failed save kills (not the immune, who only take the damage).
      saveSum: flag(), dcAttributeValue: text(), killOnFail: flag(),
      // Auslöschung ("extinction") and Tod allem ("all"): a list of those in the area, confirmed before they die.
      massKill: text(),
      // Rache der Toten: damage to the maximum Life and Mana, paid with as much Mana.
      revenge: flag(),
      // Dunkler Strom: healing the caster cannot use comes off the Negative Life of the damaged.
      drainOverflow: flag(),
      // Energie des Todes, Verfluchte Magie, Untoter Champion, Tod's Sense, Pein.
      energy: flag(), cursedCast: flag(), champion: flag(), scythe: flag(), saveAfterHit: flag(),
      // Fire magic (helpers/fireSpells.mjs).
      // AP taken off after every other reduction, never below 1 (Hitzestrahl in the heat).
      apCutFinal: number(),
      // How many cauterized Wounds a failed save gives (a formula of the caster); blank = one.
      cauterWounds: text(),
      // Energie gewinnen (radius of the cooled spot, +as much per Überladung), Hitzewirken (radius it cools),
      // Wärme kontrollieren (radius, +5 m per 2 extra Mana per °C).
      harvestRadius: number(), heatDraw: number(), climate: number(),
      // Feuerschild, Lebende Flamme (warmth around the caster after each fire spell), Grausame Hand.
      fireShield: flag(), livingFlame: flag(), flameHeat: number(), flameRadius: number(), cruelHand: flag(), againstBaseAc: flag(),
      // Vaporisieren in the heat: fewer AP per 10 °C above 40, the air cools down to 40 and the caster burns.
      vapourHeat: flag(),
      // Brennende Kombination: the next spell can set an area of this radius on fire.
      burnRadius: number(),
      // Verzögerte Explosion: dice added per round held, and how many times at most.
      blastDice: text(), blastMax: number(),
      // Einäschern: Mana Zauberkontrolle needs to put the flames out.
      dispelMana: number(),
      // An aura around the caster for the area after-effects (Investitur); a leash the area follows (Fackellicht);
      // which range is the template and which a second circle of light (1 = first range, 0 = the first area one / none).
      selfAura: number(), areaFollow: number(), areaRange: number(), lightRange: number(),
      // An area that loses one more round while an enemy stands in it.
      areaDrainsNearEnemies: flag(),
      // Growth of a wall per Überladung, and the strip beside it (Feuerwand).
      growLength: number(), growWidth: number(), sideBand: number(),
      // Kauterisiere Wunden in the heat: the damage per started 10 of Wound value.
      heatedTreatment: flag(),
      // Earth magic (helpers/earthSpells.mjs).
      // Difficult terrain: the area costs this many times the movement (2 = double).
      areaTerrain: number(),
      // Water magic. Further values ("key:value, ...") the cast adds to the spell's effect ("Wasser sammeln").
      effectChanges: text(),
      // A casting of minutes: every mage of the circle shortens it by twice their level in this skill, in rounds.
      castTimeSkill: text(),
      // A wall: ranged attacks through it have Nachteil, fire through it is halved, and passing it counts as entering.
      crossingWall: flag(),
      // Moving the area takes along the creatures it holds.
      areaCarries: flag(),
      // The Mana cost is the Magic Resistance of the target, for the cast and for every repeated save.
      manaFromTargetMr: flag(),
      // A round area that does not take its own caster (Erschütterung).
      excludeCaster: flag(),
      // Each projectile has its own saving throw buttons (Steinprojektil).
      savePerAttack: flag(),
      // A restraint of this spell is escaped for so many AP (0 = at the start of the turn), a failed attempt may hurt,
      // and escaping may end the construct that holds (Steinerne Faust).
      escapeApCost: number(), escapeFailDamage: text(), escapeFailType: text("earth"), escapeEndsConstruct: flag(),
      // A construct on the map (helpers/earthRules.mjs#CONSTRUCT_KINDS), how many rounds it lasts (formula, blank =
      // until removed) and what Manaresonanz does with it: damage in a radius, other damage to the held creature, with
      // the scaling of its creator or without.
      construct: text(), constructRounds: text(), resonanceFormula: text(), resonanceHeld: text(), resonanceRadius: number(),
      resonanceScaling: flag(),
      // This spell sets the constructs off (Manaresonanz).
      resonator: flag(),
      // Traps: how many are set (formula, rolled at cast) and the radius around a trap that is hurt as well.
      mineCount: text(), trapRadius: number(),
      // Columns: Armor Class and Life (formulas of the caster), reach (and metres more per Überladung), the Mana each
      // construct in reach gives at the caster's turn, and the wave each construct in reach sends out.
      columnAc: text(), columnLife: text(), columnRange: number(), columnRangeGrowth: number(), columnMana: number(),
      pulseFormula: text(), pulseRadius: number(),
      // Columns of a seal stand at this distance around their target.
      sealRadius: number(),
      // Casting it switches its Unterhalt on (Splittersturm).
      sustainOnCast: flag(),
      // The middle of the area (metres from its centre) with its own after-effects, and the save for blinded creatures
      // (number of the saving throw, 1 = the first; 0 = none).
      centreRadius: number(), blindSave: number(),
      // What each Überladung adds to the values of the spell's effect ("key:value, ..."), and to each range ("8, 4").
      overchargeChanges: text(), rangeGrowth: text(),
      // A weapon spell deals this much more (formula) to a creature in heavy armor.
      heavyArmorBonus: text(),
      // Passed and failed saves of its after-effect are counted up to this many; so many failed ones give the status.
      saveTally: number(), tallyStatus: text(),
      // Creatures with immunity or absorption against this element are not affected at all (Fleisch zu Stein: earth).
      immuneElement: text(),
      // Investitur der Erde: earth spells may be cast again for 1 AP.
      investiture: flag(),
      // Erbauen: a calculator for volume, material and ritual on the card.
      buildCalculator: flag(),
      // Light magic (helpers/lightSpells.mjs, lightWindows.mjs).
      // Heilig: each instance of a Weakness adds this many times the damage (0 = once).
      weaknessPerStack: number(),
      // Several attacks: the targeted creatures are assigned to them one by one.
      splitTargets: flag(),
      // Lichtschlag: this share (percent) of the target's Armor Class is added to the damage.
      targetAcShare: number(),
      // "status:percent": that much more damage against a creature that has the status already ("restrained:50").
      statusBonus: text(),
      // Projektile: only this share (percent) of the bonuses from skills and Gunst counts (0 = all).
      skillBonusPercent: number(),
      // A weapon spell: Vorteil is recommended for the first attack of a round with it.
      enchantFirstStrike: flag(),
      // Erkenne ...: the creature category that is sensed; with the extra Mana also who is hostile and through walls.
      detect: text(), detectHostile: flag(), detectWalls: flag(),
      // The area of this spell is a light source on the map.
      areaGlow: flag(),
      // Schwächendes Licht: the empowered spell offers the save; so many d20 of a failed one have Nachteil (formula).
      weakenNext: flag(), d20Charges: text(),
      // Richten: a creature weak to this element dies on a failed save and takes all damage on a success.
      judgement: text(),
      // Heiliger Hammer: so many dice of the target's Life die (of its first and second class).
      lifeDiceCount: number(),
      // Himmelskettensiegel: the card offers the chains. Lichtreise and Hebe Fluch auf open their own window.
      chainSeal: flag(), lightJourney: flag(), liftCurse: flag(),
      // Elementar erschaffen: the maximum Mana is lower by the cost while it lasts.
      bindMana: flag(),
      // Dark magic (helpers/darkSpells.mjs, darkRules.mjs).
      // Added to the base Mana cost, a formula of the caster ("-20 * min(1, @skills.death)").
      manaModifier: text(),
      // Abschaum: every cast adds so much Mana until a Pause takes it back; casts with the same key share it.
      repeatCostStep: number(), repeatCostKey: text(),
      // Tötungsfluch: damage and reach by the level of a skill ("0: 1d6; 1: 2d8; : 6d12"), what a kill brings (1 FP of the
      // skill, from "killSoulLevel" on 1 more maximum Mana) and the creature categories it works on (comma list).
      tierSkill: text(), damageTiers: text(), rangeTiers: text(), killFpSkill: text(), killSoulLevel: number(), onlyCategories: text(),
      // Damage and Wounds against large creatures ("large:1.5; huge:2").
      sizeFactors: text(),
      // Dunkelspeerregen: the damage by how far the save was missed ("4: 4d10; 9: 8d10; : 24d10").
      marginDamage: text(),
      // Unheilige Rüstung: the changes of its effect follow the armor of the creature.
      armorWard: flag(),
      // The area of this spell is magical darkness on the map.
      darkness: flag(),
      // A weapon spell: the hit also inflicts this; the weapon cannot be put away while it lasts; only mundane weapons.
      enchantInflicts: new fields.StringField({ required: true, blank: true, initial: "", choices: ["", "wound", "cauterization"] }),
      enchantLocks: flag(), enchantMundane: flag(),
      // A curse that is not repeated after a Pause (Geas).
      curseNoRepeat: flag(),
      // Dunkle Verbindung: the after-effect binds the creature to its caster.
      bond: flag(),
      // Nature magic (helpers/natureSpells.mjs, natureRules.mjs).
      // The poison of this spell: a failed save also moves a weaker one a step up; its cloud does not poison who does
      // not breathe.
      poison: new fields.StringField({ required: true, blank: true, initial: "", choices: ["", "poisonMild", "poisonMedium", "poisonSevere", "poisonDeadly"] }),
      // A weapon can be coated for a minute: every hit that gets through saves against the poison ("poison"), against
      // Gift der Lähmung ("paralysis") or Giftschwäche ("weakness"). Its damage per hit are the "enchant" damages.
      coat: new fields.StringField({ required: true, blank: true, initial: "", choices: ["", "poison", "paralysis", "weakness"] }),
      // A weapon spell: Mana per hit, the attribute its attacks use, and the materials the weapon has to be made of.
      enchantMana: number(), enchantAttribute: text(), enchantMaterials: text(),
      // Natürlicher Strom: the marker it puts on doubles the damage dice of the next damage or heal spell.
      doubleDiceNext: flag(),
      // So many more constructs per Überladung (Dornenpeitsche), and a wall a failed save cannot pass (Dornenwand).
      constructPerOvercharge: number(), wallStops: flag(),
      // Heilendes Totem: how often it can heal (formula) - the area offers the heal to who starts there or enters.
      totemCharges: text(),
      // Dice each Überladung adds to the heal of the totem.
      overchargeDice: text(),
      // Gutbeeren: the created items are these berries (they heal, still hunger for a day and vanish with it).
      berries: flag(),
      // A summoning without a token: what comes, its size and one step per Überladung ("1,1+,2,2+,3,3+").
      summonName: text(), summonSize: text(), summonSteps: text(),
      // Energiestrudel: the area of this spell is a vortex that halves or negates the spells cast in it.
      vortex: flag(),
      // Lebendreich: the attack roll belongs to the action, the cast itself attacks nobody.
      actionAttacks: flag(),
      // Bard magic (helpers/songs.mjs). Who is reached when nothing is targeted: "allies" or "enemies" of the scene.
      audience: new fields.StringField({ required: true, blank: true, initial: "", choices: ["", "allies", "enemies"] }),
      // A held song: its effects lie on everyone who hears it; rounds it echoes on per Überladung.
      song: flag(), songEcho: number(),
      // Of the movement bonuses only those for speeds the creature has already.
      ownSpeedsOnly: flag(),
      // Springender Ton: a failed save takes this much off the Armor Class of the armor for the duration (in rounds),
      // and the worn armor loses as much Durability as the damage scales by.
      armorMalus: number(), armorMalusRounds: number(), durabilityByScaling: flag(),
      // Schneidender Ton: no damage on a critical success, death on a critical failure, dearer to revive (percent).
      critSaveNone: flag(), critFailKills: flag(), reviveSurcharge: number(),
      // Überhitzte Vorstellung: a creature under this spell takes these dice on top, it ends and the caster heals.
      consumeSpell: text(), consumeBonus: text(), consumeHeal: text(),
      // Manatransferton: the Mana is chosen and nothing makes it cheaper.
      manaGift: flag(),
      // Kampfkunst (helpers/martialSpells.mjs). Magic schools the caster needs at level 1 ("fire,earth").
      requiresSkills: text(),
      // Spells of the caster whose effects end when this one takes effect ("Fäuste Gottes,Giftige Klauen").
      endsEffects: text(),
      // Casting performs an attack with a Kampfkunst attack or an Infusion weapon: the "attack" damage of the spell
      // comes on top of it (damage type "@element" = that of the attack).
      strike: flag(),
      // ... against the AC without armor and shields, only Grund-AC, Konstitution and magic count.
      strikeBaseAc: flag(),
      // ... this much AC less against a creature in heavy armor or of size large and above.
      strikeBigAcIgnore: number(),
      // ... without the extra damage of effects whose names start so ("Magische Angriffe,Tödliche Angriffe").
      strikeWithout: text(),
      // ... its damage hits everyone this close to the creature that was hit, not the caster.
      strikeArea: number(),
      // ... it can be added to another attack spell (its Mana on top).
      strikeAddon: flag(),
      // A button on attack cards against the caster: this spell as a reaction, against the attacker.
      counterStrike: flag(),
      // targetAcShare counts the AC without what magic adds to it.
      acShareWithoutMagic: flag(),
      // How far the attack reaches by the caster's size ("tiny:2; small:6; ...").
      sizeRanges: text(),
      // The Unterhalt takes as much Life as Mana; if either is not there the spell ends.
      upkeepLife: flag(),
      // So much Mana per metre moved: the cast asks for the metres (at most twice the walking speed).
      manaPerMetre: number(),
      // Effect entries with a choice group are picked at the cast: one of each group, or with extra Mana several.
      choiceExtraMana: number(),
      // Offered when damage gets through: as much Mana as damage negates it.
      blockDamage: flag(),
      // Its card carries the contest for the soul (Seelenschmetterer).
      soulContest: flag(),
      // A line on the card with "{formula}" worked out for the caster.
      cardNote: text(),
      // Attacks of this spell compare with the Armor Class; their bonus is the modifier of this attribute and the school.
      armorClassAttack: flag(), attackAttribute: text(),
      // Space magic (helpers/spaceSpells.mjs). "key:value, ..." of a teleport and its cost (spaceRules.mjs#teleportCost,
      // "move:1" moves the caster); the Mana by the size of the target or by a message; Mana per level of the school.
      teleport: text(), sizeMana: text(), messageCost: text(), manaPerSchoolLevel: number(),
      // AP the casting time cannot go below.
      apFloor: number(),
      // An area: attacks through it count so much lower (a formula of the caster); teleports through it are disturbed
      // ("damage:4d8, wounds:5, daze:5", "catch:1" keeps the creature); magic does not work inside.
      crossingMalus: text(), warpsSpace: text(), antimagic: flag(),
      // "distance:10, perExtra:2": a failed save moves the creature away from or towards the caster.
      forcedTeleport: text(),
      // Offered when an attack is made: "backstep" (Rückschritt) or "scapegoat" (Sündenbock).
      reaction: text(),
      // The target chooses whether it resists at all.
      voluntarySave: flag(),
      // Zeitmagie (helpers/timeSpells.mjs). Death of old age: "target" or "radius:50" around the caster, and whether an
      // interrupted ritual takes the caster instead; the Pause of Zeitige Rast; "width:3, depth:1, distance:2, rounds:5"
      // of a Zeitschild; the stopped time of Momentstop; Mana per level of the target; years an after-effect ages.
      timeKill: text(), timeBackfire: flag(), timeRest: flag(), timeShield: text(), momentStop: flag(),
      targetLevelMana: number(), ageYears: number(),
      // No bonus damage of the caster (Zeitfraktur).
      noDamageBonus: flag(),
      // Chaos magic (helpers/chaosSpells.mjs, chaosRules.mjs). Both schools of one opposed pair at this level are needed;
      // dcDualSchool adds the level of that pair to the saving throws.
      dualSchools: number(), dcDualSchool: flag(),
      // Tiers by the caster's level ("0:10:1, 3:15:2" = level:Mana:value) for the "dice" or the "rays" of the spell; the
      // rays are so many separate damage rolls (a formula, "@steps" = paid extra-cost steps).
      castTiers: text(), castTierKind: text(), rays: text(), rayCount: number(),
      // Damage against creatures of inorganic material (actor key system.inorganic) is multiplied by this.
      inorganicFactor: number(),
      // "wil:15:magicControl:5": this check lets the caster pick the element, from that skill level on without it.
      elementCheck: text(),
      // "wil:18:Wildmagie": whoever casts inside the area saves; either way the table is drawn, a failure loses the spell.
      castInterference: text(),
      // Casting time rolled at the cast ("5d4"); with a paid extra-cost step so many AP instead (and a chosen duration).
      apCostFormula: text(), durationChoiceAp: number(),
      // Chaos-Käfig, the drifting Chaossturm, the Chaoswelle (metres per turn), the summoning (creatures and Mana by
      // level) and Wunsch, which casts another spell of the caster.
      cage: flag(), drift: flag(), waveMetres: number(), summonChoices: text(), summonMana: text(), imitate: flag(),
      // No other resource and no Life pays for the Mana.
      noAltResource: flag(),
      // Set by Wunsch on the imitated spell: school levels count so high, Gunst only from a Patron of this school.
      schoolLevelOverride: number(), patronSchool: text(), dcShift: text(),
      // Wahrsagung (helpers/divinationSpells.mjs).
      // The DC comes from the sum of the dcAttributeValue values ("per,wil") times this, rounded up (0 = 1).
      dcFactor: number(),
      // A button "read": "analysis" (values of the target after a failed save), "mana", "effects" or "resistances".
      reveal: text(),
      // Cast on oneself only: this Mana cost, no saving throw.
      selfMana: number(),
      // Several units are paid at once (questions, spell levels): each further one unitMana, each one unitDc on the DC.
      unitLabel: text(), unitMana: number(), unitDc: number(), unitMax: number(),
      // The GM answers by a button, only the caster sees it ("a;b;c"); falseStep: chance in percent per further cast
      // since the last Anpassungspause that a random answer is given instead.
      gmAnswers: text(), falseStep: number(),
      // The GM picks a spell for the caster (Schnelles Lernen).
      learnSpell: flag(),
      // Casting again before a Genesungspause has consequences (Schnelles Begreifen).
      quickStudy: flag(),
      // The GM picks a token: direction and distance to the caster.
      locate: flag(),
      // A sensor token the caster sees through: "eye" (moved by the caster), "static" or "follow" (moves with the target).
      sensor: text(),
      // A running detection also tells the distance.
      detectDistance: flag(),
      // Only one creature at a time keeps the effects of this spell.
      oneActive: flag(),
      // Blutmagie (helpers/bloodSpells.mjs). Nothing of it works on creatures without blood.
      needsBlood: flag(),
      // "life" (Leben anzapfen), "autophagy", "lifeblood" or "spilled" (Vergossenes Blut): the card asks for the amount.
      bloodExchange: text(),
      // Every so many points the save is missed by: one die more of marginDice and one Wound more.
      marginStep: number(), marginDice: text(),
      // Blutpunkte for a caster who can collect them: per Wound this spell inflicts and per own Blutlinie on top.
      bpPerWound: number(), bpPerBloodline: number(),
      // Halved Mana when a Patron of the caster has this skill as Patronsfertigkeit.
      halveManaPatronSkill: text(),
      // Damage of this dice formula for whoever attacks the bearer in melee (frozen at cast), half of it heals the caster.
      redCloud: text(), redCloudType: text("death"),
      // Offered when damage would reach the caster: as much Mana as damage turns it into healing (Antikes Blut).
      bloodWard: flag(),
      // Manavampirismus, Blutbindung, Linienweihe, Fluch der Machtketten, Drachenblut, Brennendes Blut, Linienfluch.
      siphon: flag(), bloodBinding: flag(), lineGift: flag(), powerChain: flag(), dragonBlood: flag(),
      burningBlood: flag(), lineCurse: flag(),
      // A concentration spell needs none while an effect of this name is on the caster (Rasende Wut).
      freeConcentrationWith: text(),
      // Raising the maximum Life raises the current Life as much (Starkes Blut).
      lifeWithMax: flag(),
      // What metal armour and good grounding make of the spell's damage (helpers/targetTraits.mjs), as "key:value, ...":
      // metal "factor:2, daze:2, heat:5x1d6, fire:1d10, autoHit, autoFail"; grounded "factor:0", "factor:0.5, as:fire",
      // "excluded" (no target at all).
      metalTarget: text(), groundedTarget: text(),
      // Sturmschild: the die of its lightning (0 = no such shield) and what it adds to Armour Class and Magic Resistance.
      stormShield: number(), shieldDefense: number(),
      // A spell that jumps on after a hit (Kettenblitz): how often, which dice from which target on ("2=5d6|5=3d6"),
      // and only to creatures in metal (Ionisierender Funken).
      chainJumps: number(), chainDice: text(), chainMetalOnly: flag(),
      // A cone that takes only so many creatures, the nearest ones (Elektrischer Stoß).
      nearestTargets: number(),
      // A mark that does nothing on a miss instead of half (Ionisierender Funken).
      noHalfOnMiss: flag(),
      // A weapon spell: on a metal target it arcs to another creature this near (Sturmklinge); it also jumps to a second weapon.
      arcDistance: number(), weaponJumps: flag(), enchantSave: flag(),
      // Sturmrufen: no attack with the cast, each bolt brings its own.
      noCastAttack: flag(),
      // Kugelblitz: how many rounds it flies, its side bolts against metal and grounding, and what it becomes.
      ballRounds: number(), sideMetal: text(), sideGrounded: text(), ballBecomes: text(),
      // Blitzschritt: the heat of metal armour on a critical failure. Gewitter: the DC of the well grounded.
      // Belagerungsbolzen: the radius of its blast.
      blinkHeat: text(), groundedDc: number(), blastRadius: number(),
      // Ionisierender Strom, Ladung: AP given back when the cast hits (not for casts by an enchantment or ability).
      hitApRefund: number(),
      // Never stored: the saving-throw DC a "cast" action of another spell gives this one (helpers/spellActions.mjs).
      castDc: number(),
      // Longinuus: ignores resistances and never heals; immune to one of its types: the others deal "one", to two: "two".
      unresisted: flag(), immuneSwap: text(),
      // Ladung: damage without scaling of its own scales like a spell of its school.
      regularScaling: flag(),
      // The other storm spells with rules of their own (helpers/stormSpells.mjs).
      blinkLine: flag(), blinkPass: flag(), thunderstorm: flag(), siegeBolt: flag(), ballLightning: flag(),
      // Dämonische Magie (helpers/demonSpells.mjs): a language the caster has to speak (a warning only).
      needsLanguage: text(),
      // Seelenfalle, Seelensklave: Mana and Unterhalt = level of the target times the factor of its tier
      // ("aur:1:10,10:20,20:40,30:80": attribute, then "from:factor"). "needsSoulTrap": the target should carry one.
      targetTiers: text(), upkeepTiers: text(), needsSoulTrap: flag(),
      // Dämonischer Feuerball: every damage type of the spell meets the weakest of the Resistances against them.
      sharedResistance: flag(),
      // Dämonische Waffe: damage of this type also takes maximum Life as a curse ("dark:100:60": type, then the Mana
      // to break and to redirect it). The second halving: a deity with this in its name.
      maxLifeCurse: text(), halveManaDeity: text(),
      // Demonic corruption: started by the after-effect itself, or by using the spell so often on one creature
      // ("5:14": times, days).
      startsCorruption: flag(), repeatCorrupts: text(),
      // Dämonische Einsicht: the save after it ends, its DC by the minutes it ran ("1:10,60:12,*:30").
      insightDcs: text(),
      // Fluch der falschen Tapferkeit: Barrier after a Pause ("@level:8": formula, Abschnitte it takes at least).
      restBarrier: text(),
      // Beißender Nebel: double damage to the undead, past Resistance and Immunity; metres the aura grows per round.
      doubleUndead: flag(), auraGrowth: number(),
      // Dämonisches Adrenalin: an extra turn, paid afterwards with an Adrenalin point and this Mana per AP used.
      extraTurnMana: number(),
      // Seelenbrecher, the order of a Seelensklave, the ranks of the Dämonische Domäne, the Infusion.
      soulCrush: flag(), soulCommand: flag(), domain: flag(), infusion: flag(),
    });

    // Changes of temperature the spell brings (helpers/temperature.mjs): where (the template of the cast, a circle
    // around the caster or the target), how much ("@rolled", "@fireLevel", "@overcharge"), whether it adds or is the
    // least the spot then has, for how many rounds (blank = it wears off by 5 °C per round) and whether it lasts and
    // moves with the area of the spell.
    // Choices made at the cast: of each group exactly one (the first is preselected), an "optional" one is a checkbox.
    schema.castOptions = new fields.ArrayField(new fields.SchemaField({
      group: new fields.StringField({ required: true, blank: true, initial: "" }),
      label: new fields.StringField({ required: true, blank: true, initial: "" }),
      mana: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      dc: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      optional: new fields.BooleanField({ initial: false }),
    }));

    schema.heat = new fields.ArrayField(new fields.SchemaField({
      shape: new fields.StringField({ required: true, blank: false, initial: "template", choices: ["template", "caster", "target"] }),
      radius: new fields.NumberField({ required: true, nullable: false, initial: 2, min: 0 }),
      padding: new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
      value: new fields.StringField({ required: true, blank: true, initial: "" }),
      mode: new fields.StringField({ required: true, blank: false, initial: "add", choices: ["add", "atLeast"] }),
      rounds: new fields.StringField({ required: true, blank: true, initial: "" }),
      tied: new fields.BooleanField({ initial: false }),
    }));

    schema.metamagic = new fields.StringField({
      required: true, blank: true, initial: "",
      choices: ["", "distance", "raise", "element", "hinder", "silent", "secure", "immobile", "extend", "overcharge", "double", "strengthen", "maximize", "transcend", "hateful"]
    });

    // Scope "next" (Nächster Zauber): the variant is stored on THIS spell but
    // changes whatever spell its caster casts next - a general
    // infusion/enhancement layer that needs no code per spell (see
    // helpers/spellVariants.mjs#findEnhancements). It applies while its
    // conditions are met (blank = while this spell's own marker effect is on
    // the caster) and the next spell passes its filter; the marker (duration
    // option "Bis Nutzung") is used up by that next spell, also when the
    // filter does not match (consumeOnMismatch).
    schema.variants = new fields.ArrayField(new fields.SchemaField({
      label: new fields.StringField({ required: true, blank: true, initial: "" }),
      note: new fields.StringField({ required: true, blank: true, initial: "" }),
      scope: new fields.StringField({ required: true, blank: false, initial: "spell", choices: ["spell", "next"] }),
      // Scope "spell" only: a variant the caster CHOOSES when casting (the
      // spell asks which of its "choice" variants to use - they are
      // alternatives of each other, e.g. "restore Life" or "restore Mana").
      // Needs no conditions.
      choice: new fields.BooleanField({ initial: false }),
      // Scope "spell" only: a condition of the surroundings ("Hitze: ...") the caster ticks in the Shift+Click dialog.
      situational: new fields.BooleanField({ initial: false }),
      // Heat: from this temperature on (a formula; "@targetAc" = the target's Grund-AC) it is ticked by itself, measured
      // where the caster or the target stands.
      heatMin: new fields.StringField({ required: true, blank: true, initial: "" }),
      heatAt: new fields.StringField({ required: true, blank: false, initial: "caster", choices: ["caster", "target"] }),
      // Only for scope "next". Every list is comma separated, blank = no
      // restriction; all given restrictions must hold.
      filter: new fields.SchemaField({
        spellNames: new fields.StringField({ required: true, blank: true, initial: "" }),
        spellTypes: new fields.StringField({ required: true, blank: true, initial: "" }),
        schools: new fields.StringField({ required: true, blank: true, initial: "" }),
        excludeSchools: new fields.StringField({ required: true, blank: true, initial: "" }),
        damageTypes: new fields.StringField({ required: true, blank: true, initial: "" }),
        excludeDamageTypes: new fields.StringField({ required: true, blank: true, initial: "" }),
        requiresAttack: new fields.BooleanField({ initial: false }),
        requiresDamage: new fields.BooleanField({ initial: false }),
        requiresSavingThrow: new fields.BooleanField({ initial: false }),
        consumeOnMismatch: new fields.BooleanField({ initial: true }),
      }),
      conditions: new fields.ArrayField(new fields.SchemaField({
        // "status": a status effect id (see the world's Status Effects);
        // "effect": an Active Effect with exactly this name.
        kind: new fields.StringField({ required: true, blank: false, initial: "status", choices: ["status", "effect"] }),
        key: new fields.StringField({ required: true, blank: true, initial: "" }),
      })),
      changes: new fields.ArrayField(new fields.SchemaField({
        key: new fields.StringField({ required: true, blank: true, initial: "" }),
        type: new fields.StringField({ required: true, blank: false, initial: "add", choices: ["set", "add", "multiply", "maximize", "append"] }),
        value: new fields.StringField({ required: true, blank: true, initial: "" }),
      })),
      addDamages: new fields.ArrayField(new fields.SchemaField({
        formula: new fields.StringField({ required: true, blank: true, initial: "1d6" }),
        damageType: new fields.StringField({ required: true, blank: false, initial: "fire" }),
        trigger: new fields.StringField({ required: true, blank: false, initial: "unconditional", choices: ["attack", "save", "unconditional", "enchant"] }),
        savingThrowIndex: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
        extraCostIndex: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
        heal: new fields.BooleanField({ initial: false }),
        vsPoisoned: new fields.BooleanField({ initial: false }),
        ...outcomeFields(),
        // Only for damageType "@barrier" - see damages above.
        barrierStackable: new fields.BooleanField({ initial: false }),
        barrierDuration: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
        barrierDurationUnit: new fields.StringField({
          required: true, blank: false, initial: "rounds", choices: ["rounds", "minutes", "hours", "days"]
        }),
        attributeBonuses: new fields.ArrayField(new fields.SchemaField({
          attribute: new fields.StringField({ required: true, blank: false, initial: "str" }),
          useModifier: new fields.BooleanField({ initial: true }),
          formula: new fields.StringField({ required: true, blank: true, initial: "@value" }),
        })),
        skillBonuses: new fields.ArrayField(new fields.SchemaField({
          skill: new fields.StringField({ required: true, blank: false, initial: "axe" }),
          formula: new fields.StringField({ required: true, blank: true, initial: "@value" }),
        })),
      })),
      addStatusEffects: new fields.ArrayField(new fields.SchemaField({
        statusId: new fields.StringField({ required: true, blank: true, initial: "" }),
        stacks: new fields.NumberField({ ...requiredInteger, initial: 1, min: 1 }),
        extraCostIndex: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
        trigger: new fields.StringField({ required: true, blank: false, initial: "unconditional", choices: ["attack", "save", "unconditional"] }),
        savingThrowIndex: new fields.NumberField({ required: false, nullable: true, integer: true, initial: null }),
      })),
    }));

    return schema;
  }
}
