import { SUMMON_KINDS } from './summonKinds.mjs';
import { getPatronChannelUses } from '../helpers/religion.mjs';
import { computeSkillBonusTotals, evaluateSkillFormula, getTrainedSkillLevel } from '../helpers/skills.mjs';
import {
  computeUnlimitedAttributeBonus, computeAttributeMax, computeAttributeDistributionCap,
  computeBaseAttributeBonus, computeSpecialAttributeBonus, computeModifierAttributeBonus, computeAuraStability,
} from '../helpers/attributes.mjs';
import { computeNpcAttributeThresholdBonuses } from '../helpers/attributeBonuses.mjs';
import { computeAttributePool, computeNpcAttributePlan } from '../helpers/attributePoints.mjs';
import { computeMaxLife, computeMaxNegativeLife } from '../helpers/life.mjs';
import { getShape, shapesAttribute, shapeAttributeValue } from '../helpers/shapeRules.mjs';
import { applyResourceDefinitions, getResourceDefinitions, resourceRollKey } from '../helpers/resourceDefinitions.mjs';
import { computeMaxMana } from '../helpers/mana.mjs';
import { computeMaxActionPoints, computeMaxReactionPoints } from '../helpers/points.mjs';
import { computeNaturalMaterialBonus, computeArmorClass, computeMagicResistance } from '../helpers/defense.mjs';
import { buildExtraDamageSchema } from '../helpers/extraDamage.mjs';
import { buildRetaliationSchema } from '../helpers/retaliation.mjs';
import { selfEffectSlug, isSelfEffectRunning, getChoiceRollData } from '../helpers/selfEffect.mjs';
import { countActiveBloodlines, bloodlineAbilityValues, bloodGrade, hasEffect as hasBloodlineShare } from '../helpers/bloodlines.mjs';
import { soloProgenitor } from '../helpers/bloodRules.mjs';
import { collectBloodlineBoost } from '../helpers/bloodlineBoost.mjs';
import { applyResistanceStacking } from '../helpers/resistanceStacking.mjs';
import { SKILL_VARIANT_KEYS } from '../helpers/rogueRules.mjs';
import {
  computeMaxMeditationCharges, computeMaxRegenerationCharges,
  computeMaxInspirationCharges, computeMaxAdrenalinCharges, computeMaxLuckCharges,
} from '../helpers/generalResources.mjs';

export default class SKSKActorBase extends foundry.abstract.TypeDataModel {

  /**
   * Seed the new "rawValue" accumulator from pre-existing "value" data the
   * first time an actor saved before that field existed loads - otherwise
   * every actor's attributes would silently reset to the schema default
   * instead of carrying forward whatever score they actually had.
   * @param {object} source
   * @return {object}
   */
  static migrateData(source) {
    if (source.attributes) {
      for (const attr of Object.values(source.attributes)) {
        if (attr && attr.rawValue === undefined && attr.value !== undefined) {
          attr.rawValue = attr.value;
        }
      }
    }
    return super.migrateData(source);
  }

