import SKSKItemBase from "./item-base.mjs";
import { buildOnceAbilityFields, REACTION_DEFAULTS } from "./abilityOnce.mjs";
import { MANA_BOOST_DEFAULTS } from "./manaBoost.mjs";
import { RESOURCE_USE_DEFAULTS, RESOURCE_COST_DEFAULTS } from "./resourceUse.mjs";
import { WEAPON_ATTACK_DEFAULTS } from "./weaponAttack.mjs";
import { SELF_EFFECT_DEFAULTS } from "./selfEffect.mjs";
import { buildChoiceAbilityFields, CHOICE_ABILITY_DEFAULTS } from "./abilityChoice.mjs";
import { buildAbilityResourceFields, ABILITY_RESOURCE_DEFAULTS } from "./abilityResources.mjs";
import { buildCombatRatingsField } from "./combatRatings.mjs";
import { buildLanguageFields } from "./languages.mjs";

export default class SKSKClass extends SKSKItemBase {

  static defineSchema() {
    const fields = foundry.data.fields;
    const requiredInteger = { required: true, nullable: false, integer: true };
    const schema = super.defineSchema();

    schema.classType = new fields.StringField({
      required: true, blank: false, initial: "first", choices: ["first", "second", "third", "advanced"]
    });

    // Freeform GM-only notes - not mechanically enforced by anything, just
    // a place to jot down effects that don't cleanly map to a structured
    // field (e.g. a design-doc ability granting "one weapon skill of your
    // choice at level 1", which skillBonuses can't represent since it
    // needs one fixed skill key).
    schema.gmNotes = new fields.StringField({ required: true, blank: true });

    // Resource definitions (world setting "resourceDefinitions", see helpers/
    // resourceDefinitions.mjs) an actor owning this item gets as resources.
    schema.grantedResources = new fields.ArrayField(new fields.StringField({ required: true, blank: false }));

    // Marks this Class as a "Glaubensklasse" (faith class) - see helpers/
    // religion.mjs. A Glaubensklasse can follow its own Patron (below),
    // independent of the actor's own Religion choice, and each of its 3
    // abilities can be tied to one numbered Patron ability (see
    // abilities.patronAbilityIndex below).
    schema.isFaithClass = new fields.BooleanField({ initial: false });

    // Paktgebundene Klasse (Paktgebundener): the life die, the starting skills and the texts of the class
    // abilities (abilities.patronAbilityIndex then counts the deity's pactAbilities) come from the actor's
    // first Paktpartner (world setting "deities") - see helpers/religion.mjs#getClassPactPartner.
    schema.pactPartnerClass = new fields.BooleanField({ initial: false });

    // The Glaubensklasse's own chosen Patron - an id into the world's
    // "deities" setting, same as actor-base.mjs#religion. Blank means "use
    // whichever Patron the actor themselves has chosen" - see helpers/
    // religion.mjs#getEffectiveClassPatron. Meaningless unless isFaithClass.
    schema.faithPatronId = new fields.StringField({ required: true, blank: true, initial: "" });

    // A character/NPC's base life is the first + second class's life
    // values added together, multiplied by level.
    schema.life = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });

    // Kampfstärke ratings (one grade per attribute/skill) - see data/combatRatings.mjs.
    schema.combatRatings = buildCombatRatingsField(fields);

    // Languages granted / chosen (see data/languages.mjs).
    Object.assign(schema, buildLanguageFields(fields));

    // Starting bonuses to skills. Player-extensible list; "skill" holds a
    // key from CONFIG.SKSK.skills (multi-level skills only). "bonus" is a
    // number of whole skill LEVELS granted (e.g. bonus 1 on Axe grants Axe
    // at level 1), not skill points. Only granted when classType is "first"
    // - for second/third/advanced classes the sheet instead presents this
    // same list as skill prerequisites.
    schema.skillBonuses = new fields.ArrayField(new fields.SchemaField({
      skill: new fields.StringField({ required: true, blank: false, initial: "axe" }),
      bonus: new fields.NumberField({ ...requiredInteger, initial: 1 })
    }));

    // A class always has exactly 3 abilities, each a freeform description
    // that can carry its own Active Effects.
    schema.abilities = new fields.ArrayField(new fields.SchemaField({
      name: new fields.StringField({ required: true, blank: true }),
      description: new fields.StringField({ required: true, blank: true }),
      // A scaling life/mana bonus this ability grants once unlocked,
      // supporting "L" for the actor's level (e.g. "L * 2") - see
      // helpers/life.mjs#computeMaxLife and helpers/mana.mjs#computeMaxMana.
      lifeBonusFormula: new fields.StringField({ required: true, blank: true, initial: "0" }),
      manaBonusFormula: new fields.StringField({ required: true, blank: true, initial: "0" }),
      // Only meaningful when isFaithClass is true - the 1-based index (into
      // the world's deityAbilityCount slots) of the effective Patron's own
      // numbered ability to dynamically append to this ability's
      // description on the actor's Fähigkeiten tab (see sheets/actor-
      // sheet.mjs#collectClassAbilities and helpers/religion.mjs). 0 means
      // this ability isn't tied to a Patron ability (plain NumberField, not
      // nullable, so "None" round-trips cleanly through a <select>).
      patronAbilityIndex: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // Whether this ability can be actively toggled on/off at all - an
      // AP-/RP-/Mana-costed, duration-then-cooldown activation mirroring
      // Soul Path's own active Path Abilities (see helpers/soulPathRolls.mjs#
      // togglePathAbility and this system's own helpers/abilityRolls.mjs#
      // toggleClassSpeciesAbility). "passive" (the default, preserving every
      // existing ability's own purely-descriptive behavior) shows no cost
      // fields or toggle button at all - see templates/actor/parts/
      // abilities.hbs.
      type: new fields.StringField({ required: true, blank: false, initial: "passive", choices: ["passive", "active", "once"] }),
      apCost: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // 0 = "not set", mirrors apCost 1:1 for an off-turn activation instead
      // - same convention as data/technique.mjs#rpCost.
      rpCost: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      manaCost: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      durationRounds: new fields.NumberField({ ...requiredInteger, initial: 1, min: 0 }),
      cooldownRounds: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // Runtime toggle state - not meant to be hand-edited, see
      // helpers/abilityRolls.mjs#toggleClassSpeciesAbility.
      active: new fields.BooleanField({ initial: false }),
      roundsRemaining: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      effectId: new fields.StringField({ required: true, blank: true, initial: "" }),
      // See data/talent.mjs's own identical pair for what these mean
      // (Tödliche Angriffe/Tödliche Magie/Elementexperte) - independent of
      // this same ability's active/passive toggle above, and of every
      // other ability entry in this array. See helpers/damageReroll.mjs.
      damageRerollMode: new fields.StringField({
        required: true, blank: false, initial: "none",
        choices: ["none", "rollTwiceWeapon", "rollTwiceSpell", "rerollOnes", "rerollLow"],
      }),
      damageRerollElement: new fields.StringField({ required: true, blank: true, initial: "" }),
      // Only for "rerollLow": dice showing up to the threshold may be rerolled, at most "count" of them (0 = all).
      damageRerollThreshold: new fields.NumberField({ ...requiredInteger, initial: 1, min: 1 }),
      damageRerollCount: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // Only for type "once" (Aktiv, einmaliger Effekt): a one-off, spell-like
      // activation - linked Spell effect, charges and their recovery. See
      // data/abilityOnce.mjs and helpers/abilityRolls.mjs#useOnceAbility.
      ...buildOnceAbilityFields(fields, requiredInteger),
      // Ability choices ("Wähle ...") - see data/abilityChoice.mjs.
      ...buildChoiceAbilityFields(fields),
      // Resources of this ability and what changes them (data/abilityResources.mjs).
      ...buildAbilityResourceFields(fields),
    }), {
      // Every field spelled out: a partial entry here is not cleaned, so any
      // field left out fails validation ("may not be undefined") and makes a
      // brand-new Class item impossible to create.
      initial: [
        {
          name: "", description: "", lifeBonusFormula: "0", manaBonusFormula: "0", patronAbilityIndex: 0,
          type: "passive", apCost: 0, rpCost: 0, manaCost: 0, durationRounds: 1, cooldownRounds: 0,
          active: false, roundsRemaining: 0, effectId: "", damageRerollMode: "none", damageRerollElement: "", damageRerollThreshold: 1, damageRerollCount: 0, attackAdvantage: 0,
          effectSpellUuid: "", chargesFormula: "", chargesUsed: 0, chargeRecovery: [], conditions: [], attributePoints: [], manaBoost: foundry.utils.deepClone(MANA_BOOST_DEFAULTS), resourceUse: foundry.utils.deepClone(RESOURCE_USE_DEFAULTS), resourceCost: foundry.utils.deepClone(RESOURCE_COST_DEFAULTS), weaponAttack: foundry.utils.deepClone(WEAPON_ATTACK_DEFAULTS), selfEffect: foundry.utils.deepClone(SELF_EFFECT_DEFAULTS), reaction: foundry.utils.deepClone(REACTION_DEFAULTS), ...CHOICE_ABILITY_DEFAULTS, ...foundry.utils.deepClone(ABILITY_RESOURCE_DEFAULTS)
        },
        {
          name: "", description: "", lifeBonusFormula: "0", manaBonusFormula: "0", patronAbilityIndex: 0,
          type: "passive", apCost: 0, rpCost: 0, manaCost: 0, durationRounds: 1, cooldownRounds: 0,
          active: false, roundsRemaining: 0, effectId: "", damageRerollMode: "none", damageRerollElement: "", damageRerollThreshold: 1, damageRerollCount: 0, attackAdvantage: 0,
          effectSpellUuid: "", chargesFormula: "", chargesUsed: 0, chargeRecovery: [], conditions: [], attributePoints: [], manaBoost: foundry.utils.deepClone(MANA_BOOST_DEFAULTS), resourceUse: foundry.utils.deepClone(RESOURCE_USE_DEFAULTS), resourceCost: foundry.utils.deepClone(RESOURCE_COST_DEFAULTS), weaponAttack: foundry.utils.deepClone(WEAPON_ATTACK_DEFAULTS), selfEffect: foundry.utils.deepClone(SELF_EFFECT_DEFAULTS), reaction: foundry.utils.deepClone(REACTION_DEFAULTS), ...CHOICE_ABILITY_DEFAULTS, ...foundry.utils.deepClone(ABILITY_RESOURCE_DEFAULTS)
        },
        {
          name: "", description: "", lifeBonusFormula: "0", manaBonusFormula: "0", patronAbilityIndex: 0,
          type: "passive", apCost: 0, rpCost: 0, manaCost: 0, durationRounds: 1, cooldownRounds: 0,
          active: false, roundsRemaining: 0, effectId: "", damageRerollMode: "none", damageRerollElement: "", damageRerollThreshold: 1, damageRerollCount: 0, attackAdvantage: 0,
          effectSpellUuid: "", chargesFormula: "", chargesUsed: 0, chargeRecovery: [], conditions: [], attributePoints: [], manaBoost: foundry.utils.deepClone(MANA_BOOST_DEFAULTS), resourceUse: foundry.utils.deepClone(RESOURCE_USE_DEFAULTS), resourceCost: foundry.utils.deepClone(RESOURCE_COST_DEFAULTS), weaponAttack: foundry.utils.deepClone(WEAPON_ATTACK_DEFAULTS), selfEffect: foundry.utils.deepClone(SELF_EFFECT_DEFAULTS), reaction: foundry.utils.deepClone(REACTION_DEFAULTS), ...CHOICE_ABILITY_DEFAULTS, ...foundry.utils.deepClone(ABILITY_RESOURCE_DEFAULTS)
        }
      ]
    });

    // Zero or more overrides granting the ability to cast spells from a
    // specific combined magic school (CONFIG.SKSK.combinedMagicSchools) up
    // to a computed max level, bypassing that school's spells' own
    // combinedSkills prerequisite entirely - e.g. a Priest of Light casting
    // Miracles up to their Light skill's level, regardless of what any
    // individual Miracle spell's own combinedSkills demands. baseFormula
    // supports "L" for the actor's level (e.g. "L / 2"); attributeBonuses/
    // skillBonuses scale the same way a spell's saving throws/damage do,
    // each independently via its own "@value" formula. An actor's effective
    // max level for a school is the highest of every matching override
    // across every Class/Species/Talent item they hold.
    schema.combinedSchoolOverrides = new fields.ArrayField(new fields.SchemaField({
      combinedSchool: new fields.StringField({ required: true, blank: false, initial: "stormancy" }),
      baseFormula: new fields.StringField({ required: true, blank: true, initial: "0" }),
      // The name of a chosen option of this class (an ability option, e.g. Elementar "Element: Sturm"): the
      // override only counts while that option is chosen. Blank = always.
      requiresOption: new fields.StringField({ required: true, blank: true, initial: "" }),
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
    // spellType) - e.g. a Priest of Light's flat "character level" discount
    // on Light spells and Miracles, or a Necromancer's 50% discount on
    // Necromancy. percent stacks additively with every other source
    // (including the caster's own Magic Control/Ritualism-based discount);
    // flatFormula supports "L" for the actor's level. Flat reductions apply
    // before percent ones, and the result normally can't drop below 1 -
    // allowBelowOne lets THIS entry's flat reduction push it as low as 0.
    // See helpers/spells.mjs#computeSpellManaCost.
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
    // this Class specializes an actor's Elementarladungen in, each gated by
    // its own minLevel (the actor's system.resources.level.value must be at
    // least this to count) - unlike data/species.mjs's/data/talent.mjs's
    // identical-shaped fields (always active, no level gate), a Class-
    // granted specialization is something grown into. See helpers/
    // elementalChargeEffects.mjs#getElementalSpecializations, which unions
    // every entry (across every Class/Species/Talent the actor holds) whose
    // own gate (if any) is currently met. Doubles that school's own passive
    // charge effect. Freely player/GM-editable, like every other array on
    // this document.
    schema.elementalSpecializations = new fields.ArrayField(new fields.SchemaField({
      school: new fields.StringField({ required: true, blank: false, initial: "fire" }),
      minLevel: new fields.NumberField({ ...requiredInteger, initial: 1, min: 1 }),
    }));

    return schema;
  }
}
