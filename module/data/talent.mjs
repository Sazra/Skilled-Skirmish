import SKSKItemBase from "./item-base.mjs";
import { buildTalentOnceAbilityFields } from "./abilityOnce.mjs";
import { buildCombatRatingsField } from "./combatRatings.mjs";
import { buildLanguageFields } from "./languages.mjs";
import { buildTriggerActionsField } from "./triggerActions.mjs";

export default class SKSKTalent extends SKSKItemBase {

  static defineSchema() {
    const fields = foundry.data.fields;
    const requiredInteger = { required: true, nullable: false, integer: true };
    const schema = super.defineSchema();

    schema.talentType = new fields.StringField({
      required: true, blank: false, initial: "level6",
      choices: ["level6", "level12", "level18", "level24", "mythic", "bonus", "bloodline"]
    });

    // Freeform, player-visible prerequisite text (minimum level, attribute/
    // skill minimums, other required talents, etc.) - shown on the Talent
    // tab, since a player needs to see this to know whether they can take
    // the talent (unlike gmNotes below, which is GM-only).
    schema.prerequisites = new fields.StringField({ required: true, blank: true });

    // Freeform GM-only notes - not mechanically enforced by anything, just
    // a place to jot down effects that don't cleanly map to a structured
    // field (see module/data/class.mjs#gmNotes for the same pattern).
    schema.gmNotes = new fields.StringField({ required: true, blank: true });

    // Resource definitions (world setting "resourceDefinitions", see helpers/
    // resourceDefinitions.mjs) an actor owning this item gets as resources.
    schema.grantedResources = new fields.ArrayField(new fields.StringField({ required: true, blank: false }));

    // Bonuses to attributes. Player-extensible list, like species/class.
    schema.attributeBonuses = new fields.ArrayField(new fields.SchemaField({
      attribute: new fields.StringField({ required: true, blank: false, initial: "str" }),
      bonus: new fields.NumberField({ ...requiredInteger, initial: 1 })
    }));

    // Starting bonuses to skills, granted whenever this Talent is owned.
    // Player-extensible list; "skill" holds a key from CONFIG.SKSK.skills
    // (multi-level skills only, same as Species/Class). "bonus" is a number
    // of whole skill LEVELS granted, not skill points - see
    // helpers/skills.mjs#computeSkillBonusTotals.
    schema.skillBonuses = new fields.ArrayField(new fields.SchemaField({
      skill: new fields.StringField({ required: true, blank: false, initial: "axe" }),
      bonus: new fields.NumberField({ ...requiredInteger, initial: 1 })
    }));

    // Skills the owner chooses (Anfänger der Kriegskunst: any weapon skill), see helpers/talentChoices.mjs. pool/exclude are
    // comma separated skill keys or categories ("any" = every multi-level skill); newOnly = only skills the actor doesn't have
    // yet; grantLevel = the chosen skills count at least at that level (skillLevelMin), levelBonus = levels on top, fpDouble =
    // doubled FP gain, fpExtra = extra FP per gain; chosen = the picked keys (written on the actor's copy).
    schema.skillChoices = new fields.ArrayField(new fields.SchemaField({
      label: new fields.StringField({ required: true, blank: true, initial: "" }),
      count: new fields.NumberField({ ...requiredInteger, initial: 1, min: 1 }),
      pool: new fields.StringField({ required: true, blank: true, initial: "any" }),
      exclude: new fields.StringField({ required: true, blank: true, initial: "" }),
      newOnly: new fields.BooleanField({ initial: false }),
      grantLevel: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      levelBonus: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      fpDouble: new fields.BooleanField({ initial: false }),
      fpPercent: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      fpExtra: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      chosen: new fields.ArrayField(new fields.StringField({ required: true, blank: false })),
    }));

    // An element chosen by the owner (Elementexperte, Elementare Affinität, Elementare Aura): "elements" = comma separated
    // damage types to choose from (blank = the usual sixteen), "changes" = Active Effect lines "[type:]key=value" where
    // {element} stands for the chosen damage type and {school} for its simple magic school (a line with {school} is
    // skipped if the element has none), "chosen" = the pick (written on the actor's copy; helpers/talentChoices.mjs).
    schema.elementChoice = new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      elements: new fields.StringField({ required: true, blank: true, initial: "" }),
      changes: new fields.StringField({ required: true, blank: true, initial: "" }),
      chosen: new fields.StringField({ required: true, blank: true, initial: "" }),
    });

    // Erleuchtet: the owner chooses one of their abilities with a limited number of uses; it has twice as many uses
    // (helpers/abilityCharges.mjs#isChargeDoubled, helpers/talentChoices.mjs#chooseTalentCharges). chosen = the ability's name.
    schema.chargeDoubling = new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      chosen: new fields.StringField({ required: true, blank: true, initial: "" }),
    });

    // Mythic talents replace other talents (helpers/talentReplacement.mjs): "replaces" = comma separated talent names; replacesOnlyAll =
    // only if the actor owns all of them (Geistig, Physisch: the enhanced effects - Active Effects with the flag sksk.requiresReplacement
    // - and the replacing only work then). thirdClass: Drittklasse - the owner picks one of the classes their Klassenspezialist talents
    // adopted abilities of; that class is added as the third class (abilities only) and those Klassenspezialist talents and their adopted
    // abilities are replaced (chosen = the class name).
    schema.replaces = new fields.StringField({ required: true, blank: true, initial: "" });
    schema.replacesOnlyAll = new fields.BooleanField({ initial: false });
    schema.thirdClass = new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      chosen: new fields.StringField({ required: true, blank: true, initial: "" }),
    });

    // Verbesserte Schule: one more choice slot for the options of an ability with choices of the owner's Class/Species
    // (helpers/abilityChoice.mjs#getChoiceGroups, helpers/talentChoices.mjs#chooseTalentChoiceSlot). chosen = "<item id>:<parent index>".
    schema.extraChoiceSlot = new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      chosen: new fields.StringField({ required: true, blank: true, initial: "" }),
    });

    // Klassenspezialist: the owner adopts an ability of a class as a talent of their own (helpers/classAbilityCopy.mjs).
    // chosen = what was adopted ("Klasse: Fähigkeit").
    schema.classSpecialist = new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      chosen: new fields.StringField({ required: true, blank: true, initial: "" }),
    });

    // Kampfstärke ratings (one grade per attribute/skill) - see data/combatRatings.mjs.
    schema.combatRatings = buildCombatRatingsField(fields);

    // Languages granted / chosen (see data/languages.mjs).
    Object.assign(schema, buildLanguageFields(fields));

    // A talent grants exactly one ability, described here (no name needed).
    // Any Active Effects on the item itself belong to this ability.
    schema.ability = new fields.StringField({ required: true, blank: true });

    // A scaling life/mana bonus this ability always grants, supporting "L"
    // for the actor's level (e.g. "L * 2") - see
    // helpers/life.mjs#computeMaxLife and helpers/mana.mjs#computeMaxMana.
    schema.lifeBonusFormula = new fields.StringField({ required: true, blank: true, initial: "0" });
    schema.manaBonusFormula = new fields.StringField({ required: true, blank: true, initial: "0" });

    // Whether this Talent's own single ability can be actively toggled
    // on/off at all - same AP-/RP-/Mana-costed, duration-then-cooldown
    // activation as Class/Species abilities (see data/class.mjs#abilities.
    // type, helpers/abilityRolls.mjs#toggleTalentAbility) - "passive" (the
    // default) shows no cost fields or toggle button at all. Prefixed
    // "ability" (rather than reusing "type", which would shadow this
    // Item's own document type "talent") since these all live directly on
    // this schema's root rather than nested in an array like Class/Species.
    schema.abilityType = new fields.StringField({ required: true, blank: false, initial: "passive", choices: ["passive", "active", "once"] });
    schema.abilityApCost = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.abilityRpCost = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.abilityManaCost = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.abilityDurationRounds = new fields.NumberField({ ...requiredInteger, initial: 1, min: 0 });
    schema.abilityCooldownRounds = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Runtime toggle state - not meant to be hand-edited, see
    // helpers/abilityRolls.mjs#toggleTalentAbility.
    schema.abilityActive = new fields.BooleanField({ initial: false });
    schema.abilityRoundsRemaining = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.abilityEffectId = new fields.StringField({ required: true, blank: true, initial: "" });
    // Only for abilityType "once" (Aktiv, einmaliger Effekt) - linked Spell effect,
    // charges and their recovery, see data/abilityOnce.mjs (same names as a
    // Class/Species ability entry's, prefixed with "ability").
    Object.assign(schema, buildTalentOnceAbilityFields(fields, requiredInteger));
    // Auslöser-Aktionen: things the ability does by itself when something happens (data/triggerActions.mjs, helpers/triggerActions.mjs).
    schema.abilityTriggerActions = buildTriggerActionsField(fields);

    // Zero or more overrides granting the ability to cast spells from a
    // specific combined magic school (CONFIG.SKSK.combinedMagicSchools) up
    // to a computed max level, bypassing that school's spells' own
    // combinedSkills prerequisite entirely - e.g. a demon casting Demomancy
    // spells up to their Willpower modifier. baseFormula supports "L" for
    // the actor's level (e.g. "L / 2"); attributeBonuses/skillBonuses scale
    // the same way a spell's saving throws/damage do, each independently
    // via its own "@value" formula. An actor's effective max level for a
    // school is the highest of every matching override across every
    // Class/Species/Talent item they hold.
    schema.combinedSchoolOverrides = new fields.ArrayField(new fields.SchemaField({
      combinedSchool: new fields.StringField({ required: true, blank: false, initial: "stormancy" }),
      baseFormula: new fields.StringField({ required: true, blank: true, initial: "0" }),
      attributeBonuses: new fields.ArrayField(new fields.SchemaField({
        attribute: new fields.StringField({ required: true, blank: false, initial: "wil" }),
        useModifier: new fields.BooleanField({ initial: true }),
        formula: new fields.StringField({ required: true, blank: true, initial: "@value" }),
      })),
      skillBonuses: new fields.ArrayField(new fields.SchemaField({
        skill: new fields.StringField({ required: true, blank: false, initial: "magicControl" }),
        formula: new fields.StringField({ required: true, blank: true, initial: "@value" }),
        // Instead of the fixed skill above: the skillRank-th highest leveled skill of a skill category
        // (CONFIG.SKSK.skillCategories, e.g. "production" - Teknomant: highest + next highest Herstellung).
        // Blank = the fixed skill.
        skillGroup: new fields.StringField({ required: true, blank: true, initial: "" }),
        skillRank: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 1, min: 1 }),
      })),
    }));

    // Zero or more mana-cost discounts for a specific magic school (of any
    // spellType) - e.g. a demon's 50% discount on Demomancy spells, or a
    // flat -5 discount from a piece of gear. percent stacks additively with
    // every other source (including the caster's own Magic Control/
    // Ritualism-based discount); flatFormula supports "L" for the actor's
    // level. Flat reductions apply before percent ones, and the result
    // normally can't drop below 1 - allowBelowOne lets THIS entry's flat
    // reduction push it as low as 0. See helpers/spells.mjs#computeSpellManaCost.
    schema.manaCostReductions = new fields.ArrayField(new fields.SchemaField({
      spellType: new fields.StringField({
        required: true, blank: false, initial: "simple",
        choices: ["simple", "advanced", "combined", "systemless"]
      }),
      school: new fields.StringField({ required: true, blank: false, initial: "fire" }),
      percent: new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0, max: 100 }),
      flatFormula: new fields.StringField({ required: true, blank: true, initial: "0" }),
      allowBelowOne: new fields.BooleanField({ initial: false }),
    }));

    // Zero or more AP-cost discounts for a specific magic school (of any
    // spellType) - flat only (AP costs are small integers, a percentage
    // doesn't make sense here). Only ever applies to a spell that's
    // Mastered or otherwise has its prerequisites met/overridden - see
    // helpers/spells.mjs#computeSpellApCost, which also then applies the
    // caster's Chant Shortening skill on top (down to a floor of 2, unless
    // this reduction already got it lower).
    schema.apCostReductions = new fields.ArrayField(new fields.SchemaField({
      spellType: new fields.StringField({
        required: true, blank: false, initial: "simple",
        choices: ["simple", "advanced", "combined", "systemless"]
      }),
      school: new fields.StringField({ required: true, blank: false, initial: "fire" }),
      flatFormula: new fields.StringField({ required: true, blank: true, initial: "0" }),
    }));

    // Zero or more bonuses to a movement speed (CONFIG.SKSK.movementTypes),
    // or to all of them at once via "all". See
    // helpers/movement.mjs#computeMovementSpeeds.
    schema.movementBonuses = new fields.ArrayField(new fields.SchemaField({
      movementType: new fields.StringField({
        required: true, blank: false, initial: "all",
        choices: ["all", "walking", "flying", "hovering", "swimming", "climbing", "digging"]
      }),
      bonus: new fields.NumberField({ required: true, nullable: false, initial: 0 }),
    }));

    // Zero or more bonuses to a general resource's max charges
    // (CONFIG.SKSK.chargeResources - Meditation/Regeneration/Inspiration/
    // Adrenalin/Luck). See helpers/generalResources.mjs.
    schema.chargeBonuses = new fields.ArrayField(new fields.SchemaField({
      resource: new fields.StringField({
        required: true, blank: false, initial: "meditation",
        choices: ["meditation", "regeneration", "inspiration", "adrenalin", "luck"]
      }),
      // "flat": bonus is added to the max; "multiplicative": bonus is a
      // PERCENTAGE of the max so far (base + every flat bonus), e.g. 50 =
      // +50%, 100 = doubled - several multiplicative entries add together
      // before applying. See helpers/generalResources.mjs.
      bonusType: new fields.StringField({
        required: true, blank: false, initial: "flat", choices: ["flat", "multiplicative"]
      }),
      bonus: new fields.NumberField({ required: true, nullable: false, initial: 0 }),
    }));

    // Zero or more adjustments to an attribute's natural maximum (20 + 1
    // per level of its own "Unbegrenzte X" skill + 5 if Umlimitiert is
    // active) - add/subtract entries across every source apply first,
    // then multiply/divide ones scale the result. See
    // helpers/attributes.mjs#computeAttributeMax.
    schema.attributeMaxModifiers = new fields.ArrayField(new fields.SchemaField({
      attribute: new fields.StringField({ required: true, blank: false, initial: "str" }),
      operation: new fields.StringField({
        required: true, blank: false, initial: "add",
        choices: ["add", "subtract", "multiply", "divide"]
      }),
      value: new fields.NumberField({ required: true, nullable: false, initial: 1 }),
    }));

    // Zero or more bonuses adjusting a specific skill's pending FP gain
    // ("gain" - see actor-base.mjs) whenever it's granted - positive/negative
    // flat amounts, a multiplicative percentage (multiple multiplicative
    // entries combine additively before applying), or an unconditional
    // "forceZero" override. See helpers/skillFp.mjs#applySkillFpGainBonus.
    schema.fpGainBonuses = new fields.ArrayField(new fields.SchemaField({
      skill: new fields.StringField({ required: true, blank: true, initial: "" }),
      bonusType: new fields.StringField({
        required: true, blank: false, initial: "positive",
        choices: ["positive", "negative", "multiplicative", "forceZero"]
      }),
      amount: new fields.NumberField({ required: true, nullable: false, initial: 0 }),
      allowZero: new fields.BooleanField({ initial: false }),
    }));

    // Zero or more einfache Magieschulen (CONFIG.SKSK.simpleMagicSchools)
    // this Talent specializes an actor's Elementarladungen in - see
    // helpers/elementalChargeEffects.mjs#getElementalSpecializations, which
    // unions this array across every Talent an actor owns (taking the same
    // Talent a second time, per its own ability text, naturally raises the
    // union from 1 to up to 3 specializations without any extra bookkeeping
    // here) AND across data/species.mjs's identical field (both always
    // active) AND data/class.mjs's own {school, minLevel} version (active
    // only once the actor reaches minLevel). Doubles that school's own
    // passive charge effect. Freely player/GM-editable, like every other
    // array on this document - editing it IS the ability's own one-day
    // ritual to change specialization, not mechanically enforced or
    // time-gated.
    schema.elementalSpecializations = new fields.ArrayField(new fields.StringField({ required: true, blank: false, initial: "fire" }));

    // This Talent's own single ability (see schema.ability above), if it
    // happens to be one of the three damage-reroll ones (Tödliche
    // Angriffe/Tödliche Magie/Elementexperte) - "none" for every other
    // Talent. helpers/damageReroll.mjs unions this across every owned
    // Talent (plus Class/Species ability entries and a direct Active
    // Effect target - see data/actor-base.mjs) rather than assuming only
    // one source ever grants it, since a Character could plausibly hold
    // more than one (Elementexperte's own ability text explicitly allows
    // taking it multiple times, once per element).
    schema.damageRerollMode = new fields.StringField({
      required: true, blank: false, initial: "none",
      choices: ["none", "rollTwiceWeapon", "rollTwiceSpell", "rerollOnes", "rerollLow"],
    });
    // Only meaningful for damageRerollMode "rerollOnes" (Elementexperte) -
    // which single CONFIG.SKSK.damageTypes key this instance was taken for.
    schema.damageRerollElement = new fields.StringField({ required: true, blank: true, initial: "" });
    // Only for damageRerollMode "rerollLow": dice showing up to the threshold may be rerolled,
    // at most "count" of them (0 = all) - the element above is optional there (blank = every damage type).
    schema.damageRerollThreshold = new fields.NumberField({ ...requiredInteger, initial: 1, min: 1 });
    schema.damageRerollCount = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });

    return schema;
  }
}