  static defineSchema() {
    const fields = foundry.data.fields;
    const requiredInteger = { required: true, nullable: false, integer: true };
    const schema = {};

    schema.life = new fields.SchemaField({
      value: new fields.NumberField({ ...requiredInteger, initial: 10, min: 0 }),
      // No longer directly user-editable - overwritten every data
      // preparation by helpers/life.mjs#computeMaxLife (see
      // prepareDerivedData below).
      max: new fields.NumberField({ ...requiredInteger, initial: 10 }),
      // Flat bonus added on top of the computed max life, after every
      // other multiplier - not meant to be hand-edited, but targeted by
      // Active Effects via "system.life.bonus".
      bonus: new fields.NumberField({ ...requiredInteger, initial: 0 })
    });
    // Damage taken after life reaches 0 is deducted from negative life
    // instead of killing the character outright. A new actor starts with the
    // buffer full (matching max's own initial below, like Life) - damage only
    // ever drains it, see helpers/statusEffects.mjs#applyLifeChange.
    schema.negativeLife = new fields.SchemaField({
      value: new fields.NumberField({ ...requiredInteger, initial: 10, min: 0 }),
      // No longer directly user-editable - overwritten every data
      // preparation by helpers/life.mjs#computeMaxNegativeLife (see
      // prepareDerivedData below).
      max: new fields.NumberField({ ...requiredInteger, initial: 10 }),
      // Whether Tenacity's multiplier (see helpers/life.mjs#computeMaxLife)
      // also raises max negative life, instead of acting purely as a
      // buffer that protects it from max-life reductions without
      // extending it - see helpers/life.mjs#computeMaxNegativeLife.
      includeToughness: new fields.BooleanField({ initial: false })
    });
    // Usually-temporary pool that shields life (or negative life) from
    // damage - unlike every other resource, it's theoretically unbounded,
    // so it has no max.
    schema.barrier = new fields.SchemaField({
      value: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
    });
    schema.mana = new fields.SchemaField({
      value: new fields.NumberField({ ...requiredInteger, initial: 5, min: 0 }),
      // No longer directly user-editable - overwritten every data
      // preparation by helpers/mana.mjs#computeMaxMana (see
      // prepareDerivedData below).
      max: new fields.NumberField({ ...requiredInteger, initial: 5 }),
      // Flat bonus added on top of the computed max mana - not meant to be
      // hand-edited, but targeted by Active Effects via "system.mana.bonus".
      bonus: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      // Manavampirismus: maximum Mana drawn out of the creature (heals 1 per 6 days) and gained for good.
      damage: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      gained: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 })
    });
    schema.actionPoints = new fields.SchemaField({
      value: new fields.NumberField({ ...requiredInteger, initial: 3, min: 0 }),
      // No longer directly user-editable - overwritten every data
      // preparation by helpers/points.mjs#computeMaxActionPoints (see
      // prepareDerivedData below).
      max: new fields.NumberField({ ...requiredInteger, initial: 3 }),
      // Flat bonus added on top of the computed max AP - not meant to be
      // hand-edited, but targeted by Active Effects via
      // "system.actionPoints.bonus".
      bonus: new fields.NumberField({ ...requiredInteger, initial: 0 })
    });
    schema.reactionPoints = new fields.SchemaField({
      value: new fields.NumberField({ ...requiredInteger, initial: 1, min: 0 }),
      // No longer directly user-editable - overwritten every data
      // preparation by helpers/points.mjs#computeMaxReactionPoints (see
      // prepareDerivedData below).
      max: new fields.NumberField({ ...requiredInteger, initial: 1 }),
      // Flat bonus added on top of the computed max RP - not meant to be
      // hand-edited, but targeted by Active Effects via
      // "system.reactionPoints.bonus".
      bonus: new fields.NumberField({ ...requiredInteger, initial: 0 })
    });
    // General resources every creature tracks charges for (General tab's
    // Overview sub-tab, alongside the user-extensible customResources, but
    // not itself editable/removable there) - see
    // helpers/generalResources.mjs. max is no longer directly
    // user-editable - overwritten every data preparation below.
    schema.meditationCharges = new fields.SchemaField({
      value: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      max: new fields.NumberField({ ...requiredInteger, initial: 0 })
    });
    schema.regenerationCharges = new fields.SchemaField({
      value: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      max: new fields.NumberField({ ...requiredInteger, initial: 0 })
    });
    // Locked (max 0) until the Inspiration skill reaches level 1 - see
    // helpers/generalResources.mjs#computeMaxInspirationCharges.
    schema.inspirationCharges = new fields.SchemaField({
      value: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      max: new fields.NumberField({ ...requiredInteger, initial: 0 })
    });
    // The Inspiration die this actor currently holds, granted by another
    // actor (or itself, via a self-roll) - see helpers/inspiration.mjs.
    // size is the die's face count (4/6/8/10/12, matching the granter's own
    // Inspiration skill level 1-5), 0 = none held. Shown on both Character
    // and NPC sheet headers - clicking it rolls and clears the die
    // (helpers/inspiration.mjs#rollGrantedInspirationDie), crediting
    // grantedByUuid's own Inspiration skill with "inspirationUsed" FP (if
    // that actor still exists and is a Character). Granting a new die only
    // overwrites an already-held one if its size is strictly higher.
    schema.inspirationDie = new fields.SchemaField({
      size: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      grantedByUuid: new fields.StringField({ required: true, blank: true, initial: "" }),
      grantedByName: new fields.StringField({ required: true, blank: true, initial: "" }),
    });
    // Locked (max 0) until the Adrenalin skill reaches level 1 - see
    // helpers/generalResources.mjs#computeMaxAdrenalinCharges.
    schema.adrenalinCharges = new fields.SchemaField({
      value: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      max: new fields.NumberField({ ...requiredInteger, initial: 0 })
    });
    // Locked (max 0) until the Luck skill reaches level 1 - see
    // helpers/generalResources.mjs#computeMaxLuckCharges.
    schema.luckCharges = new fields.SchemaField({
      value: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      max: new fields.NumberField({ ...requiredInteger, initial: 0 })
    });
    // Attack rolls must exceed this to deal weapon damage. No longer
    // directly user-editable - overwritten every data preparation by
    // helpers/defense.mjs#computeArmorClass (see prepareDerivedData below).
    schema.armorClass = new fields.NumberField({ ...requiredInteger, initial: 10 });
    // Attack rolls must exceed this for a spell to have full effect. No
    // longer directly user-editable - overwritten every data preparation by
    // helpers/defense.mjs#computeMagicResistance (see prepareDerivedData below).
    schema.magicResistance = new fields.NumberField({ ...requiredInteger, initial: 10 });
    // Grund-AC's own base value (before the Constitution modifier that's
    // folded in on top) - a plain field, directly user-editable on the GM
    // tab and equally targetable by Active Effects (see
    // helpers/defense.mjs#computeArmorClass).
    schema.baseArmorClass = new fields.NumberField({ ...requiredInteger, initial: 10 });
    // A flat AC/MR bonus (positive or negative) layered on top of every
    // other AC-Boni/MR component - plain fields, directly user-editable on
    // the GM tab and equally targetable by Active Effects (see
    // helpers/defense.mjs#computeArmorClass/computeMagicResistance).
    schema.customArmorClassBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.customMagicResistanceBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Extra damage of every melee weapon attack (not thrown, not ranged, not Kampfkunst).
    schema.meleeWeaponDamageBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // An actor-wide Mana-cost reduction applying to EVERY spell regardless
    // of spellType/school - a percentage and/or a flat amount, stacking
    // with (never replacing) every Item-based manaCostReductions entry and
    // the Magic Control/Ritualism discount. Plain fields, directly user-
    // editable on the GM tab and equally targetable by Active Effects; a
    // negative value is a surcharge. See helpers/spells.mjs#
    // computeSpellManaCost.
    schema.manaCostReductionPercent = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.manaCostReductionFlat = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Actor-wide counterparts of the Species/Class/Talent/Item/Armor/Weapon
    // lists "manaCostReductions"/"apCostReductions" (which are per
    // spellType+school) - purely Active Effect targets, keyed by that same
    // school key (the union of CONFIG.SKSK.simpleMagicSchools/
    // advancedMagicSchools/combinedMagicSchools/systemlessMagicCategories,
    // hardcoded here for the same reason as magicSchoolAttackBonus below),
    // stacking with every list entry for that school. A negative value is a
    // surcharge. apCostReductionFlat/manaCostAllowBelowOne apply to every
    // spell. See helpers/spells.mjs#getManaCostReduction/getApCostReduction.
    const costSchoolKeys = [
      'fire', 'water', 'earth', 'air', 'life', 'death', 'light', 'nature', 'dark', 'trickery',
      'martialArts', 'bardic', 'space', 'time', 'blood', 'divination',
      'stormancy', 'chaomancy', 'demomancy', 'drakomancy', 'necromancy', 'miracles',
      'feymancy', 'geomancy', 'biomancy', 'cryomancy', 'witchery',
      'household', 'special', 'magicalBody', 'general',
    ];
    const bySchool = () => new fields.SchemaField(Object.fromEntries(
      costSchoolKeys.map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    schema.manaCostReductionPercentBySchool = bySchool();
    schema.manaCostReductionFlatBySchool = bySchool();
    // Flat Mana reduction per level of the cast spell, for the spells of one school (Nekromant: 1 / 3 / 5 ... per level
    // of the created undead) - see helpers/spells.mjs#computeSpellManaCost.
    schema.manaCostReductionPerSpellLevelBySchool = bySchool();
    schema.apCostReductionBySchool = bySchool();
    schema.apCostReductionFlat = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // The skill Spruchlose Magie (helpers/chantlessRules.mjs): no Mana surcharge for chantless spells of a school
    // (Schnelle Erde etc.) or of every school (Meister der Magie). Above 0 = on.
    schema.chantlessFreeSchools = bySchool();
    schema.chantlessFreeAll = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Heiße Flammen: a spell's status of this id takes hold without its saving throw (above 0 = on).
    schema.statusNoSave = new fields.SchemaField(Object.fromEntries(
      CONFIG.SKSK.predefinedStatusEffects.map(status => [status.id, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    // Multipliers (Active Effect mode "Multiply", base 1): "halved casting
    // time" (0.5, rounded up) / "doubled duration" (2) for the spells of one
    // school, or of every spell (...All). Both stack multiplicatively with
    // every other effect. See helpers/spells.mjs#getApCostMultiplier/
    // getSpellDurationMultiplier.
    const multiplierBySchool = () => new fields.SchemaField(Object.fromEntries(
      costSchoolKeys.map(key => [key, new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 })])
    ));
    // Mana regained when casting a spell of a school: a flat amount per cast
    // and an amount per spell level above 1 (e.g. "(level - 1) * 10" = 10 per
    // level). See helpers/spells.mjs#computeManaGainOnCast.
    schema.manaGainOnCastBySchool = bySchool();
    schema.manaGainOnCastPerSpellLevelBySchool = bySchool();
    // Life and Mana regained per FULL level of the cast spell (Teknomant: a Sturmmagie spell of level 3 heals 3 Life and 3 Mana).
    schema.lifeGainOnCastPerSpellLevelBySchool = bySchool();
    schema.manaGainOnCastPerFullSpellLevelBySchool = bySchool();
    schema.apCostMultiplierBySchool = multiplierBySchool();
    schema.apCostMultiplierAll = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 });
    schema.spellDurationMultiplierBySchool = multiplierBySchool();
    schema.spellDurationMultiplierAll = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 });
    schema.manaCostAllowBelowOne = new fields.BooleanField({ initial: false });
    // Ritual-casting-method spells are normally discounted by Ritualism only
    // (max. 25%); with this GM-tab switch (also an Active Effect target) the
    // caster's Magic Control discount (max. 50%) is added on top - see
    // helpers/spells.mjs#computeMagicControlOrRitualismDiscountPercent.
    schema.ritualsUseMagicControl = new fields.BooleanField({ initial: false });

    // Actor-wide counterparts of the Species/Class/Talent "chargeBonuses"
    // list - purely Active Effect targets, one flat amount and one
    // percentage per general resource (keys hardcoded from
    // CONFIG.SKSK.chargeResources). Flat amounts join the list's own flat
    // entries, percentages its multiplicative ones - see helpers/
    // generalResources.mjs#collectChargeBonuses.
    const chargeResourceKeys = ['meditation', 'regeneration', 'inspiration', 'adrenalin', 'luck'];
    schema.chargeBonusFlat = new fields.SchemaField(Object.fromEntries(
      chargeResourceKeys.map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    schema.chargeBonusPercent = new fields.SchemaField(Object.fromEntries(
      chargeResourceKeys.map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));

    // How many charges of each general resource a Pause gives back, added to the defaults (CHARGE_RESTORE_DEFAULTS in
    // helpers/chargeRestore.mjs) - per Pause tier and per hour spent in a Pause; 999 = all charges. Purely Active
    // Effect targets.
    schema.chargeRestoreBonus = new fields.SchemaField(Object.fromEntries(
      chargeResourceKeys.map(key => [key, new fields.SchemaField(Object.fromEntries(
        ['erholung', 'anpassung', 'genesung', 'perHour'].map(tier => [tier, new fields.NumberField({ ...requiredInteger, initial: 0 })])
      ))])
    ));

    // Survival rules (helpers/survival.mjs): the store of Nahrungspunkte (may be negative), the days without a drink,
    // the days counted so far with the day of the last hunger Exhaustion and of the searches for food, and whether the
    // actor takes part ("" = by itself, see isTrackedByDefault).
    schema.survival = new fields.SchemaField({
      np: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      dry: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      day: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      exhaustedDay: new fields.NumberField({ ...requiredInteger, initial: -1 }),
      searchDay: new fields.NumberField({ ...requiredInteger, initial: -1 }),
      searches: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      tracked: new fields.StringField({ required: true, blank: true, initial: "", choices: ["", "yes", "no"] }),
    });
    // Active Effect targets of the survival rules: factor for the daily need of food (0.5 = half), no need of food or
    // water at all (above 0), extra days without water, factor for the resource a Pause costs instead (vampires).
    schema.survivalNpMultiplier = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 });
    schema.survivalTollMultiplier = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 });
    schema.survivalNoFood = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.survivalNoWater = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.survivalWaterDays = new fields.NumberField({ ...requiredInteger, initial: 0 });

    // Actor-wide counterparts of the "movementBonuses" list's "bonus" mode
    // entries - purely Active Effect targets (a flat speed bonus per
    // movement type, plus one for every type at once). Keys hardcoded from
    // CONFIG.SKSK.movementTypes. See helpers/movement.mjs#
    // computeMovementSpeeds.
    // Percent every movement speed is reduced by, after all bonuses (status "Erschüttert": 50 = halved).
    schema.movementReductionPercent = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Every speed times this factor, rounded up (Rückenwind 2, Niederdrücken 0.25); the flying speed is at least
    // flightSpeedMin (Fliegen).
    schema.movementFactor = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 });
    schema.flightSpeedMin = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // A factor per movement type on top of movementFactor (Gravitationsreduktion), and above 0: neither flying nor
    // hovering (Schwere).
    schema.movementTypeFactor = new fields.SchemaField(Object.fromEntries(
      ['walking', 'flying', 'hovering', 'swimming', 'climbing', 'digging']
        .map(key => [key, new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 })])
    ));
    schema.flightBlocked = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Above 0: ranged weapon attacks and line/projectile spells are turned back or away (Umleitung).
    schema.spellRedirect = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Windschild and the like: AC only against ranged or only against melee weapon attacks.
    schema.armorClassVsRanged = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.armorClassVsMelee = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Ranged attacks: Vorteil/Nachteil recommendations (weapons only against the creature; weapons and line/projectile
    // spells of and against it) and not possible at all (1 = weapons, 2 = spells too).
    schema.attackedAdvantageRangedWeapons = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.rangedAttackAdvantage = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.rangedWeaponAttackAdvantage = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.attackedAdvantageRanged = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.rangedAttacksBlocked = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Aimed spells without a projectile against this creature (Nebel der Pestilenz).
    schema.attackedAdvantageTargetedSpells = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.movementBonus = new fields.SchemaField(Object.fromEntries(
      ['walking', 'flying', 'hovering', 'swimming', 'climbing', 'digging']
        .map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    schema.movementBonusAll = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Zeitmagie (helpers/timeSpells.mjs): a bonus or penalty only for the ways of movement the creature has.
    schema.movementBonusOwn = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // A slow takes so many maximum Action Points, but not below the floor.
    schema.actionPointLoss = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.actionPointLossFloor = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Above 0: no effect of time magic / an endless lifespan.
    schema.timeImmunity = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.timeless = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Damage of a turn start counts so many times (Über-Beschleunigung: 2).
    schema.turnDamageMultiplier = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Above 0: the flying speed is at least the walking speed (Active Effect target; Leerenplünderer Mutation: wings).
    schema.flightFromWalking = new fields.NumberField({ required: true, nullable: false, initial: 0 });
    // A bonus in percent of the base speed per movement type (Active Effect target; Krieger der Natur: +60 % walking).
    // Counted together with the Ausdauer bonus, see helpers/movement.mjs#computeMovementSpeeds.
    schema.movementPercentBonus = new fields.SchemaField(Object.fromEntries(
      ['walking', 'flying', 'hovering', 'swimming', 'climbing', 'digging']
        .map(key => [key, new fields.NumberField({ required: true, nullable: false, initial: 0 })])
    ));

    // Actor-wide counterparts of the "attributeMaxModifiers" list: a flat
    // adjustment (add/subtract - negative for subtract) and a multiplier
    // (multiply/divide - 0.5 for divide by 2; 1 = unchanged, so use the
    // effect mode "Multiply" or "Override") per attribute's natural maximum -
    // purely Active Effect targets. See helpers/attributes.mjs#
    // computeAttributeMax.
    const maxAttributeKeys = ['str', 'dex', 'con', 'per', 'wil', 'aur', 'cha', 'app'];
    schema.attributeMaxBonus = new fields.SchemaField(Object.fromEntries(
      maxAttributeKeys.map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    schema.attributeMaxMultiplier = new fields.SchemaField(Object.fromEntries(
      maxAttributeKeys.map(key => [key, new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 })])
    ));

    // Actor-wide counterpart of the Species/Class/Talent
    // "elementalSpecializations" list: an Elementarist specialization in one
    // Einfache Magieschule, as a plain switch per school - purely an Active
    // Effect target. See helpers/elementalChargeEffects.mjs#
    // getElementalSpecializations.
    schema.elementalSpecialization = new fields.SchemaField(Object.fromEntries(
      ['fire', 'water', 'earth', 'air', 'life', 'death', 'light', 'nature', 'dark', 'trickery']
        .map(key => [key, new fields.BooleanField({ initial: false })])
    ));
    // Angriffswurf (attack roll) critical thresholds - a natural d20 result
    // at or above criticalHitThreshold is a critical success; at or below
    // criticalFailureThreshold, a critical failure (see helpers/
    // criticalRolls.mjs#getAttackCriticalThresholds). Plain fields, directly
    // user-editable on the GM tab and equally targetable by Active Effects,
    // same convention as baseArmorClass above. Every other (non-attack) D20
    // roll always uses a fixed natural 20/1 instead - see
    // helpers/criticalRolls.mjs#getGenericCriticalType.
    schema.criticalHitThreshold = new fields.NumberField({ ...requiredInteger, initial: 20, min: 10, max: 20 });
    schema.criticalFailureThreshold = new fields.NumberField({ ...requiredInteger, initial: 1, min: 1, max: 10 });
    // Kritische Magie / Kritische Waffen: the critical threshold of spell / weapon attacks is that much lower (1 = 19 counts too);
    // critExtraDiceWeapon: that many more dice of every damage die size on a critical weapon attack, critExtraFormulaSpell:
    // extra damage (a dice formula, "1d10") on a critical spell attack (helpers/attackRolls.mjs#rollCriticalBonusDamage).
    schema.spellCriticalThresholdReduction = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.weaponCriticalThresholdReduction = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.critExtraDiceWeapon = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.critExtraFormulaSpell = new fields.StringField({ required: true, blank: true, initial: "" });
    // Größere Überladung: this many Überladungen per spell cast cost no extra AP; Gut ausgeruht: extra dice for every
    // Regeneration die ("1d6") and the rounds of Vorteil on all non-attack rolls after receiving healing.
    schema.overchargeFreeApCount = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.regenerationExtraDice = new fields.StringField({ required: true, blank: true, initial: "" });
    schema.healAdvantageRounds = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // The Neutral/Vorteil/Nachteil mode preset used by generic (non-
    // Angriffswurf) D20 rolls that trigger fully automatically, with no
    // player-facing choice dialog (Restrained's own turn-start/end escape
    // check, Poison's recheck, Concentration) - see helpers/criticalRolls.mjs
    // #evaluateD20WithMode. Player-triggered generic rolls (skill checks,
    // attribute checks, saving throws, a manual Restrained escape attempt)
    // instead prompt fresh every time via chooseGenericRollMode, ignoring
    // this field entirely. Plain, directly user-editable on the GM tab and
    // equally targetable by Active Effects, same convention as
    // criticalHitThreshold above.
    schema.genericCriticalRollMode = new fields.StringField({
      required: true, blank: false, initial: "neutral",
      choices: ["neutral", "advantage", "disadvantage"],
    });
    // Extra dice added to Assassination's own bonus damage (see helpers/
    // attackRolls.mjs#rollAssassinationBonusDamage), on top of whatever
    // dice its own skill-level table already grants - same convention as
    // criticalHitThreshold above (plain, directly user-editable on the GM
    // tab and equally targetable by Active Effects). Has no effect at
    // Assassination level 0, which grants a flat bonus with no die size to
    // extend.
    schema.assassinationBonusDice = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // A creature's innate "natural armor" bonus, scaling with level - see
    // helpers/defense.mjs#computeNaturalMaterialBonus. adjustment is a
    // plain, user-editable (GM tab) flat modifier; bonus is not meant to be
    // hand-edited, but targeted by Active Effects via
    // "system.naturalMaterialBonus.bonus"; value is the computed total, no
    // longer directly user-editable - overwritten every data preparation.
    schema.naturalMaterialBonus = new fields.SchemaField({
      adjustment: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      bonus: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      value: new fields.NumberField({ ...requiredInteger, initial: 0 }),
    });

    // A variable per-magic-school Angriffswurf (attack roll) bonus/malus -
    // not meant to be hand-edited, purely an Active Effect target (e.g.
    // "system.magicSchoolAttackBonus.fire"), same convention as
    // naturalMaterialBonus.bonus above. Keys hardcoded (static schema
    // fields evaluate before the init hook populates CONFIG.SKSK) as the
    // union of CONFIG.SKSK.simpleMagicSchools + .advancedMagicSchools -
    // every value a Simple/Advanced spell's own magicSchool field can take.
    // See helpers/attackRolls.mjs#computeSpellAttackBonus.
    schema.magicSchoolAttackBonus = new fields.SchemaField(Object.fromEntries([
      'fire', 'water', 'earth', 'air', 'life', 'death', 'light', 'nature', 'dark', 'trickery',
      'martialArts', 'bardic', 'space', 'time', 'blood', 'divination',
    ].map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])));
    // The same, but for a Combined spell's own combinedSchool - keys
    // hardcoded from CONFIG.SKSK.combinedMagicSchools for the same reason.
    schema.combinedMagicSchoolAttackBonus = new fields.SchemaField(Object.fromEntries([
      'stormancy', 'chaomancy', 'demomancy', 'drakomancy', 'necromancy', 'miracles',
      'feymancy', 'geomancy', 'biomancy', 'cryomancy', 'witchery',
    ].map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])));
    // A flat bonus to the maximum number of Überladungen (Overcharge
    // stacks) a caster may apply to a single spell cast, beyond "1 + their
    // Überladen skill level" - not meant to be hand-edited, purely an
    // Active Effect target ("system.overchargeMaxBonus"), same convention
    // as naturalMaterialBonus.bonus above. See helpers/spells.mjs#
    // computeMaxOverchargeCount.
    schema.overchargeMaxBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Adjustments to the per-Überladung surcharge itself (added to the
    // spell's own data/spell.mjs#overcharge manaPercent/manaFlat/apCost,
    // PER Überladung; a negative value makes Überladen cheaper, but the
    // combined surcharge never drops below 0) - purely Active Effect
    // targets. See helpers/spells.mjs#getOverchargeSurcharges.
    schema.overchargeManaPercentBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.overchargeManaFlatBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.overchargeApCostBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });

    // Per-attribute Spezial-/Modifikator-Bonus accumulators - not meant to
    // be hand-edited, purely Active Effect targets (e.g.
    // "system.attributeBonuses.str.special"), same convention as
    // naturalMaterialBonus.bonus above. Item/Armor/Weapon/Technique/Spell
    // grant these via their own native "Effects" tab (no dedicated schema
    // field on those item types); "base" is instead written only by custom
    // Status Effects' own baseAttributeBonuses rows (see
    // helpers/statusEffects.mjs#buildStatModifierChanges) - Species/Talent's
    // Base-tier bonus goes through their own attributeBonuses array field
    // instead (helpers/attributes.mjs#computeBaseAttributeBonus). See
    // helpers/attributes.mjs#computeSpecialAttributeBonus/
    // computeModifierAttributeBonus and prepareDerivedData below for how
    // all three tiers combine into an attribute's baseValue/value/mod.
    schema.attributeBonuses = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.attributes).map(key => [key, new fields.SchemaField({
        base: new fields.NumberField({ ...requiredInteger, initial: 0 }),
        special: new fields.NumberField({ ...requiredInteger, initial: 0 }),
        modifier: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      })])
    ));

    // Per-weapon-skill attack bonus - purely an Active Effect target (e.g.
    // "system.weaponAttackBonus.axe"), same convention as
    // magicSchoolAttackBonus above but for non-magic weapon attacks. See
    // helpers/attackRolls.mjs#computeWeaponAttackBonus/
    // computeMartialArtsAttackBonus.
    schema.weaponAttackBonus = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.skills.weapons).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));

    // Per-weapon-skill and per-magic-school damage bonuses - purely Active
    // Effect targets (e.g. "system.weaponDamageBonus.axe",
    // "system.magicSchoolDamageBonus.fire"), the damage counterparts of
    // weaponAttackBonus/magicSchoolAttackBonus/combinedMagicSchoolAttackBonus
    // above, stacking with damageBonus.<damageType> and the "...All" fields.
    // weaponDamageBonus includes martialArts (Kampfkunst). See
    // helpers/actions.mjs's weapon/martial-arts damage bonus and
    // helpers/spells.mjs#computeDamageBonus.
    schema.weaponDamageBonus = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.skills.weapons).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    schema.magicSchoolDamageBonus = new fields.SchemaField(Object.fromEntries([
      'fire', 'water', 'earth', 'air', 'life', 'death', 'light', 'nature', 'dark', 'trickery',
      'martialArts', 'bardic', 'space', 'time', 'blood', 'divination',
    ].map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])));
    schema.combinedMagicSchoolDamageBonus = new fields.SchemaField(Object.fromEntries([
      'stormancy', 'chaomancy', 'demomancy', 'drakomancy', 'necromancy', 'miracles',
      'feymancy', 'geomancy', 'biomancy', 'cryomancy', 'witchery',
    ].map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])));

    // Per-damage-type damage bonus - purely an Active Effect target (e.g.
    // "system.damageBonus.fire"). See helpers/spells.mjs#computeDamageBonus
    // and helpers/actions.mjs's inline weapon-item/martial-arts damage bonus.
    schema.damageBonus = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.damageTypes).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));

    // Percent damage bonus per damage type ("system.damagePercent.fire" = 50 makes every fire damage
    // instance of this actor - weapon, Martial Arts, spell - deal 50% more, Elementarstärkung), see
    // helpers/damagePercent.mjs. Summed, rounded down.
    schema.damagePercent = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.damageTypes).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    // Pestilenzdoktor (Verkünder der Plage, Geißel der Plage), per damage type:
    // extraDamageDice: that many more dice for the first dice term of weapon / Martial Arts / spell damage (helpers/damagePercent.mjs);
    // resistancePenetration: levels of the target's Resistance this actor ignores; immunityAsResistance: a target's Immunity only
    // counts as Resistance of that level against this actor (helpers/defense.mjs#applyElementalDefense);
    // damageHealed: above 0, damage of that type heals this actor instead;
    // manaCostReductionPercentByDamageType: percent less Mana for spells that deal that damage (helpers/spells.mjs).
    const perDamageType = () => new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.damageTypes).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    schema.extraDamageDice = perDamageType();
    schema.resistancePenetration = perDamageType();
    // Percent of extra damage against a target's Barrier, per damage type (Grund der Zerstörung etc.: 100 = double);
    // added to barrierDamageBonus.
    schema.barrierDamageBonusByType = perDamageType();
    schema.immunityAsResistance = perDamageType();
    schema.damageHealed = perDamageType();
    schema.manaCostReductionPercentByDamageType = perDamageType();
    // Elementare Affinität: percent less Mana for spells of an element (they deal that damage OR belong to the school of
    // the same name - the best match counts, not the sum); "manaAffinityExempt" (1) = spells of that element are not hit by
    // manaAffinityOtherPercent, the percent MORE Mana every other spell costs (helpers/spells.mjs).
    // Gelernt im Ausweichen: above 0 the Dexterity modifier counts for the AC (not in heavy armor, x2 in cloth, x3 without
    // clothes); dodgeArmorClassBonus is the AC bonus while the Ausweichen action still covers attacks (helpers/dodge.mjs);
    // waterFlexibilityBonus: Dexterity roll bonus while the effect "Flexibilität des Wassers" runs.
    // Energiekultivierung: above 0 an ability that spends a resource for a stronger attack may be paid with Meditation dice
    // instead (helpers/abilityRolls.mjs#offerMeditationPayment).
    schema.meditationPayment = new fields.NumberField({ required: true, nullable: false, initial: 0 });
    schema.dexArmorClass = new fields.NumberField({ required: true, nullable: false, initial: 0 });
    schema.dodgeArmorClassBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.waterFlexibilityBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.manaAffinityPercent = perDamageType();
    schema.manaAffinityExempt = perDamageType();
    schema.manaAffinityOtherPercent = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Priester (Stimme des Glaubens): percent more FP in the skills the Patron favors (100 = double), and flat Mana less
    // for the spells of a magic school the Patron favors (helpers/skillFp.mjs, helpers/spells.mjs).
    schema.patronSkillFpPercent = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.patronSchoolManaReduction = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Ritter (Meister der Techniken): factor on the cooldown of the Techniques (0.5 = half, rounded up) - helpers/techniqueCooldown.mjs.
    schema.techniqueCooldownFactor = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 });
    // Bonus to the saving-throw DC of this actor's SPELLS, per magic school or damage element (the
    // target's saves are that much harder, Elementarstärkung): "system.saveDcBonus.schools.fire",
    // "system.saveDcBonus.elements.fire". The better of the school and the best element of the spell
    // counts. helpers/spells.mjs#computeSaveDcBonusFor.
    schema.saveDcBonus = new fields.SchemaField({
      schools: new fields.SchemaField(Object.fromEntries([
        'fire', 'water', 'earth', 'air', 'life', 'death', 'light', 'nature', 'dark', 'trickery',
        'martialArts', 'bardic', 'space', 'time', 'blood', 'divination',
        'stormancy', 'chaomancy', 'demomancy', 'drakomancy', 'necromancy', 'miracles',
        'feymancy', 'geomancy', 'biomancy', 'cryomancy', 'witchery',
      ].map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })]))),
      elements: new fields.SchemaField(Object.fromEntries(
        Object.keys(CONFIG.SKSK.damageTypes).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
      )),
    });
    // Every spell damage of this actor is halved while this is above 0 (Fluch der magischen Impotenz).
    schema.spellDamageHalved = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Lowers the ground AC (base AC + Constitution modifier) but never below 5 (Fluch der morschen
    // Knochen) and the Magic Resistance but never below 10 (Fluch der schwachen Aura): a reduction
    // only counts as far as the value stays at or above that floor (a value already below the floor
    // is left alone). helpers/defense.mjs.
    schema.groundArmorClassReduction = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.magicResistanceReduction = new fields.NumberField({ ...requiredInteger, initial: 0 });

    // Zusatzschaden (extra damage) - Active Effect targets holding a flat
    // number or dice formula (e.g. "system.extraDamage.weapons" = "1d6[fire]"),
    // rolled as its own damage on top of the attack/spell it applies to. The
    // values are read straight from the effects at roll time, see
    // helpers/extraDamage.mjs.
    schema.extraDamage = buildExtraDamageSchema(fields);
    // Kampfkunst (helpers/martialSpells.mjs). Saves a hit with a Kampfkunst attack or an Infusion weapon asks of the
    // target ("blind:con:15:1"), read straight from the effects like the extra damage.
    schema.onHitSave = new fields.SchemaField({
      martialArts: new fields.StringField({ required: true, blank: true, initial: '' }),
      infusionWeapons: new fields.StringField({ required: true, blank: true, initial: '' }),
    });
    // Schattenform: AC that heavy armor takes away.
    schema.lightArmorClassBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Flexibilität: the RP for which an attack may be dodged with a Geschicklichkeit save (0 = not possible).
    schema.dodgeSaveRp = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Dualfokus: only the creature itself can heal it.
    schema.selfHealOnly = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Damage thrown back at an attacker that hits the actor (helpers/retaliation.mjs).
    schema.retaliation = buildRetaliationSchema(fields);

    // Per-attribute bonus to ONLY that attribute's own standalone roll button
    // - deliberately separate from attributeBonuses.modifier above (which
    // also leaks into skill checks and weapon/spell attribute-bonus
    // contributions via @attributes.<key>.mod) - purely an Active Effect
    // target. See templates/actor/parts/attributes.hbs and
    // actor-sheet.mjs#_prepareContext (attributeRollBonuses).
    schema.attributeRollBonus = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.attributes).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));

    // Per-attribute switch unlocking the Reroll icon (helpers/luck.mjs's
    // own Glück Reroll, just a free/no-charge sibling of it) on that
    // attribute's own roll, on any skill check involving it, AND on any
    // weapon/Martial Arts/spell Angriffswurf whose own attack-roll bonus
    // draws from it (Strength/Dexterity/etc. via the weapon's or Martial
    // Arts attack's own attribute switches, or Willpower for every spell)
    // - purely an Active Effect target (e.g.
    // "system.attributeRerollEnabled.str"). See helpers/attributeReroll.mjs.
    schema.attributeRerollEnabled = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.attributes).map(key => [key, new fields.BooleanField({ initial: false })])
    ));

    // Tödliche Angriffe/Tödliche Magie's own "roll the whole damage roll
    // twice, take the better total" (on a successful weapon/Martial Arts
    // or spell attack) - purely an Active Effect target here, one of
    // several sources helpers/damageReroll.mjs unions together (a Talent's
    // own damageRerollMode, or a Class/Species ability entry's own one).
    schema.damageRerollTwiceWeapon = new fields.BooleanField({ initial: false });
    schema.damageRerollTwiceSpell = new fields.BooleanField({ initial: false });
    // Elementexperte's own "may reroll any natural 1 on a damage roll of
    // this element" - per damage type, purely an Active Effect target
    // here (e.g. "system.damageRerollOnesElements.fire") - same union as
    // the two switches above. See helpers/damageReroll.mjs.
    schema.damageRerollOnesElements = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.damageTypes).map(key => [key, new fields.BooleanField({ initial: false })])
    ));

    // Per-skill flat bonus added to that skill's own check roll - purely an
    // Active Effect target. See helpers/skillRolls.mjs#rollSkillCheck.
    schema.skillRollBonus = new fields.SchemaField(Object.fromEntries(
      Object.values(CONFIG.SKSK.skills).flatMap(category => Object.keys(category))
        .map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));

    // Per-skill flat adjustment added straight onto that skill's FINAL level
    // (clamped to 0..its max level) - purely an Active Effect target, e.g. a
    // toggleable "Resistance 5 while in water" effect ("system.skillLevelBonus.
    // waterResistance", add 5). Unlike an item's skillBonuses (a free starting
    // level that points then progress from - see helpers/skills.mjs#
    // computeSkillBonusTotals) or skillLevelPermanent below, this never touches the points progression,
    // XP for level-ups or the training limit, so a temporary effect can
    // be switched on/off without disturbing any of that. For a binary skill
    // any value >= 1 counts as unlocked; for a stackable one (Weakness) it's
    // added to the stack count. See helpers/skills.mjs#getActorSkillLevel/
    // isActorSkillUnlocked/getSkillStacks.
    schema.skillLevelBonus = new fields.SchemaField(Object.fromEntries(
      Object.values(CONFIG.SKSK.skills).flatMap(category => Object.keys(category))
        .map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));

    // Per-skill PERMANENT levels from an effect (a passive ability of a Species, Class, Talent or Blutlinie): they count
    // like an item's skillBonuses - FP progress from there and a Resistance can be trained 3 levels further. Temporary
    // or switchable bonuses use skillLevelBonus above.
    schema.skillLevelPermanent = new fields.SchemaField(Object.fromEntries(
      Object.values(CONFIG.SKSK.skills).flatMap(category => Object.keys(category))
        .map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));

    // A training limit of its own for a skill (mode "Override" or "Upgrade"): the highest level FP can reach, instead
    // of the normal rule (helpers/trainingRules.mjs). 0 = the normal rule.
    schema.skillTrainingMax = new fields.SchemaField(Object.fromEntries(
      Object.values(CONFIG.SKSK.skills).flatMap(category => Object.keys(category))
        .map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 })])
    ));

    // Raises a skill's training limit by that many levels (mode "Add"; helpers/trainingRules.mjs).
    schema.skillTrainingRaise = new fields.SchemaField(Object.fromEntries(
      Object.values(CONFIG.SKSK.skills).flatMap(category => Object.keys(category))
        .map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));

    // Above 0: the skill has no training limit.
    schema.skillTrainingUnlimited = new fields.SchemaField(Object.fromEntries(
      Object.values(CONFIG.SKSK.skills).flatMap(category => Object.keys(category))
        .map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));

    // Per-skill MINIMUM level, also purely an Active Effect target (mode "Upgrade", or "Override"): while the
    // skill's final level (points, bonuses and skillLevelBonus) is below it, the level is raised to this value -
    // "this creature gains the skill at level N if it does not have it yet" (class abilities). A binary skill
    // counts as unlocked from 1. helpers/skills.mjs#getActorSkillLevel/isActorSkillUnlocked.
    schema.skillLevelMin = new fields.SchemaField(Object.fromEntries(
      Object.values(CONFIG.SKSK.skills).flatMap(category => Object.keys(category))
        .map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));

    // A flat bonus/malus applied to literally every d20 roll - purely an
    // Active Effect target, folded into the same fan-out Lehren's own
    // "allRolls" target and Exhaustion/Dazed already use. See
    // helpers/statusEffects.mjs#computeD20Malus/applyD20Malus.
    schema.allRollsBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });

    // A flat bonus added on top of Initiative rolls - purely an Active
    // Effect target, not meant to be hand-edited. Exposed as "@initiativeBonus"
    // in getRollData below, alongside Dexterity's own "@attributes.dex.mod",
    // for CONFIG.Combat.initiative's formula (see sksk.mjs).
    schema.initiativeBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });

    // AP less every reload of a Nachladen(X) weapon costs (never below 0, so a
    // reload may become free) - purely an Active Effect target. See
    // helpers/actions.mjs#rollWeaponReload.
    schema.reloadApReduction = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });

    // Four flat "everything of this kind" accumulators - purely Active
    // Effect targets, each summed in ALONGSIDE the existing per-type/per-
    // school fields above (weaponAttackBonus.<type>, damageBonus.<type>,
    // magicSchoolAttackBonus.<school>/combinedMagicSchoolAttackBonus.
    // <school>) rather than replacing them, so a GM can buff either one
    // specific type/school or every weapon/spell at once. See
    // helpers/attackRolls.mjs#computeWeaponAttackBonus/
    // computeMartialArtsAttackBonus/computeSpellAttackBonus and
    // helpers/actions.mjs's inline weapon-item/martial-arts damage bonus and
    // helpers/spells.mjs#computeDamageBonus.
    schema.weaponAttackBonusAll = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Only for ranged weapon attacks (a Bow/Feuerwaffe, or any weapon used over
    // more than melee distance) - see helpers/attackRolls.mjs#computeWeaponAttackBonus.
    schema.weaponAttackBonusRanged = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.damageBonusAll = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Wounds every hit with a weapon also inflicts (Blutvortex) - see helpers/actions.mjs#rollWeaponItem.
    schema.weaponWounds = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // The damage of the light Wound every hit with a weapon also inflicts (Säbelrassler, Tod durch eintausend
    // Schnitte) - 0 = none. A fixed value added to the target's Wound value, see helpers/wounds.mjs#applyLightWound.
    schema.lightWoundDamage = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // The same for unarmed hits only (Reißzähne of the Kampfwandler).
    schema.unarmedLightWoundDamage = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Above 0: every unarmed attack asks whether it follows a run-up of this many metres; then it rolls one more die and
    // the target has to stay on its feet (Hörner).
    schema.unarmedCharge = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Fechter (Säbelrassler): the Dexterity bonus of the attack roll counts double while two one-handed weapons are
    // held and the attack uses nothing but Dexterity. 0 = off; 1 = neither weapon has Schwer/Fordernd/Zehrend;
    // 2+ = those weapons are fine too (as long as their requirement is met). helpers/fencer.mjs.
    schema.dexHitDoubling = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.spellAttackBonusAll = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.spellDamageBonusAll = new fields.NumberField({ ...requiredInteger, initial: 0 });

    // Per-skill/per-attribute AP-cost modifiers for rolling a skill check or
    // a raw attribute check in Combat (see helpers/skillRollCost.mjs, GM-
    // configured per skill/trigger/attribute or per raw attribute via the
    // "skillRollApCost" world setting - 2 by default) - purely Active
    // Effect targets, same per-key convention as skillRollBonus/
    // weaponAttackBonus above. Each also shifts the resulting RP cost (for
    // an off-turn roll) by the same amount; the matching ...Rp... field
    // then shifts RP further, independently of AP - e.g. an effect that
    // discounts RP without touching AP at all. See applyRollCostModifiers.
    schema.skillRollApCostModifier = new fields.SchemaField(Object.fromEntries(
      Object.values(CONFIG.SKSK.skills).flatMap(category => Object.keys(category))
        .map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    schema.skillRollRpCostModifier = new fields.SchemaField(Object.fromEntries(
      Object.values(CONFIG.SKSK.skills).flatMap(category => Object.keys(category))
        .map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    schema.attributeRollApCostModifier = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.attributes).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    schema.attributeRollRpCostModifier = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.attributes).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));

    // Flat "every skill/attribute roll at once" accumulators, summed in
    // ALONGSIDE the per-key fields above rather than replacing them - same
    // "...All" convention as weaponAttackBonusAll etc. further up.
    schema.skillRollApCostModifierAll = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.skillRollRpCostModifierAll = new fields.NumberField({ ...requiredInteger, initial: 0 });

    schema.biography = new fields.StringField({ required: true, blank: true });

    // Character tab's "Data" section - free-flavor fields shown alongside
    // the biography, none of which feed into any calculation.
    schema.gender = new fields.StringField({
      required: true, blank: false, initial: "genderless",
      choices: ["male", "female", "hermaphrodite", "genderless"]
    });
    schema.age = new fields.StringField({ required: true, blank: true });
    // Independent of sizeCategory (that's a coarse combat-relevant
    // category; this is the actual, precise height).
    schema.height = new fields.StringField({ required: true, blank: true });
    schema.skinColor = new fields.StringField({ required: true, blank: true });
    schema.hairColor = new fields.StringField({ required: true, blank: true });
    schema.eyeColor = new fields.StringField({ required: true, blank: true });
    // User-extensible list of further free-flavor data points (numbers or
    // words), e.g. "Zodiac Sign: Leo" or "Weight: 70kg".
    schema.additionalData = new fields.ArrayField(new fields.SchemaField({
      label: new fields.StringField({ required: true, blank: true }),
      value: new fields.StringField({ required: true, blank: true }),
    }));

    schema.resources = new fields.SchemaField({
      level: new fields.SchemaField({
        value: new fields.NumberField({ ...requiredInteger, initial: 1 })
      }),
      // Experience Points - Character-only (see templates/actor/parts/
      // header.hbs, not shown at all on header-npc.hbs), hand-entered by
      // the GM or player. helpers/rest.mjs#applyRest converts 1000 XP into
      // +1 Character level at the next Anpassungspause/Genesungspause, up
      // to a level cap (25, or 30 with the Unlimitiert skill) - at most one
      // level per Pause even if XP would cover more.
      xp: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0, max: 9999 }),
    });

    // Lebenszeit (Longevity) - Character-only (see actor-sheet.mjs's
    // generalSections tabs, hidden for NPCs), the actor's own running "how
    // many days old" tracker (1 year = 12 months = 60 weeks = 360 days; 1
    // month = 5 weeks = 30 days; 1 week = 6 days - see helpers/longevity.mjs
    // for the conversion table and adjustLongevity, used by the sheet's own
    // ±Year/Month/Week/Day buttons). days and percent are the two
    // player/GM-facing values (percent = days' own percentage of "full"
    // Lebenszeit, shown alongside it); initialized/mainBaselineDays/
    // baselineTotal are internal bookkeeping only (never shown directly),
    // analogous to skillAttributeBonusChoices' own "already granted"
    // markers. See helpers/longevity.mjs:
    // - applyPendingLongevityGrowth (lazily, on sheet render, detects a
    //   permanent increase in max Life+Mana and grows mainBaselineDays by
    //   1% of itself per point of increase - percent is preserved, days is
    //   re-derived from it).
    // - adjustLongevity (the sheet's own ±buttons change days directly;
    //   percent is then re-derived from it against the current baseline).
    // - sksk.mjs's own Species-related hooks (gaining/editing/losing a
    //   main or sub Species) re-derive days from the preserved percent
    //   against the newly changed baseline instead.
    schema.longevity = new fields.SchemaField({
      days: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      percent: new fields.NumberField({ required: true, nullable: false, initial: 100 }),
      initialized: new fields.BooleanField({ initial: false }),
      // The main Species' own baseLongevity (years, in days) - grows via
      // applyPendingLongevityGrowth, reset from scratch whenever the main
      // Species' baseLongevity value changes or it's replaced outright
      // (deliberately does NOT include any Sub-Species multiplier, which is
      // instead always applied fresh - see helpers/longevity.mjs#
      // computeSubMultiplierProduct/deriveDaysFromPercent).
      mainBaselineDays: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      baselineTotal: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      // Days of Lebenszeit taken away that haven't yet added up to a whole
      // year of aging - see helpers/longevity.mjs#applyLongevityDelta, which
      // adds a year to system.age (the player-set free-text field above,
      // otherwise never touched) for every 360 of them. Internal only.
      ageCarryDays: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
    });

    // Carried currency (Items tab) - four coin denominations; each coin
    // also carries its own flat weight toward the actor's own carry weight
    // (see helpers/inventory.mjs#COIN_WEIGHT/computeCarriedWeight).
    schema.currency = new fields.SchemaField({
      cp: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      sp: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      gp: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      pp: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
    });

    // User-extensible list of additional trackable resources (e.g. Rage,
    // Ki points), shown on the General tab alongside Life/Mana/AP/etc.
    // abbreviation (up to 4 letters, enforced by the input's maxlength
    // rather than here) exposes this resource's current value as a roll
    // formula variable - see getRollData below.
    schema.customResources = new fields.ArrayField(new fields.SchemaField({
      name: new fields.StringField({ required: true, blank: true }),
      abbreviation: new fields.StringField({ required: true, blank: true }),
      value: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      max: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      // A resource granted by a Resource definition (world setting
      // "resourceDefinitions", see helpers/resourceDefinitions.mjs): name,
      // abbreviation and maximum then come live from that definition; only
      // the value (and the recovery bookkeeping below) belongs to this actor.
      definitionId: new fields.StringField({ required: true, blank: true, initial: "" }),
      // Whether the resource can be exchanged for FP of one skill during a long rest, at "rate" FP per
      // point (helpers/resourceExchange.mjs). A definition-bound resource takes it from its definition.
      fpExchange: new fields.SchemaField({
        enabled: new fields.BooleanField({ initial: false }),
        skill: new fields.StringField({ required: true, blank: true, initial: "" }),
        rate: new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 }),
      }),
      // Abschnitte of each "segments" recovery rule not yet adding up to a
      // whole interval (runtime state, indexed like the rules).
      recoveryCarry: new fields.ArrayField(new fields.NumberField({ required: true, nullable: false, initial: 0 })),
      // game.time.worldTime (seconds) at the last increase of a resource whose definition decays (decayMinutes,
      // helpers/resourceDefinitions.mjs): the whole value is gone once that long has passed since.
      lastGainTime: new fields.NumberField({ required: true, nullable: false, initial: 0 }),
      // Seconds of the current half-life period already gone (resources with a half-life, helpers/resourceDefinitions.mjs).
      decayProgress: new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
      // Whether this resource can be spent instead of Mana - see helpers/
      // customResources.mjs#getManaAlternativeResources/
      // computeManaAlternativeCoverage, chosen at spell-cast time via the
      // same Shift+Click dialog as Überladen (helpers/spell-rolls.mjs#
      // chooseSpellCastOptions).
      isManaAlternative: new fields.BooleanField({ initial: false }),
      // "rate": a fixed manaAlternativeRateResource:manaAlternativeRateMana
      // conversion (e.g. 1:1, 2:1), gated per-usage by the three
      // manaAlternativeFor* switches below. "spellLevel": 1 resource point
      // = 1 spell level (up to the spell's own level, max 10 since that's
      // the schema's own spellLevel cap) - always spells-only, ignores the
      // manaAlternativeFor* switches entirely.
      manaAlternativeMode: new fields.StringField({
        required: true, blank: false, initial: "rate", choices: ["rate", "spellLevel"]
      }),
      manaAlternativeRateResource: new fields.NumberField({ ...requiredInteger, initial: 1, min: 1 }),
      manaAlternativeRateMana: new fields.NumberField({ ...requiredInteger, initial: 1, min: 1 }),
      manaAlternativeForSpells: new fields.BooleanField({ initial: true }),
      manaAlternativeForTechniques: new fields.BooleanField({ initial: false }),
      // Gates a Class/Species/Talent "Fähigkeit" whose own type is "active"
      // (data/class.mjs#abilities.type/data/species.mjs#abilities.type/
      // data/talent.mjs#abilityType) - see helpers/abilityRolls.mjs's own
      // payAbilityCost, which spends every eligible resource (in order)
      // before falling back to real Mana. Soul Path's own active
      // Pfadfähigkeiten are a separate mechanic (helpers/soulPathRolls.mjs)
      // and don't consult this at all.
      manaAlternativeForAbilities: new fields.BooleanField({ initial: false }),
    }));

    // Size category (CONFIG.SKSK.sizeCategories) - a normal user-editable
    // field (General tab's Charakter/Daten sub-section, see templates/
    // actor/parts/character.hbs), kept in sync with the actor's main
    // Species item by the createItem/updateItem hooks in sksk.mjs whenever
    // that item is (re)assigned or its own sizeCategory changes - same
    // write-back pattern as system.attributes.aur.rawValue. Blank (e.g. a
    // brand new actor with no Species yet) falls back to "medium" - see
    // helpers/movement.mjs#getActorSizeCategory.
    schema.sizeCategory = new fields.StringField({ required: true, blank: true, initial: "" });
    // Active Effect target: raises (or lowers) the effective size category by
    // that many steps (Bestie's Spitze der Nahrungskette) - at most Gigantisch
    // when growing; the stored sizeCategory above stays the base value.
    schema.sizeCategoryStep = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // At least this size category ("huge", Baumverteidiger); blank = none. helpers/tokenSize.mjs lets the tokens follow.
    schema.sizeCategoryMin = new fields.StringField({ required: true, blank: true, initial: "" });
    // Weapon and unarmed attacks hit everyone in a cone of this many metres towards the target (helpers/coneAttack.mjs).
    schema.weaponConeLength = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // The Constitution / Health part of the maximum Life counts this many times more (1 = twice).
    schema.extraLifeFactor = new fields.SchemaField({
      con: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      health: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
    });
    // Physical damage is reduced by this many percent per size category the actor is larger than the attacker (helpers/percentReduction.mjs).
    schema.sizeDamageReductionPercent = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0, max: 100 });

    // Base movement speeds (in meters), one per CONFIG.SKSK.movementTypes -
    // shown as a horizontal list on the General tab. See
    // helpers/movement.mjs#computeMovementSpeeds for how item-granted
    // bonuses (general or type-specific) stack on top of these.
    const movementSchema = {};
    for (const key of Object.keys(CONFIG.SKSK.movementTypes)) {
      movementSchema[key] = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    }
    schema.movement = new fields.SchemaField(movementSchema);

    // GM-defined custom Martial Arts Attacks (General tab's Actions
    // sub-tab lets any owner roll one - see helpers/actions.mjs). attributes
    // is a SchemaField of booleans (one per CONFIG.SKSK.attributes key) -
    // unlike a Weapon Model's own array-of-keys attributes field, this one
    // has to submit through the actor sheet's plain default form handler
    // (no custom static form.handler like apps/models-config.mjs has), so
    // each checkbox needs to map straight onto its own schema field rather
    // than needing server-side reassembly into an array. attributeUsage
    // (CONFIG.SKSK.attributeUsageTypes) decides how the checked attributes'
    // modifiers combine into one bonus - see helpers/actions.mjs#
    // resolveMartialArtsAttributeBonus. Defaults to the two universal
    // unarmed strikes every creature has - Main Hand/Off Hand - editable/
    // removable like any other entry.
    const attackAttributesSchema = {};
    for (const attribute of Object.keys(CONFIG.SKSK.attributes)) {
      attackAttributesSchema[attribute] = new fields.BooleanField({ initial: false });
    }
    schema.martialArtsAttacks = new fields.ArrayField(new fields.SchemaField({
      name: new fields.StringField({ required: true, blank: true, initial: "" }),
      formula: new fields.StringField({ required: true, blank: true, initial: "1d4" }),
      apCost: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // For Resistance/Weakness/Immunity/Absorption purposes (see
      // helpers/defense.mjs#applyElementalDefense) - a weapon Item resolves
      // this from its Model/attributeOverride instead (see
      // helpers/attackRolls.mjs#getWeaponDamageType); a Martial Arts attack
      // has no such Model to draw from, so it's a plain per-entry field.
      damageType: new fields.StringField({ required: true, blank: false, initial: "blunt" }),
      attributes: new fields.SchemaField(attackAttributesSchema),
      attributeUsage: new fields.StringField({
        required: true, blank: false, initial: "highestMultiple",
        choices: ["highestSingle", "all", "highestMultiple"],
      }),
      // What a hit with this attack also does: that many Wounds (helpers/wounds.mjs), and/or a saving throw of the target
      // (saveAttribute against the formula saveDc) that gives it saveStacks of saveStatus on a failure.
      wounds: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      saveStatus: new fields.StringField({ required: true, blank: true, initial: "" }),
      saveStacks: new fields.NumberField({ ...requiredInteger, initial: 1, min: 1 }),
      saveAttribute: new fields.StringField({ required: true, blank: true, initial: "con" }),
      saveDc: new fields.StringField({ required: true, blank: true, initial: "" }),
    }), {
      // Every attribute key must be explicitly present (true or false) -
      // schema validation doesn't fill in a nested BooleanField's own
      // default for keys missing entirely from a provided initial object.
      initial: () => {
        const strDexOnly = Object.fromEntries(
          Object.keys(CONFIG.SKSK.attributes).map(key => [key, key === 'str' || key === 'dex'])
        );
        return [
          {
            name: game.i18n.localize('SKSK.MartialArtsAttack.DefaultMainHand'),
            formula: "1d4", apCost: 2, damageType: "blunt", attributes: strDexOnly, attributeUsage: "highestMultiple",
            wounds: 0, saveStatus: "", saveStacks: 1, saveAttribute: "con", saveDc: "",
          },
          {
            name: game.i18n.localize('SKSK.MartialArtsAttack.DefaultOffHand'),
            formula: "1d4", apCost: 1, damageType: "blunt", attributes: { ...strDexOnly }, attributeUsage: "highestMultiple",
            wounds: 0, saveStatus: "", saveStacks: 1, saveAttribute: "con", saveDc: "",
          },
        ];
      },
    });

    // Actions tab (General tab's Actions sub-tab) fields - see
    // helpers/actions.mjs. Regeneration/Meditation's AP cost is directly
    // user-editable there (0 is a valid, explicitly allowed value).
    schema.regenerationApCost = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.meditationApCost = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // apps/source-dialog.mjs's own AP/Mana costs - directly user-editable
    // there (0 is a valid, explicitly allowed value), same convention as
    // regenerationApCost/meditationApCost above. "Quelle aktivieren"
    // (Source-Bound) and "Ätherquelle öffnen" (Ether-Bound) each spend their
    // own independent amount before granting their own FP trigger.
    schema.sourceAbilityApCost = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.sourceAbilityManaCost = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.etherSourceApCost = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.etherSourceManaCost = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Actions tab's Inspiration row (helpers/inspiration.mjs) - directly
    // user-editable there (0 allowed), same convention as regeneration/
    // meditationApCost above. Shared by the grant/shift-consume/right-click
    // self-roll variants alike.
    schema.inspirationApCost = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // The last Combat round the Move action was used for free in, plus the
    // id of that Combat itself - not meant to be hand-edited. Both null
    // outside of (or before ever using Move in) combat. The Combat id is
    // needed alongside the round number because a new Combat's rounds start
    // counting from 1 again, so without it a free move used on round 1 of
    // one fight would wrongly look "already used" on round 1 of the very
    // next fight. See helpers/actions.mjs#useMove.
    schema.lastFreeMoveRound = new fields.NumberField({ required: true, nullable: true, integer: true, initial: null });
    schema.lastFreeMoveCombatId = new fields.StringField({ required: true, nullable: true, blank: false, initial: null });
    // Lifetime count of Adrenalin uses - never reset automatically (not
    // even by a Rest), since each use permanently costs more max Life than
    // the last. Not meant to be hand-edited. See helpers/actions.mjs#rollAdrenalin.
    schema.adrenalinUsedCount = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Mana Capacity/Mana Regeneration's own FP accumulators (GM tab,
    // editable) - real mana cost paid for spells cast / mana actually
    // restored (Meditation, passive regen from time/Rest), summed up since
    // the last Anpassungs-/Genesungspause. Multiplied by the skillUsageFp
    // "dailyManaSpent" rate and floored on the next qualifying Pause, then
    // reset to 0 - see helpers/rest.mjs#applyRest.
    schema.manaCapacityAccumulator = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.manaRegenerationAccumulator = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Reflexe's own "Reflexaktion" FP trigger has already fired this Combat
    // turn - reset to false every turn start. Not meant to be hand-edited.
    // See helpers/skillFp.mjs#checkReflexActionTrigger.
    schema.reflexActionGranted = new fields.BooleanField({ initial: false });
    // Beschwörung's (Summoning) own list of active summon slots - resized
    // (padded/truncated) to the current slot count whenever apps/summoning-
    // dialog.mjs renders, see helpers/summoning.mjs#getResizedSummons. An
    // empty slot has blank name/summoned false; "Beschwören" fills name/
    // level and sets summoned true (granting Summoning's "summonLevel" FP,
    // scaled by level), "Löschen" clears it back to empty. Every still-
    // summoned slot grants "summonExistenceDay" FP on the next Anpassungs-/
    // Genesungspause - see helpers/rest.mjs#applyRest.
    schema.summons = new fields.ArrayField(new fields.SchemaField({
      name: new fields.StringField({ required: true, blank: true, initial: "" }),
      level: new fields.NumberField({ ...requiredInteger, initial: 1, min: 0 }),
      summoned: new fields.BooleanField({ initial: false }),
      kind: new fields.StringField({ required: true, blank: false, initial: "other", choices: SUMMON_KINDS }),
    }));
    // Per kind of creature (data/summonKinds.mjs): how many times the normal amount of them the actor can keep
    // (Nekromant: Untote x2 ... x4; a row of that kind then fills only 1/x of a slot) and the factor on the upkeep of the
    // spells that create them (Beschwörer: Elementare 0.5).
    schema.summonCapacityMultiplier = new fields.SchemaField(Object.fromEntries(SUMMON_KINDS.map(kind => [kind, new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 })])));
    schema.summonUpkeepFactor = new fields.SchemaField(Object.fromEntries(SUMMON_KINDS.map(kind => [kind, new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 })])));
    // GM-tab adjustments to Summoning's own slot count, on top of the
    // Willpower modifier - summonSlotsBonus is added first (positive or
    // negative), summonSlotsMultiplier applied after; floored, never below
    // 0. See helpers/summoning.mjs#computeSummonSlots.
    schema.summonSlotsBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // The slot count is at least this many (Beschwörer: 2/3/4/5/6 bound Elementare).
    schema.summonSlotsMinimum = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.summonSlotsMultiplier = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 });
    // Totem's own list of totem slots - resized (padded/truncated) to the
    // current slot count whenever apps/totem-dialog.mjs renders, see
    // helpers/totem.mjs#getResizedTotems. An empty slot has blank name/
    // bound false; "Totem binden" fills name, sets bound true (granting
    // Totem's "totemBond" FP) and creates a linked, initially-disabled
    // ActiveEffect (effectId) the player configures via the dialog's own
    // Effects button (Foundry's native effect editor - free-form Changes).
    // "Totem aktivieren" pays 2 AP + manaCostPerRound Mana up front,
    // flips active true and that effect's own disabled false (granting
    // "totemUsed" FP); "Totem deaktivieren" reverses both, no FP. Every
    // still-active totem drains manaCostPerRound Mana at this actor's own
    // Combat turn start, auto-deactivating on insufficient Mana - see
    // helpers/statusEffects.mjs#handleTotemTurnStart. "Zeile löschen/
    // freigeben" clears the slot AND deletes its linked effect.
    // Companions (Bändiger: Tierpartner), see helpers/companions.mjs: the linked actors, whether the creature has any
    // (shows the Gefährten window), the bonuses its companions get (maximum Life, physical damage - written to them as a
    // managed effect) and the attack Vorteil/Nachteil recommendations within 10 m.
    // Mana every Meditation roll restores on top (Arkane Ausdauer), see helpers/actions.mjs#rollMeditation.
    // Resource abbreviations (comma separated) that may be spent instead of Mana, 1:1, for spells/techniques/abilities - set by
    // items (Blutmagier: "BP"), see helpers/customResources.mjs#effectiveManaAlternative.
    // Climbing is at least as fast as walking (Athlet), concentration checks get a flat bonus (Trance), and every Regeneration
    // die is at least the Constitution modifier (min. 2) - Beständig.
    schema.climbFromWalking = new fields.NumberField({ required: true, nullable: false, initial: 0 });
    schema.concentrationBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.regenerationDieMinFromCon = new fields.NumberField({ required: true, nullable: false, initial: 0 });
    schema.manaAlternativeSpells = new fields.StringField({ required: true, blank: true, initial: "" });
    schema.manaAlternativeTechniques = new fields.StringField({ required: true, blank: true, initial: "" });
    schema.manaAlternativeAbilities = new fields.StringField({ required: true, blank: true, initial: "" });
    // Glaube and Patronsfeinde (helpers/patronEnemies.mjs):
    // - manaAlternativePatronSpells: resource abbreviations that pay 1:1 for the Mana of spells of the Patron's magic.
    // - faithPerLevel: the Glaube maximum per character level of the actor's faith classes (the resource definition reads
    //   "@faithPerLevel"); prayerFaithPerHour: Glaube per hour of prayer (Bischof).
    // - boostAlternativePayment: Mana-Verstärkungen that may be paid with a resource instead ("Zerschmettern:Glaube:2:4").
    // - patronElementImmunity (above 0: immune to the Patron's elements), acMrBonusVsPatronEnemy / resistanceVsPatronEnemy
    //   (extra AC and MR / Resistance levels against attacks of Patronsfeinde), patronEnemyDamageMultiplier (damage against
    //   Patronsfeinde) and patronWeaknessToAether (above 0: Patron element damage on a creature weak to it becomes aether).
    // - patronEnemyOf: the GM marked this creature as an enemy of these deities ({deityId: true}).
    schema.manaAlternativePatronSpells = new fields.StringField({ required: true, blank: true, initial: "" });
    schema.faithPerLevel = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.prayerFaithPerHour = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.boostAlternativePayment = new fields.StringField({ required: true, blank: true, initial: "" });
    // Aura der Heiligkeit (helpers/holyAura.mjs): radius in metres, die of Segnung/Ruin, Allgemeinresistenz.
    schema.holyAuraRadius = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.holyAuraDie = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.holyAuraResistance = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Gottes Hammer (helpers/faithStrike.mjs): the resource a Shift attack may spend.
    schema.faithStrikeResource = new fields.StringField({ initial: '', blank: true });
    schema.patronElementImmunity = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.acMrBonusVsPatronEnemy = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.resistanceVsPatronEnemy = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Schurken classes: concealmentKeptOnKill (a kill with an attack from concealment leaves the attacker concealed),
    // combatStartConcealment (a button at the start of a combat to begin it concealed), trapDcFromSkills (the DCs of
    // set traps on the roll card), and per skill roll variant (helpers/rogueRules.mjs#SKILL_VARIANT_KEYS) a flat bonus,
    // an advantage recommendation and "a critical failure does not count".
    schema.concealmentKeptOnKill = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.combatStartConcealment = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.trapDcFromSkills = new fields.NumberField({ ...requiredInteger, initial: 0 });
    for (const field of ['skillVariantBonus', 'skillVariantAdvantage', 'skillVariantFumbleIgnored']) {
      schema[field] = new fields.SchemaField(Object.fromEntries(
        SKILL_VARIANT_KEYS.map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
      ));
    }
    schema.patronEnemyDamageMultiplier = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 });
    schema.patronWeaknessToAether = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.patronEnemyOf = new fields.ObjectField();
    // Vampires: resources with a half-life (halfLifeMinutes) do not decay faster during a Pause.
    schema.noPauseDecayAcceleration = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Vampires and their Blutlinien: more healing / cost of the regeneration at the turn start (1 = doubled), no
    // spellcasting, the natural modifier of an attribute counted again, the resistance of a skill also against silver.
    schema.turnRegenHealBonus = new fields.NumberField({ required: true, nullable: false, initial: 0 });
    schema.turnRegenCostBonus = new fields.NumberField({ required: true, nullable: false, initial: 0 });
    schema.spellcastingBlocked = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Ways of casting the creature cannot use (above 0 = blocked): Stille, Gedankenstachel.
    schema.castingMethodBlocked = new fields.SchemaField(Object.fromEntries(
      ['vocal', 'runes', 'movement', 'sacrifice', 'medium', 'ritual', 'concentration']
        .map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    schema.naturalModifierBonus = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.attributes).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    schema.silverResistanceSkill = new fields.StringField({ required: true, blank: true, initial: "" });
    // What the Blutlinien add to the bite (resourceUse kind "bite"): a light Wound of level / lightWoundDivisor (rounded
    // up; 0 = none), bleeding Wounds, AP it costs less, and whether every tick of such a Wound gains the resource.
    schema.bite = new fields.SchemaField({
      lightWoundDivisor: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      wounds: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      apReduction: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      tickGain: new fields.NumberField({ ...requiredInteger, initial: 0 }),
    });
    // Single weaknesses that do not count (Tagläufer Reinblüter: light and silver).
    schema.weaknessIgnored = new fields.SchemaField(Object.fromEntries(
      [...Object.keys(CONFIG.SKSK.damageTypes), 'silver'].map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    schema.meditationManaBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Talent package 5 (Körperkontrolle, Magieschlächter, Magischer Scharfschütze, Magisches Genie, Meister der Anfängermagie,
    // Meister der einfachen Kleidung, Meister der Rüstung):
    // - statusSaveAdvantage.<status>: recommendation (1 = Vorteil) for saves against the effects of that status.
    // - concentrationDisadvantageOnHit: damage this creature deals gives the hurt creature Nachteil on the Konzentrationswurf.
    // - spellSaveAdvantageNearCaster: chat reminder on saves against spells (Vorteil if the caster is within weapon range).
    // - spellRangeMultiplier: factor for the first range of damage/heal spells (not self/touch); spellMagicResistanceIgnore: MR the
    //   spells ignore; spellDamageSaveMalus: malus on the target's roll when a spell has no attack roll but a save for its damage.
    // - wildMagicFreeByMagicControl: spells short of the school level (up to the usual +3) cost no surcharge while their level is
    //   at most the Magiekontrolle level.
    // - levelOneSpellApCost: level 1 spells (not Eldritsch-Strahl, not space/time) cost at most this many AP (0 = off).
    // - meditationRestoreMultiplier: factor for the Meditationswürfel a Pause gives back.
    // - weaponDamageReduction*: flat reduction of weapon / Kampfkunst damage from armor skills (helpers/defense.mjs), flat and
    //   percent bonus on it, and a percent bonus per worn armor type.
    schema.statusSaveAdvantage = new fields.SchemaField(Object.fromEntries(
      CONFIG.SKSK.predefinedStatusEffects.map(def => [def.id, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    // Talent package 6 (Meisterhafte Fähigkeiten, Mystische Sinne, Niedere Gunst, Perfektionierte Heilung, Scharf schießen):
    // - attributeRollFloor.<attribute>: rolls with that attribute count at least as much as its value (attacks: half), helpers/attributeFloor.mjs.
    // - spellSkillSaveAdvantage.<skill>: recommendation (1 = Vorteil) for skill checks that are saving throws against a spell.
    // - extraPatronGunstMin: the Gunst level a Zusatzpatron has at least; extraPatronClassEffects: the Priester ability effects
    //   (more FP, less Mana) also count for the skills of a Zusatzpatron, at half strength.
    // - healingMaximized: dice of healing spells roll their maximum.
    // - rangedWeaponRangePercent: percent more range for ranged weapons; weaponCritDamageMultiplier: factor on the damage of a critical
    //   hit with a ranged weapon.
    const skillKeys = Object.values(CONFIG.SKSK.skills).flatMap(category => Object.keys(category));
    schema.attributeRollFloor = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.attributes).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    schema.spellSkillSaveAdvantage = new fields.SchemaField(Object.fromEntries(
      skillKeys.map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    // Schildmeister: the armor class of the shield counts for the Magieresistenz against spells with a line or projectile (above 0 = on).
    schema.shieldArmorClassVsLineSpells = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Ritualmagier: ritualCasting (above 0) lets the creature cast any spell as a Ritual (the spell counts as a Ritual, is overcharged
    // at least once - the Überladung's extra AP are the longer casting time - and a spell above its school level costs no surcharge
    // but 5 AP more); ritualismMultiplier: factor on the Ritualist discount of Rituals; ritualOverchargeBoost (above 0): Überladung
    // scales Rituals this creature casts by +100% damage, +3 DC and +50% range per level (helpers/spells.mjs#getCastOverchargeSettings).
    schema.ritualCasting = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.ritualismMultiplier = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 1 });
    schema.ritualOverchargeBoost = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Ritualmeister: ritualMaxOvercharge (above 0): a Ritual takes effect with the highest Überladung, without its cost.
    // primalRitualApCost (above 0, Ursprüngliche Magie): every spell up to 5 levels above the own skill can be cast as a
    // Ritual, that many AP longer - no extra AP at all together with ritualCasting.
    schema.ritualMaxOvercharge = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.primalRitualApCost = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Anathema: spellSaveNegates (above 0, Magiebann): a passed saving throw against a spell makes its save-triggered damage
    // do nothing. spellControlHealMultiplier: factor on the heal of Zauberkontrolle (Absorbieren). weaponReachBonus: metres
    // of extra reach of the next weapon attack (Verlängerter Angriff, set by its Mana-Verstärkung).
    schema.spellSaveNegates = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.spellControlHealMultiplier = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 });
    schema.weaponReachBonus = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Erzmagier (above 0): a critical failure of a spell attack is a normal miss, of a save against a spell a normal roll.
    schema.spellCritFailureIgnored = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Kriegsmagier (Runenaura, above 0 = on): Magieresistenz from Willenskraft instead of Aura, Grund-AC with the
    // Willenskraft modifier instead of Konstitution (replaces inheritedArmorClassBonus), and Mana less for writing into the
    // spellbook (always at least 1).
    schema.magicResistanceFromWillpower = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.armorClassFromWillpower = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.spellbookWriteManaReduction = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Hexer (Geerbte Ausdauer): bonus on the Grund-AC, lost in heavy armor and replaced by armorClassFromWillpower.
    schema.inheritedArmorClassBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Talent package 7: initiativeAdvantage (above 0: the initiative is rolled with Vorteil), concealmentKeptOnRangedMiss (a missed ranged
    // attack does not end the Tarnung), unarmedDieSteps (unarmed damage dice rise by that many steps, max d12),
    // unarmedDamagePercentVsRestrained (percent more unarmed damage against a restrained target), techniqueCooldownReduction (rounds
    // less Abklingzeit for every Technique, at least 1 while it has one).
    schema.initiativeAdvantage = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.concealmentKeptOnRangedMiss = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.unarmedDieSteps = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Another base for the own unarmed attacks (helpers/unarmedDice.mjs#applyUnarmedBase): at least these dice ("1d8")
    // and this damage type ("sharp"); blank = as entered.
    schema.unarmedBaseDie = new fields.StringField({ required: true, blank: true, initial: "" });
    schema.unarmedDamageType = new fields.StringField({ required: true, blank: true, initial: "" });
    schema.unarmedDamagePercentVsRestrained = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.techniqueCooldownReduction = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // How often the owner is a master of Techniques (mode "Add" 1 per ability): from 2 on, cooldowns shrink to 1 or none
    // (helpers/techniqueCooldown.mjs).
    schema.techniqueMastery = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Talent package 8: weaponSkillLevelMin (every weapon skill counts at least at that level - Waffenmeister: unknown weapons count as
    // level 1; like skillLevelMin it only helps while the natural level from FP and skill bonuses is lower), lifeDieStep (every class
    // life die is that many steps higher, d4 -> d6 -> d8 -> d10 -> d12, never above d12), regenerationHealBonus (flat Life more per
    // Regeneration die), twoHandedExtraDie (that many more dice of the first dice term with a weapon held in both hands),
    // twoHandedCritExtraDice (that many more extra dice per size on a critical hit with such a weapon), secondWeaponAttackBonus (attack
    // bonus while a weapon is held in each hand), bloodlineExtraCharges (more uses for every Blutlinie ability with charges),
    // aboveLevelSpellManaPercent (percent less Mana for spells above the own school level).
    // Mythic talents: regenerationMaximized (every Regeneration die heals its maximum), critDamageMultiplier (factor on the damage of a critical
    // hit of every attack incl. its Brutal/critical bonus dice), meditationManaMultiplier / meditationManaExtra (a Meditation gives that
    // factor of Mana, then this much more per die), attributeRollFloorFullAttacks (attack rolls get the whole attribute value as floor of
    // attributeRollFloor, not the half),
    // extraLifeDicePerLevel (that many more Life dice per level of every class), lifePerLevelBonus (Life per character level, like a talent's
    // "L * n"), manaBonusFlat (Mana, like a talent's manaBonusFormula).
    // meditationChargesFromAura / regenerationChargesFromCon (Arkane Quelle, Phönixhaut): the base of the maximum is level x the Aura /
    // Constitution modifier instead of the level (flat and percent bonuses still count on top).
    schema.meditationChargesFromAura = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.regenerationChargesFromCon = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.regenerationMaximized = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.critDamageMultiplier = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 1 });
    schema.meditationManaMultiplier = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 1 });
    schema.meditationManaExtra = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.attributeRollFloorFullAttacks = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.extraLifeDicePerLevel = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.lifePerLevelBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.manaBonusFlat = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // regenerationChargesPerLevel / regenerationChargesPerHealth: that many more Regeneration dice per character level / per level of the
    // skill Gesundheit (Trollhaut, Voller Leben) - counted in the maximum before the flat and percent bonuses.
    schema.regenerationChargesPerLevel = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.regenerationChargesPerHealth = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.weaponSkillLevelMin = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.lifeDieStep = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.regenerationHealBonus = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.twoHandedExtraDie = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.twoHandedCritExtraDice = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.secondWeaponAttackBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.bloodlineExtraCharges = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // The actor cannot be disarmed (above 0; helpers/reactions.mjs).
    schema.disarmImmunity = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.aboveLevelSpellManaPercent = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0, max: 100 });
    schema.extraPatronGunstMin = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.extraPatronClassEffects = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.healingMaximized = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.rangedWeaponRangePercent = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.weaponCritDamageMultiplier = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 1 });
    // Weapon masters (Axtmeister, Keulenmeister, Lanzenmeister): per weapon skill a factor on the damage of a critical hit with that
    // weapon (critDamageMultiplierWeapon.<skill>, 1 = none; the highest factor applies together with critDamageMultiplier), optionally
    // only for physical damage (critDamagePhysicalOnlyWeapon.<skill> above 0: Spaltaxt multiplies only the blunt/sharp/piercing damage).
    // weaponReachMultiplier.<skill> / weaponReachFixed.<skill>: the melee reach of that weapon skill is the weapon's own reach times the
    // factor or at least the fixed value in m (Schwertstrahl, Lanzenstrahl); damage beyond the original reach is halved.
    schema.critDamageMultiplierWeapon = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.skills.weapons).map(key => [key, new fields.NumberField({ required: true, nullable: false, initial: 1, min: 1 })])
    ));
    schema.critDamagePhysicalOnlyWeapon = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.skills.weapons).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 })])
    ));
    schema.weaponReachMultiplier = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.skills.weapons).map(key => [key, new fields.NumberField({ required: true, nullable: false, initial: 1, min: 1 })])
    ));
    schema.weaponReachFixed = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.skills.weapons).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 })])
    ));
    // Legendärer Schutz (Talent Legendär): above 0 the creature may ward off a hit with points of its resource "LS"
    // (helpers/damageMitigation.mjs).
    schema.legendaryProtection = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.concentrationDisadvantageOnHit = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.spellSaveAdvantageNearCaster = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.spellMemory = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.spellRangeMultiplier = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 1 });
    schema.spellMagicResistanceIgnore = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.spellDamageSaveMalus = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.wildMagicFreeByMagicControl = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Chaosfluch: above 0 the Wildmagie table is drawn after every spell of this creature.
    schema.wildMagicOnCast = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Above 0 the creature is of inorganic material (stone, crystal, metal): Zerspringen hurts it twice as much.
    schema.inorganic = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.levelOneSpellApCost = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.meditationRestoreMultiplier = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 1 });
    schema.weaponDamageReductionFlat = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.weaponDamageReductionPercent = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.magicDamageReductionFlat = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.magicDamageReductionPercent = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.weaponDamageReductionPercentByArmor = new fields.SchemaField({
      lightArmor: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      heavyArmor: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      shield: new fields.NumberField({ ...requiredInteger, initial: 0 }),
    });
    schema.companions = new fields.ArrayField(new fields.SchemaField({
      uuid: new fields.StringField({ required: true, blank: true, initial: "" }),
      name: new fields.StringField({ required: true, blank: true, initial: "" }),
    }));
    schema.companionsEnabled = new fields.BooleanField({ initial: false });
    schema.companionLifeBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.companionDamageBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.companionNearAdvantage = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.packLeaderDisadvantage = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.totems = new fields.ArrayField(new fields.SchemaField({
      name: new fields.StringField({ required: true, blank: true, initial: "" }),
      bound: new fields.BooleanField({ initial: false }),
      active: new fields.BooleanField({ initial: false }),
      effectId: new fields.StringField({ required: true, blank: true, initial: "" }),
      manaCostPerRound: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // The attribute the totem strengthens while active (blank = none) - Ulfsark, system.totemAttributeBonus.
      attribute: new fields.StringField({ required: true, blank: true, initial: "" }),
      // A Talent whose ability the totem gives while it is active (dropped on the row); its charges are kept here between activations.
      itemUuid: new fields.StringField({ required: true, blank: true, initial: "" }),
      itemName: new fields.StringField({ required: true, blank: true, initial: "" }),
      abilityChargesUsed: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
    }));
    // GM-tab adjustments to Totem's own slot count, on top of the Totem
    // skill's own level - same convention as summonSlotsBonus/
    // summonSlotsMultiplier above. See helpers/totem.mjs#computeTotemSlots.
    schema.totemSlotsBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.totemSlotsMultiplier = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 });
    // The actor's own chosen Patron (Deity) - an id into the world's
    // "deities" setting (see helpers/settings.mjs, helpers/religion.mjs),
    // or blank for no Patron. Set via apps/religion-dialog.mjs. A
    // Glaubensklasse Class item can override this per-class (see
    // data/class.mjs#faithPatronId) - this field is only the actor's own
    // default/fallback Patron.
    //
    // Further deity choices (see helpers/religion.mjs#DEITY_KINDS): the arrays hold one deity id (or blank)
    // per slot. Paktpartner and Zusatzpaktpartner belong to a Paktgebundener (they give no Patron bonuses),
    // Zusatzpatrone give the Patron bonuses too. The slot counts below come from species/classes/talents
    // via effect keys.
    schema.religion = new fields.SchemaField({
      patronId: new fields.StringField({ required: true, blank: true, initial: "" }),
      pactPartnerIds: new fields.ArrayField(new fields.StringField({ required: true, blank: true, initial: "" })),
      extraPatronIds: new fields.ArrayField(new fields.StringField({ required: true, blank: true, initial: "" })),
      extraPactPartnerIds: new fields.ArrayField(new fields.StringField({ required: true, blank: true, initial: "" })),
      // Each Zusatzpatron slot has its own Gunst (faith) skill: invested points and pending FP gain, one record
      // per slot index (the main Patron uses the Glaube skill itself). See helpers/religion.mjs#getPatronGunstLevel.
      extraFaith: new fields.ArrayField(new fields.SchemaField({
        points: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
        gain: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      })),
    });
    // How many Paktpartner / Zusatzpatron / Zusatzpaktpartner slots the actor has (the main Patron is
    // always one). Effect keys system.patronSlots.<kind> of species, classes and talents add to these.
    schema.patronSlots = new fields.SchemaField({
      pactPartner: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      extraPatron: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      extraPactPartner: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
    });
    // Adjusts what a Patron's bonuses are worth (helpers/religion.mjs#getPatronBonusLevel): the Glaube
    // level times the multiplier plus the flat part, for the main Patron (main*) and for Zusatzpatrone
    // (extra*). E.g. Niedere Gunst: extraMultiplier 0 and extraFlat 1.
    schema.patronBonus = new fields.SchemaField({
      mainMultiplier: new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 }),
      mainFlat: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      extraMultiplier: new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 }),
      extraFlat: new fields.NumberField({ ...requiredInteger, initial: 0 }),
    });
    // GM-tab tri-state override for whether "life"-type damage (Lebensmagie's
    // own healing spells - see helpers/spells.mjs) heals this actor instead
    // of harming them (see helpers/defense.mjs#applyElementalDefense/
    // actorAbsorbsLifeDamageByDefault) - "default" defers to the actor's own
    // equipped Species' creatureCategories (most living creatures absorb
    // Lebensschaden as healing; Undead/Elemental/Construct don't), "force"/
    // "deny" override that per-actor regardless of species.
    schema.lifeAbsorptionOverride = new fields.StringField({
      required: true, blank: false, initial: "default",
      choices: ["default", "force", "deny"]
    });
    // GM-tab switch gating Seelenstärke's "meditationUsedInCombat" FP
    // trigger (helpers/actions.mjs#rollMeditation) - off by default, since
    // unlike every other skill-usage trigger (gated purely by its own GM-
    // configured rate being > 0) this one is disruptive enough to combat
    // pacing that the GM opted for an explicit extra switch on top.
    schema.soulforceMeditationCombatFpEnabled = new fields.BooleanField({ initial: false });
    // Percent of EXTRA damage this actor's attacks deal to a target's
    // Barrier (e.g. 50 = every damage point drains 1.5 Barrier points) - purely
    // an Active Effect target ("system.barrierDamageBonus"), read from the
    // ATTACKER in helpers/damageApplication.mjs#applyResolvedDamageEntries.
    schema.barrierDamageBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Mana burn (Magiebrecher): every weapon/Martial Arts hit lowers the target's current Mana by ceil(level / this)
    // and adds that much Aether damage; 0 = off. See helpers/damageApplication.mjs#burnManaOfHit.
    // Resources that strengthen a weapon attack when it is made with Shift held (Mystiker: Yin +3 damage, Yang +1 to hit) -
    // see helpers/attackResources.mjs. The names are those of custom resources; Active Effects set every field.
    schema.attackResources = new fields.SchemaField({
      damageResource: new fields.StringField({ required: true, blank: true, initial: "" }),
      damagePerPoint: new fields.NumberField({ required: true, nullable: false, initial: 0 }),
      hitResource: new fields.StringField({ required: true, blank: true, initial: "" }),
      hitPerPoint: new fields.NumberField({ required: true, nullable: false, initial: 0 }),
      dual: new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
      dualExhaustion: new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
      manaPerDamagePoint: new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
      lifePerHitPoint: new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
    });
    schema.manaBurnLevelDivisor = new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 });
    // Absorbieren (Magiebrecher): after controlling a spell the user heals ceil(Mana of that spell / this); 0 = off.
    schema.spellControlHealDivisor = new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 });

    // Flat damage reduction (Active Effect targets, "Schutz" abilities): this
    // many points less of each incoming damage entry, after Resistance/
    // Weakness, never below 0 and never against Aether (true damage) or
    // healing. They add up: damageReductionAll (every type),
    // damageReductionPhysical (blunt/sharp/piercing), damageReductionMagical
    // (every other type) and damageReduction.<type> (one type). See
    // helpers/defense.mjs#computeFlatDamageReduction.
    schema.damageReductionAll = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.damageReductionPhysical = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.damageReductionMagical = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.damageReduction = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.damageTypes).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));

    // Percent damage reduction (Schlammschuppen of the morastige Dracos): the damage is multiplied with (1 - percent/100) AFTER
    // Resistance/Weakness, never against Aether. damageReductionPercentPhysical (blunt/sharp/piercing),
    // damageReductionPercentMagical (every other type) and damageReductionPercent.<type> multiply with each other.
    // See helpers/percentReduction.mjs.
    schema.damageReductionPercentPhysical = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.damageReductionPercentMagical = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.damageReductionPercent = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.damageTypes).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));

    // Markierung (Active Effect targets on the DEFENDER): attacks against this
    // actor get this Trefferbonus (the attack counts as that much higher
    // against AC/Magic Resistance). hitBonusAgainstAll counts for every
    // attack, hitBonusAgainst.<type> for attacks dealing that damage type (the
    // best matching one counts). With the effect duration "Bis Nutzung" the
    // marker is used up by the next such attack. See
    // helpers/defense.mjs#computeHitBonusAgainst.
    schema.hitBonusAgainstAll = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.hitBonusAgainst = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.damageTypes).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    // Barrier this actor gets at the start of each of its own turns - purely
    // an Active Effect target ("system.barrierTurnStart", an amount): never
    // stackable, lasting until its next turn starts. See helpers/barrier.mjs#
    // handleBarrierTurnStart.
    schema.barrierTurnStart = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Mana regained at the start of this actor's own Combat turn (an Active
    // Effect target, e.g. the Druid's Naturstrom). Like every other effect
    // that heals Life/Mana at turn start it is also counted outside of
    // Combat, once per 10 minutes - see helpers/passiveRegen.mjs.
    schema.manaRegenTurnStart = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Mana regained OUTSIDE of Combat, once per 10 / 30 / 60 minutes (30 = the
    // base interval, the length of a Pause segment). If any of the three is
    // above 0 they replace manaRegenTurnStart for the out-of-combat ticks
    // (Druid's Naturstrom: Level + 10 per 10 minutes, but only Level / 5 per
    // round). With Calendaria the passing world time drives them, without it
    // the time of a Pause - see helpers/passiveRegen.mjs.
    schema.manaRegenOutOfCombat = new fields.SchemaField({
      min10: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      min30: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      min60: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
    });
    // The same for Life: lifeRegenTurnStart is regained at the start of this
    // actor's own Combat turn, outside of Combat the lifeRegenOutOfCombat
    // amounts per 10 / 30 / 60 minutes (replacing it there if any is set).
    schema.lifeRegenTurnStart = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.lifeRegenOutOfCombat = new fields.SchemaField({
      min10: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      min30: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      min60: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
    });
    // Mana / Life lost at the start of every one of this actor's own Combat
    // turns (an ongoing cost, e.g. a monster form). Life is lost like damage.
    schema.manaCostPerRound = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.lifeCostPerRound = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });

    // Vorteil/Nachteil EMPFEHLUNGEN (never forced - the roll dialog only
    // marks the mode these point to, the player can still pick any): every
    // effect adds +1 (Vorteil) or -1 (Nachteil); the sign of the sum is the
    // recommendation, a sum of 0 recommends nothing. See
    // helpers/rollRecommendation.mjs.
    const recommendationField = () => new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Like attributeRollAdvantage, but only for the saving throws a SPELL causes (not abilities) - Gefühl für Gefahren.
    schema.spellSaveAdvantage = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.attributes).map(key => [key, recommendationField()])
    ));
    // ... and by the damage type of the spell (Dunkler Strahl: disadvantage against Dark damage).
    schema.spellDamageSaveAdvantage = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.damageTypes).map(key => [key, recommendationField()])
    ));
    schema.attributeRollAdvantage = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.attributes).map(key => [key, recommendationField()])
    ));
    schema.skillRollAdvantage = new fields.SchemaField(Object.fromEntries(
      Object.values(CONFIG.SKSK.skills).flatMap(category => Object.keys(category))
        .map(key => [key, recommendationField()])
    ));
    schema.weaponAttackAdvantage = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.skills.weapons).map(key => [key, recommendationField()])
    ));
    schema.allRollsAdvantage = recommendationField();
    // Vorteil/Nachteil on every roll that is not an attack (Gut ausgeruht).
    schema.nonAttackRollsAdvantage = recommendationField();
    schema.attackAdvantageAll = recommendationField();
    // Saves against mental effects (mental damage, charm, fear) and against instant death (Lied der Macht).
    schema.mentalSaveAdvantage = recommendationField();
    schema.deathSaveAdvantage = recommendationField();
    // Bard songs (helpers/songs.mjs). songModifier: an attribute modifier of songs - added to the modifier, the effects
    // use "upgrade" so that only the strongest song counts. healExtraDice: every heal rolled with dice gets so many more.
    // vocalSpellApCut: vocal spells take so many AP less (at least 1). songCooldownReduction: cooldowns of Techniques are
    // so many rounds shorter (to none: once per round). songManaRegen: so many times the own passive Mana regeneration at
    // the turn start. armorAcMalus: taken off the Armor Class of the armor (not below 0).
    schema.songModifier = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.attributes).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    schema.healExtraDice = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.vocalSpellApCut = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.songCooldownReduction = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.songManaRegen = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.armorAcMalus = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.weaponAttackAdvantageAll = recommendationField();
    schema.spellAttackAdvantageAll = recommendationField();
    // Seen from the DEFENDER: every attack against this actor gets this
    // recommendation (e.g. Ruhende Verteidigung: -1 = Nachteil on all attacks
    // against it). See helpers/rollRecommendation.mjs#recommendAttackMode.
    schema.attackedAdvantageAll = recommendationField();
    // GM-tab switch: a spell's own Angriffswurf that fails to exceed this
    // actor's Magic Resistance normally still deals half its rolled damage
    // (rounded up) anyway - see helpers/attackRolls.mjs#
    // autoResolveAttackForTargets. On, that half-damage fallback is denied
    // entirely (a miss blocks everything), same as a weapon/Martial Arts
    // miss always has. Off by default. Targetable by Active Effects.
    schema.improvedMagicResistance = new fields.BooleanField({ initial: false });
    // While true the actor cannot start Concentration (Blutrage) - helpers/statusEffects.mjs#setStatusStacks,
    // helpers/spell-rolls.mjs (a spell that would need Concentration is not cast).
    schema.concentrationBlocked = new fields.BooleanField({ initial: false });
    // While a switch is true the actor cannot USE (activate) the abilities of that kind - helpers/abilityLock.mjs.
    // Blutritus sets "bloodline". Targetable by Active Effects (ADD true).
    // Seen from the DEFENDER: while above 0, attacks against this actor get no Vorteil (a Nachteil stays) -
    // helpers/rollRecommendation.mjs#recommendAttackMode (Unglaubliche Gewandheit).
    schema.attackedNoAdvantage = new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 });
    // While true no mental status (Bezaubert, Angst) can be put on the actor (Gedankenlose Raserei) - sksk.mjs
    // preCreateActiveEffect.
    schema.mentalImmunity = new fields.BooleanField({ initial: false });
    // Immunity against single statuses (Active Effect targets system.statusImmunity.<status>, 1 = immune): the status cannot be put
    // on the actor at all (sksk.mjs preCreateActiveEffect). One entry per predefined status (CONFIG.SKSK.predefinedStatusEffects).
    schema.statusImmunity = new fields.SchemaField(Object.fromEntries(
      CONFIG.SKSK.predefinedStatusEffects.map(status => [status.id, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    // Unsterbliche Wut: how often the creature already used its life save (the DC rises with it; reset by a rest, helpers/rest.mjs),
    // and the lowest Life damage can take it to (an Active Effect of a succeeded save sets 1 until the creature's next turn) -
    // helpers/lifeSave.mjs, helpers/statusEffects.mjs#applyLifeChange.
    schema.lifeSaveUses = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.lifeFloor = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Andauernde Wut: a self effect with "can be endless" has no duration while this is above 0 (helpers/selfEffect.mjs).
    // A floor for an attribute (Unvorstellbare Fruchtbarkeit: Stärke at least 16-20): lower base values are raised to it.
    schema.attributeMinimum = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.attributes).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 })])
    ));
    // Festungsbrecher: damage against constructs and objects counts "factor" times, "boostedFactor" times with an unarmed
    // attack or a spell of the school "school" (helpers/damageApplication.mjs).
    schema.siegeBreaker = new fields.SchemaField({
      factor: new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
      boostedFactor: new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 }),
      school: new fields.StringField({ required: true, blank: true, initial: "" }),
    });
    schema.selfEffectEndless = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Inventarmeister: equipping/unequipping a weapon in a combat costs no AP/RP (helpers/weaponSwap.mjs), and using an item (a potion)
    // costs no AP/RP either (helpers/actions.mjs#rollItemUsage). Zweiwaffenkämpfer: drawing or sheathing the second weapon of a pair
    // in the same turn is free.
    schema.weaponSwapFree = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.weaponSwapPair = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.itemUseFree = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Package 3 (advanced classes): weaponDamageAttributeFactor (above 1: the attribute bonus of the damage of a melee weapon held with two hands
    // counts that many times - Zweihandstil), secondWeaponApCostMax (above 0: an attack with the second of two one-handed weapons costs at most
    // that many AP - Zweiwaffenstil), rangedWeaponRangeSight (above 0: ranged weapons reach as far as the user can see - Meister der Schießkunst),
    // initiativeFirst (above 0: acts first in every round - Unfaire Mittel), noReactionsTriggered (above 0: the creatures this one attacks cannot
    // react - Pff, Reaktionen), retaliationImmune (above 0: takes no damage from hit-back effects), trackedCategories (the creature categories the
    // user currently senses and hunts - Erlegen, set by the variants of Scharfe Sinne).
    schema.weaponDamageAttributeFactor = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.secondWeaponApCostMax = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.rangedWeaponRangeSight = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.initiativeFirst = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.noReactionsTriggered = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.retaliationImmune = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Bestien: assassinationWard (metres, above 0: no Attentat damage against this creature while another with the key is
    // that close - wachsame Herde), brutalityDiceFactor (critical hits add the Brutalität level that many more times -
    // Bärserker), visionFactor (times the sight ranges of the token - scharfe Augen).
    schema.assassinationWard = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.brutalityDiceFactor = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.visionFactor = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 });
    schema.trackedCategories = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.creatureCategories).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 })])
    ));
    // Package 6 (advanced classes). Held: chargeMultiplier.<resource> (Active Effect mode "Multiply", base 1: doubled
    // Inspiration dice / luck charges, on top of every other bonus), heroPointMaxMultiplier (the maximum of the resource
    // Heldenhaftigkeit), heroPointOnCritical (heroic points a critical success gives back), inspirationPerHeroPoint
    // (Inspiration charges back per heroic point spent), inspirationAllyRange (metres, above 0: one die inspires all
    // targeted or all allied creatures within), inspirationBarrier (above 0 with the talent Inspirierender Anführer:
    // every die given brings Barrier of Charisma modifier + level).
    const chargeMultiplier = () => new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 });
    schema.chargeMultiplier = new fields.SchemaField(Object.fromEntries(
      ['meditation', 'regeneration', 'inspiration', 'adrenalin', 'luck'].map(key => [key, chargeMultiplier()])
    ));
    schema.heroPointMaxMultiplier = chargeMultiplier();
    schema.heroPointOnCritical = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.inspirationPerHeroPoint = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.inspirationAllyRange = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.inspirationBarrier = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Meister der Wahrsagung: omenDice (d20 rolled at a long rest and kept in omenValues; each may replace any d20 roll once).
    // Schicksalsweber/Seher: luckRerollAdvantage (the luck reroll has advantage), luckRerollRepeat (a reroll worse than the
    // first may be repeated once for free), fateSave (a luck charge keeps an ally at 1 Life), allyFumbleReroll (times per day
    // each ally may repeat a critical failure with disadvantage), luckSabotage (a luck charge takes a d20 off another
    // creature's roll), trueSightFromObservation (True Sight of Perception modifier x Observation level metres).
    // (helpers/fateRolls.mjs)
    for (const key of ['omenDice', 'luckRerollAdvantage', 'luckRerollRepeat', 'fateSave', 'allyFumbleReroll', 'luckSabotage', 'trueSightFromObservation']) {
      schema[key] = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    }
    // Package 10 (advanced classes). Avatar der Leere: voidAvatar (the resource Leere then has the Avatar's maximum and
    // life loss, see its definition), damageReductionReducedBonus (taken off damage the actor already reduces in some
    // way), trueSightRange (metres of True Sight, display). Erzdruide: attributeModDoubled.<attribute> (the modifier
    // counts twice in rolls with that attribute). Hexenmeister: manaAlternativeHalfPrice ("BP:blood,witchery").
    for (const key of ['voidAvatar', 'damageReductionReducedBonus', 'trueSightRange']) {
      schema[key] = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    }
    schema.attributeModDoubled = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.attributes).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 })])
    ));
    schema.manaAlternativeHalfPrice = new fields.StringField({ required: true, blank: true, initial: "" });
    // Seuchenfluch: a carrier of Pestilenz (above 0) and its Seuchenmacht per inflicted stage (helpers/pestilence.mjs).
    schema.pestilenceCarrier = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.pestilenceGain = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Assamnok-Sitzer: percent more Fertigkeitspunkte from training of a category.
    schema.trainingFpPercent = new fields.SchemaField(Object.fromEntries(['physical', 'mental', 'mixed']
      .map(key => [key, new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0 })])));
    // Himmelsboten: skillModDoubled.<skill> = attributes ("cha") whose modifier counts twice in rolls of that skill.
    schema.skillModDoubled = new fields.SchemaField(Object.fromEntries(Object.values(CONFIG.SKSK.skills).flatMap(Object.keys)
      .map(key => [key, new fields.StringField({ required: true, blank: true, initial: "" })])));
    // Package 11. Nachhallende Stimme: the effects of spells of a school last at least this many rounds.
    schema.spellMinDurationRounds = bySchool();
    // Horde: metres within which an ally gives this creature the Vorteil recommendation for weapon attacks (0 = never).
    // Mehr Leihmacht: the Leihmacht counts with the whole level ("@leihmachtByLevel" in the resource's maximum).
    // Magischer Körper: the Willenskraft modifier is added to Stärke, Geschicklichkeit and Konstitution while the Mana is
    // at least the Willenskraft value (above their maximum, without effect on the maximum Life).
    for (const key of ['allyNearAttackAdvantage', 'leihmachtByLevel', 'magicBody']) {
      schema[key] = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    }
    // Dominante Aura: whoever attacks this creature from within the running aura `attackWardAura` (a self effect; reach
    // `attackWardRange` metres, a formula) has to pass a Willenskraft saving throw of DC `attackWard` (a formula).
    for (const key of ['attackWard', 'attackWardAura', 'attackWardRange']) {
      schema[key] = new fields.StringField({ required: true, blank: true, initial: "" });
    }
    // Dominante Immunität: magic cannot hold this creature (restrained, petrified); mental effects: mentalImmunity.
    schema.magicHoldImmunity = new fields.BooleanField({ initial: false });
    // Naturmagie: a creature that does not breathe takes no harm from clouds of poison beyond their damage; Anmut der
    // Katze and the like raise the carry weight by percent.
    schema.noBreathing = new fields.BooleanField({ initial: false });
    schema.carryWeightPercent = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Silbertalisman: received healing is lowered by this many percent (the part taken away rounded up).
    schema.healingReceivedReduction = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0, max: 100 });
    // Death magic curses (helpers/deathRules.mjs): fixed points off every healing, healing that harms, Mana gains halved,
    // Mana costs raised by a percentage, no use of Mana at all; and immunity to pain (Schmerz, Qual, Pein).
    // Blutmagie (helpers/bloodSpells.mjs): no blood; no Mana gain; percent of the damage dealt healed; Wounds every
    // weapon or Martial Arts hit inflicts and damage per started 10 of the target's Wound value; Wound damage in percent,
    // added to saves against Wounds, damage of Blutmagie taken in percent; and the locked powers of a Drake.
    for (const key of ['healingReductionFlat', 'healingHarms', 'manaGainHalved', 'manaCostIncreasePercent', 'manaBlocked', 'painImmunity',
      'bloodless', 'manaGainBlocked', 'lifeStealPercent', 'weaponHitWounds', 'woundTenDamage', 'woundDamagePercent', 'woundSaveDc',
      'bloodMagicVulnerability', 'draconicLock', 'physicalHalved', 'maxPoolsHalved']) {
      schema[key] = new fields.NumberField({ ...requiredInteger, initial: 0 });
    }
    // Transzendentes Wachstum: every gain of skill points counts this many times.
    schema.skillFpGainMultiplier = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 });
    // State (Kultivierung der Gesetze, apps/cultivation.mjs): maximum Mana and Life bought with Himmelsmacht.
    schema.cultivation = new fields.SchemaField({
      mana: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      life: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // The level bought with skill points per skill where it lies beyond the training limit.
      skillLevel: new fields.SchemaField(Object.fromEntries(
        Object.values(CONFIG.SKSK.skills).flatMap(category => Object.keys(category))
          .map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 })])
      )),
    });
    // State of those abilities (not set by Active Effects): the unused Omen values, a luck charge another creature
    // gave (at most 1, used before the own ones) and the critical failures repeated since the last Pause.
    schema.omenValues = new fields.ArrayField(new fields.NumberField({ ...requiredInteger, min: 1, max: 20 }));
    schema.luckGift = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.fumbleRerollsUsed = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // Untoter: immune to instant death ("kill" damage entries) unless it comes from Life magic - helpers/damageApplication.mjs.
    schema.instantDeathImmunity = new fields.BooleanField({ initial: false });
    // Schutz gegen den Tod: damage that would take the Life to 0 leaves 1, and the effect ends.
    schema.deathWard = new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 });
    // The Nachteil recommendation for every d20 roll at 0 Life (helpers/rollRecommendation.mjs) does not apply (Untote Konstitution).
    schema.zeroLifeDisadvantageIgnored = new fields.BooleanField({ initial: false });
    // The creature's weapon attacks count as magical (an effect that makes them magical: set on effects created by spells,
    // by hand on others) - only matters for the nonMagical defenses of the target, helpers/defense.mjs#applyElementalDefense.
    schema.magicalAttacks = new fields.BooleanField({ initial: false });
    // Heilige Rüstung: the Armor Class from the armor skill counts twice (helpers/defense.mjs).
    schema.armorSkillDouble = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Seen from the DEFENDER, per damage type: Resistance levels / Immunity that only count against NON-magical attacks (a weapon
    // or Martial Arts attack without a magical effect on it; spells are magical) - Untoter (Körperlos).
    schema.nonMagicalResistance = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.damageTypes).map(key => [key, new fields.NumberField({ ...requiredInteger, initial: 0 })])
    ));
    schema.nonMagicalImmunity = new fields.SchemaField(Object.fromEntries(
      Object.keys(CONFIG.SKSK.damageTypes).map(key => [key, new fields.BooleanField({ initial: false })])
    ));
    // Untoter (Knochenkörper, Größerer Untoter): the effects of critical hits against this creature do not happen, and its
    // Weaknesses count for nothing.
    schema.critEffectImmunity = new fields.BooleanField({ initial: false });
    schema.ignoreWeaknesses = new fields.BooleanField({ initial: false });
    // Ulfsark (Totemkrieger): the Mana a totem costs per round (set when it is bound; 0 = as entered in the totem window) and the
    // bonus to the attribute of a totem while it is active.
    // How many times the skill Zähigkeit (Tenacity) counts for the maximum Life (Monster, Monarch der Wildnis: 2) - helpers/life.mjs.
    schema.tenacityEffectFactor = new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 });
    schema.totemManaCostPerRound = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.totemAttributeBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    schema.abilityLock = new fields.SchemaField({
      class: new fields.BooleanField({ initial: false }),
      species: new fields.BooleanField({ initial: false }),
      talent: new fields.BooleanField({ initial: false }),
      bloodline: new fields.BooleanField({ initial: false }),
    });
    // GM-tab switch: weak to silver - Silvered (Versilbert) weapons deal +100%
    // damage to this actor (Species can carry the same switch, see
    // data/species.mjs). Off by default. Targetable by Active Effects.
    schema.silverWeakness = new fields.BooleanField({ initial: false });
    // GM-tab switches: attacking while Concealed (Tarnung) normally breaks
    // that status automatically once the attack resolves - see helpers/
    // attackRolls.mjs#evaluateHitAgainstDefender. Attentat's (Assassination's)
    // own bonus damage is unaffected either way, since it's always computed
    // against the PRE-break Concealed status (the moment the attack was
    // actually made), never this outcome. concealmentBreaksOnlyOnHit
    // ("Tarnung bricht nicht solange der Angriff nicht getroffen hat")
    // narrows the break to a confirmed hit only - a miss leaves it
    // standing; concealmentNeverBreaksOnAttack ("Tarnung bricht nicht bei
    // Angriff") disables the whole mechanic outright, overriding the other
    // switch too. Both off by default. Targetable by Active Effects.
    schema.concealmentBreaksOnlyOnHit = new fields.BooleanField({ initial: false });
    schema.concealmentNeverBreaksOnAttack = new fields.BooleanField({ initial: false });
    // Seelenstärke's own "Seelenmacht" (Soul Power) resource - a collection
    // pool with no maximum (like barrier above), spent wholesale on a
    // Seelenpfad's own Durchbruch attempts (see helpers/soulPathRolls.mjs#
    // attemptBreakthrough), fed back by its own trade-in button while below
    // level 5 (see soulPowerMechanicEnabled below and helpers/skillFp.mjs#
    // tradeSoulPowerForFp), and - once Seelenstärke IS at level 5 - the
    // destination every further Seelenstärke FP gain redirects into instead
    // (see helpers/skillFp.mjs#grantSkillUsageFp). Shown among the
    // Additional Resources (general-overview.hbs) once Seelenstärke reaches
    // its own max level (5) or soulPowerResourceEnabled is on - see
    // sheets/actor-sheet.mjs#_prepareGeneral - the same condition also
    // gates the Soul Path tab's own visibility (sheets/actor-sheet.mjs#
    // _configureRenderParts).
    schema.soulPower = new fields.SchemaField({
      value: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
    });
    // GM-tab switch that shows the Soul Power resource above even before
    // Seelenstärke reaches level 5 - off by default (the resource is shown
    // regardless once that level is reached, so this only matters early).
    schema.soulPowerResourceEnabled = new fields.BooleanField({ initial: false });
    // GM-tab switch enabling Soul Power's own trade-in mechanic - its
    // Additional Resources row then shows a trade button (while
    // Seelenstärke is still below level 5) converting the actor's entire
    // current pool into Seelenstärke FP at the GM-configured
    // "soulPowerTraded" rate (helpers/skillFp.mjs#tradeSoulPowerForFp,
    // apps/skill-usage-fp-config.mjs). Off by default.
    schema.soulPowerMechanicEnabled = new fields.BooleanField({ initial: false });
    // A Seelenpfad's own Durchbruch (breakthrough) roll bonus pool - a plain
    // field, deliberately never recomputed in prepareDerivedData (unlike
    // e.g. armorClass), purely an Active Effect ADD-mode target
    // ("system.soulPathBreakthroughBonus") - same convention as life.bonus/
    // mana.bonus/customArmorClassBonus above ("not meant to be hand-edited,
    // but targeted by Active Effects"). Summed automatically (no custom
    // aggregation code) from every unlocked/active Path Ability's own linked
    // effect, every completed Durchbruch's own linked effect, and any other
    // Item's effect - see helpers/soulPathRolls.mjs#attemptBreakthrough.
    schema.soulPathBreakthroughBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // A spell whose AP cost couldn't be fully paid at cast time - itemId
    // (blank = none pending) references the spell Item still owed apCost
    // AP, paid off gradually at the start of this actor's later Combat
    // turns while Concentration remains active. Not meant to be
    // hand-edited. See helpers/spell-rolls.mjs#rollSpellItem/
    // handlePendingSpellTurnStart.
    schema.pendingSpell = new fields.SchemaField({
      itemId: new fields.StringField({ required: true, blank: true, initial: "" }),
      apCost: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // A "minutes"-unit spell's own debt kind (see helpers/spell-rolls.mjs#
      // rollSpellItem/handlePendingSpellTurnStart) - counts down by 1 every
      // Combat turn start, draining all AP each time, instead of apCost's
      // fixed amount paid down incrementally. Only one of apCost/
      // roundsRemaining is ever active at once for a given pendingSpell.
      roundsRemaining: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // How many times this pending spell was overcharged at cast time
      // (see helpers/spells.mjs#computeMaxOverchargeCount) - carried
      // through to whichever later moment it actually resolves (see
      // helpers/spell-rolls.mjs#resolvePendingSpell), so a deferred
      // overcharged cast still scales its saving throws/ranges/damage.
      overchargeCount: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // The cast was a Ritual-Zauber of the Ritualmagier (the spell counts as a Ritual when it resolves).
      ritual: new fields.BooleanField({ initial: false }),
      // Which "Es kann mehr Mana gezahlt werden" tier (see data/spell.mjs#
      // extraManaCosts) this pending spell's cast paid, carried through the
      // same way overchargeCount is - see helpers/spell-rolls.mjs#
      // resolvePendingSpell.
      extraCostTier: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // How often each repeatable extra-cost step was paid (index = step,
      // see data/spell.mjs#extraManaCosts.repeatable) - empty = once each.
      extraCostCounts: new fields.ArrayField(new fields.NumberField({ ...requiredInteger, initial: 1, min: 1 })),
      // The base Mana amount chosen for a "?"-cost spell (scales its ranges).
      variableMana: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // The element this cast got (see data/spell.mjs#elementChoice) - blank
      // for a spell without an element choice.
      element: new fields.StringField({ required: true, blank: true, initial: "" }),
      // The indexes of the spell's Varianten (data/spell.mjs#variants) that
      // were active at cast time, carried through the same way.
      variants: new fields.ArrayField(new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 })),
    });
    // Elementarladungen - an opt-in Bottom-Bar widget (see templates/actor/
    // parts/elemental-charges-bar.hbs) easing certain elemental-focused
    // classes' bookkeeping: one round "slot" per point of Willenskraft's
    // own modifier, filled round-robin (left to right, wrapping back to the
    // start once full) with the magic school of each Einfache-Magieschule
    // spell this actor casts - see helpers/elementalCharges.mjs#
    // registerElementalCharge, called from helpers/spell-rolls.mjs#
    // rollSpellItem. GM-tab switch, also targetable by Active Effects like
    // every other GM-tab BooleanField here.
    schema.elementalChargesEnabled = new fields.BooleanField({ initial: false });
    // AP (RP off the actor's own turn) it costs to actively consume one
    // charge of each Einfache Magieschule by clicking it in the bar - see
    // helpers/elementalCharges.mjs#consumeElementalCharge. 0 = free. GM-tab
    // values, also Active Effect targets
    // ("system.elementalChargeApCost.fire", ...).
    schema.elementalChargeApCost = new fields.SchemaField(Object.fromEntries(
      ['fire', 'water', 'earth', 'air', 'life', 'death', 'light', 'nature', 'dark', 'trickery']
        .map(school => [school, new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 })])
    ));
    // Whether the Ausdauer (stamina) skill's % speed bonus also applies to
    // this actor's Hovering speed (it always applies to every other
    // movement type) - see helpers/movement.mjs#computeMovementSpeeds. GM-
    // tab switch, also targetable by Active Effects.
    schema.enduranceAffectsHovering = new fields.BooleanField({ initial: false });
    schema.elementalCharges = new fields.SchemaField({
      // One entry per slot, in display order - a magicSchool key ("fire",
      // ...) once charged, or "" while still empty. Never itself clamped to
      // maxSlots (below) - if Willenskraft's modifier since dropped, the
      // excess entries are simply not rendered rather than discarded, so
      // they reappear intact if the modifier rises again.
      slots: new fields.ArrayField(new fields.StringField({ required: true, blank: true, initial: "" }), { initial: [] }),
      // Round-robin write cursor into slots - the index the NEXT charge
      // will overwrite, wrapping at maxSlots (not slots.length) every time
      // it advances - see helpers/elementalCharges.mjs#registerElementalCharge.
      nextIndex: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // Derived every data preparation from Willenskraft's own modifier
      // (see prepareDerivedData below) - never hand-edited, not itself an
      // Active Effect target (Willenskraft's modifier already is one).
      maxSlots: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // game.time.worldTime (seconds) at the last charge generated - see
      // helpers/elementalCharges.mjs#registerElementalCharge. Every slot
      // read (display AND the Elementarist ability's own passive effects,
      // see helpers/elementalChargeEffects.mjs) treats all charges as gone
      // once 10 in-game minutes have passed since this without a new one,
      // per that ability's own "Sollte diese Kreatur für 10 Minuten keine
      // Ladung mehr generieren, dann gehen alle Ladungen verloren" line -
      // a lazy, read-time check rather than a scheduled cleanup, so it
      // stays correct regardless of whether Combat is even active.
      lastChargeTime: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
    });

    // Runen (Intarsal) - an opt-in Bottom-Bar widget (templates/actor/parts/runes-bar.hbs, helpers/runes.mjs): every
    // spell cast with the casting method Runenzeichen leaves a rune (at most Willenskraft's modifier of them, the
    // oldest is replaced; each lasts as many rounds as the Constitution modifier). Switch also an Active Effect target.
    schema.runesEnabled = new fields.BooleanField({ initial: false });
    schema.runes = new fields.SchemaField({
      slots: new fields.ArrayField(new fields.SchemaField({
        spellId: new fields.StringField({ required: true, blank: true, initial: "" }),
        name: new fields.StringField({ required: true, blank: true, initial: "" }),
        level: new fields.NumberField({ ...requiredInteger, initial: 1, min: 0 }),
        element: new fields.StringField({ required: true, blank: true, initial: "" }),
        school: new fields.StringField({ required: true, blank: true, initial: "" }),
        time: new fields.NumberField({ required: true, nullable: false, initial: 0 }),
      }), { initial: [] }),
      // Derived: Willenskraft's modifier / Constitution's modifier in rounds (helpers/runes.mjs).
      maxSlots: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      lifetimeRounds: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
    });
    // Zauberbuch (Kampfmagier, helpers/spellbook.mjs): spells written into a book, at most 2 x Charakterlevel.
    // The switch is also an Active Effect target.
    schema.spellbookEnabled = new fields.BooleanField({ initial: false });
    // Lehrbuch (Zauberer): casting a spell from the book grants this many skill points per spell level in the
    // spell's school (0 = none). Active Effect target.
    schema.spellbookFpPerSpellLevel = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    schema.spellbook = new fields.SchemaField({
      entries: new fields.ArrayField(new fields.SchemaField({
        spellId: new fields.StringField({ required: true, blank: true, initial: "" }),
        name: new fields.StringField({ required: true, blank: true, initial: "" }),
      }), { initial: [] }),
      maxSlots: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
    });
    // Zyklus umkehren: damage heals, healing harms, spells give Mana (helpers/statusEffects.mjs#isCycleInverted).
    schema.invertedCycle = new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0 });
    // Das schwarze Buch, Geheimnis: nobody recognizes the spells of this actor, so they can not be countered.
    schema.spellsUnrecognizable = new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0 });
    // Aurastabilität: the stability of the actor's Aura (the Species' own values add up, data/species.mjs). Items can
    // lower it for a while or for good (the Active Effect key system.auraStability.bonus, negative); where
    // "canBlock" is on (Runenaura), the owner may block part of the free stability (system.auraStability.blocked)
    // and the Aura value rises by what is blocked. max/available are derived (helpers/attributes.mjs#computeAuraStability).
    schema.auraStability = new fields.SchemaField({
      bonus: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      canBlock: new fields.BooleanField({ initial: false }),
      blocked: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      max: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      available: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
    });
    // A flat bonus to saving throws against spells (Runenaura: +2), helpers/spell-rolls.mjs#resolveAndRollSavingThrow.
    schema.saveBonusVsMagic = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // Flat bonus on every saving throw (Untoter Champion).
    schema.saveBonusAll = new fields.NumberField({ ...requiredInteger, initial: 0 });
    // A flat bonus to the passive Perception (helpers/attributes.mjs#computePassivePerception).
    schema.passivePerceptionBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });

    // Momentum (Kinetiker): the metres moved this turn, entered by the player in the extras bar below the sheet
    // ("@momentum" in formulas, helpers/momentum.mjs); reset at the start of the owner's turn.
    schema.momentumEnabled = new fields.BooleanField({ initial: false });
    schema.momentum = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });

    const attributeKeys = Object.keys(CONFIG.SKSK.attributes);
    const attributesSchema = {};
    for (const attribute of attributeKeys) {
      attributesSchema[attribute] = new fields.SchemaField({
        // The true, ever-growing accumulator (direct edits, skill-threshold
        // bonuses) - never itself clamped to the attribute's max, so excess
        // above a since-lowered max isn't lost, and "value" self-adjusts the
        // instant the max rises again.
        rawValue: new fields.NumberField({ ...requiredInteger, initial: 10, min: 0 }),
        // The level-up points put into this attribute (helpers/attributePoints.mjs) - on top of
        // the start value above - and the points other abilities add or take away on their own
        // (derived from them every preparation, may be negative). Like rawValue never clamped to the maximum.
        levelPoints: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
        bonusPoints: new fields.NumberField({ ...requiredInteger, initial: 0 }),
        // Derived: the sum of all permanent sources before the maximum is applied, and the
        // highest value a level-up point may reach (helpers/attributes.mjs#computeAttributeDistributionCap).
        totalUnclamped: new fields.NumberField({ ...requiredInteger, initial: 10 }),
        distributionCap: new fields.NumberField({ ...requiredInteger, initial: 25 }),
        // Derived every data preparation: min(rawValue [+ an NPC's live
        // skill-threshold bonus] + Base-tier bonus (Species/Talent/Status
        // Effects - see helpers/attributes.mjs#computeBaseAttributeBonus),
        // max) - never itself clamped by Spezial-/Modifikator-Boni, so
        // resource-max calculations (Life/Mana/AP/RP/Adrenalin/etc.) that
        // read baseValue/baseMod stay unaffected by semi-permanent/temporary
        // sources. See helpers/attributes.mjs#computeSpecialAttributeBonus/
        // computeModifierAttributeBonus for the other two tiers.
        baseValue: new fields.NumberField({ ...requiredInteger, initial: 10, min: 0 }),
        // floor((baseValue-10)/2), no Modifier-tier bonus added - the
        // "resource-safe" modifier used by every resource-max/rate
        // computation (Life/Mana/AP/RP/Adrenalin/Inspiration/Regeneration-
        // Exhaustion charges/passive Mana regen/Summoning slots/carry
        // weight).
        baseMod: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
        // baseValue + Spezial-tier bonus, clamped to max - the "full" value
        // used by AC/MR and anything else that reads .value directly (e.g.
        // Magic Resistance, Meditation's die size).
        value: new fields.NumberField({ ...requiredInteger, initial: 10, min: 0 }),
        // Derived every data preparation - see helpers/attributes.mjs#
        // computeAttributeMax.
        max: new fields.NumberField({ ...requiredInteger, initial: 20, min: 1 }),
        // floor((value-10)/2) + Modifikator-tier bonus - the "full" modifier
        // used by AC, MR, and every general roll (skill checks, attacks,
        // saves, the attribute's own "reiner Attributswurf").
        mod: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
        // baseMod + Modifikator-tier bonus (Spezial-tier excluded) - answers
        // every "ignore Spezial-Boni" case with one number: passive values,
        // a status-effect instance flagged to ignore Spezial on its own
        // save (flags.sksk.ignoreSpecialBonusOnSave), and a player's
        // Shift+click on a roll button. See helpers/statusEffects.mjs and
        // templates/actor/parts/attributes.hbs.
        modExcludingSpecial: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
        label: new fields.StringField({ required: true, blank: true }),
        // "Unbegrenzte X"/Corpus Immortalis/Umlimitiert bonus to this one
        // attribute's own roll - see prepareDerivedData below.
        unlimitedBonus: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 })
      });
    }
    schema.attributes = new fields.SchemaField(attributesSchema);

    // The attribute points of a Character (helpers/attributePoints.mjs). initialized/legacyOffset
    // are set once by a GM client for characters that existed before the mechanic; the rest is
    // derived every preparation.
    schema.attributePoints = new fields.SchemaField({
      initialized: new fields.BooleanField({ initial: false }),
      legacyOffset: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      earned: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      spent: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      talentCost: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      available: new fields.NumberField({ ...requiredInteger, initial: 0 }),
      // What the abilities' rules ask for (data/attributePointRules.mjs): the points of a restricted pool
      // put into each attribute ({ruleId: {attribute: count}}) and the choices made for the bonus of a
      // distributed point ({ruleId: {attribute: count}}).
      poolSpent: new fields.ObjectField(),
      choices: new fields.ObjectField(),
    });
    // An NPC's plan for its attribute points: one attribute key per point, in the order the
    // points are unlocked (NPC tab "Attribute"). Applied up to the points its level has earned.
    schema.attributePlan = new fields.ArrayField(new fields.StringField({ required: true, blank: true, initial: "" }));
    // Extra attribute points earned by level, from Active Effects (flat, added to floor(level / 2)).
    schema.attributePointsBonus = new fields.NumberField({ ...requiredInteger, initial: 0 });

    // One entry per (skill, threshold) pair for every skill with
    // CONFIG.SKSK.skills[...].attributeBonusThresholds - the attribute
    // chosen for that threshold ("" until chosen), or the sentinel
    // "granted" for thresholds with no choice at all (attributeMode "all"/
    // "and") once applied. See helpers/attributeBonuses.mjs.
    const attributeBonusChoicesSchema = {};
    for (const category of Object.values(CONFIG.SKSK.skills)) {
      for (const [key, def] of Object.entries(category)) {
        if (!def.attributeBonusThresholds?.length) continue;
        attributeBonusChoicesSchema[key] = new fields.ArrayField(
          new fields.StringField({ required: true, blank: true, initial: "" }),
          { initial: def.attributeBonusThresholds.map(() => "") }
        );
      }
    }
    schema.skillAttributeBonusChoices = new fields.SchemaField(attributeBonusChoicesSchema);

    // One entry per skill, flattened across every category in
    // CONFIG.SKSK.skills (skill keys are unique across categories).
    // Characters enter points/toggle directly; NPCs instead get a formula
    // (points-per-level for multi-level skills, or a 1-means-unlocked
    // formula for binary/1-level skills) so a template scales with level.
    const skillsSchema = {};
    for (const category of Object.values(CONFIG.SKSK.skills)) {
      for (const key of Object.keys(category)) {
        skillsSchema[key] = new fields.SchemaField({
          points: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
          toggle: new fields.BooleanField({ initial: false }),
          formula: new fields.StringField({ required: true, blank: true }),
          // Favorited skills show just their level on the General tab.
          favorite: new fields.BooleanField({ initial: false }),
          // Not-yet-integrated skill points, entered here as they're earned
          // - only added into "points" (and reset to 0) once an Anpassungs-
          // or Genesungspause is taken. See helpers/rest.mjs#applyRest.
          gain: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
          // Levels invested in this skill's own Lehren (Lore) - see
          // helpers/lehren.mjs - { [lehreId]: investedLevel(1-5) }, summing
          // to at most 5 across every Lehre under this one skill (the
          // shared per-skill pool). Free-form (GM-defined ids), so a fixed
          // SchemaField can't model it.
          lehren: new fields.ObjectField({ initial: {} }),
        });
      }
    }
    schema.skills = new fields.SchemaField(skillsSchema);

    return schema;
  }

  prepareBaseData() {
    super.prepareBaseData();
    // Read from the items before the Active Effects apply: their "@bloodlineValues" already need the raised tier.
    this.bloodlineBoost = collectBloodlineBoost(this.parent);
  }

  prepareDerivedData() {
    super.prepareDerivedData();
    if (!this.attributes) return;

    // Temporary Resistance bonuses of one skill do not stack (helpers/resistanceStacking.mjs).
    applyResistanceStacking(this);

    // An NPC's skill-threshold attribute bonuses stay fully dynamic
    // (never written to rawValue) so they track its formula-derived skill
    // levels live - see helpers/attributeBonuses.mjs. A Character's own
    // bonuses are instead permanent additions already folded into
    // rawValue (via chooseAttributeBonus/applyPendingAutoGrants), so there
    // is nothing further to add here for them.
    const npcAttributeBonuses = (this.parent?.type === 'npc')
      ? computeNpcAttributeThresholdBonuses(this.parent)
      : null;
    // An NPC's planned attribute points (derived like its threshold bonuses, never stored in levelPoints).
    const npcPlan = (this.parent?.type === 'npc') ? computeNpcAttributePlan(this.parent) : null;
    // A Character's pool of attribute points and the bonuses its abilities give (helpers/attributePoints.mjs).
    const pool = (this.parent?.type === 'character') ? computeAttributePool(this.parent) : null;
    const ruleState = pool?.state ?? npcPlan?.state ?? null;
    this.attributeRuleState = ruleState;

    // Aurastabilität (helpers/attributes.mjs#computeAuraStability): the blocked part raises the Aura.
    if (this.parent) {
      const stability = computeAuraStability(this.parent);
      this.auraStability.max = stability.max;
      this.auraStability.blocked = stability.blocked;
      this.auraStability.available = stability.available;
    }

    const shape = getShape(this.parent);
    for (const key in this.attributes) {
      if (!this.attributes[key]) continue;
      const attribute = this.attributes[key];
      // Derived every preparation - see helpers/attributes.mjs#computeAttributeMax.
      attribute.max = this.parent ? computeAttributeMax(this.parent, key) : 20;
      // rawValue never itself gets clamped, so a since-lowered max's
      // excess isn't lost - baseValue/value (and everything derived from
      // them, like baseMod/mod below) are simply re-capped fresh every
      // preparation.
      const dynamicBonus = npcAttributeBonuses ? (npcAttributeBonuses[key] ?? 0) : 0;
      // Base-tier bonus (Species/Talent's own attributeBonuses array +
      // custom Status Effects' baseAttributeBonuses rows) - see
      // helpers/attributes.mjs#computeBaseAttributeBonus - is a genuine,
      // permanent stat increase, so it folds into baseValue alongside the
      // NPC's own dynamic threshold bonus, same as rawValue itself would.
      const baseBonus = (this.parent ? computeBaseAttributeBonus(this.parent, key) : 0) + (key === 'aur' ? (this.auraStability?.blocked ?? 0) : 0);
      // Spezial-tier (Item/Armor/Weapon/Technique/Spell's own "Effects" tab
      // + custom Status Effects' specialAttributeBonuses rows) folds into
      // value on top of baseValue, but never into baseValue itself - see
      // helpers/attributes.mjs#computeSpecialAttributeBonus.
      const specialBonus = this.parent ? computeSpecialAttributeBonus(this.parent, key) : 0;
      // Modifikator-tier (same sources as Spezial) never touches
      // baseValue/value at all, only the two mod fields below - see
      // helpers/attributes.mjs#computeModifierAttributeBonus.
      const modifierBonus = this.parent ? computeModifierAttributeBonus(this.parent, key) : 0;

      if (npcPlan) attribute.levelPoints = npcPlan.points[key] ?? 0;
      attribute.bonusPoints = ruleState?.bonus?.[key] ?? 0;
      attribute.totalUnclamped = attribute.rawValue + (attribute.levelPoints ?? 0) + (attribute.bonusPoints ?? 0) + dynamicBonus + baseBonus;
      attribute.distributionCap = this.parent ? computeAttributeDistributionCap(this.parent, key) : 25;
      attribute.baseValue = Math.min(attribute.totalUnclamped, attribute.max);
      // system.attributeMinimum: raised to the floor, above the maximum too.
      const minimum = this.attributeMinimum?.[key] ?? 0;
      if (minimum > attribute.baseValue) {
        attribute.baseValue = minimum;
        attribute.max = Math.max(attribute.max, minimum);
      }
      attribute.value = Math.min(attribute.baseValue + specialBonus, attribute.max);
      attribute.baseMod = Math.floor((attribute.baseValue - 10) / 2);
      attribute.mod = Math.floor((attribute.value - 10) / 2) + modifierBonus;
      // Blutbestie: the natural modifier counts again (once per point of system.naturalModifierBonus).
      attribute.mod += Math.max(0, attribute.baseMod) * (this.naturalModifierBonus?.[key] ?? 0);
      attribute.modExcludingSpecial = attribute.baseMod + modifierBonus;
      attribute.label = game.i18n.localize(CONFIG.SKSK.attributes[key]) ?? key;
      // Gestaltwandel (helpers/shapeshift.mjs): the value of the form (or form plus own) instead of the own one. The own
      // values stay in "own" for Life and Mana; penalties of the actor and its roll modifiers still apply.
      if (shapesAttribute(shape, key)) {
        attribute.own = { value: attribute.value, baseValue: attribute.baseValue, baseMod: attribute.baseMod };
        const value = shapeAttributeValue({
          form: shape.values.attributes?.[key], own: attribute.value, mode: shape.options.attributeMode,
          bonus: shape.values.attributeBonus?.[key], penalty: specialBonus,
        });
        attribute.value = value;
        attribute.baseValue = value;
        attribute.max = Math.max(attribute.max, value);
        attribute.baseMod = Math.floor((value - 10) / 2);
        attribute.mod = attribute.baseMod + modifierBonus + Math.max(0, attribute.baseMod) * (this.naturalModifierBonus?.[key] ?? 0);
        attribute.modExcludingSpecial = attribute.baseMod + modifierBonus;
      } else {
        attribute.own = null;
      }
      // "Unbegrenzte X"/Corpus Immortalis/Umlimitiert - see
      // helpers/attributes.mjs#computeUnlimitedAttributeBonus. Only ever
      // added to this one attribute's own "reiner" roll (attributes.hbs),
      // not to skill checks that merely use it as one of their modifiers.
      attribute.unlimitedBonus = this.parent ? computeUnlimitedAttributeBonus(this.parent, key) : 0;
      // Linienfluch: the physical values count half.
      if ((this.physicalHalved ?? 0) > 0 && ['str', 'dex', 'con', 'per', 'app'].includes(key)) {
        attribute.value = Math.floor(attribute.value / 2);
        attribute.mod = Math.floor((attribute.value - 10) / 2) + modifierBonus;
        attribute.modExcludingSpecial = Math.floor(attribute.value / 2) - 5 + modifierBonus;
      }
    }

    // Magischer Körper: after the loop, Willenskraft has to be computed first. baseValue/baseMod stay (maximum Life).
    if ((this.magicBody ?? 0) > 0 && this.attributes.wil && (this.mana?.value ?? 0) >= this.attributes.wil.value) {
      const bonus = Math.max(0, this.attributes.wil.mod);
      for (const key of ['str', 'dex', 'con']) {
        const attribute = this.attributes[key];
        if (!attribute || !bonus) continue;
        const modifier = attribute.mod - Math.floor((attribute.value - 10) / 2);
        attribute.value += bonus;
        attribute.mod = Math.floor((attribute.value - 10) / 2) + modifier;
      }
    }

    // A Character's pool of attribute points to distribute (helpers/attributePoints.mjs).
    if (pool) {
      Object.assign(this.attributePoints, { earned: pool.earned, spent: pool.spent, talentCost: pool.talentCost, available: pool.available });
    } else if (npcPlan) {
      Object.assign(this.attributePoints, {
        earned: npcPlan.earned, spent: npcPlan.assigned, talentCost: npcPlan.talentCost, available: npcPlan.available - npcPlan.assigned,
      });
    }

    // Depends on the Constitution modifier just computed above, so must
    // run after the attributes loop. Requires this.parent (the owning
    // Actor, for its items and skill levels) - unavailable in a few edge
    // cases (e.g. schema validation off a bare data model).
    if (this.parent) {
      // A shape with its own Life pool: the maximum of the form.
      this.life.max = shape?.options.life === 'form' ? shape.values.life : computeMaxLife(this.parent);
      this.negativeLife.max = computeMaxNegativeLife(this.parent);
      this.mana.max = computeMaxMana(this.parent);
      // Linienfluch: half the maximum Life and Mana.
      if ((this.maxPoolsHalved ?? 0) > 0) {
        this.life.max = Math.floor(this.life.max / 2);
        this.mana.max = Math.floor(this.mana.max / 2);
      }
      this.actionPoints.max = computeMaxActionPoints(this.parent);
      this.reactionPoints.max = computeMaxReactionPoints(this.parent);
      // naturalMaterialBonus.value must be computed before armorClass,
      // which uses it as a floor under worn armor's own bonus.
      this.naturalMaterialBonus.value = computeNaturalMaterialBonus(this.parent);
      // Flexibilität des Wassers (an effect of that name is running): the Dexterity roll bonus of the talent counts.
      if (this.waterFlexibilityBonus && this.parent.effects?.some(effect => !effect.disabled && effect.name === 'Flexibilität des Wassers')) {
        this.attributeRollBonus.dex = (this.attributeRollBonus.dex ?? 0) + this.waterFlexibilityBonus;
      }
      // Sprache der Natur: the modifier a second time on the attribute's own roll (skill rolls: helpers/skillRolls.mjs).
      for (const [key, doubled] of Object.entries(this.attributeModDoubled ?? {})) {
        if (doubled > 0) this.attributeRollBonus[key] = (this.attributeRollBonus[key] ?? 0) + (this.attributes[key]?.mod ?? 0);
      }
      this.armorClass = computeArmorClass(this.parent);
      this.magicResistance = computeMagicResistance(this.parent);
      this.meditationCharges.max = computeMaxMeditationCharges(this.parent);
      this.regenerationCharges.max = computeMaxRegenerationCharges(this.parent);
      this.inspirationCharges.max = computeMaxInspirationCharges(this.parent);
      this.adrenalinCharges.max = computeMaxAdrenalinCharges(this.parent);
      this.luckCharges.max = computeMaxLuckCharges(this.parent);
      // Depends on Willenskraft's own mod, just computed in the attributes
      // loop above - see helpers/elementalCharges.mjs.
      this.elementalCharges.maxSlots = Math.max(0, this.attributes.wil?.mod ?? 0);
      // Runen (helpers/runes.mjs): Willenskraft's modifier slots, Constitution's modifier rounds each.
      this.runes.maxSlots = Math.max(0, this.attributes.wil?.mod ?? 0);
      this.runes.lifetimeRounds = Math.max(0, this.attributes.con?.mod ?? 0);
      // Zauberbuch (helpers/spellbook.mjs): 2 spells per Charakterlevel.
      this.spellbook.maxSlots = Math.max(0, 2 * (this.resources?.level?.value ?? 0));
      // Name/abbreviation/maximum of the resources granted by Resource definitions.
      applyResourceDefinitions(this);
    }
  }

  getRollData() {
    const data = {};

    if (this.attributes) {
      data.attributes = {};
      for (let [k, v] of Object.entries(this.attributes)) {
        data.attributes[k] = foundry.utils.deepClone(v);
      }
    }

    data.lvl = this.resources.level.value;
    data.faithPerLevel = this.faithPerLevel ?? 0;
    // Mehr Leihmacht: see the maximum formula of the Leihmacht resource.
    data.leihmachtByLevel = this.leihmachtByLevel ?? 0;

    // For CONFIG.Combat.initiative's formula (see sksk.mjs) - the flat
    // Active-Effect-only bonus defined above.
    data.initiativeBonus = this.initiativeBonus ?? 0;
    // Schnelle Bewegung: the initiative is rolled with Vorteil (the dice term of CONFIG.Combat.initiative).
    data.initiativeD20 = (this.initiativeAdvantage ?? 0) > 0 ? '2d20kh1' : '1d20';
    // Unfaire Mittel: far above every other initiative.
    data.initiativeFirst = (this.initiativeFirst ?? 0) > 0 ? 1000 : 0;

    // Every skill's current level, so world-configurable formulas (e.g.
    // the carry-weight setting) can reference "@skills.<key>" - 0 for
    // binary/stackable skills, which have no real "level" to begin with.
    // Deliberately NOT calling the shared getActorSkillLevel helper here:
    // for NPCs it evaluates the skill's formula via actor.getRollData(),
    // which would call straight back into this method - infinite
    // recursion. Uses the "lvl" already computed above instead.
    if (this.parent) {
      data.skills = {};
      const isNpc = this.parent.type === 'npc';
      const skillBonusTotals = computeSkillBonusTotals(this.parent);
      for (const category of Object.values(CONFIG.SKSK.skills)) {
        for (const [key, def] of Object.entries(category)) {
          if (def.maxLevel !== 5 && def.maxLevel !== 10) {
            data.skills[key] = 0;
            continue;
          }
          const shape = getShape(this.parent);
          if (shape?.options.skills === 'form') {
            data.skills[key] = Math.max(0, Math.min(def.maxLevel, (shape.values.skills?.[key] ?? 0) + (this.skillLevelBonus?.[key] ?? 0)));
            continue;
          }
          const skillData = this.skills?.[key] ?? {};
          const bonus = skillBonusTotals[key] ?? 0;
          const points = isNpc
            ? evaluateSkillFormula(skillData.formula ?? '', { lvl: data.lvl })
            : (skillData.points ?? 0);
          const effectBonus = this.skillLevelBonus?.[key] ?? 0;
          const clamped = Math.max(0, Math.min(def.maxLevel, getTrainedSkillLevel(this.parent, key, points, bonus) + effectBonus));
          data.skills[key] = Math.max(clamped, Math.min(def.maxLevel, Math.max(this.skillLevelMin?.[key] ?? 0, key in (CONFIG.SKSK.skills.weapons ?? {}) ? (this.weaponSkillLevelMin ?? 0) : 0)));
        }
      }
    }

    // "@mainWeaponSkill": the level of the skill of the main weapon (the first equipped weapon), 0 without one (Duellant).
    if (this.parent) {
      const main = this.parent.items?.filter(item => item.type === 'weapon' && item.system.equipped).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))[0];
      data.mainWeaponSkill = main ? (data.skills?.[main.system.weaponType] ?? 0) : 0;
    }

    // Each custom resource with an abbreviation set exposes its current
    // value as "@<abbreviation, lowercased>" in any roll formula (damage,
    // the generic Item roll formula, attribute rolls, etc).
    // Every defined resource is always available (0 for an actor without it).
    for (const def of getResourceDefinitions()) {
      const key = resourceRollKey(def.abbreviation);
      if (key) data[key] = 0;
    }
    for (const resource of this.customResources ?? []) {
      if (!resource.abbreviation) continue;
      data[resource.abbreviation.toLowerCase()] = resource.value;
    }

    // The number of the actor's Blutlinien with at least 20% share ("@bloodlines" in formulas); the old Blutlinien-Talente
    // (talentType "bloodline") count as one each until they are migrated.
    const ownedItems = this.parent?.items ?? [];
    // "@bloodlineValues.<key>" = the value of a Blutlinie ability for its current tier (helpers/bloodlines.mjs).
    data.bloodlineValues = bloodlineAbilityValues(ownedItems, this.bloodlineBoost?.tier ?? 0);
    // Starkes Blut and Geerbte Macht / Meister der Blutlinien, for formulas of Blutlinie abilities.
    data.bloodlineExtraCharges = this.bloodlineExtraCharges ?? 0;
    data.bloodlineResourceFactor = this.bloodlineBoost?.resourceFactor ?? 1;
    data.bloodlineChargeFactor = this.bloodlineBoost?.chargeFactor ?? 1;
    // 0 none, 1 Starkes Blut, 2 Geerbte Macht, 3 Meister der Blutlinien.
    data.bloodGrade = bloodGrade(this.bloodlineExtraCharges, this.bloodlineBoost);
    data.bloodlines = countActiveBloodlines(ownedItems)
      + [...ownedItems].filter(item => item.type === 'talent' && item.system.talentType === 'bloodline').length;
    // "@soloProgenitor" = 1 for the Ursprung of the only Blutlinie (Blutdorn, Blutklauen, Blutklinge).
    data.soloProgenitor = soloProgenitor([...ownedItems]
      .filter(item => item.type === 'bloodline' && hasBloodlineShare(item.system.share)).map(item => item.system));

    // "@channelUses" = the uses per day of the Kanalisiere Göttlichkeit of the actor's Patron ("(2x am Tag)" in its text; 0 if none).
    data.channelUses = getPatronChannelUses(this.parent);

    // "@momentum" = the metres the actor moved this turn (entered by hand).
    data.momentum = this.momentum ?? 0;

    // "@auraStability.available" / ".max" / ".blocked" (Runenaura: Mana per turn = the available Aurastabilität).
    data.auraStability = { max: this.auraStability?.max ?? 0, available: this.auraStability?.available ?? 0, blocked: this.auraStability?.blocked ?? 0 };

    // "@fx.<name>" = 1 while the self effect of the actor's ability of that name runs (0 otherwise); the name
    // is written in lower case without special characters ("@fx.blutrage").
    data.fx = {};
    for (const item of this.parent?.items ?? []) {
      const names = item.type === 'talent'
        ? (item.system.abilitySelfEffect?.enabled ? [item.name] : [])
        : ((item.type === 'class' || item.type === 'species') ? (item.system.abilities ?? []).filter(entry => entry.selfEffect?.enabled).map(entry => entry.name || item.name) : []);
      for (const name of names) data.fx[selfEffectSlug(name)] = isSelfEffectRunning(this.parent, name) ? 1 : 0;
    }

    // "@choice.<name of a choice ability>" = the 1-based number of the chosen option (0 = none), e.g.
    // "@choice.damonischerrang" for the Dämon's Rang (accents dropped, lower case, letters and digits only).
    data.choice = this.parent ? getChoiceRollData(this.parent) : {};

    return data;
  }
}
