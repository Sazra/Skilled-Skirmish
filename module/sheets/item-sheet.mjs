const { HandlebarsApplicationMixin } = foundry.applications.api;
const { DocumentSheetV2 } = foundry.applications.api;
import { TRIGGER_EVENTS, TRIGGER_ACTIONS } from "../data/triggerActions.mjs";
import {
  onManageActiveEffect,
  prepareActiveEffectCategories,
} from '../helpers/effects.mjs';
import { getSkillBonusChoices } from '../helpers/skills.mjs';
import { getCombatRatingTargetChoices, getCombatRatingTierChoices } from '../helpers/combatStrength.mjs';
import { setSpellSustaining } from '../helpers/spell-rolls.mjs';
import { getResourceDefinitions } from '../helpers/resourceDefinitions.mjs';
import { RESOURCE_TRIGGER_EVENTS, RESOURCE_TRIGGER_EFFECTS, NEW_RESOURCE_TRIGGER } from '../data/abilityResources.mjs';
import {
  computeSavingThrowValue, computeSavingThrowBonusSum, computeDamageBonus, computeCombinedSchoolOverrideLevel,
  computeExtraManaCostSum, formatRangeLabel, SPELL_ELEMENT, SPELL_BARRIER, SPELL_MANA_RESTORE, SPELL_MANA_LOSS,
} from '../helpers/spells.mjs';
import { getMaterials, getMaterial, isDurabilityEnabled } from '../helpers/materials.mjs';
import { isSurvivalEnabled } from '../helpers/survival.mjs';
import { getWeaponModels, getArmorModels, getWeaponModel, getArmorModel, getOverridablePropertiesFor } from '../helpers/models.mjs';
import { computeEffectiveProperties } from '../helpers/properties.mjs';
import { getCombatStyles } from '../helpers/combatStyles.mjs';
import {
  techniqueHasDuration, techniqueShowsEffectButton, getTechniqueStatusLabel, getTechniqueActionLabel, activateTechnique,
  openableTechniqueEffect, ensureTechniqueTemplate,
} from '../helpers/technique-rolls.mjs';
import { parseAutomation } from '../helpers/techniqueRules.mjs';
import { getStatusEffectDefinitions } from '../helpers/statusEffects.mjs';
import { SUMMON_KIND_LABELS } from '../data/summonKinds.mjs';
import {
  togglePathAbility, getPathAbilityStatusLabel, getPathAbilityActionLabel,
} from '../helpers/soulPathRolls.mjs';
import {
  toggleClassSpeciesAbility, toggleTalentAbility, getAbilityStatusLabel, getAbilityActionLabel,
} from '../helpers/abilityRolls.mjs';
import { ensureLinkedSpellEffect, getSpellEffectTemplate } from '../helpers/spell-rolls.mjs';
import { SKSKSoulPathElementsDialog } from '../apps/soul-path-elements-dialog.mjs';
import { getWorldDeities, PACT_ABILITY_COUNT } from '../helpers/religion.mjs';
import { checkOneHandedAllowed } from '../helpers/weaponProperties.mjs';
import { multiAttackSheetData } from '../helpers/weaponSeries.mjs';
import { getConditionChoices } from '../helpers/conditions.mjs';
import { captureScrollPositions, restoreScrollPositions } from '../helpers/scrollPreservation.mjs';
import { lineTier, maxShareFor, BLOODLINE_TIERS } from '../helpers/bloodlines.mjs';
import { completeFormData } from '../helpers/formArrays.mjs';
import { addFormEntry } from '../helpers/shapeRules.mjs';
import { vampireRankChoices, bloodlinePicks } from '../helpers/bloodlineChoices.mjs';

/**
 * Extend the basic ItemSheet with some very simple modifications
 * @extends {DocumentSheetV2}
 * @mixes {HandlebarsApplication}
 */
