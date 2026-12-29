import SKSKItemBase from "./item-base.mjs";
import { buildOnceAbilityFields } from "./abilityOnce.mjs";
import { buildAbilityResourceFields } from "./abilityResources.mjs";
import { buildChoiceAbilityFields } from "./abilityChoice.mjs";
import { buildCombatRatingsField } from "./combatRatings.mjs";
import { buildLanguageFields } from "./languages.mjs";

export default class SKSKSpecies extends SKSKItemBase {

  static defineSchema() {
    const fields = foundry.data.fields;
    const requiredInteger = { required: true, nullable: false, integer: true };
    const schema = super.defineSchema();

    // A species is either used directly (main) or stacked onto a main
    // species as an extension (sub), e.g. main species Orc + sub-species
    // Cambion (half-demon).
    // The vampire rank this species gives its creatures ("" = no vampire). It decides which rank bonuses and abilities
    // of the vampire line count (helpers/bloodlines.mjs); the line's share should reach the rank's Blutreinheit.
    schema.vampireRank = new fields.StringField({ required: true, blank: true, initial: "", choices: ["", "general", "baron", "count", "ruler", "pure"] });

    schema.speciesType = new fields.StringField({
      required: true, blank: false, initial: "main", choices: ["main", "sub"]
    });

    // Freeform GM-only notes - not mechanically enforced by anything, just
    // a place to jot down effects that don't cleanly map to a structured
    // field (see module/data/class.mjs#gmNotes for the same pattern).
    schema.gmNotes = new fields.StringField({ required: true, blank: true });

    // Resource definitions (world setting "resourceDefinitions", see helpers/
    // resourceDefinitions.mjs) an actor owning this item gets as resources.
    schema.grantedResources = new fields.ArrayField(new fields.StringField({ required: true, blank: false }));

    // Base value granted to the Aura attribute. A character's Aura is the
    // sum of this value from their main species and (if any) sub-species.
    // The field's own min covers a Sub-Species (0 - it doesn't have to add
    // anything to Aura, but still can); a Main Species' stricter minimum
    // of 8 is enforced separately below in validateJoint, since it depends
    // on speciesType.
    schema.aura = new fields.NumberField({ ...requiredInteger, initial: 10, min: 0, max: 20 });
    // Aurastabilität this species brings (the actor's sum, helpers/attributes.mjs#computeAuraStability). The
    // Charaktererstellung lists it per race (base Aura + stability = 20). A sub-species may carry a correction (negative).
    schema.auraStability = new fields.NumberField({ ...requiredInteger, initial: 0, min: -20, max: 20 });

    // Base Lebenszeit (Longevity) - a Main Species' own value is in years
    // (a character's starting longevity, see data/actor-base.mjs#longevity,
    // helpers/longevity.mjs, is initialized from their main species' own
    // value the first time they gain one - same "main species only"
    // convention as sizeCategory below). A Sub-Species instead defines a
    // multiplier (initial 1 = no change) applied on top of that base value
    // - see helpers/longevity.mjs#computeBaseLongevityDays. Both share one
    // schema field (like Aura above); templates/item/parts/species.hbs
    // shows whichever one applies as "Basis-Lebenszeit"/"Basis-Lebenszeit-
    // Multiplikator" depending on system.speciesType.
    schema.baseLongevity = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.baseLongevityMultiplier = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 });

    // The size category (CONFIG.SKSK.sizeCategories) a character of this
    // species defaults to - only the main species' value is used (see
    // helpers/movement.mjs#getActorSizeCategory), not any sub-species.
    schema.sizeCategory = new fields.StringField({
      required: true, blank: false, initial: "medium",
      choices: ["tiny", "small", "medium", "large", "huge", "gigantic", "titanic"]
    });

    // This species' own innate base movement speeds (meters), one per
    // CONFIG.SKSK.movementTypes - unlike movementBonuses below (a flexible,
    // player-extensible list covering every bonus-granting item type),
    // these are the species' own direct, always-present base values, shown
    // as a fixed row on the Species tab. Walking defaults to 5m; every
    // other type defaults to 0m, which (for climbing/swimming/digging only
    // - see helpers/movement.mjs#computeMovementSpeeds) acts as an "unset"
    // sentinel: an actor whose main Species leaves climbing or swimming at
    // 0 still gets floor(walking / 2) for it, and one whose main Species
    // leaves digging at 0 still gets max(0, floor(Strength modifier / 2)).
    // Flying/hovering have no such fallback - they stay 0 until a Species
    // actually sets them. Only the actor's MAIN Species counts here, same
    // as Aura/sizeCategory above.
    schema.movement = new fields.SchemaField(
      Object.fromEntries(Object.keys(CONFIG.SKSK.movementTypes).map(key => [
        key, new fields.NumberField({ ...requiredInteger, initial: key === "walking" ? 5 : 0, min: 0 }),
      ]))
    );

    // Zero or more creature categories (CONFIG.SKSK.creatureCategories) this
    // species belongs to - e.g. Naga is both Humanoid and Beast. Shown on
    // the Species tab, player-extensible list.
    schema.creatureCategories = new fields.ArrayField(
      new fields.StringField({ required: true, blank: false, initial: "humanoid" })
    );

    // Only meaningful for the category "undead": whether such an undead is
    // material (a body that can be torn apart - Abreißend deals it double
    // damage) or immaterial. Material by default.
    schema.undeadForm = new fields.StringField({ required: true, blank: false, initial: "material", choices: ["material", "immaterial"] });

    // Survival rules (helpers/survival.mjs): needs no food or no water; altResource ("mana", "life" or a resource
    // definition) is eaten instead of food, one point feeding altRatio Nahrungspunkte.
    schema.survival = new fields.SchemaField({
      noFood: new fields.BooleanField({ initial: false }),
      noWater: new fields.BooleanField({ initial: false }),
      altResource: new fields.StringField({ required: true, blank: true, initial: "" }),
      altRatio: new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 }),
      // What every Anpassungs-/Genesungspause costs (Vampirische Natur): points of a resource, or a level of Exhaustion.
      restResource: new fields.StringField({ required: true, blank: true, initial: "" }),
      restFormula: new fields.StringField({ required: true, blank: true, initial: "" }),
    });

    // Weak to silver: Silvered (Versilbert) weapons deal +100% damage to this species.
    schema.silverWeakness = new fields.BooleanField({ initial: false });

    // Bonuses to attributes other than Aura. Player-extensible list.
    schema.attributeBonuses = new fields.ArrayField(new fields.SchemaField({
      attribute: new fields.StringField({ required: true, blank: false, initial: "str" }),
      bonus: new fields.NumberField({ ...requiredInteger, initial: 1 })
    }));

    // Starting bonuses to skills, always granted. Player-extensible list;
    // "skill" holds a key from CONFIG.SKSK.skills - either a multi-level
    // skill ("bonus" is a number of whole skill LEVELS granted, e.g. bonus 1
    // on Axe grants Axe at level 1, not skill points), or one of the binary
    // Immunity/Absorption skills (a bonus of at least 1 unlocks it outright
    // - see helpers/skills.mjs#isActorSkillUnlocked). Defaults to a single
    // Lebens-Absorption grant (most living creatures heal from "life"-type
    // damage - see helpers/defense.mjs#applyElementalDefense) - removable
    // like any other entry, and automatically swapped for Todes-Absorption
    // the moment "undead" is added to creatureCategories below (see
    // sksk.mjs's own preUpdateItem hook) - Elemental/Construct (or any other
    // category) trigger no such swap.
    schema.skillBonuses = new fields.ArrayField(new fields.SchemaField({
      skill: new fields.StringField({ required: true, blank: false, initial: "axe" }),
      bonus: new fields.NumberField({ ...requiredInteger, initial: 1 })
    }), {
      initial: [{ skill: "lifeAbsorption", bonus: 1 }]
    });

    // Kampfstärke ratings (one grade per attribute/skill) - see data/combatRatings.mjs.
    schema.combatRatings = buildCombatRatingsField(fields);

    // Languages granted / chosen (see data/languages.mjs).
    Object.assign(schema, buildLanguageFields(fields));

    // 1-3 species abilities, each a freeform description (passive or
    // actively used).
    schema.abilities = new fields.ArrayField(new fields.SchemaField({
      name: new fields.StringField({ required: true, blank: true }),
      description: new fields.StringField({ required: true, blank: true }),
      // A scaling life/mana bonus this ability always grants, supporting
      // "L" for the actor's level (e.g. "L * 2") - see
      // helpers/life.mjs#computeMaxLife and helpers/mana.mjs#computeMaxMana.
      lifeBonusFormula: new fields.StringField({ required: true, blank: true, initial: "0" }),
      manaBonusFormula: new fields.StringField({ required: true, blank: true, initial: "0" }),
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
    }));

    // Zero or more overrides granting the ability to cast spells from a
    // specific combined magic school (CONFIG.SKSK.combinedMagicSchools) up
    // to a computed max level, bypassing that school's spells' own
    // combinedSkills prerequisite entirely - e.g. a Dragon casting
    // Drakomancy spells up to half their level. baseFormula supports "L"
    // for the actor's level (e.g. "L / 2"); attributeBonuses/skillBonuses
    // scale the same way a spell's saving throws/damage do, each
    // independently via its own "@value" formula. An actor's effective max
    // level for a school is the highest of every matching override across
    // every Class/Species/Talent item they hold.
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
    // or to all of them at once via "all" - e.g. a Dragon's flying bonus,
    // or a general speed bonus from a swift species. See
    // helpers/movement.mjs#computeMovementSpeeds.
    schema.movementBonuses = new fields.ArrayField(new fields.SchemaField({
      movementType: new fields.StringField({
        required: true, blank: false, initial: "all",
        choices: ["all", "walking", "flying", "hovering", "swimming", "climbing", "digging"]
      }),
      // "bonus" adds this value on top of every other source as before;
      // "override" replaces the actor's own base speed for this movement
      // type outright (before every item's "bonus"-mode entry is summed on
      // top) - e.g. a species whose innate speed isn't a mere bonus but a
      // wholesale replacement of the default. See
      // helpers/movement.mjs#computeMovementSpeeds.
      mode: new fields.StringField({
        required: true, blank: false, initial: "bonus", choices: ["bonus", "override"]
      }),
      bonus: new fields.NumberField({ required: true, nullable: false, initial: 0 }),
      // Marks this movement type as one the species actually grants access
      // to at all (e.g. a species can fly) - unlocked types are floored to
      // a minimum speed based on the actor's size category, applied after
      // every bonus/override above. See helpers/movement.mjs.
      unlocked: new fields.BooleanField({ initial: false }),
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
    // this Species specializes an actor's Elementarladungen in, always
    // active (unlike Class's own version below, this has no minLevel gate -
    // an innate species trait, not something grown into) - see
    // helpers/elementalChargeEffects.mjs#getElementalSpecializations, which
    // unions this array with every Class/Talent one the actor also holds.
    // Doubles that school's own passive charge effect. Same "e.g. an
    // Elementarist Talent" ability - see data/talent.mjs's own copy of this
    // field for the full doc comment.
    schema.elementalSpecializations = new fields.ArrayField(new fields.StringField({ required: true, blank: false, initial: "fire" }));

    return schema;
  }

  /** @override */
  static validateJoint(data) {
    super.validateJoint(data);
    if (data.speciesType === "main" && data.aura < 8) {
      throw new Error("Main Species Aura must be at least 8 (only a Sub-Species may go as low as 0)");
    }
  }
}