export class SKSKItemSheet extends HandlebarsApplicationMixin(DocumentSheetV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ['sksk', 'sheet', 'item'],
    position: { width: 520, height: 480 },
    form: {
      submitOnChange: true
    },
    actions: {
      create: SKSKItemSheet.#onEffectAction,
      edit: SKSKItemSheet.#onEffectAction,
      delete: SKSKItemSheet.#onEffectAction,
      toggle: SKSKItemSheet.#onEffectAction,
      addAttributeBonus: SKSKItemSheet.#addAttributeBonus,
      addSkillBonus: SKSKItemSheet.#addSkillBonus,
      addCombatRating: SKSKItemSheet.#addCombatRating,
      addCreatureCategory: SKSKItemSheet.#addCreatureCategory,
      addAbility: SKSKItemSheet.#addAbility,
      addAbilityOption: SKSKItemSheet.#addAbilityOption,
      removeAbilityOption: SKSKItemSheet.#removeAbilityOption,
      removeArrayEntry: SKSKItemSheet.#removeArrayEntry,
      addAbilityEffect: SKSKItemSheet.#addAbilityEffect,
      addRange: SKSKItemSheet.#addRange,
      toggleSustaining: SKSKItemSheet.#toggleSustaining,
      addExtraManaCost: SKSKItemSheet.#addExtraManaCost,
      addResourceAction: SKSKItemSheet.#addResourceAction,
      addExtraCostRangeChange: SKSKItemSheet.#addExtraCostRangeChange,
      addExtraCostSaveDcChange: SKSKItemSheet.#addExtraCostSaveDcChange,
      addExtraCostStatusStack: SKSKItemSheet.#addExtraCostStatusStack,
      addCombinedSkill: SKSKItemSheet.#addCombinedSkill,
      addSavingThrow: SKSKItemSheet.#addSavingThrow,
      addSavingThrowAttributeBonus: SKSKItemSheet.#addSavingThrowAttributeBonus,
      addSavingThrowSkillBonus: SKSKItemSheet.#addSavingThrowSkillBonus,
      addSavingThrowTestSkill: SKSKItemSheet.#addSavingThrowTestSkill,
      removeNestedArrayEntry: SKSKItemSheet.#removeNestedArrayEntry,
      addDamage: SKSKItemSheet.#addDamage,
      addDamageAttributeBonus: SKSKItemSheet.#addDamageAttributeBonus,
      addDamageSkillBonus: SKSKItemSheet.#addDamageSkillBonus,
      addStatusEffect: SKSKItemSheet.#addStatusEffect,
      addOngoing: SKSKItemSheet.#addOngoing,
      addFoundryEffect: SKSKItemSheet.#addFoundryEffect,
      addAbilityChargeRecovery: SKSKItemSheet.#addAbilityChargeRecovery,
      addAbilityCondition: SKSKItemSheet.#addAbilityCondition,
      addTalentCondition: SKSKItemSheet.#addTalentCondition,
      addAbilityAttributePoint: SKSKItemSheet.#addAbilityAttributePoint,
      addAbilityResourceTrigger: SKSKItemSheet.#addAbilityResourceTrigger,
      addTalentAttributePoint: SKSKItemSheet.#addTalentAttributePoint,
      addTalentChargeRecovery: SKSKItemSheet.#addTalentChargeRecovery,
      addTriggerAction: SKSKItemSheet.#addTriggerAction,
      addSelfEffectVariant: SKSKItemSheet.#addSelfEffectVariant,
      removeSelfEffectVariant: SKSKItemSheet.#removeSelfEffectVariant,
      addVariant: SKSKItemSheet.#addVariant,
      addVariantCondition: SKSKItemSheet.#addVariantCondition,
      addVariantChange: SKSKItemSheet.#addVariantChange,
      addVariantDamage: SKSKItemSheet.#addVariantDamage,
      addVariantStatus: SKSKItemSheet.#addVariantStatus,
      removeFoundryEffect: SKSKItemSheet.#removeFoundryEffect,
      openSpellFoundryEffect: SKSKItemSheet.#openSpellFoundryEffect,
      addCombinedSchoolOverride: SKSKItemSheet.#addCombinedSchoolOverride,
      addCombinedSchoolOverrideAttributeBonus: SKSKItemSheet.#addCombinedSchoolOverrideAttributeBonus,
      addCombinedSchoolOverrideSkillBonus: SKSKItemSheet.#addCombinedSchoolOverrideSkillBonus,
      addManaCostReduction: SKSKItemSheet.#addManaCostReduction,
      addApCostReduction: SKSKItemSheet.#addApCostReduction,
      addMovementBonus: SKSKItemSheet.#addMovementBonus,
      addChargeBonus: SKSKItemSheet.#addChargeBonus,
      addAttributeMaxModifier: SKSKItemSheet.#addAttributeMaxModifier,
      addFpGainBonus: SKSKItemSheet.#addFpGainBonus,
      addSkillChoice: SKSKItemSheet.#addSkillChoice,
      addElementalSpecialization: SKSKItemSheet.#addElementalSpecialization,
      addClassElementalSpecialization: SKSKItemSheet.#addClassElementalSpecialization,
      activateTechnique: SKSKItemSheet.#activateTechnique,
      openTechniqueEffect: SKSKItemSheet.#openTechniqueEffect,
      addTechniqueStatusEffect: SKSKItemSheet.#addTechniqueStatusEffect,
      addTechniqueTestSkill: SKSKItemSheet.#addTechniqueTestSkill,
      addPathAbility: SKSKItemSheet.#addPathAbility,
      addBreakthrough: SKSKItemSheet.#addBreakthrough,
      togglePathAbility: SKSKItemSheet.#togglePathAbility,
      openPathAbilityEffect: SKSKItemSheet.#openPathAbilityEffect,
      openBreakthroughEffect: SKSKItemSheet.#openBreakthroughEffect,
      openSoulPathElementsDialog: SKSKItemSheet.#openSoulPathElementsDialog,
      toggleClassSpeciesAbility: SKSKItemSheet.#toggleClassSpeciesAbility,
      toggleTalentAbility: SKSKItemSheet.#toggleTalentAbility,
      addBloodlineAbility: SKSKItemSheet.#addBloodlineAbility,
      addRankBonus: SKSKItemSheet.#addRankBonus,
      addLineVariant: SKSKItemSheet.#addLineVariant,
      addLifeFactor: SKSKItemSheet.#addLifeFactor,
      addExtraValues: SKSKItemSheet.#addExtraValues,
    }
  };

  /** @override */
  static TABS = {
    primary: {
      tabs: [
        { id: "description", label: "SKSK.SheetLabels.Description" },
        { id: "attributes", label: "SKSK.SheetLabels.Attributes" },
        // Item only - a freeform enchantment description, shown only once
        // system.enchanted is checked (see _configureRenderParts/
        // _prepareTabs, which delete it both for every other item type AND
        // dynamically whenever the current item isn't enchanted). Sits
        // between Info and Effects.
        { id: "enchantment", label: "SKSK.ItemSheet.EnchantmentTab" },
        { id: "effects", label: "SKSK.SheetLabels.Effects" },
        // GM-only tab (Item/Weapon/Armor/Species/Class/Talent) - Material/Model
        // override fields and the 4 expandable bonus-list tables. Stripped
        // entirely for non-GMs and for types with no GM-only fields - see
        // _configureRenderParts/_prepareTabs.
        { id: "gm", label: "SKSK.SheetLabels.GM" },
        // Soul Path only - replaces the 3 tabs above entirely (see
        // _prepareTabs/_configureRenderParts) with its own 6: Properties,
        // then the 5 progression stages in order (see helpers/config.mjs#
        // soulPathStages).
        { id: "soulPathProperties", label: "SKSK.SoulPath.Tab.Properties" },
        { id: "sammlung", label: "SKSK.SoulPath.Stage.Sammlung" },
        { id: "staerkung", label: "SKSK.SoulPath.Stage.Staerkung" },
        { id: "kristallisierung", label: "SKSK.SoulPath.Stage.Kristallisierung" },
        { id: "erwachen", label: "SKSK.SoulPath.Stage.Erwachen" },
        { id: "aufstieg", label: "SKSK.SoulPath.Stage.Aufstieg" },
        // Soul Path's own GM tab - a distinct id from the shared "gm" above
        // (which stays deleted for soulPath) since it only ever holds the
        // FP Gain Bonuses list, not the Material/Model/Reduction/Movement/
        // Charge/MaxAttribute fields the other 6 GM tabs have.
        { id: "gmSoulPath", label: "SKSK.SheetLabels.GM" },
      ],
      initial: "description",
    },
    // Sub-tabs shown inside the Spell tab, keeping the (fairly long) set of
    // spell fields from turning into one giant scroll.
    spellSections: {
      tabs: [
        { id: "general", label: "SKSK.Spell.Section.General" },
        { id: "savingThrows", label: "SKSK.Spell.Section.SavingThrows" },
        { id: "damage", label: "SKSK.Spell.Section.Damage" },
        { id: "statusEffects", label: "SKSK.Spell.Section.StatusEffects" },
        { id: "ongoing", label: "SKSK.Ongoing.Section" },
        { id: "variants", label: "SKSK.Spell.Section.Variants" },
      ],
      initial: "general",
    },
  };

  /** @override */
  static PARTS = {
    header: {
      template: "systems/sksk/templates/item/parts/header.hbs",
    },
    tabs: {
      template: "templates/generic/tab-navigation.hbs",
    },
    description: {
      template: "systems/sksk/templates/item/parts/description.hbs",
      scrollable: [""],
    },
    attributes: {
      template: "systems/sksk/templates/item/parts/attributes.hbs",
      scrollable: [""],
    },
    effects: {
      template: "systems/sksk/templates/item/parts/effects.hbs",
      scrollable: [""],
    },
    // Template overridden per-type in _configureRenderParts, same as attributes.
    gm: {
      template: "systems/sksk/templates/item/parts/gm-item.hbs",
      scrollable: [""],
    },
    enchantment: {
      template: "systems/sksk/templates/item/parts/enchantment.hbs",
      scrollable: [""],
    },
    soulPathProperties: {
      template: "systems/sksk/templates/item/parts/soul-path-properties.hbs",
      scrollable: [""],
    },
    // Each stage has its own template (not shared - sharing one template
    // path across multiple PARTS entries broke tab-context resolution for
    // every part past the first using that path) with the stage key baked
    // in directly, rather than driven by {{tab.id}}.
    sammlung: {
      template: "systems/sksk/templates/item/parts/soul-path-sammlung.hbs",
      scrollable: [""],
    },
    staerkung: {
      template: "systems/sksk/templates/item/parts/soul-path-staerkung.hbs",
      scrollable: [""],
    },
    kristallisierung: {
      template: "systems/sksk/templates/item/parts/soul-path-kristallisierung.hbs",
      scrollable: [""],
    },
    erwachen: {
      template: "systems/sksk/templates/item/parts/soul-path-erwachen.hbs",
      scrollable: [""],
    },
    aufstieg: {
      template: "systems/sksk/templates/item/parts/soul-path-aufstieg.hbs",
      scrollable: [""],
    },
    gmSoulPath: {
      template: "systems/sksk/templates/item/parts/soul-path-gm.hbs",
      scrollable: [""],
    },
  };

  /**
   * The Item document managed by this sheet.
   * @type {Item}
   */
  get item() {
    return this.document;
  }

  /** @override */
  _configureRenderParts(options) {
    const parts = super._configureRenderParts(options);
    // Dynamically set header template based on item type
    const itemType = this.item.type;
    // For now, all item types use the same header, but we could customize per type
    parts.header.template = `systems/sksk/templates/item/parts/header.hbs`;

    if (itemType === 'species') {
      parts.header.template = `systems/sksk/templates/item/parts/header-species.hbs`;
      parts.attributes.template = `systems/sksk/templates/item/parts/species.hbs`;
      parts.gm.template = `systems/sksk/templates/item/parts/gm-species.hbs`;
      // Species have no item-level effects tab; effects live on abilities instead.
      delete parts.effects;
    } else if (itemType === 'class') {
      parts.header.template = `systems/sksk/templates/item/parts/header-class.hbs`;
      parts.attributes.template = `systems/sksk/templates/item/parts/class.hbs`;
      parts.gm.template = `systems/sksk/templates/item/parts/gm-class.hbs`;
      // Classes have no item-level effects tab; effects live on abilities instead.
      delete parts.effects;
    } else if (itemType === 'talent') {
      parts.header.template = `systems/sksk/templates/item/parts/header-talent.hbs`;
      parts.attributes.template = `systems/sksk/templates/item/parts/talent.hbs`;
      parts.gm.template = `systems/sksk/templates/item/parts/gm-talent.hbs`;
      // Talents have a single ability; its Active Effects are shown inline
      // rather than in a separate item-level effects tab.
      delete parts.effects;
    } else if (itemType === 'spell') {
      parts.header.template = `systems/sksk/templates/item/parts/header-spell.hbs`;
      parts.attributes.template = `systems/sksk/templates/item/parts/spell.hbs`;
      parts.gm.template = `systems/sksk/templates/item/parts/gm-spell.hbs`;
      // Spells make no passive changes to their owner - every Active
      // Effect they carry is one of their own statusEffects/foundryEffects
      // entries' own linked template (see helpers/spell-rolls.mjs#
      // ensureLinkedSpellEffect), edited via that entry's own "Edit
      // Effect" button on the statusEffects sub-tab, never the generic
      // item-level Effects tab.
      delete parts.effects;
    } else if (itemType === 'item') {
      parts.attributes.template = `systems/sksk/templates/item/parts/item-gear.hbs`;
      parts.gm.template = `systems/sksk/templates/item/parts/gm-item.hbs`;
    } else if (itemType === 'armor') {
      // Unlike the generic Item type, Armor has no Quantity field.
      parts.header.template = `systems/sksk/templates/item/parts/header-armor.hbs`;
      parts.attributes.template = `systems/sksk/templates/item/parts/armor.hbs`;
      parts.gm.template = `systems/sksk/templates/item/parts/gm-armor.hbs`;
    } else if (itemType === 'weapon') {
      // Unlike the generic Item type, Weapon has no Quantity field.
      parts.header.template = `systems/sksk/templates/item/parts/header-weapon.hbs`;
      parts.attributes.template = `systems/sksk/templates/item/parts/weapon.hbs`;
      parts.gm.template = `systems/sksk/templates/item/parts/gm-weapon.hbs`;
    } else if (itemType === 'technique') {
      parts.header.template = `systems/sksk/templates/item/parts/header-technique.hbs`;
      parts.attributes.template = `systems/sksk/templates/item/parts/technique.hbs`;
      // No GM-only fields exist on Technique.
      delete parts.gm;
    } else if (itemType === 'bloodline') {
      // A Blutlinie: header with the share (owned copies), one main tab with bonuses/abilities/ratings; no item-level
      // effects and no separate GM tab (the GM-only fields sit at the end of the main tab).
      parts.header.template = `systems/sksk/templates/item/parts/header-bloodline.hbs`;
      parts.attributes.template = `systems/sksk/templates/item/parts/bloodline.hbs`;
      delete parts.effects;
      delete parts.gm;
    } else if (itemType === 'soulPath') {
      // Soul Path replaces the shared description/attributes/effects triple
      // entirely with its own 6 tabs (see static TABS/PARTS above), nor
      // does it use the shared GM tab - but it does get its own dedicated
      // gmSoulPath tab (FP Gain Bonuses only, see PARTS.gmSoulPath above).
      parts.header.template = `systems/sksk/templates/item/parts/header-soul-path.hbs`;
      delete parts.description;
      delete parts.attributes;
      delete parts.effects;
      delete parts.gm;
    }

    // The GM tab (whichever per-type template it ended up with above) is
    // entirely hidden from players - it only ever holds GM-authoring fields
    // (Material/Model overrides, bonus-list tables), mirroring the Actor
    // sheet's own GM tab (see actor-sheet.mjs's _configureRenderParts).
    // Soul Path's own gmSoulPath tab gets the same treatment.
    if (!game.user.isGM) {
      delete parts.gm;
      delete parts.gmSoulPath;
    }

    // The Verzauberung (enchantment) tab only exists on Item, and only once
    // that particular item is actually marked Enchanted - a Consumable-only
    // Usable item, or a not-yet-enchanted one, has nothing to put there.
    if (itemType !== 'item' || !this.item.system.enchanted) {
      delete parts.enchantment;
    }

    // Every other item type has no use for Soul Path's own 6 tabs (or its
    // gmSoulPath tab) - a separate, unconditional check (matching
    // _prepareTabs' own shape below), since every existing type already
    // matches one of the branches above and would otherwise never reach a
    // trailing "else" here, leaving these parts undeleted and their
    // templates attempting to render with none of the soulPath-only
    // context _prepareContext only ever populates for actual Soul Path
    // items.
    if (itemType !== 'soulPath') {
      delete parts.soulPathProperties;
      delete parts.sammlung;
      delete parts.staerkung;
      delete parts.kristallisierung;
      delete parts.erwachen;
      delete parts.aufstieg;
      delete parts.gmSoulPath;
    }

    return parts;
  }

  /** @override */
  _prepareTabs(group) {
    const tabs = super._prepareTabs(group);
    if (group === 'primary' && this.item.type === 'species') {
      tabs.attributes.label = 'SKSK.SheetLabels.Species';
      delete tabs.effects;
    } else if (group === 'primary' && this.item.type === 'class') {
      tabs.attributes.label = 'SKSK.SheetLabels.Class';
      delete tabs.effects;
    } else if (group === 'primary' && this.item.type === 'talent') {
      tabs.attributes.label = 'TYPES.Item.talent';
      delete tabs.effects;
    } else if (group === 'primary' && this.item.type === 'bloodline') {
      tabs.attributes.label = 'TYPES.Item.bloodline';
      delete tabs.effects;
      delete tabs.gm;
    } else if (group === 'primary' && this.item.type === 'spell') {
      tabs.attributes.label = 'TYPES.Item.spell';
      delete tabs.effects;
    } else if (group === 'primary' && this.item.type === 'technique') {
      tabs.attributes.label = 'TYPES.Item.technique';
    } else if (group === 'primary' && ['item', 'weapon', 'armor'].includes(this.item.type)) {
      tabs.attributes.label = 'SKSK.ItemSheet.InfoTab';
    } else if (group === 'primary' && this.item.type === 'soulPath') {
      delete tabs.description;
      delete tabs.attributes;
      delete tabs.effects;
    }
    // Mirrors _configureRenderParts' own identical condition for the
    // enchantment PART above.
    if (group === 'primary' && (this.item.type !== 'item' || !this.item.system.enchanted)) {
      delete tabs.enchantment;
    }
    if (group === 'primary' && this.item.type !== 'soulPath') {
      delete tabs.soulPathProperties;
      delete tabs.sammlung;
      delete tabs.staerkung;
      delete tabs.kristallisierung;
      delete tabs.erwachen;
      delete tabs.aufstieg;
      delete tabs.gmSoulPath;
    }
    // No GM-only fields exist on Technique, and the shared "gm" tab is
    // hidden from players entirely - mirrors the parts-level gating in
    // _configureRenderParts above. Soul Path never uses the shared "gm" tab
    // either (it has its own gmSoulPath instead, gated separately below).
    if (group === 'primary' && ['technique', 'soulPath'].includes(this.item.type)) {
      delete tabs.gm;
    }
    if (group === 'primary' && !game.user.isGM) {
      delete tabs.gm;
      delete tabs.gmSoulPath;
    }
    return tabs;
  }

  /* -------------------------------------------- */

  /** @override */
  async _preparePartContext(partId, context, options) {
    context = await super._preparePartContext(partId, context, options);
    // For the tabs navigation part, convert tabs object to array
    if (partId === 'tabs' && context.tabs) {
      context.tabs = Object.values(context.tabs);
    }
    // For tab content parts, provide the tab context
    else {
      const tab = context.tabs?.[partId];
      if (tab) {
        context.tab = tab;
      }
    }
    return context;
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const item = context.document;

    // With more than one tab group declared (spellSections, for spells),
    // the base _prepareContext no longer auto-populates context.tabs for
    // "primary" - prepare it ourselves so every item type's tab nav still
    // renders.
    context.tabs = this._prepareTabs('primary');

    // Use a safe clone of the item data for further operations.
    const itemData = item.toObject();

    // Add the item's data to context for easier access, as well as flags.
    context.item = item;
    context.data = itemData; // Legacy compatibility
    context.system = itemData.system;
    context.flags = itemData.flags;

    // Template convenience variables
    context.cssClass = this.options.classes.join(' ');
    context.owner = item.isOwner;

    // Retrieve the roll data for TinyMCE editors.
    context.rollData = item.getRollData();

    context.descriptionHTML = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
      item.system.description ?? "",
      { relativeTo: item, secrets: item.isOwner, rollData: context.rollData }
    );

    // Prepare active effects for easier access
    context.effects = prepareActiveEffectCategories(item.effects);

    if (item.type === 'species' || item.type === 'bloodline') context.vampireRankChoices = vampireRankChoices();
    context.survivalEnabled = isSurvivalEnabled();
    if (item.type === 'species') {
      // What a species with an alternative food source can eat.
      context.altResourceChoices = {
        '': game.i18n.localize('SKSK.Survival.AltNone'),
        mana: game.i18n.localize('SKSK.Survival.ResourceMana'),
        life: game.i18n.localize('SKSK.Survival.ResourceLife'),
        ...Object.fromEntries(getResourceDefinitions().map(definition => [definition.id, definition.name])),
      };
      context.speciesTypeChoices = CONFIG.SKSK.speciesTypes;
      context.attributeChoicesNoAura = Object.fromEntries(
        Object.entries(CONFIG.SKSK.attributes).filter(([key]) => key !== 'aur')
      );
      context.canAddAbility = (item.system.abilities?.length ?? 0) < 3;
      context.sizeCategoryChoices = CONFIG.SKSK.sizeCategories;
      context.creatureCategoryChoices = CONFIG.SKSK.creatureCategories;
      // The materiell/immateriell choice only exists for undead (see data/species.mjs#undeadForm).
      context.hasUndeadCategory = (item.system.creatureCategories ?? []).includes('undead');
      context.undeadFormChoices = { material: 'SKSK.Species.UndeadFormMaterial', immaterial: 'SKSK.Species.UndeadFormImmaterial' };
    }

    if (item.type === 'class') {
      context.classTypeChoices = CONFIG.SKSK.classTypes;
      context.isFirstClass = item.system.classType === 'first';
      // Glaubensklasse (faith class) support - see data/class.mjs#
      // isFaithClass/faithPatronId/abilities.patronAbilityIndex and
      // helpers/religion.mjs.
      context.deityChoices = { '': game.i18n.localize('SKSK.Class.NoPatronOverride') };
      for (const deity of getWorldDeities()) context.deityChoices[deity.id] = deity.name;
      // A Paktgebundene Klasse points at the deity's pact abilities (always PACT_ABILITY_COUNT of them).
      const deityAbilityCount = item.system.pactPartnerClass
        ? PACT_ABILITY_COUNT : (game.settings.get('sksk', 'deityAbilityCount') ?? 3);
      context.deityAbilityChoices = { 0: game.i18n.localize('SKSK.Class.NoPatronAbility') };
      for (let i = 1; i <= deityAbilityCount; i++) {
        context.deityAbilityChoices[i] = game.i18n.format('SKSK.Class.PatronAbilityNumbered', { number: i });
      }
    }

    // Equipped/Enchanted only matter (and are only shown) once an Item is
    // marked equippable at all - unlike Armor/Weapon, which always are.
    // isUsable (see data/item.mjs#prepareDerivedData) gates AP cost/
    // Charges/the optional roll, both here on the sheet and on the
    // Roll-Card (see helpers/actions.mjs#rollItemUsage).
    if (item.type === 'item') {
      context.isEquippable = item.system.equippable;
      context.isUsable = item.system.isUsable;
      context.barrierUnitChoices = Object.fromEntries(
        ['rounds', 'minutes', 'hours', 'days'].map(unit => [unit, `SKSK.Barrier.Units.${unit}`]));
      if (item.system.enchanted) {
        context.enchantmentHTML = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
          item.system.enchantmentDescription ?? "",
          { relativeTo: item, secrets: item.isOwner, rollData: context.rollData }
        );
      }
    }

    if (item.type === 'bloodline') {
      context.isGM = game.user.isGM;
      context.attributeChoices = CONFIG.SKSK.attributes;
      context.skillBonusChoices = getSkillBonusChoices();
      context.combatRatingTargetChoices = getCombatRatingTargetChoices();
      context.combatRatingTierChoices = getCombatRatingTierChoices();
      context.abilityTypeChoices = CONFIG.SKSK.abilityTypes;
      context.abilityRecoveryModeChoices = {
        turnStart: 'SKSK.Ability.Charges.Mode.turnStart',
        segments: 'SKSK.Ability.Charges.Mode.segments',
        day: 'SKSK.Ability.Charges.Mode.day',
        rest: 'SKSK.Ability.Charges.Mode.rest',
        time: 'SKSK.Ability.Charges.Mode.time',
        genesung: 'SKSK.Ability.Charges.Mode.genesung',
      };
      context.abilityRecoveryUnitChoices = {
        minutes: 'SKSK.Ability.Charges.UnitChoice.minutes',
        hours: 'SKSK.Ability.Charges.UnitChoice.hours',
        days: 'SKSK.Ability.Charges.UnitChoice.days',
      };
      context.movementTypeChoices = { all: 'SKSK.Movement.All', ...CONFIG.SKSK.movementTypes };
      context.movementModeChoices = { add: 'SKSK.Bloodline.MovementMode.add', atLeast: 'SKSK.Bloodline.MovementMode.atLeast', set: 'SKSK.Bloodline.MovementMode.set', base: 'SKSK.Bloodline.MovementMode.base' };
      context.movementSourceChoices = { fixed: 'SKSK.Bloodline.MovementSource.fixed', walking: 'SKSK.Bloodline.MovementSource.walking', self: 'SKSK.Bloodline.MovementSource.self', other: 'SKSK.Bloodline.MovementSource.other' };
      context.movementSourceTypeChoices = { '': '—', ...CONFIG.SKSK.movementTypes };
      context.creatureCategoryChoices = { '': '—', ...CONFIG.SKSK.creatureCategories };
      context.combinedSchoolChoices = CONFIG.SKSK.combinedMagicSchools;
      context.skillGroupChoices = { '': 'SKSK.CombinedSchoolOverride.FixedSkill', ...CONFIG.SKSK.skillCategories };
      if (item.actor) {
        context.combinedSchoolOverrideValues = (item.system.combinedSchoolOverrides ?? []).map(entry => computeCombinedSchoolOverrideLevel(entry, item.actor));
      }
      // Active Effects scoped to an ability (flag sksk.abilityIndex) and the state of the active abilities.
      context.abilityEffects = (item.system.abilities ?? []).map((ability, index) =>
        item.effects.filter(effect => effect.getFlag('sksk', 'abilityIndex') === index)
      );
      context.abilityStatuses = (item.system.abilities ?? []).map(getAbilityStatusLabel);
      context.abilityActionLabels = (item.system.abilities ?? []).map(getAbilityActionLabel);
      // The five ability tiers (labels, numbers) and the tier of this copy's share; a world item (no actor) shows none.
      const tiers = Array.from({ length: BLOODLINE_TIERS }, (_, i) => i + 1);
      context.bloodlineTierNumbers = tiers;
      context.bloodlineTierLabels = tiers.map(tier => game.i18n.localize(`SKSK.Bloodline.Tier${tier}`));
      context.bloodlineTier = item.actor ? lineTier(item, item.actor.items, item.actor.system.bloodlineBoost?.tier) : 0;
      context.bloodlineTierLabel = context.bloodlineTier
        ? game.i18n.format('SKSK.Bloodline.TierCurrent', { tier: context.bloodlineTier })
        : game.i18n.localize('SKSK.Bloodline.NoEffect');
      context.bloodlineMaxShare = item.actor ? maxShareFor(item.actor.items, item.id) : 100;
      context.rankBonusTypeChoices = { attribute: 'SKSK.General.Attribute', skill: 'SKSK.General.Skill', fpExtra: 'SKSK.Bloodline.FpExtra', fpPercent: 'SKSK.Bloodline.FpPercent' };
      context.audienceChoices = { '': 'SKSK.Vampire.Everyone', vampire: 'SKSK.Vampire.OnlyVampires', nonVampire: 'SKSK.Vampire.OnlyOthers' };
      context.variantChoices = { '': '—', ...Object.fromEntries((item.system.variants ?? []).map(variant => [variant.key, variant.label || variant.key])) };
      context.lifeFactorSourceChoices = { health: 'SKSK.Skill.Fighter.Health', con: 'SKSK.Attribute.Con.long' };
      context.bloodlinePicks = item.actor ? bloodlinePicks(item, item.actor.items) : [];
    }

    if (item.type === 'species' || item.type === 'class' || item.type === 'talent' || item.type === 'bloodline') {
      context.skillBonusChoices = getSkillBonusChoices();
      // Languages the item grants (data/languages.mjs): the world list with the granted ones marked.
      context.worldLanguages = (game.settings.get('sksk', 'languages') ?? []).map(language => ({ ...language, selected: (item.system.languages ?? []).includes(language.id) }));
      // Kampfstärke ratings (see helpers/combatStrength.mjs): attributes and leveled skills.
      context.combatRatingTargetChoices = getCombatRatingTargetChoices();
      context.combatRatingTierChoices = getCombatRatingTierChoices();
      context.abilityTypeChoices = CONFIG.SKSK.abilityTypes;
      context.damageRerollModeChoices = CONFIG.SKSK.damageRerollModes;
      // "once" abilities (Aktiv, einmaliger Effekt): how spent charges come back.
      context.abilityRecoveryModeChoices = {
        turnStart: 'SKSK.Ability.Charges.Mode.turnStart',
        segments: 'SKSK.Ability.Charges.Mode.segments',
        day: 'SKSK.Ability.Charges.Mode.day',
        rest: 'SKSK.Ability.Charges.Mode.rest',
        time: 'SKSK.Ability.Charges.Mode.time',
        genesung: 'SKSK.Ability.Charges.Mode.genesung',
      };
      // The conditions of an ability (helpers/conditions.mjs).
      context.conditionChoices = getConditionChoices();
      // The attribute point rules of an ability (data/attributePointRules.mjs).
      context.attributeRuleKeys = Object.entries(CONFIG.SKSK.attributes).map(([key, label]) => ({
        key, label: game.i18n.localize(label), abbr: key.toUpperCase(),
      }));
      context.attributePointKindChoices = { earned: 'SKSK.AttributePointRule.Kind.earned', perPoint: 'SKSK.AttributePointRule.Kind.perPoint' };
      context.attributePointModeChoices = { add: 'SKSK.AttributePointRule.Mode.add', replace: 'SKSK.AttributePointRule.Mode.replace' };
      // The attacks a Mana-Verstärkung applies to (data/manaBoost.mjs).
      context.manaBoostTargetChoices = {
        unarmedOrInfusion: 'SKSK.ManaBoost.Target.unarmedOrInfusion',
        martialArts: 'SKSK.ManaBoost.Target.martialArts',
        weapons: 'SKSK.ManaBoost.Target.weapons',
        rangedWeapons: 'SKSK.ManaBoost.Target.rangedWeapons',
        weaponsAll: 'SKSK.ManaBoost.Target.weaponsAll',
        martialArtsAndWeapons: 'SKSK.ManaBoost.Target.martialArtsAndWeapons',
        allDamage: 'SKSK.ManaBoost.Target.allDamage',
        weaponAxe: 'SKSK.ManaBoost.Target.weaponAxe',
        weaponBluntWeapon: 'SKSK.ManaBoost.Target.weaponBluntWeapon',
        weaponPolearms: 'SKSK.ManaBoost.Target.weaponPolearms',
        weaponSword: 'SKSK.ManaBoost.Target.weaponSword',
        weaponReach: 'SKSK.ManaBoost.Target.weaponReach',
      };
      // The weapon attack rules (data/weaponAttack.mjs).
      context.weaponAttackKindChoices = { ranged: 'SKSK.WeaponAttack.Kind.ranged', melee: 'SKSK.WeaponAttack.Kind.melee', any: 'SKSK.WeaponAttack.Kind.any', martialArts: 'SKSK.WeaponAttack.Kind.martialArts' };
      context.weaponAttackAttributeChoices = { ...CONFIG.SKSK.attributes };
      context.resourceUseSaveAttributeChoices = { '': 'SKSK.ResourceUse.NoSave', ...CONFIG.SKSK.attributes };
      // Gestaltwandel (kind "shapeshift", helpers/shapeshift.mjs).
      context.shapeChoices = {
        attributes: { none: 'SKSK.Shape.AttributeGroup.none', physical: 'SKSK.Shape.AttributeGroup.physical', mental: 'SKSK.Shape.AttributeGroup.mental', all: 'SKSK.Shape.AttributeGroup.all' },
        attributeMode: { replace: 'SKSK.Shape.Mode.replace', add: 'SKSK.Shape.Mode.add' },
        skills: { own: 'SKSK.Shape.SkillMode.own', form: 'SKSK.Shape.SkillMode.form' },
        life: { own: 'SKSK.Shape.LifeMode.own', barrier: 'SKSK.Shape.LifeMode.barrier', form: 'SKSK.Shape.LifeMode.form' },
      };
      // The use of a custom resource (data/resourceUse.mjs).
      context.resourceUseKindChoices = {
        none: 'SKSK.ResourceUse.Kind.none',
        heal: 'SKSK.ResourceUse.Kind.heal',
        damage: 'SKSK.ResourceUse.Kind.damage',
        barrier: 'SKSK.ResourceUse.Kind.barrier',
        manaToResource: 'SKSK.ResourceUse.Kind.manaToResource',
        resourceToMana: 'SKSK.ResourceUse.Kind.resourceToMana',
        manaToLife: 'SKSK.ResourceUse.Kind.manaToLife',
        healHitDice: 'SKSK.ResourceUse.Kind.healHitDice',
        attributeRoll: 'SKSK.ResourceUse.Kind.attributeRoll',
        bonusDie: 'SKSK.ResourceUse.Kind.bonusDie',
        regenerate: 'SKSK.ResourceUse.Kind.regenerate',
        createBloodline: 'SKSK.ResourceUse.Kind.createBloodline',
        sacrificeMana: 'SKSK.ResourceUse.Kind.sacrificeMana',
        meditationDice: 'SKSK.ResourceUse.Kind.meditationDice',
        heroism: 'SKSK.ResourceUse.Kind.heroism',
        rally: 'SKSK.ResourceUse.Kind.rally',
        fateBattle: 'SKSK.ResourceUse.Kind.fateBattle',
        giveLuck: 'SKSK.ResourceUse.Kind.giveLuck',
        dispel: 'SKSK.ResourceUse.Kind.dispel',
        sale: 'SKSK.ResourceUse.Kind.sale',
        targetStatus: 'SKSK.ResourceUse.Kind.targetStatus',
        scaledArea: 'SKSK.ResourceUse.Kind.scaledArea',
        bind: 'SKSK.ResourceUse.Kind.bind',
        fullRestore: 'SKSK.ResourceUse.Kind.fullRestore',
        gainRestore: 'SKSK.ResourceUse.Kind.gainRestore',
        combo: 'SKSK.ResourceUse.Kind.combo',
        forgeBloodline: 'SKSK.ResourceUse.Kind.forgeBloodline',
        swapPlaces: 'SKSK.ResourceUse.Kind.swapPlaces',
        markSubordinates: 'SKSK.ResourceUse.Kind.markSubordinates',
        cultivate: 'SKSK.ResourceUse.Kind.cultivate',
        chooseSpell: 'SKSK.ResourceUse.Kind.chooseSpell',
        drawTalisman: 'SKSK.ResourceUse.Kind.drawTalisman',
        selfStatus: 'SKSK.ResourceUse.Kind.selfStatus',
        shiftAttribute: 'SKSK.ResourceUse.Kind.shiftAttribute',
        revive: 'SKSK.ResourceUse.Kind.revive',
        spellStorage: 'SKSK.ResourceUse.Kind.spellStorage',
        removeStatus: 'SKSK.ResourceUse.Kind.removeStatus',
        turnAura: 'SKSK.ResourceUse.Kind.turnAura',
        bite: 'SKSK.ResourceUse.Kind.bite',
        drainWounds: 'SKSK.ResourceUse.Kind.drainWounds',
        saveEffect: 'SKSK.ResourceUse.Kind.saveEffect',
        resourceBoost: 'SKSK.ResourceUse.Kind.resourceBoost',
        absorbEnergy: 'SKSK.ResourceUse.Kind.absorbEnergy',
        drinkBlood: 'SKSK.ResourceUse.Kind.drinkBlood',
        doubleSkill: 'SKSK.ResourceUse.Kind.doubleSkill',
        nextSpell: 'SKSK.ResourceUse.Kind.nextSpell',
        legendaryResistance: 'SKSK.ResourceUse.Kind.legendaryResistance',
        cure: 'SKSK.ResourceUse.Kind.cure',
        restoreRegen: 'SKSK.ResourceUse.Kind.restoreRegen',
        healNegativeLife: 'SKSK.ResourceUse.Kind.healNegativeLife',
        freeSpell: 'SKSK.ResourceUse.Kind.freeSpell',
        gain: 'SKSK.ResourceUse.Kind.gain',
        absorbLife: 'SKSK.ResourceUse.Kind.absorbLife',
        shapeshift: 'SKSK.ResourceUse.Kind.shapeshift',
        fullHeal: 'SKSK.ResourceUse.Kind.fullHeal',
        infuseWeapon: 'SKSK.ResourceUse.Kind.infuseWeapon',
        damageRoll: 'SKSK.ResourceUse.Kind.damageRoll',
        dodge: 'SKSK.ResourceUse.Kind.dodge',
        breakEffect: 'SKSK.ResourceUse.Kind.breakEffect',
        controlSpell: 'SKSK.ResourceUse.Kind.controlSpell',
        consumeAll: 'SKSK.ResourceUse.Kind.consumeAll',
        healFromUndead: 'SKSK.ResourceUse.Kind.healFromUndead',
        commandUndead: 'SKSK.ResourceUse.Kind.commandUndead',
        groupRally: 'SKSK.ResourceUse.Kind.groupRally',
        areaStatus: 'SKSK.ResourceUse.Kind.areaStatus',
        primeAttack: 'SKSK.ResourceUse.Kind.primeAttack',
        huntCall: 'SKSK.ResourceUse.Kind.huntCall',
        drag: 'SKSK.ResourceUse.Kind.drag',
        markTarget: 'SKSK.ResourceUse.Kind.markTarget',
        shareSight: 'SKSK.ResourceUse.Kind.shareSight',
        markStatus: 'SKSK.ResourceUse.Kind.markStatus',
        plagueMana: 'SKSK.ResourceUse.Kind.plagueMana',
        plagueDrain: 'SKSK.ResourceUse.Kind.plagueDrain',
        steal: 'SKSK.ResourceUse.Kind.steal',
        diveAttack: 'SKSK.ResourceUse.Kind.diveAttack',
        distanceStrike: 'SKSK.ResourceUse.Kind.distanceStrike',
        escapeMark: 'SKSK.ResourceUse.Kind.escapeMark',
        markPoison: 'SKSK.ResourceUse.Kind.markPoison',
        toggleAbility: 'SKSK.ResourceUse.Kind.toggleAbility',
        zone: 'SKSK.ResourceUse.Kind.zone',
        chargeLoss: 'SKSK.ResourceUse.Kind.chargeLoss',
      };
      context.resourceUseBoostTargetChoices = {
        '': 'SKSK.ResourceUse.NoBoost',
        martialArts: 'SKSK.ResourceUse.BoostTarget.martialArts',
        weapons: 'SKSK.ResourceUse.BoostTarget.weapons',
        martialArtsAndWeapons: 'SKSK.ResourceUse.BoostTarget.martialArtsAndWeapons',
      };
      context.resourceUseDamageTypeChoices = {
        '': 'SKSK.ResourceUse.PatronElement',
        known: 'SKSK.ResourceUse.KnownElements',
        ...Object.fromEntries(Object.entries(CONFIG.SKSK.damageTypes).map(([key, label]) => [key, label])),
      };
      // "once" abilities: the triggered use (helpers/abilityTriggers.mjs).
      context.reactionChoices = {
        trigger: {
          none: 'SKSK.Ability.Reaction.Trigger.none',
          afterAttack: 'SKSK.Ability.Reaction.Trigger.afterAttack',
          afterMiss: 'SKSK.Ability.Reaction.Trigger.afterMiss',
          afterCrit: 'SKSK.Ability.Reaction.Trigger.afterCrit',
          whenHit: 'SKSK.Ability.Reaction.Trigger.whenHit',
          afterEvaded: 'SKSK.Ability.Reaction.Trigger.afterEvaded',
          afterResisted: 'SKSK.Ability.Reaction.Trigger.afterResisted',
          allyDamaged: 'SKSK.Ability.Reaction.Trigger.allyDamaged',
        },
        effect: {
          none: 'SKSK.Ability.Reaction.Effect.none',
          followUp: 'SKSK.Ability.Reaction.Effect.followUp',
          forceHit: 'SKSK.Ability.Reaction.Effect.forceHit',
          mitigate: 'SKSK.Ability.Reaction.Effect.mitigate',
          parry: 'SKSK.Ability.Reaction.Effect.parry',
          counterAttack: 'SKSK.Ability.Reaction.Effect.counterAttack',
          reflect: 'SKSK.Ability.Reaction.Effect.reflect',
          castSpell: 'SKSK.Ability.Reaction.Effect.castSpell',
          protect: 'SKSK.Ability.Reaction.Effect.protect',
        },
        // The setting of "mitigate" (data/mitigation.mjs, templates/item/parts/mitigation.hbs).
        mitigation: {
          mode: {
            negate: 'SKSK.Mitigation.Mode.negate',
            flat: 'SKSK.Mitigation.Mode.flat',
            percent: 'SKSK.Mitigation.Mode.percent',
          },
          itemType: {
            none: 'SKSK.Mitigation.ItemType.none',
            weapon: 'SKSK.Mitigation.ItemType.weapon',
            armor: 'SKSK.Mitigation.ItemType.armor',
          },
          damageTypes: CONFIG.SKSK.damageTypes,
          weaponTypes: Object.fromEntries(Object.entries(CONFIG.SKSK.skills.weapons).map(([key, def]) => [key, def.label])),
          armorTypes: CONFIG.SKSK.armorTypes,
        },
      };
      context.abilityRecoveryUnitChoices = {
        minutes: 'SKSK.Ability.Charges.UnitChoice.minutes',
        hours: 'SKSK.Ability.Charges.UnitChoice.hours',
        days: 'SKSK.Ability.Charges.UnitChoice.days',
      };
      context.triggerEventChoices = Object.fromEntries(TRIGGER_EVENTS.map(key => [key, `SKSK.TriggerAction.Event.${key}`]));
      context.triggerActionChoices = Object.fromEntries(TRIGGER_ACTIONS.map(key => [key, `SKSK.TriggerAction.Action.${key}`]));
      // The name of the linked effect spell of each ability (blank if the
      // UUID does not resolve to a spell).
      const spellName = (uuid) => {
        if (!uuid) return '';
        try {
          const doc = fromUuidSync(uuid);
          return doc?.type === 'spell' ? doc.name : '';
        } catch (error) { return ''; }
      };
      if (item.type === 'talent') context.talentEffectSpellName = spellName(item.system.abilityEffectSpellUuid);
      else context.abilityEffectSpellNames = (item.system.abilities ?? []).map(entry => spellName(entry.effectSpellUuid));
      // A blank leading option (unlike weapon/armor's own damageTypeChoices
      // further below) - damageRerollElement is blank until a GM actually
      // picks one, and blank is a valid "not yet chosen" state, not a
      // real damage type.
      context.damageRerollElementChoices = { '': '', ...CONFIG.SKSK.damageTypes };
    }

    // fpGainBonuses (Part of the GM tab on Item/Weapon/Armor/Species/Class/
    // Talent, and Soul Path's own dedicated GM tab) - see
    // helpers/skillFp.mjs#applySkillFpGainBonus.
    if (['item', 'weapon', 'armor', 'species', 'class', 'talent', 'soulPath'].includes(item.type)) {
      context.skillBonusChoices ??= getSkillBonusChoices();
      context.fpGainBonusTypeChoices = CONFIG.SKSK.fpGainBonusTypes;
    }

    if (item.type === 'talent') {
      context.talentTypeChoices = CONFIG.SKSK.talentTypes;
      // Talent has only one ability, so unlike Species/Class's abilityEffects
      // (filtered per ability index), all of the item's effects belong to it.
      context.talentEffects = Array.from(item.effects);
      // Only meaningful (and only shown) once this Talent is actually owned
      // by an Actor - see templates/item/parts/talent.hbs's own {{#if
      // item.actor}} guard and helpers/abilityRolls.mjs#toggleTalentAbility.
      context.talentAbilityStatus = getAbilityStatusLabel({
        type: item.system.abilityType, active: item.system.abilityActive, roundsRemaining: item.system.abilityRoundsRemaining,
      });
      context.talentAbilityActionLabel = getAbilityActionLabel({ active: item.system.abilityActive });
    }

    // Combined-school override entries (Class/Species/Talent granting the
    // ability to cast a specific combined magic school up to a computed
    // max level - see helpers/spells.mjs#getCombinedSchoolOverrideLevel)
    // share the same attribute/skill-bonus UI and choices across all three
    // item types.
    if (item.type === 'species' || item.type === 'class' || item.type === 'talent' || item.type === 'bloodline') {
      // The resources (Ressourcen-Definitionen) this item can grant.
      context.resourceChoices = Object.fromEntries(getResourceDefinitions().map(def => [def.id, def.name || def.abbreviation || def.id]));
      context.hasResourceChoices = Object.keys(context.resourceChoices).length > 0;
      // The resource triggers of a Class/Species ability (data/abilityResources.mjs).
      context.resourceTriggerEventChoices = Object.fromEntries(RESOURCE_TRIGGER_EVENTS.map(key => [key, `SKSK.AbilityResources.Event.${key}`]));
      context.resourceTriggerEffectChoices = Object.fromEntries(RESOURCE_TRIGGER_EFFECTS.map(key => [key, `SKSK.AbilityResources.Effect.${key}`]));
      context.attributeChoices = CONFIG.SKSK.attributes;
      context.combinedSchoolChoices = CONFIG.SKSK.combinedMagicSchools;
      context.skillGroupChoices = { '': 'SKSK.CombinedSchoolOverride.FixedSkill', ...CONFIG.SKSK.skillCategories };
      if (item.actor) {
        context.combinedSchoolOverrideValues = (item.system.combinedSchoolOverrides ?? []).map(
          entry => computeCombinedSchoolOverrideLevel(entry, item.actor)
        );
      }
    }

    // Mana-cost reduction entries (Talent/Class/Species/Item/Armor/Weapon
    // discounting a specific magic school's mana cost - see
    // helpers/spells.mjs#computeSpellManaCost) share the same per-entry
    // spellType+school choices across all six item types.
    if (['talent', 'class', 'species', 'item', 'armor', 'weapon'].includes(item.type)) {
      context.spellTypeChoices = CONFIG.SKSK.spellTypes;
      context.simpleMagicSchoolChoices = CONFIG.SKSK.simpleMagicSchools;
      context.advancedMagicSchoolChoices = CONFIG.SKSK.advancedMagicSchools;
      context.combinedSchoolChoices = CONFIG.SKSK.combinedMagicSchools;
      context.systemlessCategoryChoices = CONFIG.SKSK.systemlessMagicCategories;
      // "all" (every movement type at once) plus each individual type.
      context.movementTypeChoices = { all: 'SKSK.Movement.All', ...CONFIG.SKSK.movementTypes };
    }

    // Only Species can replace (rather than merely add to) an actor's base
    // movement speed, or unlock a movement type entirely - see
    // helpers/movement.mjs#computeMovementSpeeds.
    if (item.type === 'species') {
      context.movementBonusModeChoices = CONFIG.SKSK.movementBonusModes;
      // The species' own dedicated base-speed fields (data/species.mjs#
      // movement) - unlike movementTypeChoices above, no "all" entry here.
      context.movementSpeedTypeChoices = CONFIG.SKSK.movementTypes;
    }

    // Charge bonuses (Meditation/Regeneration/Inspiration/Adrenalin max
    // charges) - only Species/Class/Talent can grant these. See
    // helpers/generalResources.mjs.
    if (['species', 'class', 'talent'].includes(item.type)) {
      context.chargeResourceChoices = CONFIG.SKSK.chargeResources;
      context.chargeBonusTypeChoices = CONFIG.SKSK.chargeBonusTypes;
      context.attributeMaxOperationChoices = CONFIG.SKSK.attributeMaxOperations;
    }

    // Material selection (Item/Armor/Weapon only) - see helpers/materials.mjs.
    // The override inputs for materialBonus/manaCapacity are only shown
    // when the selected material's own value is "?" (individually
    // configurable per item). The resulting bonuses/totalManaCapacity are
    // derived-only (set in each type's prepareDerivedData, not part of the
    // schema), so context.system (a toObject() clone, source data only)
    // doesn't carry them - passed through as their own context properties
    // straight from the live item.system instead.
    if (['item', 'armor', 'weapon'].includes(item.type)) {
      context.materials = getMaterials();
      const material = getMaterial(item.system.material);
      context.materialBonusIsVariable = material?.materialBonus === '?';
      context.manaCapacityIsVariable = material?.manaCapacity === '?';
      context.durabilityIsVariable = material?.durability === '?';
      context.totalManaCapacity = item.system.totalManaCapacity;
      // Haltbarkeit (Durability) max - same derived-only reasoning as
      // totalManaCapacity above (see data/weapon.mjs/armor.mjs/item.mjs#
      // prepareDerivedData). durabilityEnabled gates whether any of the
      // Durability UI (current/max display, GM Multiplier Override) renders
      // at all - see helpers/materials.mjs#isDurabilityEnabled.
      context.maxDurability = item.system.maxDurability;
      context.durabilityEnabled = isDurabilityEnabled();
      if (item.type === 'weapon') {
        Object.assign(context, multiAttackSheetData(item));
        context.materialAttackBonus = item.system.materialAttackBonus;
        context.materialDamageBonus = item.system.materialDamageBonus;
      } else if (item.type === 'armor') {
        context.materialArmorBonus = item.system.materialArmorBonus;
      } else if (item.type === 'item') {
        context.ammunitionModelOptions = Object.fromEntries(getWeaponModels().filter(m => m.kind === 'ammunition').map(m => [m.name, m.name]));
        context.materialRollBonus = item.system.materialRollBonus;
      }
    }

    // Model selection and property overrides (Weapon/Armor only) - see
    // helpers/models.mjs, helpers/properties.mjs. resolvedModel/
    // effectiveProperties are derived-only (set in prepareDerivedData, not
    // part of the schema), so they're read straight from the live
    // item.system instance rather than context.system (a toObject() clone,
    // source data only - see the Material block above for the same
    // reasoning).
    if (item.type === 'weapon' || item.type === 'armor') {
      const isWeapon = item.type === 'weapon';
      const category = isWeapon ? 'weapon' : item.system.armorType;
      // {value, label} pairs (matching the {{selectOptions}} default shape
      // used elsewhere, e.g. getSkillBonusChoices). Weapon types still come
      // from CONFIG.SKSK.skills.weapons ({label, maxLevel} entries) - Armor
      // types deliberately do NOT come from CONFIG.SKSK.skills.armors:
      // Cloth has no armor skill of its own, so it lives only in
      // CONFIG.SKSK.armorTypes (a plain {key: labelKey} map, see
      // helpers/config.mjs), never in skills.armors, which would wrongly
      // turn it into a spendable/FP-tracked actor skill.
      context.typeChoices = isWeapon
        ? Object.entries(CONFIG.SKSK.skills.weapons).map(([key, def]) => ({ value: key, label: def.label }))
        : Object.entries(CONFIG.SKSK.armorTypes).map(([key, label]) => ({ value: key, label }));
      context.modelChoices = (isWeapon ? getWeaponModels() : getArmorModels()).filter(
        m => (isWeapon ? m.weaponType : m.armorType) === (isWeapon ? item.system.weaponType : item.system.armorType)
      );
      if (isWeapon) {
        // The Model dropdown only ever offers "weapon"-kind entries -
        // "ammunition"-kind ones (Bow/Feuerwaffen only) are a separate
        // dropdown below, filtered the other way. See helpers/models.mjs
        // and data/weapon.mjs's own RANGED_WEAPON_TYPES.
        context.modelChoices = context.modelChoices.filter(m => m.kind !== 'ammunition');
        context.isRangedWeapon = ['bow', 'firearms'].includes(item.system.weaponType);
        if (context.isRangedWeapon) {
          context.ammunitionModelChoices = getWeaponModels().filter(
            m => m.weaponType === item.system.weaponType && m.kind === 'ammunition'
          );
          context.resolvedAmmunitionModel = item.system.resolvedAmmunitionModel;
          // The Damage Type Override select additionally offers
          // "Übernehmen" (inherit the Ammunition Model's own damageType) -
          // see helpers/attackRolls.mjs#getWeaponDamageType. Only relevant
          // for Bow/Feuerwaffen, which is the only weaponType with an
          // Ammunition Model to inherit from.
          context.rangedDamageTypeChoices = { inherit: 'SKSK.DamageType.Inherit', ...CONFIG.SKSK.damageTypes };
        }
      }
      context.resolvedModel = item.system.resolvedModel;
      // The Property Overrides section shows a switch for every property
      // applicable to this item's category (same keyed-object shape as
      // e.g. weaponPropertyChoices, for the same {{#each choices as |def
      // key|}} template pattern), pre-checked/pre-filled to reflect the
      // CURRENT effective state (material + model + existing overrides) -
      // see #onPropertyOverrideChange, which turns a changed switch back
      // into an add/remove override entry.
      context.overridePropertyChoices = getOverridablePropertiesFor([category]);
      const effective = item.system.effectiveProperties ?? [];
      context.effectivePropertyKeys = effective.map(e => e.property);
      context.effectivePropertyValues = Object.fromEntries(effective.map(e => [e.property, e.value ?? 0]));
      // Coupled formula/attribute parameters of some properties (Spiky, Reach/
      // Long/Very Long) - one entry per overridable property so the template
      // can look any of them up.
      context.effectivePropertyFormulas = Object.fromEntries(effective.map(e => [e.property, e.formula ?? '']));
      context.effectivePropertyAttributes = Object.fromEntries(
        Object.keys(context.overridePropertyChoices).map(key => [key, effective.find(e => e.property === key)?.attributes ?? []])
      );
      // Bows can't be held one-handed - no switch for them.
      context.hasTwoHandedProperty = item.type === 'weapon' && item.system.weaponType !== 'bow' && effective.some(e => e.property === 'twoHanded' || e.property === 'flexible');
      if (context.hasTwoHandedProperty && item.actor) {
        const check = checkOneHandedAllowed(item.actor, item.system);
        context.oneHandedBlockedHint = check.allowed ? '' : game.i18n.format('SKSK.WeaponProperty.OneHandedNeeds', { needs: check.needs });
      }
      context.attributeChoices = CONFIG.SKSK.attributes;
      context.damageTypeChoices = CONFIG.SKSK.damageTypes;
    }

    if (item.type === 'species' || item.type === 'class') {
      // Active Effects scoped to a specific ability, indexed to match system.abilities.
      context.abilityEffects = (item.system.abilities ?? []).map((ability, index) =>
        item.effects.filter(effect => effect.getFlag('sksk', 'abilityIndex') === index)
      );
      // Only meaningful (and only shown, per entry, gated on its own type
      // "active") once this item is actually owned by an Actor - see
      // templates/item/parts/class.hbs/species.hbs's own {{#if item.actor}}
      // guard and helpers/abilityRolls.mjs#toggleClassSpeciesAbility.
      context.abilityStatuses = (item.system.abilities ?? []).map(getAbilityStatusLabel);
      context.abilityActionLabels = (item.system.abilities ?? []).map(getAbilityActionLabel);
    }

    if (item.type === 'spell') {
      context.spellSectionTabs = Object.values(this._prepareTabs('spellSections'));
      context.spellTypeChoices = CONFIG.SKSK.spellTypes;
      const isAdvancedSpell = item.system.spellType === 'advanced';
      context.isCombinedSpell = item.system.spellType === 'combined';
      context.isSystemlessSpell = item.system.spellType === 'systemless';
      context.showMagicSchool = item.system.spellType === 'simple' || isAdvancedSpell;
      context.magicSchoolChoices = isAdvancedSpell ? CONFIG.SKSK.advancedMagicSchools : CONFIG.SKSK.simpleMagicSchools;
      context.combinedSchoolChoices = CONFIG.SKSK.combinedMagicSchools;
      context.systemlessCategoryChoices = CONFIG.SKSK.systemlessMagicCategories;
      context.combinedSkillChoices = getSkillBonusChoices();
      context.rangeIndicatorChoices = CONFIG.SKSK.rangeIndicators;
      context.metamagicChoices = CONFIG.SKSK.metamagicTypes;
      context.summonKindChoices = { '': 'SKSK.SummonKind.none', ...SUMMON_KIND_LABELS };
      context.treatmentChoices = Object.fromEntries(
        ['', 'cureStatus', 'woundDamage', 'cauterization', 'maxNegativeHeal', 'deathWard', 'revive', 'cauterizeWounds']
          .map(kind => [kind, `SKSK.Treatment.Kind.${kind || 'none'}`]));
      context.overchargeEffectChoices = {
        scaling: 'SKSK.Spell.OverchargeEffectScaling',
        extraAttack: 'SKSK.Spell.OverchargeEffectExtraAttack',
      };
      context.castingMethodChoices = CONFIG.SKSK.castingMethods;
      context.apCostUnitChoices = CONFIG.SKSK.apCostUnits;
      context.canRemoveRange = (item.system.ranges?.length ?? 0) > 1;

      context.attributeChoices = CONFIG.SKSK.attributes;
      // A Damage entry may also deal "the element chosen at cast time" (see
      // data/spell.mjs#elementChoice) - only offered while the spell has one.
      // ... or Barrier instead of damage (see helpers/barrier.mjs).
      context.damageTypeChoices = {
        [SPELL_BARRIER]: 'SKSK.Barrier.DamageType',
        [SPELL_MANA_RESTORE]: 'SKSK.ManaRestore.DamageType',
        [SPELL_MANA_LOSS]: 'SKSK.Ongoing.ManaLossType',
        ...(item.system.elementChoice?.mode !== 'none' || (item.system.damages ?? []).some(d => d.damageType === SPELL_ELEMENT)
          ? { [SPELL_ELEMENT]: 'SKSK.Spell.Element.DamageType' } : {}),
        ...CONFIG.SKSK.damageTypes,
      };
      context.barrierUnitChoices = Object.fromEntries(
        ['rounds', 'minutes', 'hours', 'days'].map(unit => [unit, `SKSK.Barrier.Units.${unit}`]));
      context.elementModeChoices = {
        none: 'SKSK.Spell.Element.ModeNone',
        choice: 'SKSK.Spell.Element.ModeChoice',
        random: 'SKSK.Spell.Element.ModeRandom',
      };
      context.elementList = Object.entries(CONFIG.SKSK.damageTypes).map(([key, label]) => ({ key, label }));
      context.spellTriggerChoices = CONFIG.SKSK.spellTriggers;
      // Foundry effects may also come with a passed save.
      context.effectTriggerChoices = { ...CONFIG.SKSK.spellTriggers, saveSuccess: 'SKSK.Space.SaveSuccess' };
      // Damage entries additionally allow the "extraCost" trigger (see
      // data/spell.mjs#damages.extraCostIndex) - Status/Foundry effects
      // keep using spellTriggerChoices above, which doesn't include it.
      context.damageTriggerChoices = CONFIG.SKSK.damageTriggers;
      // After-effects (data/spell.mjs#ongoing): the status entries may also belong to a tick of one.
      context.statusTriggerChoices = { ...CONFIG.SKSK.spellTriggers, ongoing: 'SKSK.Ongoing.Trigger.Tick' };
      context.ongoingChoices = (item.system.ongoing ?? []).map((entry, index) => ({
        value: index, label: `${index + 1}: ${entry.label || game.i18n.localize('SKSK.Ongoing.Section')}`,
      }));
      context.ongoingTriggerChoices = { ...CONFIG.SKSK.spellTriggers, area: 'SKSK.Ongoing.Trigger.Area', follow: 'SKSK.Ongoing.Trigger.Follow' };
      context.ongoingTimingChoices = {
        turnStart: 'SKSK.Ongoing.Timing.TurnStart', turnEnd: 'SKSK.Ongoing.Timing.TurnEnd',
        casterTurnStart: 'SKSK.Ongoing.Timing.CasterTurnStart',
      };
      context.ongoingSaveChoices = {
        none: 'SKSK.Ongoing.RepeatSave.None', end: 'SKSK.Ongoing.RepeatSave.End', each: 'SKSK.Ongoing.RepeatSave.Each',
      };
      context.ongoingSaveTimingChoices = {
        '': 'SKSK.Ongoing.Timing.WithTick', turnStart: 'SKSK.Ongoing.Timing.TurnStart', turnEnd: 'SKSK.Ongoing.Timing.TurnEnd', ap: 'SKSK.Ongoing.Timing.Ap',
      };
      context.onSaveChoices = {
        none: 'SKSK.Ongoing.OnSave.None', half: 'SKSK.Ongoing.OnSave.Half', full: 'SKSK.Ongoing.OnSave.Full', only: 'SKSK.Ongoing.OnSave.Only',
      };
      // Choices for the "which saving throw" selector on Damage/Status
      // Effect entries whose trigger is "save"; falls back to a numbered
      // label when the saving throw itself has none set.
      context.savingThrowChoices = (item.system.savingThrows ?? []).map((entry, index) => ({
        value: index,
        label: entry.label || game.i18n.format('SKSK.Spell.SavingThrow.Numbered', { number: index + 1 }),
      }));
      // Choices for the "which extra-cost tier" selector on Damage entries
      // whose trigger is "extraCost" - falls back to a numbered label, same
      // pattern as savingThrowChoices above.
      context.extraCostChoices = (item.system.extraManaCosts ?? []).map((entry, index) => ({
        value: index,
        label: entry.label || game.i18n.format('SKSK.Spell.ExtraManaCost.Numbered', { number: index + 1 }),
      }));
      // The running total Mana cost through each extra-cost tier (tier 1 =
      // just that tier's own cost, tier 2 = tier 1 + tier 2, etc.) - shown
      // next to each row so the GM can see the cumulative cost without doing
      // the math by hand. Pure arithmetic, no actor needed.
      // Selectors used inside the extra-cost step rows and the saving-throw
      // rows: which of the spell's ranges a step changes, the optional
      // indicator replacement, and the "only with step X" gate of a saving
      // throw (blank = always).
      context.rangeChoices = (item.system.ranges ?? []).map((range, index) => ({
        value: index,
        label: `${index + 1}: ${formatRangeLabel(range)}`,
      }));
      context.rangeIndicatorOverrideChoices = {
        '': game.i18n.localize('SKSK.Spell.ExtraCostRangeUnchanged'),
        ...CONFIG.SKSK.rangeIndicators,
      };
      context.extraCostGateChoices = [
        { value: '', label: game.i18n.localize('SKSK.Spell.ExtraCostSaveGateAlways') },
        ...context.extraCostChoices,
      ];
      context.extraManaCostCumulative = (item.system.extraManaCosts ?? []).map(
        (_, index) => computeExtraManaCostSum(item.system, index + 1)
      );
      // Highest possible total through each step when every repeatable step
      // up to it is used its maximum number of times.
      // Only filled where it differs from the plain total above.
      context.extraManaCostCumulativeMax = (item.system.extraManaCosts ?? []).map((_, index) => {
        const max = computeExtraManaCostSum(
          item.system, index + 1,
          (item.system.extraManaCosts ?? []).map(entry => (entry.repeatable ? entry.maxRepeats : 1))
        );
        return max !== context.extraManaCostCumulative[index] ? max : null;
      });
      // The statusEffects sub-tab's own predefined-status-effect picker -
      // see apps/status-effects-config.mjs's own identical pattern (also
      // reused by Technique's own effectStatusEffects list).
      context.statusEffectChoices = Object.fromEntries(
        getStatusEffectDefinitions().map(def => [def.id, def.name])
      );
      // Varianten tab (data/spell.mjs#variants): condition kinds, change types
      // and the option paths a change may target (a datalist - any path of the
      // spell's data works, these are the common ones for this very spell).
      context.variantConditionKindChoices = {
        status: 'SKSK.Spell.Variant.KindStatus',
        effect: 'SKSK.Spell.Variant.KindEffect',
      };
      context.variantScopeChoices = {
        spell: 'SKSK.Spell.Variant.ScopeSpell',
        next: 'SKSK.Spell.Variant.ScopeNext',
      };
      context.variantChangeTypeChoices = {
        set: 'SKSK.Spell.Variant.TypeSet',
        add: 'SKSK.Spell.Variant.TypeAdd',
        multiply: 'SKSK.Spell.Variant.TypeMultiply',
        maximize: 'SKSK.Spell.Variant.TypeMaximize',
        append: 'SKSK.Spell.Variant.TypeAppend',
      };
      context.variantChangeKeys = [
        'manaCost', 'apCost', 'rpCost', 'upkeep', 'duration', 'spellLevel', 'attackRoll.count', 'attackRoll.enabled',
        'ignoresBarrier', 'manaCoreFpGrant',
        ...(item.system.ranges ?? []).flatMap((range, i) => [`ranges.${i}.distance`, `ranges.${i}.indicator`, `ranges.${i}.distancePerMana`]),
        ...(item.system.damages ?? []).flatMap((damage, i) => [`damages.${i}.formula`, `damages.${i}.damageType`]),
        ...(item.system.savingThrows ?? []).map((save, i) => `savingThrows.${i}.baseValue`),
        ...(item.system.statusEffects ?? []).map((status, i) => `statusEffects.${i}.stacks`),
      ];
      // The spell's own status entries as selectable targets for an
      // extra-cost step's "extra stacks", and the "only with step X" gate
      // of a status/Foundry effect entry (blank = always).
      context.statusEntryChoices = (item.system.statusEffects ?? []).map((entry, index) => ({
        value: index,
        label: `${index + 1}: ${context.statusEffectChoices[entry.statusId] ?? '-'}`,
      }));
      context.extraCostApplyChoices = [
        { value: '', label: game.i18n.localize('SKSK.Spell.ExtraCostApplyAlways') },
        ...context.extraCostChoices,
      ];
      // Only meaningful when the spell is owned by an actor - otherwise
      // there's no caster to derive attribute/skill values from.
      if (item.actor) {
        context.savingThrowValues = (item.system.savingThrows ?? []).map(
          entry => entry.contest
            ? computeSavingThrowBonusSum(entry, item.actor)
            : computeSavingThrowValue(entry, item.actor, 0, 0, item.system)
        );
        context.damageBonusValues = (item.system.damages ?? []).map(
          entry => computeDamageBonus(entry, item.actor)
        );
      }
    }

    if (item.type === 'technique') {
      context.techniqueCategoryChoices = CONFIG.SKSK.techniqueCategories;
      context.combatStyleChoices = Object.fromEntries(getCombatStyles().map(s => [s.id, s.name]));
      context.bonusDamageModeChoices = CONFIG.SKSK.bonusDamageModes;
      context.diceIncreaseModeChoices = CONFIG.SKSK.diceIncreaseModes;
      context.effectTargetChoices = CONFIG.SKSK.techniqueEffectTargets;
      // Lines of the automation field nobody understands.
      context.automationErrors = parseAutomation(item.system.automation).errors;
      // Weapon types for "Weapon attacks" (Martial Arts included).
      context.techniqueWeaponTypes = Object.entries(CONFIG.SKSK.skills.weapons).map(([key, def]) => ({
        key, label: def.label, checked: !!item.system.applicableWeaponTypes?.[key],
      }));
      context.hasCombatStyles = getCombatStyles().length > 0;
      context.isStand = item.system.category === 'stand';
      context.isAttackBonus = item.system.category === 'attackBonus';
      context.isEffect = item.system.category === 'effect';
      context.bonusDamageModeIsFormula = item.system.bonusDamageMode === 'formula';
      // The saving-throw sub-section applies to both effectTarget values
      // that actually resolve a defender (attackTarget and direct) - "self"
      // never gates on a saving throw at all.
      context.showEffectSavingThrow = item.system.effectTarget === 'attackTarget' || item.system.effectTarget === 'direct';
      // Only stand, and effect targeting the wielder itself, are genuine
      // duration-ticking buffs - attackBonus/effect-attackTarget are primed
      // instead, consumed by the next weapon/Martial Arts attack or spell
      // cast (see helpers/technique-rolls.mjs).
      context.showDuration = techniqueHasDuration(item);
      context.showEffectId = techniqueShowsEffectButton(item);
      // Barrier the Technique grants (stand, and every effect target).
      context.showBarrierGrant = item.system.category !== 'attackBonus';
      context.barrierUnitChoices = Object.fromEntries(
        ['rounds', 'minutes', 'hours', 'days'].map(unit => [unit, `SKSK.Barrier.Units.${unit}`]));
      context.statusLabel = getTechniqueStatusLabel(item);
      context.actionLabel = getTechniqueActionLabel(item);
      // The Effekte category's own predefined-status-effect picker - see
      // apps/status-effects-config.mjs's own identical pattern.
      context.statusEffectChoices = Object.fromEntries(
        getStatusEffectDefinitions().map(def => [def.id, def.name])
      );
      context.combinedSkillChoices = getSkillBonusChoices();
    }

    if (item.type === 'soulPath') {
      context.pathTypeChoices = CONFIG.SKSK.pathTypes;
      context.pathAbilityTypeChoices = CONFIG.SKSK.pathAbilityTypes;
      context.breakthroughModeChoices = CONFIG.SKSK.soulPathBreakthroughModes;
      context.soulPathStageChoices = CONFIG.SKSK.soulPathStages;
      context.pathAbilityStatuses = (item.system.pathAbilities ?? []).map(getPathAbilityStatusLabel);
      context.pathAbilityActionLabels = (item.system.pathAbilities ?? []).map(getPathAbilityActionLabel);
      // Elements are picked via apps/soul-path-elements-dialog.mjs now (see
      // the Properties tab's own button) rather than an in-sheet
      // <select multiple> - this is just the button's own preview text.
      context.pathElementsPreview = (item.system.elements ?? [])
        .map(key => game.i18n.localize(CONFIG.SKSK.pathElements[key] ?? key))
        .join(', ');
    }

    return context;
  }

  /* -------------------------------------------- */

  /**
   * Every scrollable PART's own scrollTop, captured in _preRender and
   * reapplied at the end of _onRender (after every nested tab group has
   * been reactivated) - see helpers/scrollPreservation.mjs for why Foundry's
   * own built-in restoration alone isn't enough here.
   * @type {Map<string, number>}
   */
  #scrollPositions = new Map();

  /** @override */
  /**
   * A spell's Mana Cost / AP Cost / Upkeep field accepts "?" (cast-time amount, see
   * data/spell.mjs#manaCostVariable / #apCostVariable; for the Upkeep the amount
   * is entered when the spell is switched to sustaining, see #upkeepVariable): turn it into that
   * switch instead of letting the Number coercion mangle it.
   * @override
   */
  _processFormData(event, form, formData) {
    const data = super._processFormData(event, form, formData);
    if (this.document.type === 'spell' && data?.system && 'manaCost' in data.system) {
      const raw = String(form?.elements?.['system.manaCost']?.value ?? '').trim();
      if (raw === '?') {
        data.system.manaCostVariable = true;
        delete data.system.manaCost;
      } else {
        data.system.manaCostVariable = false;
      }
    }
    if (this.document.type === 'spell' && data?.system && 'apCost' in data.system) {
      const raw = String(form?.elements?.['system.apCost']?.value ?? '').trim();
      if (raw === '?') {
        data.system.apCostVariable = true;
        delete data.system.apCost;
      } else {
        data.system.apCostVariable = false;
      }
    }
    if (this.document.type === 'spell' && data?.system && 'upkeep' in data.system) {
      const raw = String(form?.elements?.['system.upkeep']?.value ?? '').trim();
      if (raw === '?') {
        data.system.upkeepVariable = true;
        delete data.system.upkeep;
      } else {
        data.system.upkeepVariable = false;
      }
    }
    // Arrays of objects: keep what the form does not show (helpers/formArrays.mjs).
    if (data?.system) data.system = completeFormData(this.document.toObject().system, data.system);
    return data;
  }

  async _preRender(context, options) {
    await super._preRender(context, options);
    this.#scrollPositions = captureScrollPositions(this);
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);

    // A Spell dragged from the sidebar/compendium onto a "once" ability's
    // effect-spell field fills in its UUID.
    for (const zone of this.element.querySelectorAll('.ability-spell-drop')) {
      zone.addEventListener('dragover', event => event.preventDefault());
      zone.addEventListener('drop', async (event) => {
        event.preventDefault();
        const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
        if (data?.type !== 'Item' || !data.uuid) return;
        const dropped = await fromUuid(data.uuid);
        if (dropped?.type !== 'spell') return ui.notifications.warn(game.i18n.localize('SKSK.Ability.Once.NotASpell'));
        const input = zone.querySelector('input');
        input.value = data.uuid;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }

    // An NPC dragged from the sidebar onto the form list of a shapeshift is added to it (the GM gives a creature its
    // own animal shape on the Blutlinie it holds).
    for (const zone of this.element.querySelectorAll('.shape-forms-drop')) {
      zone.addEventListener('dragover', event => event.preventDefault());
      zone.addEventListener('drop', async (event) => {
        event.preventDefault();
        const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
        if (data?.type !== 'Actor' || !data.uuid) return;
        const dropped = await fromUuid(data.uuid);
        if (dropped?.type !== 'npc' || !game.actors.has(dropped.id)) return ui.notifications.warn(game.i18n.localize('SKSK.Shape.NotAWorldNpc'));
        const input = zone.querySelector('input');
        input.value = addFormEntry(input.value, dropped, game.actors);
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }

    // Foundry's own tabGroups.primary always initializes to static
    // TABS.primary.initial ("description") regardless of item type, even
    // though Soul Path has no "description" tab at all (see
    // _prepareTabs) - fall back to its own first tab whenever the current
    // value doesn't correspond to an actually-rendered section, rather
    // than only when it's falsy.
    let activeTab = this.tabGroups?.primary;
    if (!activeTab || !this.element.querySelector(`.tab[data-group="primary"][data-tab="${activeTab}"]`)) {
      activeTab = this.item.type === 'soulPath' ? 'soulPathProperties' : this.constructor.TABS.primary.initial;
    }
    if (activeTab && this.element.querySelector(`.tab[data-group="primary"][data-tab="${activeTab}"]`)) {
      this.tabGroups.primary = activeTab;
      this.changeTab(activeTab, "primary", { force: true, updatePosition: false });
    }

    if (this.item.type === 'spell') {
      const activeSection = this.tabGroups?.spellSections
        ?? this.constructor.TABS.spellSections.initial;
      if (activeSection && this.element.querySelector(`.tab[data-group="spellSections"][data-tab="${activeSection}"]`)) {
        this.changeTab(activeSection, "spellSections", { force: true, updatePosition: false });
      }
    }

    // Must run AFTER the tab reactivation above - see helpers/
    // scrollPreservation.mjs's own doc comment for why.
    restoreScrollPositions(this, this.#scrollPositions);

    if (this.item.type === 'weapon' || this.item.type === 'armor') {
      // The Property Overrides switches aren't named form fields (their
      // effect is computed, not a direct 1:1 field), so they're handled via
      // a manual "change" listener instead of the sheet's normal
      // submitOnChange - see #onPropertyOverrideChange.
      this.element.querySelector('.property-overrides-section')
        ?.addEventListener('change', this.#onPropertyOverrideChange.bind(this));
    }

  }

  /* -------------------------------------------- */

  /**
   * Handle active effect management.
   * @param {PointerEvent} event   The originating click event.
   * @param {HTMLElement} target   The capturing HTML element.
   * @private
   */
  static #onEffectAction(event, target) {
    onManageActiveEffect(event, this.item, target);
  }

  /**
   * Append a blank entry to an array-valued system field.
   * @param {string} field  The system field name, e.g. "attributeBonuses".
   * @param {object} entry  The blank entry to append.
   * @private
   */
  async #addArrayEntry(field, entry) {
    const current = foundry.utils.deepClone(this.item.system[field] ?? []);
    current.push(entry);
    await this.item.update({ [`system.${field}`]: current });
  }

  /**
   * Remove an entry from an array-valued system field.
   * @param {PointerEvent} event   The originating click event.
   * @param {HTMLElement} target   The capturing HTML element, carrying
   *                               data-field and data-index.
   * @private
   */
  static async #removeArrayEntry(event, target) {
    const field = target.dataset.field;
    const index = Number(target.dataset.index);
    const current = foundry.utils.deepClone(this.item.system[field] ?? []);
    current.splice(index, 1);
    await this.item.update({ [`system.${field}`]: current });
  }

  static async #addAttributeBonus(event, target) {
    await this.#addArrayEntry('attributeBonuses', { attribute: 'str', bonus: 1 });
  }

  static async #addSkillBonus(event, target) {
    await this.#addArrayEntry('skillBonuses', { skill: 'axe', bonus: 1 });
  }

  static async #addRankBonus(event, target) {
    await this.#addArrayEntry('rankBonuses', { rank: 'general', type: 'attribute', keys: 'str', bonus: 1 });
  }

  static async #addLifeFactor(event, target) {
    await this.#addArrayEntry('lifeFactors', { source: 'health', factor: 2, classes: '', minGrade: 0 });
  }

  static async #addLineVariant(event, target) {
    await this.#addArrayEntry('variants', { key: '', label: '' });
  }

  static async #addExtraValues(event, target) {
    await this.#addNestedArrayEntry('abilities', Number(target.dataset.parentIndex), 'extraValues', { key: '', values: [0, 0, 0, 0, 0] });
  }

  static async #addBloodlineAbility(event, target) {
    await this.#addArrayEntry('abilities', { name: '', description: '', tiers: ['', '', '', '', ''], type: 'passive' });
  }

  static async #addCombatRating(event, target) {
    await this.#addArrayEntry('combatRatings', { target: 'attr:str', tier: 'advantage' });
  }

  static async #addCreatureCategory(event, target) {
    await this.#addArrayEntry('creatureCategories', 'humanoid');
  }

  static async #addAbility(event, target) {
    if ((this.item.system.abilities?.length ?? 0) >= 3) return;
    await this.#addArrayEntry('abilities', { name: '', description: '', lifeBonusFormula: '0', manaBonusFormula: '0' });
  }

  /**
   * Add an option to an ability (see helpers/abilityChoice.mjs).
   * @param {PointerEvent} event
   * @param {HTMLElement} target   Carrying data-index (the ability the option belongs to).
   * @private
   */
  static async #addAbilityOption(event, target) {
    const parentIndex = Number(target.dataset.index);
    await this.#addArrayEntry('abilities', {
      name: '', description: '', lifeBonusFormula: '0', manaBonusFormula: '0', optionOf: parentIndex,
    });
  }

  /**
   * Remove an option from the abilities array and shift everything that
   * points at the entries behind it (other options' parent index, the
   * extra-choice lists, the abilities' own Active Effects).
   * @param {PointerEvent} event
   * @param {HTMLElement} target   Carrying data-index (the option to remove).
   * @private
   */
  static async #removeAbilityOption(event, target) {
    const removed = Number(target.dataset.index);
    const abilities = foundry.utils.deepClone(this.item.system.abilities ?? []);
    if (!(abilities[removed]?.optionOf >= 0)) return;
    abilities.splice(removed, 1);
    const shift = (value) => (value > removed ? value - 1 : value);
    for (const entry of abilities) {
      if (entry.optionOf >= 0) entry.optionOf = shift(entry.optionOf);
      entry.choiceExtraFrom = String(entry.choiceExtraFrom ?? '').split(/[,;\s]+/).filter(Boolean)
        .map(part => String(shift(parseInt(part, 10)))).join(', ');
    }
    const doomed = [];
    const effectUpdates = [];
    for (const effect of this.item.effects) {
      const index = effect.getFlag('sksk', 'abilityIndex');
      if (!Number.isInteger(index)) continue;
      if (index === removed) doomed.push(effect.id);
      else if (index > removed) effectUpdates.push({ _id: effect.id, 'flags.sksk.abilityIndex': index - 1 });
    }
    if (doomed.length) await this.item.deleteEmbeddedDocuments('ActiveEffect', doomed);
    if (effectUpdates.length) await this.item.updateEmbeddedDocuments('ActiveEffect', effectUpdates);
    await this.item.update({ 'system.abilities': abilities });
  }

  /**
   * The spell sheet's "sustaining" checkbox: goes through the shared helper
   * so a "?" Unterhalt asks for its amount when switched on (the checkbox
   * itself is never submitted with the form - the sheet re-renders with the
   * real state afterwards).
   */
  static async #toggleSustaining(event, target) {
    event.preventDefault();
    await setSpellSustaining(this.document);
  }

  static async #addRange(event, target) {
    await this.#addArrayEntry('ranges', { distance: 10, indicator: 'projectile', distancePerMana: 0 });
  }

  static async #addResourceAction(event, target) {
    await this.#addArrayEntry('resourceActions', { label: '', resource: '', mode: 'gain', prompt: '', formula: '@value', healFormula: '' });
  }

  static async #addExtraManaCost(event, target) {
    await this.#addArrayEntry('extraManaCosts', {
      label: '', manaCost: 0, repeatable: false, maxRepeats: 2, extraAttacks: 0, rangeChanges: [], saveDcChanges: [],
      statusStackBonuses: [],
    });
  }

  static async #addExtraCostRangeChange(event, target) {
    await this.#addNestedArrayEntry('extraManaCosts', Number(target.dataset.index), 'rangeChanges', {
      rangeIndex: 0, distanceBonus: 0, indicator: '',
    });
  }

  static async #addExtraCostStatusStack(event, target) {
    await this.#addNestedArrayEntry('extraManaCosts', Number(target.dataset.index), 'statusStackBonuses', {
      statusIndex: 0, stacks: 1,
    });
  }

  static async #addExtraCostSaveDcChange(event, target) {
    await this.#addNestedArrayEntry('extraManaCosts', Number(target.dataset.index), 'saveDcChanges', {
      savingThrowIndex: 0, dcBonus: 1,
    });
  }

  static async #addCombinedSkill(event, target) {
    await this.#addArrayEntry('combinedSkills', { skill: 'axe', level: 1 });
  }

  static async #addSavingThrow(event, target) {
    await this.#addArrayEntry('savingThrows', {
      label: '', baseValue: 10, attributeBonuses: [], skillBonuses: [],
      testAttributes: {}, testSkills: [],
    });
  }

  /**
   * A new Damage entry starts pre-filled with the standard scaling most
   * spells use - the Willpower modifier, the skill(s) tied to how the
   * spell is cast (its magic school for Simple/Advanced, every required
   * skill for Combined), and Magic Control. All of it is just a starting
   * point the player can freely remove or change afterward.
   */
  static async #addDamage(event, target) {
    const system = this.item.system;
    const attributeBonuses = [
      { attribute: 'wil', useModifier: true, formula: '@value' },
    ];
    const skillBonuses = [];
    if (system.spellType === 'simple' || system.spellType === 'advanced') {
      skillBonuses.push({ skill: system.magicSchool, formula: '@value' });
    } else if (system.spellType === 'combined') {
      for (const entry of system.combinedSkills ?? []) {
        if (entry.skill) skillBonuses.push({ skill: entry.skill, formula: '@value' });
      }
    }
    skillBonuses.push({ skill: 'magicControl', formula: '@value' });

    await this.#addArrayEntry('damages', {
      formula: '1d6', damageType: 'fire', trigger: 'unconditional', savingThrowIndex: null, extraCostIndex: null,
      attributeBonuses, skillBonuses,
    });
  }

  static async #addOngoing(event, target) {
    await this.#addArrayEntry('ongoing', { label: '', trigger: 'save', savingThrowIndex: null, extraCostIndex: null, timing: 'turnStart', rounds: '10' });
  }

  static async #addStatusEffect(event, target) {
    await this.#addArrayEntry('statusEffects', {
      statusId: '', stacks: 1, trigger: 'unconditional', savingThrowIndex: null,
    });
  }

  static async #addAbilityCondition(event, target) {
    await this.#addNestedArrayEntry('abilities', Number(target.dataset.parentIndex), 'conditions', {
      check: 'weaponCount', param: '', operator: 'eq', value: 1,
    });
  }

  static async #addAbilityAttributePoint(event, target) {
    await this.#addNestedArrayEntry('abilities', Number(target.dataset.parentIndex), 'attributePoints', SKSKItemSheet.#newAttributePointRule());
  }

  static async #addAbilityResourceTrigger(event, target) {
    await this.#addNestedArrayEntry('abilities', Number(target.dataset.parentIndex), 'resourceTriggers', foundry.utils.deepClone(NEW_RESOURCE_TRIGGER));
  }

  static async #addTalentAttributePoint(event, target) {
    await this.#addArrayEntry('abilityAttributePoints', SKSKItemSheet.#newAttributePointRule());
  }

  /** A new row of an ability's attribute point rules (data/attributePointRules.mjs). */
  static #newAttributePointRule() {
    return {
      kind: 'earned', mode: 'add', formula: '1', choose: false,
      attributes: { str: false, dex: false, con: false, per: false, wil: false, aur: false, cha: false, app: false },
    };
  }

  static async #addTalentCondition(event, target) {
    await this.#addArrayEntry('abilityConditions', { check: 'weaponCount', param: '', operator: 'eq', value: 1 });
  }

  static async #addAbilityChargeRecovery(event, target) {
    await this.#addNestedArrayEntry('abilities', Number(target.dataset.parentIndex), 'chargeRecovery', {
      mode: 'turnStart', interval: 1, unit: 'hours', amountFormula: '1', clock: 0, carry: 0,
    });
  }

  /** Talent: a new trigger action (data/triggerActions.mjs). */
  static async #addTriggerAction(event, target) {
    await this.#addArrayEntry('abilityTriggerActions', {
      label: '', trigger: 'spellCast', action: 'chatNote', counterDie: '1d10', counterStart: 10, counterTable: '',
      effectName: '', effectChanges: '', effectMinutes: 10, effectMaxStacks: 0, note: '',
    });
  }

  /** Talent: a new variant of the ability's self effect (data/selfEffect.mjs). */
  static async #addSelfEffectVariant(event, target) {
    const effect = foundry.utils.deepClone(this.item.system.abilitySelfEffect);
    effect.variants = [...(effect.variants ?? []), {
      label: '', askAmount: '', askAttribute: false, untilTurn: false, untilUsed: false, minutes: 1,
      target: 'martialArtsAndWeapons', damage: '', changes: '', reminder: '',
    }];
    await this.item.update({ 'system.abilitySelfEffect': effect });
  }

  static async #removeSelfEffectVariant(event, target) {
    const effect = foundry.utils.deepClone(this.item.system.abilitySelfEffect);
    effect.variants.splice(Number(target.dataset.index), 1);
    await this.item.update({ 'system.abilitySelfEffect': effect });
  }

  static async #addTalentChargeRecovery(event, target) {
    await this.#addArrayEntry('abilityChargeRecovery', {
      mode: 'turnStart', interval: 1, unit: 'hours', amountFormula: '1', clock: 0, carry: 0,
    });
  }

  static async #addVariant(event, target) {
    await this.#addArrayEntry('variants', {
      label: '', note: '', scope: 'spell', conditions: [{ kind: 'status', key: '' }], changes: [], addDamages: [], addStatusEffects: [],
    });
  }

  static async #addVariantCondition(event, target) {
    await this.#addNestedArrayEntry('variants', Number(target.dataset.parentIndex), 'conditions', { kind: 'status', key: '' });
  }

  static async #addVariantChange(event, target) {
    await this.#addNestedArrayEntry('variants', Number(target.dataset.parentIndex), 'changes', { key: '', type: 'add', value: '' });
  }

  static async #addVariantDamage(event, target) {
    await this.#addNestedArrayEntry('variants', Number(target.dataset.parentIndex), 'addDamages', {
      formula: '1d6', damageType: 'fire', trigger: 'unconditional', savingThrowIndex: null, extraCostIndex: null,
      attributeBonuses: [], skillBonuses: [],
    });
  }

  static async #addVariantStatus(event, target) {
    await this.#addNestedArrayEntry('variants', Number(target.dataset.parentIndex), 'addStatusEffects', {
      statusId: '', stacks: 1, trigger: 'unconditional', savingThrowIndex: null, extraCostIndex: null,
    });
  }

  static async #addFoundryEffect(event, target) {
    await this.#addArrayEntry('foundryEffects', {
      name: '', effectId: '', trigger: 'unconditional', savingThrowIndex: null,
    });
  }

  /**
   * Remove one of a Spell's own foundryEffects entries - unlike the generic
   * #removeArrayEntry, this also deletes that entry's own linked
   * ActiveEffect (if any was ever bound - see helpers/spell-rolls.mjs#
   * ensureLinkedSpellEffect) from the caster's actor, so removing the entry
   * doesn't leave an orphaned template effect behind.
   */
  static async #removeFoundryEffect(event, target) {
    const index = Number(target.dataset.index);
    const entries = foundry.utils.deepClone(this.item.system.foundryEffects ?? []);
    const [removed] = entries.splice(index, 1);
    if (removed?.effectId) {
      const effect = getSpellEffectTemplate(this.item, removed.effectId);
      if (effect) await effect.delete();
    }
    await this.item.update({ 'system.foundryEffects': entries });
  }

  /**
   * Open (lazily binding first, if needed) one of a Spell's own
   * foundryEffects entries' linked ActiveEffect in Foundry's native effect
   * config sheet - see helpers/spell-rolls.mjs#ensureLinkedSpellEffect.
   */
  static async #openSpellFoundryEffect(event, target) {
    const index = Number(target.dataset.index);
    const effectId = await ensureLinkedSpellEffect(this.item, index);
    const effect = getSpellEffectTemplate(this.item, effectId);
    effect?.sheet.render(true);
  }

  static async #addCombinedSchoolOverride(event, target) {
    await this.#addArrayEntry('combinedSchoolOverrides', {
      combinedSchool: 'stormancy', baseFormula: '0', attributeBonuses: [], skillBonuses: [],
    });
  }

  static async #addManaCostReduction(event, target) {
    await this.#addArrayEntry('manaCostReductions', {
      spellType: 'simple', school: 'fire', percent: 0, flatFormula: '0', allowBelowOne: false,
    });
  }

  static async #addApCostReduction(event, target) {
    await this.#addArrayEntry('apCostReductions', {
      spellType: 'simple', school: 'fire', flatFormula: '0',
    });
  }

  static async #addMovementBonus(event, target) {
    const entry = { movementType: 'all', bonus: 0 };
    // mode/unlocked only exist on Species' schema - see data/species.mjs.
    if (this.item.type === 'species') {
      entry.mode = 'bonus';
      entry.unlocked = false;
    }
    await this.#addArrayEntry('movementBonuses', entry);
  }

  static async #addChargeBonus(event, target) {
    await this.#addArrayEntry('chargeBonuses', { resource: 'meditation', bonusType: 'flat', bonus: 0 });
  }

  static async #addAttributeMaxModifier(event, target) {
    await this.#addArrayEntry('attributeMaxModifiers', { attribute: 'str', operation: 'add', value: 1 });
  }

  /** @private */
  static async #addSkillChoice(event, target) {
    await this.#addArrayEntry('skillChoices', { label: '', count: 1, pool: 'weapons', exclude: '', newOnly: false, grantLevel: 1, levelBonus: 0, fpDouble: false, fpExtra: 0, chosen: [] });
  }

  static async #addFpGainBonus(event, target) {
    await this.#addArrayEntry('fpGainBonuses', { skill: 'axe', bonusType: 'positive', amount: 0, allowZero: false });
  }

  /**
   * The Elementarist ability's own specialization list on Species/Talent
   * (see data/species.mjs and data/talent.mjs's identical
   * elementalSpecializations field, helpers/elementalChargeEffects.mjs) - a
   * plain array of simpleMagicSchools keys, same shape as
   * #addCreatureCategory above.
   * @private
   */
  static async #addElementalSpecialization(event, target) {
    await this.#addArrayEntry('elementalSpecializations', 'fire');
  }

  /**
   * Class's own version of #addElementalSpecialization above - a
   * {school, minLevel} entry (data/class.mjs#elementalSpecializations)
   * rather than a plain string, since a Class-granted specialization is
   * gated by the actor's level.
   * @private
   */
  static async #addClassElementalSpecialization(event, target) {
    await this.#addArrayEntry('elementalSpecializations', { school: 'fire', minLevel: 1 });
  }

  /**
   * The Technique sheet's own Activate/Deactivate (or Prime/Cancel) button
   * - see helpers/technique-rolls.mjs#activateTechnique. A no-op if this
   * Item isn't actually owned by an Actor (nothing to spend AP/Mana from).
   */
  static async #activateTechnique(event, target) {
    if (!this.item.actor) return ui.notifications.warn(game.i18n.localize('SKSK.Technique.NotOwned'));
    await activateTechnique(this.item.actor, this.item);
  }

  /**
   * Open a Technique's own linked ActiveEffect (bound the first time it's
   * activated - see helpers/technique-rolls.mjs#ensureLinkedEffect) in
   * Foundry's native effect config sheet.
   */
  static async #openTechniqueEffect(event, target) {
    // The effect already bound to the actor (after the first activation),
    // else the template kept on the Technique item itself - editable even
    // before the Technique is owned or ever activated.
    const effect = openableTechniqueEffect(this.item) ?? await ensureTechniqueTemplate(this.item);
    effect.sheet.render(true);
  }

  /** @private */
  static async #addTechniqueStatusEffect(event, target) {
    await this.#addArrayEntry('effectStatusEffects', { statusId: '', stacks: 1 });
  }

  /** @private */
  static async #addTechniqueTestSkill(event, target) {
    await this.#addArrayEntry('effectSavingThrowTestSkills', 'axe');
  }

  /**
   * The Properties tab's "Elements" button - opens apps/
   * soul-path-elements-dialog.mjs's checkbox-list window.
   */
  static #openSoulPathElementsDialog(event, target) {
    new SKSKSoulPathElementsDialog(this.item).render(true);
  }

  static async #addPathAbility(event, target) {
    await this.#addArrayEntry('pathAbilities', {
      name: '', description: '', type: 'passive', apCost: 0, manaCost: 0, durationRounds: 1, cooldownRounds: 0,
    });
  }

  static async #addBreakthrough(event, target) {
    const stage = target.dataset.stage;
    await this.#addArrayEntry(stage, {
      name: '', description: '', cost: 0, difficulty: 0, mode: 'once',
    });
  }

  /**
   * A Path Ability's own Activate/Deactivate button - see helpers/
   * soulPathRolls.mjs#togglePathAbility. A no-op if this Item isn't owned
   * by an Actor (nothing to spend AP/Mana from).
   */
  static async #togglePathAbility(event, target) {
    if (!this.item.actor) return ui.notifications.warn(game.i18n.localize('SKSK.Technique.NotOwned'));
    await togglePathAbility(this.item.actor, this.item, Number(target.dataset.index));
  }

  /**
   * A Class/Species ability's own Activate/Deactivate button - see
   * helpers/abilityRolls.mjs#toggleClassSpeciesAbility. A no-op if this
   * Item isn't owned by an Actor (nothing to spend AP/Mana from).
   */
  static async #toggleClassSpeciesAbility(event, target) {
    if (!this.item.actor) return ui.notifications.warn(game.i18n.localize('SKSK.Technique.NotOwned'));
    await toggleClassSpeciesAbility(this.item.actor, this.item, Number(target.dataset.index));
  }

  /**
   * A Talent's own single-ability Activate/Deactivate button - see
   * helpers/abilityRolls.mjs#toggleTalentAbility. A no-op if this Item
   * isn't owned by an Actor.
   */
  static async #toggleTalentAbility(event, target) {
    if (!this.item.actor) return ui.notifications.warn(game.i18n.localize('SKSK.Technique.NotOwned'));
    await toggleTalentAbility(this.item.actor, this.item);
  }

  /**
   * Open a Path Ability's own linked ActiveEffect (bound the first time it
   * unlocks/activates) in Foundry's native effect config sheet.
   */
  static async #openPathAbilityEffect(event, target) {
    const index = Number(target.dataset.index);
    const effectId = this.item.system.pathAbilities?.[index]?.effectId;
    const effect = effectId ? this.item.actor?.effects.get(effectId) : null;
    if (!effect) return ui.notifications.warn(game.i18n.localize('SKSK.SoulPath.NoEffectYet'));
    effect.sheet.render(true);
  }

  /**
   * Open a Durchbruch (breakthrough) entry's own linked ActiveEffect (bound
   * on its first completion) in Foundry's native effect config sheet.
   */
  static async #openBreakthroughEffect(event, target) {
    const stage = target.dataset.stage;
    const index = Number(target.dataset.index);
    const effectId = this.item.system[stage]?.[index]?.effectId;
    const effect = effectId ? this.item.actor?.effects.get(effectId) : null;
    if (!effect) return ui.notifications.warn(game.i18n.localize('SKSK.SoulPath.NoEffectYet'));
    effect.sheet.render(true);
  }

  /**
   * Recompute this Weapon/Armor's propertyOverrides array from the current
   * checked/value state of every property switch in the Property Overrides
   * section - a switch checked when the property isn't naturally granted
   * (by this item's Material + Model alone) becomes an "add" override;
   * unchecked when it IS naturally granted becomes a "remove" override; a
   * checked switch whose coupled Requirement/Range value differs from the
   * natural one becomes an "add" override carrying the new value. A switch
   * left matching the natural state needs no override entry at all - see
   * helpers/properties.mjs#computeEffectiveProperties.
   * @param {Event} event  A "change" event bubbled up from the section.
   * @private
   */
  async #onPropertyOverrideChange(event) {
    event.stopPropagation();
    const item = this.item;
    const isWeapon = item.type === 'weapon';
    // Cloth never has a real Model (see data/armor.mjs#prepareDerivedData) -
    // mirrored here so a stale system.model left over from before a switch
    // to Cloth can't leak a Model's properties into this recompute either.
    const model = isWeapon ? getWeaponModel(item.system.model)
      : (item.system.armorType === 'cloth' ? null : getArmorModel(item.system.model));
    const natural = new Map(
      computeEffectiveProperties({ material: item.system.material, propertyOverrides: [] }, model)
        .map(e => [e.property, e])
    );

    const section = event.currentTarget;
    const overrides = [];
    for (const toggle of section.querySelectorAll('.property-override-toggle')) {
      const key = toggle.dataset.property;
      const def = CONFIG.SKSK.modelProperties[key];
      const valueInput = section.querySelector(`.property-override-value[data-property="${key}"]`);
      const value = valueInput ? Number(valueInput.value) || 0 : 0;
      const formula = (section.querySelector(`.property-override-formula[data-property="${key}"]`)?.value ?? '').trim();
      const attributes = [...section.querySelectorAll(`.property-override-attr[data-property="${key}"]`)]
        .filter(box => box.checked).map(box => box.dataset.attribute);
      const isNatural = natural.has(key);
      const naturalEntry = natural.get(key);
      const hasNumber = def?.hasRequirement || def?.hasRange || def?.hasApCost || def?.hasLevel;
      const differs = (hasNumber && value !== (naturalEntry?.value ?? 0))
        || (def?.hasFormula && formula !== (naturalEntry?.formula ?? ''))
        || (def?.hasAttributes && attributes.join() !== (naturalEntry?.attributes ?? []).join());
      if (toggle.checked && !isNatural) {
        overrides.push({ property: key, mode: 'add', value, formula, attributes });
      } else if (!toggle.checked && isNatural) {
        overrides.push({ property: key, mode: 'remove', value: 0, formula: '', attributes: [] });
      } else if (toggle.checked && isNatural && differs) {
        overrides.push({ property: key, mode: 'add', value, formula, attributes });
      }
    }
    await item.update({ 'system.propertyOverrides': overrides });
  }

  /**
   * Append a blank entry to an array nested inside one element of a
   * top-level array-valued system field, e.g. a saving throw's
   * attributeBonuses/skillBonuses.
   * @param {string} parentField  The top-level system field, e.g. "savingThrows".
   * @param {number} parentIndex  Index of the element within that array.
   * @param {string} childField   The nested array field on that element.
   * @param {object} entry        The blank entry to append.
   * @private
   */
  async #addNestedArrayEntry(parentField, parentIndex, childField, entry) {
    const parent = foundry.utils.deepClone(this.item.system[parentField] ?? []);
    const child = foundry.utils.deepClone(parent[parentIndex]?.[childField] ?? []);
    child.push(entry);
    parent[parentIndex][childField] = child;
    await this.item.update({ [`system.${parentField}`]: parent });
  }

  static async #addSavingThrowAttributeBonus(event, target) {
    const parentIndex = Number(target.dataset.index);
    await this.#addNestedArrayEntry('savingThrows', parentIndex, 'attributeBonuses', {
      attribute: 'wil', useModifier: true, formula: '@value',
    });
  }

  static async #addSavingThrowSkillBonus(event, target) {
    const parentIndex = Number(target.dataset.index);
    await this.#addNestedArrayEntry('savingThrows', parentIndex, 'skillBonuses', {
      skill: 'magicControl', formula: '@value', skillGroup: '', skillRank: 1,
    });
  }

  static async #addSavingThrowTestSkill(event, target) {
    const parentIndex = Number(target.dataset.index);
    await this.#addNestedArrayEntry('savingThrows', parentIndex, 'testSkills', 'stealth');
  }

  static async #addDamageAttributeBonus(event, target) {
    const parentIndex = Number(target.dataset.index);
    await this.#addNestedArrayEntry('damages', parentIndex, 'attributeBonuses', {
      attribute: 'str', useModifier: true, formula: '@value',
    });
  }

  static async #addDamageSkillBonus(event, target) {
    const parentIndex = Number(target.dataset.index);
    await this.#addNestedArrayEntry('damages', parentIndex, 'skillBonuses', {
      skill: 'axe', formula: '@value',
    });
  }

  static async #addCombinedSchoolOverrideAttributeBonus(event, target) {
    const parentIndex = Number(target.dataset.index);
    await this.#addNestedArrayEntry('combinedSchoolOverrides', parentIndex, 'attributeBonuses', {
      attribute: 'wil', useModifier: true, formula: '@value',
    });
  }

  static async #addCombinedSchoolOverrideSkillBonus(event, target) {
    const parentIndex = Number(target.dataset.index);
    await this.#addNestedArrayEntry('combinedSchoolOverrides', parentIndex, 'skillBonuses', {
      skill: 'magicControl', formula: '@value',
    });
  }

  /**
   * Remove an entry from an array nested inside one element of a
   * top-level array-valued system field (the counterpart to
   * #addNestedArrayEntry above).
   * @param {PointerEvent} event   The originating click event.
   * @param {HTMLElement} target   The capturing HTML element, carrying
   *                               data-parent-field, data-parent-index,
   *                               data-field and data-index.
   * @private
   */
  static async #removeNestedArrayEntry(event, target) {
    const { parentField, parentIndex, field, index } = target.dataset;
    const parent = foundry.utils.deepClone(this.item.system[parentField] ?? []);
    const child = foundry.utils.deepClone(parent[Number(parentIndex)]?.[field] ?? []);
    child.splice(Number(index), 1);
    parent[Number(parentIndex)][field] = child;
    await this.item.update({ [`system.${parentField}`]: parent });
  }

  /**
   * Create a new Active Effect scoped to a specific ability.
   * @param {PointerEvent} event   The originating click event.
   * @param {HTMLElement} target   The capturing HTML element, carrying data-index.
   * @private
   */
  static async #addAbilityEffect(event, target) {
    const index = Number(target.dataset.index);
    await this.item.createEmbeddedDocuments('ActiveEffect', [{
      name: game.i18n.format('DOCUMENT.New', { type: game.i18n.localize('DOCUMENT.ActiveEffect') }),
      img: 'icons/svg/aura.svg',
      origin: this.item.uuid,
      'flags.sksk.abilityIndex': index,
    }]);
  }
}
