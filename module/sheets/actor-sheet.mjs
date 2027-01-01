const { HandlebarsApplicationMixin } = foundry.applications.api;
const { DocumentSheetV2 } = foundry.applications.api;
import { getReplacedTalentIds } from '../helpers/talentReplacement.mjs';
import {
  onManageActiveEffect,
  prepareActiveEffectCategories,
} from '../helpers/effects.mjs';
import {
  evaluateSkillFormula, computeSkillBonusTotals, getActorSkillLevel, isActorSkillUnlocked, getSkillStacks,
  getNextLevelPoints, getSkillTrainingLimit,
} from '../helpers/skills.mjs';
import { rollSkillFromSheet } from '../helpers/skillRolls.mjs';
import {
  getAttributePointButtons, addAttributePoint, resetAttributePoints, getTalentSlotSummary, clampStartValue,
  getNpcPlanRows, setAttributePlanEntry,
} from '../helpers/attributePoints.mjs';
import { getAbilityStatus } from '../helpers/abilityList.mjs';
import {
  getVisibleAttributeBonusDropdowns, getResolvedAttributeBonuses, chooseAttributeBonus,
  resetAttributeBonusChoice, resetAllAttributeBonusChoices, applyPendingAutoGrants,
} from '../helpers/attributeBonuses.mjs';
import {
  getAttributeMaxBreakdown, getAttributeUnlimitedBonusBreakdown, getAttributeBaseBonusBreakdown,
  getAttributeSpecialBonusBreakdown, getAttributeModifierBonusBreakdown, computePassivePerception,
  computeSpecialAttributeBonus, computeModifierAttributeBonus,
} from '../helpers/attributes.mjs';
import {
  decorateSpellForDisplay,
} from '../helpers/spells.mjs';
import { computeMovementSpeeds, getActorSizeCategory } from '../helpers/movement.mjs';
import { computeCarriedWeight, computeMaxCarryWeight } from '../helpers/inventory.mjs';
import { getClassAbilityLevels, actorHasAdvancedClass } from '../helpers/abilities.mjs';
import { evaluateConditions } from '../helpers/conditions.mjs';
import {
  isAbilityChosen, isOptionEntry, getAbilityUnlockLevel, getChoiceLabel, openAbilityChoice, isAbilityAvailable,
} from '../helpers/abilityChoice.mjs';
import { getActorPatrons, getEffectiveClassPatron, getClassPactPartner, isPatronSkill, getWorldDeities } from '../helpers/religion.mjs';
import { getAttributeRollFloor, raiseRollToFloor, floorNoteHTML } from '../helpers/attributeFloor.mjs';
import { getLifeBreakdown, getNegativeLifeBreakdown } from '../helpers/life.mjs';
import { getManaBreakdown } from '../helpers/mana.mjs';
import { getBarrierTotal, renderBarrierTooltip } from '../helpers/barrier.mjs';
import { daysToBreakdown, applyPendingLongevityGrowth, adjustLongevity, resetLongevityToFull } from '../helpers/longevity.mjs';
import { getArmorClassBreakdown, getMagicResistanceBreakdown, computeArmorPieceBonus, computeWeaponDamageReductionComponents, computeMagicDamageReductionComponents } from '../helpers/defense.mjs';
import { isDurabilityEnabled } from '../helpers/materials.mjs';
import { isSurvivalActive, getSurvivalProfile, isDehydrated, eatFromItem, drinkFromItem } from '../helpers/survival.mjs';
import { SKSKSurvivalConfig } from '../apps/survival-config.mjs';
import { prepareElementalChargeSlots, consumeElementalCharge } from '../helpers/elementalCharges.mjs';
import { prepareRuneSlots, useRune, isRunesEnabled } from '../helpers/runes.mjs';
import { isSpellbookEnabled, prepareSpellbook, writeSpell, castFromSpellbook } from '../helpers/spellbook.mjs';
import { computeWeaponAttackBonus } from '../helpers/attackRolls.mjs';
import { addHandSwitchInfo, toggleHeldOneHanded } from '../helpers/weaponProperties.mjs';
import { addMultiAttackInfo, toggleMultiAttack } from '../helpers/weaponSeries.mjs';
import { getToolbarAvailability } from '../helpers/toolbar.mjs';
import { getCombatStrengthDisplay } from '../helpers/combatStrength.mjs';
import { renderBreakdownHtml } from '../helpers/tooltips.mjs';
import {
  rollMartialArtsAttack, rollRegeneration, rollMeditation, promptMultiRoll, rollAdrenalin, useMove, useDodge, useItem, useShapeshifting,
  postActionChatCard, hasEnoughActionPoints, hasEnoughReactionPoints, spendActionPoints, spendReactionPoints,
} from '../helpers/actions.mjs';
import { castSpellFromSheet, setSpellSustaining } from '../helpers/spell-rolls.mjs';
import { captureScrollPositions, restoreScrollPositions } from '../helpers/scrollPreservation.mjs';
import { SKSKRestDialog } from '../apps/rest-dialog.mjs';
import { SKSKTrainingDialog } from '../apps/training-dialog.mjs';
import { SKSKReligionDialog } from '../apps/religion-dialog.mjs';
import { SKSKSummoningDialog } from '../apps/summoning-dialog.mjs';
import { SKSKTotemDialog } from '../apps/totem-dialog.mjs';
import { SKSKCompanionDialog } from '../apps/companion-dialog.mjs';
import { chooseTalentSkills, chooseTalentElement, chooseTalentCharges, chooseTalentChoiceSlot, chooseThirdClass } from '../helpers/talentChoices.mjs';
import { collectActorLanguages, listLanguageChoiceItems, chooseLanguages } from '../helpers/languages.mjs';
import { adoptClassAbility } from '../helpers/classAbilityCopy.mjs';
import { SKSKSourceDialog } from '../apps/source-dialog.mjs';
import { SKSKProductionFpDialog } from '../apps/production-fp-dialog.mjs';
import { SKSKLehrenDialog } from '../apps/lehren-dialog.mjs';
import {
  grantInspirationDie, consumeInspirationCharge, rollOwnInspirationDie, rollGrantedInspirationDie,
} from '../helpers/inspiration.mjs';
import { copyEffectKeyToClipboard } from '../helpers/effectKeyReference.mjs';
import { formatRollCardHeading } from '../helpers/rollCard.mjs';
import { renderRerollButton, wrapRerollIcons } from '../helpers/luck.mjs';
import { renderAttributeRerollButton } from '../helpers/attributeReroll.mjs';
import { SKSKMassKillDialog } from '../apps/mass-kill-dialog.mjs';
import { SKSKMartialArtsAttacksDialog } from '../apps/martial-arts-attacks-dialog.mjs';
import { SKSKCustomResourceManaAlternativeDialog } from '../apps/custom-resource-mana-alternative-dialog.mjs';
import { SKSKTechniqueDialog } from '../apps/technique-dialog.mjs';
import { SKSKActionsDialog } from '../apps/actions-dialog.mjs';
import { SKSKManualDamageDialog } from '../apps/manual-damage-dialog.mjs';
import { openShapeshiftDialog } from '../helpers/shapeshift.mjs';
import { getShape } from '../helpers/shapeRules.mjs';
import {
  getSoulPathItem, isPathAbilityVisible, getPathAbilityStatusLabel, getPathAbilityActionLabel,
  isBreakthroughUnlocked, isBreakthroughAttemptable, getBreakthroughEffectiveValues,
  attemptBreakthrough, togglePathAbility,
} from '../helpers/soulPathRolls.mjs';
import {
  getAbilityActionLabel, useOnceAbility,
} from '../helpers/abilityRolls.mjs';
import {
  readAbility, listChargeAbilities, getChargeState, changeCharges, describeRecovery, isAbilitySuperseded,
} from '../helpers/abilityCharges.mjs';
import {
  getStatusEffectDefinitions, getStatusStacks, increaseStatusStacks, decreaseStatusStacks, applyD20Malus,
  getStatusEffect, getStatusInstances, getStatusInstancesTotal, addStatusInstance, applyCauterization,
  getAdrenalinDamage, setRestrainedConfig, attemptRestrainedEscapeManual, setStatusStacks,
  setStatusIgnoreSpecialBonus, isActorsOwnTurn,
} from '../helpers/statusEffects.mjs';
import { wrapCriticalBlock, chooseGenericRollMode, evaluateD20WithMode } from '../helpers/criticalRolls.mjs';
import { recommendRollMode } from '../helpers/rollRecommendation.mjs';
import { grantSkillUsageFp, formatSkillFpGrantLine, tradeSoulPowerForFp } from '../helpers/skillFp.mjs';
import { computeAttributeRollCost } from '../helpers/skillRollCost.mjs';
import {
  BLOODLINE_CAPACITY, maxShareFor, usedCapacity, currentAbilityTexts, findExclusiveConflicts, normalizeShare, lineTier, purityWarning,
} from '../helpers/bloodlines.mjs';
import { completeFormData } from '../helpers/formArrays.mjs';
import { ROLL_DRAGGABLE_SELECTOR, buildRollDragData, getAttributeRollFormulas } from '../helpers/macroRolls.mjs';

/**
 * Schema paths (relative to system.*) whose value input accepts the "+N"/
 * "-N" relative-adjustment syntax on the resources sidebar and is clamped
 * to [0, the field's own computed max] - see #normalizeResourceInput.
 * Barrier is intentionally excluded: it has no max (unbounded).
 */
const CLAMPED_RESOURCE_KEYS = [
  'life', 'negativeLife', 'mana', 'actionPoints', 'reactionPoints',
  'meditationCharges', 'regenerationCharges', 'inspirationCharges', 'adrenalinCharges', 'luckCharges',
];

/**
 * The General tab Overview sub-tab's fixed (non-user-editable) general
 * resources - see helpers/generalResources.mjs. requiredSkill (if any) must
 * reach level 1 before the resource shows up at all (locked otherwise).
 */
const GENERAL_RESOURCES = [
  { key: 'meditationCharges', label: 'SKSK.GeneralResource.Meditation' },
  { key: 'regenerationCharges', label: 'SKSK.GeneralResource.Regeneration' },
  { key: 'inspirationCharges', label: 'SKSK.GeneralResource.Inspiration', requiredSkill: 'inspiration' },
  { key: 'adrenalinCharges', label: 'SKSK.GeneralResource.Adrenalin', requiredSkill: 'adrenalin' },
  { key: 'luckCharges', label: 'SKSK.GeneralResource.Luck', requiredSkill: 'luck' },
];

/**
 * Extend the basic ActorSheet with some very simple modifications
 * @extends {DocumentSheetV2}
 * @mixes {HandlebarsApplication}
 */
export class SKSKActorSheet extends HandlebarsApplicationMixin(DocumentSheetV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ['sksk', 'sheet', 'actor'],
    position: { width: 600, height: "auto" },
    form: {
      submitOnChange: true
    },
    // Appended to DocumentSheetV2's own window.controls (Configure Sheet/
    // Configure Ownership) - Foundry merges these arrays across the
    // inheritance chain rather than replacing them, so this shows up
    // alongside those in the same "..." header menu next to Copy Document
    // UUID.
    window: {
      controls: [
        {
          icon: 'fa-solid fa-circle-user',
          label: 'SKSK.SheetLabels.ConfigureToken',
          action: 'configureToken',
        },
      ],
    },
    actions: {
      editItem: SKSKActorSheet.#editItem,
      chooseAbilityOptions: SKSKActorSheet.#chooseAbilityOptions,
      createItem: SKSKActorSheet.#createItem,
      toggleCreateItemMenu: SKSKActorSheet.#toggleCreateItemMenu,
      toggleSpellSustaining: SKSKActorSheet.#toggleSpellSustaining,
      toggleSpellFavorite: SKSKActorSheet.#toggleSpellFavorite,
      consumeElementalCharge: SKSKActorSheet.#consumeElementalCharge,
      useRune: SKSKActorSheet.#useRune,
      writeSpellbook: SKSKActorSheet.#writeSpellbook,
      castSpellbook: SKSKActorSheet.#castSpellbook,
      deleteItem: SKSKActorSheet.#deleteItem,
      eatFood: SKSKActorSheet.#eatFood,
      drinkWater: SKSKActorSheet.#drinkWater,
      openSurvivalConfig: SKSKActorSheet.#openSurvivalConfig,
      create: SKSKActorSheet.#onEffectAction,
      edit: SKSKActorSheet.#onEffectAction,
      delete: SKSKActorSheet.#onEffectAction,
      toggle: SKSKActorSheet.#onEffectAction,
      roll: SKSKActorSheet.#onRoll,
      rollSkill: SKSKActorSheet.#rollSkill,
      addResource: SKSKActorSheet.#addResource,
      removeResource: SKSKActorSheet.#removeResource,
      addAdditionalData: SKSKActorSheet.#addAdditionalData,
      removeAdditionalData: SKSKActorSheet.#removeAdditionalData,
      openMartialArtsAttacksDialog: SKSKActorSheet.#openMartialArtsAttacksDialog,
      openCustomResourceManaAlternativeDialog: SKSKActorSheet.#openCustomResourceManaAlternativeDialog,
      rollMartialArtsAttack: SKSKActorSheet.#rollMartialArtsAttack,
      rollRegeneration: SKSKActorSheet.#rollRegeneration,
      rollMeditation: SKSKActorSheet.#rollMeditation,
      rollAdrenalin: SKSKActorSheet.#rollAdrenalin,
      grantInspiration: SKSKActorSheet.#grantInspiration,
      rollGrantedInspiration: SKSKActorSheet.#rollGrantedInspiration,
      useMove: SKSKActorSheet.#useMove,
      useDodge: SKSKActorSheet.#useDodge,
      useItem: SKSKActorSheet.#useItem,
      useShapeshifting: SKSKActorSheet.#useShapeshifting,
      toggleHeldOneHanded: SKSKActorSheet.#toggleHeldOneHanded,
      toggleMultiAttack: SKSKActorSheet.#toggleMultiAttack,
      openActionsDialog: SKSKActorSheet.#openActionsDialog,
      openRestDialog: SKSKActorSheet.#openRestDialog,
      openTrainingDialog: SKSKActorSheet.#openTrainingDialog,
      openMassKillDialog: SKSKActorSheet.#openMassKillDialog,
      openReligionDialog: SKSKActorSheet.#openReligionDialog,
      openSummoningDialog: SKSKActorSheet.#openSummoningDialog,
      openTotemDialog: SKSKActorSheet.#openTotemDialog,
      openCompanionDialog: SKSKActorSheet.#openCompanionDialog,
      chooseLanguages: SKSKActorSheet.#chooseLanguages,
      chooseTalentSkills: SKSKActorSheet.#chooseTalentSkills,
      chooseTalentElement: SKSKActorSheet.#chooseTalentElement,
      chooseTalentCharges: SKSKActorSheet.#chooseTalentCharges,
      chooseTalentChoiceSlot: SKSKActorSheet.#chooseTalentChoiceSlot,
      chooseThirdClass: SKSKActorSheet.#chooseThirdClass,
      adoptClassAbility: SKSKActorSheet.#adoptClassAbility,
      openSourceDialog: SKSKActorSheet.#openSourceDialog,
      openProductionFpDialog: SKSKActorSheet.#openProductionFpDialog,
      openLehrenDialog: SKSKActorSheet.#openLehrenDialog,
      toggleHeaderToolbar: SKSKActorSheet.#toggleHeaderToolbar,
      openManualDamageDialog: SKSKActorSheet.#openManualDamageDialog,
      openShapeshiftDialog: SKSKActorSheet.#openShapeshiftDialog,
      openTechniqueDialog: SKSKActorSheet.#openTechniqueDialog,
      grantPassivePerceptionFp: SKSKActorSheet.#grantPassivePerceptionFp,
      increaseStatusStack: SKSKActorSheet.#increaseStatusStack,
      decreaseStatusStack: SKSKActorSheet.#decreaseStatusStack,
      adjustLongevity: SKSKActorSheet.#adjustLongevity,
      resetLongevity: SKSKActorSheet.#resetLongevity,
      applyRestrained: SKSKActorSheet.#applyRestrained,
      toggleStatusEffect: SKSKActorSheet.#toggleStatusEffect,
      addStatusInstance: SKSKActorSheet.#addStatusInstance,
      applyCauterization: SKSKActorSheet.#applyCauterization,
      attemptRestrainedEscape: SKSKActorSheet.#attemptRestrainedEscape,
      toggleIgnoreSpecialBonus: SKSKActorSheet.#toggleIgnoreSpecialBonus,
      editAttributeValue: SKSKActorSheet.#editAttributeValue,
      editDurability: SKSKActorSheet.#editDurability,
      addAttributePoint: SKSKActorSheet.#addAttributePoint,
      resetAttributePoints: SKSKActorSheet.#resetAttributePoints,
      clearAttributePlan: SKSKActorSheet.#clearAttributePlan,
      resetAttributeBonus: SKSKActorSheet.#resetAttributeBonus,
      resetAllAttributeBonuses: SKSKActorSheet.#resetAllAttributeBonuses,
      configureToken: SKSKActorSheet.#configureToken,
      attemptBreakthrough: SKSKActorSheet.#attemptBreakthrough,
      togglePathAbility: SKSKActorSheet.#togglePathAbility,
      useAbilityCharge: SKSKActorSheet.#useAbilityCharge,
      adjustAbilityCharge: SKSKActorSheet.#adjustAbilityCharge,
      openPathAbilityEffect: SKSKActorSheet.#openPathAbilityEffect,
      openBreakthroughEffect: SKSKActorSheet.#openBreakthroughEffect,
      createSoulPath: SKSKActorSheet.#createSoulPath,
      editSoulPath: SKSKActorSheet.#editSoulPath,
      deleteSoulPath: SKSKActorSheet.#deleteSoulPath,
      tradeSoulPower: SKSKActorSheet.#tradeSoulPower,
    },
    // Drop target for assigning existing Items (of any type) to this actor
    // by dragging them from the sidebar, a compendium, or another sheet.
    dragDrop: [{ dragSelector: null, dropSelector: null }],
  };

  /** @override */
  static TABS = {
    primary: {
      tabs: [
        { id: "general", label: "SKSK.SheetLabels.General" },
        { id: "items", label: "Items" },
        { id: "abilities", label: "SKSK.SheetLabels.Abilities" },
        { id: "skills", label: "SKSK.SheetLabels.Skills" },
        { id: "spells", label: "SKSK.SheetLabels.Spells" },
        { id: "effects", label: "SKSK.SheetLabels.Effects" },
        // Only rendered/shown once unlocked - see _configureRenderParts/
        // _prepareContext (same soulforce level 5 / soulPowerResourceEnabled
        // condition already used for the Soul Power resource itself).
        { id: "soulPath", label: "SKSK.SoulPath.TabLabel" },
        // NPC + GM only: where an NPC's attribute points go (see helpers/attributePoints.mjs).
        { id: "attributesPlan", label: "SKSK.AttributePoints.TabLabel" },
        { id: "gm", label: "SKSK.SheetLabels.GM" },
      ],
      initial: "general",
    },
    // Sub-tabs shown inside the Soul Path tab, one per progression stage -
    // hardcoded rather than derived from CONFIG.SKSK for the same reason as
    // skillCategories/spellSimpleSchools above (static fields evaluate
    // before CONFIG.SKSK is populated).
    soulPathStages: {
      tabs: [
        { id: "sammlung", label: "SKSK.SoulPath.Stage.Sammlung" },
        { id: "staerkung", label: "SKSK.SoulPath.Stage.Staerkung" },
        { id: "kristallisierung", label: "SKSK.SoulPath.Stage.Kristallisierung" },
        { id: "erwachen", label: "SKSK.SoulPath.Stage.Erwachen" },
        { id: "aufstieg", label: "SKSK.SoulPath.Stage.Aufstieg" },
      ],
      initial: "sammlung",
    },
    // Sub-tabs shown inside the General tab - Character (formerly its own
    // top-level tab) alongside the General tab's pre-existing content, now
    // named Overview. (The Actions have their own window, opened from the
    // TopBar - see apps/actions-dialog.mjs.)
    generalSections: {
      tabs: [
        { id: "overview", label: "SKSK.General.Overview" },
        { id: "character", label: "SKSK.SheetLabels.Character" },
      ],
      initial: "overview",
    },
    // Sub-tabs shown inside the General tab's Character section.
    characterSections: {
      tabs: [
        { id: "data", label: "SKSK.CharacterSection.Data" },
        { id: "biography", label: "SKSK.CharacterSection.Biography" },
        // Character-only (see character.hbs's own {{#unless isNpc}} guard
        // around both this tab's nav link and its section) - see
        // helpers/longevity.mjs.
        { id: "longevity", label: "SKSK.SheetLabels.Longevity" },
      ],
      initial: "data",
    },
    // Sub-tabs shown inside the Skills tab; one per CONFIG.SKSK.skills
    // category. Hardcoded (rather than derived from CONFIG.SKSK) because
    // static class fields evaluate before the init hook populates CONFIG.SKSK.
    skillCategories: {
      tabs: [
        { id: "weapons", label: "SKSK.SkillCategory.Weapons" },
        { id: "armors", label: "SKSK.SkillCategory.Armors" },
        { id: "production", label: "SKSK.SkillCategory.Production" },
        { id: "rogue", label: "SKSK.SkillCategory.Rogue" },
        { id: "magicSchools", label: "SKSK.SkillCategory.MagicSchools" },
        { id: "magic", label: "SKSK.SkillCategory.Magic" },
        { id: "fighter", label: "SKSK.SkillCategory.Fighter" },
        { id: "misc", label: "SKSK.SkillCategory.Misc" },
        { id: "attribute", label: "SKSK.SkillCategory.Attribute" },
        { id: "resistances", label: "SKSK.SkillCategory.Resistances" },
        { id: "weaknesses", label: "SKSK.SkillCategory.Weaknesses" },
        { id: "immunity", label: "SKSK.SkillCategory.Immunity" },
        { id: "absorb", label: "SKSK.SkillCategory.Absorb" },
        { id: "special", label: "SKSK.SkillCategory.Special" },
      ],
      initial: "weapons",
    },
    // Top-level sub-tabs shown inside the Spells tab, one per spell type.
    // Vertical along the left edge (see .spell-type-tabs in the stylesheet)
    // since there are only 4 - unlike the school/category tabs below,
    // which get a horizontal wrapping row like the Skills tab's categories.
    spellTypes: {
      tabs: [
        { id: "simple", label: "SKSK.Spell.Type.Simple" },
        { id: "advanced", label: "SKSK.Spell.Type.Advanced" },
        { id: "combined", label: "SKSK.Spell.Type.Combined" },
        { id: "systemless", label: "SKSK.Spell.Type.Systemless" },
      ],
      initial: "simple",
    },
    // Second-level sub-tabs, one set per spell type; only the set matching
    // the active spellTypes tab is ever visible. Hardcoded rather than
    // derived from CONFIG.SKSK for the same reason as skillCategories above.
    spellSimpleSchools: {
      tabs: [
        { id: "fire", label: "SKSK.Skill.MagicSchool.Fire" },
        { id: "water", label: "SKSK.Skill.MagicSchool.Water" },
        { id: "earth", label: "SKSK.Skill.MagicSchool.Earth" },
        { id: "air", label: "SKSK.Skill.MagicSchool.Air" },
        { id: "life", label: "SKSK.Skill.MagicSchool.Life" },
        { id: "death", label: "SKSK.Skill.MagicSchool.Death" },
        { id: "light", label: "SKSK.Skill.MagicSchool.Light" },
        { id: "nature", label: "SKSK.Skill.MagicSchool.Nature" },
        { id: "dark", label: "SKSK.Skill.MagicSchool.Dark" },
        { id: "trickery", label: "SKSK.Skill.MagicSchool.Trickery" },
      ],
      initial: "fire",
    },
    spellAdvancedSchools: {
      tabs: [
        { id: "martialArts", label: "SKSK.Skill.Weapon.MartialArts" },
        { id: "bardic", label: "SKSK.Skill.MagicSchool.Bardic" },
        { id: "space", label: "SKSK.Skill.MagicSchool.Space" },
        { id: "time", label: "SKSK.Skill.MagicSchool.Time" },
        { id: "blood", label: "SKSK.Skill.MagicSchool.Blood" },
        { id: "divination", label: "SKSK.Skill.MagicSchool.Divination" },
      ],
      initial: "martialArts",
    },
    spellCombinedSchools: {
      tabs: [
        { id: "stormancy", label: "SKSK.Spell.CombinedSchool.Stormancy" },
        { id: "chaomancy", label: "SKSK.Spell.CombinedSchool.Chaomancy" },
        { id: "demomancy", label: "SKSK.Spell.CombinedSchool.Demomancy" },
        { id: "drakomancy", label: "SKSK.Spell.CombinedSchool.Drakomancy" },
        { id: "necromancy", label: "SKSK.Spell.CombinedSchool.Necromancy" },
        { id: "miracles", label: "SKSK.Spell.CombinedSchool.Miracles" },
        { id: "feymancy", label: "SKSK.Spell.CombinedSchool.Feymancy" },
        { id: "geomancy", label: "SKSK.Spell.CombinedSchool.Geomancy" },
        { id: "biomancy", label: "SKSK.Spell.CombinedSchool.Biomancy" },
        { id: "cryomancy", label: "SKSK.Spell.CombinedSchool.Cryomancy" },
        { id: "witchery", label: "SKSK.Spell.CombinedSchool.Witchery" },
      ],
      initial: "stormancy",
    },
    spellSystemlessCategories: {
      tabs: [
        { id: "household", label: "SKSK.Spell.SystemlessCategory.Household" },
        { id: "special", label: "SKSK.Spell.SystemlessCategory.Special" },
        { id: "magicalBody", label: "SKSK.Spell.SystemlessCategory.MagicalBody" },
        { id: "general", label: "SKSK.Spell.SystemlessCategory.General" },
      ],
      initial: "household",
    },
  };

  /** @override */
  static PARTS = {
    header: {
      template: "systems/sksk/templates/actor/parts/header.hbs",
    },
    toolbar: {
      template: "systems/sksk/templates/actor/parts/header-toolbar.hbs",
    },
    elementalChargesBar: {
      template: "systems/sksk/templates/actor/parts/elemental-charges-bar.hbs",
    },
    runesBar: {
      template: "systems/sksk/templates/actor/parts/runes-bar.hbs",
    },
    extrasBar: {
      template: "systems/sksk/templates/actor/parts/extras-bar.hbs",
    },
    resources: {
      template: "systems/sksk/templates/actor/parts/resources.hbs",
    },
    attributes: {
      template: "systems/sksk/templates/actor/parts/attributes.hbs",
    },
    tabs: {
      template: "systems/sksk/templates/actor/parts/tab-navigation.hbs",
    },
    general: {
      template: "systems/sksk/templates/actor/parts/general.hbs",
      scrollable: [""],
    },
    items: {
      template: "systems/sksk/templates/actor/parts/items.hbs",
      scrollable: [""],
    },
    abilities: {
      template: "systems/sksk/templates/actor/parts/abilities.hbs",
      scrollable: [""],
    },
    skills: {
      template: "systems/sksk/templates/actor/parts/skills.hbs",
      scrollable: [""],
    },
    spells: {
      template: "systems/sksk/templates/actor/parts/spells.hbs",
      scrollable: [""],
    },
    effects: {
      template: "systems/sksk/templates/actor/parts/effects.hbs",
      scrollable: [""],
    },
    soulPath: {
      template: "systems/sksk/templates/actor/parts/soul-path.hbs",
      scrollable: [""],
    },
    attributesPlan: {
      template: "systems/sksk/templates/actor/parts/attributes-plan.hbs",
      scrollable: [""],
    },
    gm: {
      template: "systems/sksk/templates/actor/parts/gm.hbs",
      scrollable: [""],
    },
  };

  /** @override */
  _configureRenderParts(options) {
    const parts = super._configureRenderParts(options);
    // Dynamically set templates based on actor type
    const actorType = this.actor.type;

    // Set header template based on actor type
    if (actorType === 'npc') {
      parts.header.template = `systems/sksk/templates/actor/parts/header-npc.hbs`;
      parts.resources.template = `systems/sksk/templates/actor/parts/resources-npc.hbs`;
      // NPCs get the same icon toolbar as Characters, but reduced to Rest/
      // Religion/Lehren only - see templates/actor/parts/header-toolbar.hbs's
      // own isNpc guards.
    } else {
      parts.header.template = `systems/sksk/templates/actor/parts/header.hbs`;
      parts.resources.template = `systems/sksk/templates/actor/parts/resources.hbs`;
    }

    // The GM tab holds background information/switches irrelevant to
    // players - not rendered into the DOM at all for non-GM users (see
    // also _prepareContext, which hides its tab-bar button).
    if (!game.user.isGM) delete parts.gm;
    // The NPC attribute plan is for the GM and only NPCs have it.
    if (!game.user.isGM || actorType !== 'npc') {
      delete parts.attributesPlan;
      if (this.tabGroups?.primary === 'attributesPlan') this.tabGroups.primary = this.constructor.TABS.primary.initial;
    }

    // The Soul Path tab only exists once unlocked - same condition as the
    // Soul Power resource itself (see _prepareGeneral) - not rendered into
    // the DOM at all otherwise (see also _prepareContext, which hides its
    // tab-bar button).
    if (!this.#isSoulPathUnlocked) {
      delete parts.soulPath;
      // If the tab was active and just got revoked (e.g. a GM flips
      // soulPowerResourceEnabled off while the sheet is open), Foundry's
      // own render pipeline tries to restore "soulPath" as the active tab
      // on the freshly-rebuilt DOM and throws since it no longer exists -
      // reset it here, before that pipeline runs, rather than only in
      // _onRender (too late for Foundry's own restoration attempt).
      if (this.tabGroups?.primary === 'soulPath') {
        this.tabGroups.primary = this.constructor.TABS.primary.initial;
      }
    }

    return parts;
  }

  /** @override */
  async _renderFrame(options) {
    const frame = await super._renderFrame(options);
    // Header toolbar toggle - both Character and NPC now carry the
    // "toolbar" PART (see _configureRenderParts; NPCs get a reduced icon
    // set). Foundry's own window.controls array only ever populates the
    // "..." dropdown, never a standalone sibling button, so this button is
    // inserted by hand right before that dropdown's own toggle
    // (this.window.controls - confirmed live to be that exact button
    // element, not the dropdown's contents).
    {
      const button = document.createElement('button');
      button.type = 'button';
      button.classList.add('header-control', 'icon', 'fa-solid', this.#toolbarCollapsed ? 'fa-arrow-down' : 'fa-arrow-up');
      button.dataset.action = 'toggleHeaderToolbar';
      button.dataset.tooltip = game.i18n.localize('SKSK.General.ToggleToolbar');
      button.setAttribute('aria-label', game.i18n.localize('SKSK.General.ToggleToolbar'));
      this.window.controls?.insertAdjacentElement('beforebegin', button);
    }
    // Manual Damage button - opens apps/manual-damage-dialog.mjs, a
    // freeform "enter one or more flat/formula damage amounts + element,
    // then roll and apply" tool independent of any weapon/spell roll (e.g.
    // narrative/environmental damage). Inserted the exact same way as the
    // toolbar toggle above (right before window.controls), immediately
    // after it, so it ends up as that button's own next sibling.
    {
      const button = document.createElement('button');
      button.type = 'button';
      button.classList.add('header-control', 'icon', 'fas', 'fa-heart-crack');
      button.dataset.action = 'openManualDamageDialog';
      button.dataset.tooltip = game.i18n.localize('SKSK.ManualDamage.Title');
      button.setAttribute('aria-label', game.i18n.localize('SKSK.ManualDamage.Title'));
      this.window.controls?.insertAdjacentElement('beforebegin', button);
    }
    // Gestaltwandel (helpers/shapeshift.mjs); shown for the GM, or while shaped - see _onRender.
    {
      const button = document.createElement('button');
      button.type = 'button';
      button.classList.add('header-control', 'icon', 'fas', 'fa-paw', 'sksk-shape-control');
      button.dataset.action = 'openShapeshiftDialog';
      this.window.controls?.insertAdjacentElement('beforebegin', button);
    }
    // Minimized-state attribute-roll bar (Character and NPC both) - a row
    // of compact buttons that stays usable while the sheet is minimized
    // (the ordinary attributes side-tab lives inside .window-content,
    // which the minimize collapse hides - see .minimized-attribute-bar in
    // sksk.css). Inserted once here (right after .window-header, i.e. a
    // sibling of .window-content, never hidden by that collapse) rather
    // than as a PART, since it must survive outside .window-content
    // entirely. Uses the exact same roll formula/attributes as attributes.
    // hbs's own rollable label (see helpers/actions.mjs's generic "roll"
    // action, #onRoll below), just icon-only.
    const bar = document.createElement('div');
    bar.classList.add('minimized-attribute-bar');
    // First button: open the Actions window (apps/actions-dialog.mjs), also usable while minimized.
    {
      const actions = document.createElement('a');
      actions.classList.add('minimized-attribute-button', 'minimized-actions-button');
      actions.dataset.action = 'openActionsDialog';
      actions.dataset.tooltip = game.i18n.localize('SKSK.SheetLabels.Actions');
      actions.setAttribute('aria-label', game.i18n.localize('SKSK.SheetLabels.Actions'));
      const actionsIcon = document.createElement('i');
      actionsIcon.classList.add('fas', 'fa-bolt');
      actions.appendChild(actionsIcon);
      bar.appendChild(actions);
    }
    for (const [key, attribute] of Object.entries(this.actor.system.attributes ?? {})) {
      const button = document.createElement('a');
      button.classList.add('minimized-attribute-button');
      button.dataset.action = 'roll';
      const formulas = getAttributeRollFormulas(this.actor, key);
      button.dataset.roll = formulas.roll;
      button.dataset.rollExcludingSpecial = formulas.rollExcludingSpecial;
      button.dataset.attributeKey = key;
      button.dataset.label = attribute.label;
      button.dataset.tooltip = attribute.label;
      button.setAttribute('aria-label', attribute.label);
      const icon = document.createElement('i');
      icon.classList.add('fas', CONFIG.SKSK.attributeIcons[key] ?? 'fa-dice-d20');
      button.appendChild(icon);
      bar.appendChild(button);
    }
    this.window.header?.insertAdjacentElement('afterend', bar);
    return frame;
  }

  /**
   * Whether the Soul Path tab (and the Soul Power resource) should be
   * visible - Seelenstärke reaching its own max level (5), or the GM tab's
   * own soulPowerResourceEnabled switch being on.
   * @type {boolean}
   */
  get #isSoulPathUnlocked() {
    return getActorSkillLevel(this.actor, 'soulforce') >= 5 || this.actor.system.soulPowerResourceEnabled;
  }

  /**
   * The Actor document managed by this sheet.
   * @type {Actor}
   */
  get actor() {
    return this.document;
  }

  constructor(...args) {
    super(...args);
    this.#dragDrop = this.#createDragDropHandlers();
  }

  /**
   * The drag-and-drop workflows bound to this sheet.
   * @type {DragDrop[]}
   */
  #dragDrop;

  /**
   * Whether the header's icon toolbar (the "toolbar" PART, Character-only -
   * see #openRestDialog et al.) is currently collapsed - purely a runtime
   * UI preference, not persisted, so every fresh sheet render starts
   * expanded. Toggled by the frame arrow button added in _renderFrame.
   * @type {boolean}
   */
  #toolbarCollapsed = false;

  /**
   * Every scrollable PART's own scrollTop, captured in _preRender and
   * reapplied at the end of _onRender (after every nested tab group has
   * been reactivated) - see helpers/scrollPreservation.mjs for why Foundry's
   * own built-in restoration alone isn't enough here.
   * @type {Map<string, number>}
   */
  #scrollPositions = new Map();

  #createDragDropHandlers() {
    return this.options.dragDrop.map(config => {
      config.permissions = {
        dragstart: () => this.isEditable,
        drop: () => this.isEditable,
      };
      config.callbacks = {
        drop: this._onDropItem.bind(this),
      };
      return new foundry.applications.ux.DragDrop.implementation(config);
    });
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
    const actor = context.document;
    const actorData = actor.system;

    // With more than one tab group declared, the base _prepareContext no
    // longer auto-populates context.tabs - prepare both groups ourselves.
    context.tabs = this._prepareTabs('primary');
    // Header icon toolbar's own collapsed/expanded state - see #toolbarCollapsed.
    context.toolbarCollapsed = this.#toolbarCollapsed;
    // Which TopBar buttons can be used at all - the others are hidden (helpers/toolbar.mjs).
    context.toolbar = getToolbarAvailability(actor);
    // Elementarladungen Bottom-Bar widget - see helpers/elementalCharges.mjs.
    context.elementalChargesEnabled = actor.system.elementalChargesEnabled;
    context.elementalChargeSlots = prepareElementalChargeSlots(actor);
    // Runen Bottom-Bar widget - see helpers/runes.mjs.
    context.runesEnabled = isRunesEnabled(actor);
    context.runeSlots = prepareRuneSlots(actor);
    // Extras Bottom-Bar (Momentum): stacked under the bars above, 56px each.
    const barsAbove = (context.elementalChargesEnabled && context.elementalChargeSlots.length ? 1 : 0) + (context.runesEnabled && context.runeSlots.length ? 1 : 0);
    context.momentumEnabled = !!actor.system.momentumEnabled;
    context.momentum = actor.system.momentum ?? 0;
    context.spellbookEnabled = isSpellbookEnabled(actor);
    context.spellbook = prepareSpellbook(actor);
    context.extrasVisible = context.momentumEnabled || context.spellbookEnabled;
    context.extrasOffset = 8 + 56 * barsAbove;
    // GM tab: the Patrons this creature can be marked an enemy of.
    context.patronEnemyRows = getWorldDeities().filter(deity => deity.canBePatron !== false)
      .map(deity => ({ id: deity.id, name: deity.name, checked: !!actorData.patronEnemyOf?.[deity.id] }));
    // GM tab: one AP-cost input per Einfache Magieschule.
    context.elementalChargeSchools = Object.entries(CONFIG.SKSK.simpleMagicSchools)
      .map(([key, label]) => ({ key, label }));
    // The GM tab holds background information/switches irrelevant to
    // players - hidden from the tab bar entirely for non-GM users.
    if (!game.user.isGM) delete context.tabs.gm;
    if (!game.user.isGM || actor.type !== 'npc') delete context.tabs.attributesPlan;
    // The Soul Path tab is hidden from the tab bar entirely until unlocked
    // - see #isSoulPathUnlocked.
    if (!this.#isSoulPathUnlocked) delete context.tabs.soulPath;
    context.soulPathStageTabs = Object.values(this._prepareTabs('soulPathStages'));
    context.generalSectionTabs = Object.values(this._prepareTabs('generalSections'));
    const characterSections = this._prepareTabs('characterSections');
    // Lebenszeit (Longevity) sub-tab is Character-only - see
    // helpers/longevity.mjs, never computed/grown for NPCs.
    if (actor.type === 'npc') delete characterSections.longevity;
    context.characterSectionTabs = Object.values(characterSections);
    context.genderChoices = CONFIG.SKSK.genders;
    context.genericRollModeChoices = CONFIG.SKSK.genericRollModes;
    // GM tab's attribute-bonus reset list - see helpers/attributeBonuses.mjs.
    context.resolvedAttributeBonuses = getResolvedAttributeBonuses(actor);
    // Kampfstärke (GM tab only, see helpers/combatStrength.mjs).
    if (game.user.isGM) context.combatStrength = getCombatStrengthDisplay(actor);
    context.skillTabs = Object.values(this._prepareTabs('skillCategories'));
    context.spellTypeTabs = Object.values(this._prepareTabs('spellTypes'));
    context.spellSimpleSchoolTabs = Object.values(this._prepareTabs('spellSimpleSchools'));
    context.spellAdvancedSchoolTabs = Object.values(this._prepareTabs('spellAdvancedSchools'));
    context.spellCombinedSchoolTabs = Object.values(this._prepareTabs('spellCombinedSchools'));
    context.spellSystemlessCategoryTabs = Object.values(this._prepareTabs('spellSystemlessCategories'));

    // Add the actor's data to context for easier access, as well as flags.
    context.actor = actor;
    context.data = actor.toObject(); // Legacy compatibility
    context.system = actorData;
    context.flags = actor.flags;

    // Template convenience variables
    context.cssClass = [...this.options.classes, actor.type].join(' ');
    context.owner = actor.isOwner;

    // Add items array for compatibility with legacy getData() structure
    context.items = Array.from(actor.items.values());
    context.items.sort((a, b) => (a.sort || 0) - (b.sort || 0));

    // Prepare character data and items.
    if (actor.type === 'character') {
      this._prepareItems(context);
      this._prepareCharacterData(context);
    }

    // Prepare NPC data and items.
    if (actor.type === 'npc') {
      this._prepareItems(context);
    }

    this._prepareSkills(context);
    this._prepareSpells(context);
    this._prepareGeneral(context);
    await this._prepareSoulPath(context);

    // Carried vs. max carry weight (see helpers/inventory.mjs), shown at
    // the top of the Items tab. maxCarryWeight is Infinity for Titanic
    // creatures - displayed as "unlimited" instead of a number.
    const maxCarryWeight = await computeMaxCarryWeight(actor);
    context.carriedWeight = Math.round(computeCarriedWeight(actor) * 10) / 10;
    context.maxCarryWeightDisplay = maxCarryWeight === Infinity
      ? game.i18n.localize('SKSK.Items.Unlimited')
      : Math.round(maxCarryWeight * 10) / 10;

    // Add roll data for TinyMCE editors.
    context.rollData = actor.getRollData();

    context.biographyHTML = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
      actor.system.biography ?? "",
      { relativeTo: actor, secrets: actor.isOwner, rollData: context.rollData }
    );

    // Prepare active effects
    context.effects = prepareActiveEffectCategories(
      // A generator that returns all effects stored on the actor
      // as well as any items
      actor.allApplicableEffects()
    );

    // Predefined (Exhaustion/Dazed/the four Poison severities) and any
    // GM-added custom status effects, each backed by (at most) one real
    // ActiveEffect on the actor whose flags.sksk.stacks this +/- control
    // adjusts - see helpers/statusEffects.mjs. Rendered as a wrapping grid
    // of chips (see actor-effects.hbs) - rows whose controls need more
    // room are marked "wide" (span the full grid width) and sorted after
    // every regular chip-sized row, so the chip grid stays a solid,
    // unbroken block instead of the wide rows interrupting it wherever
    // they fall in definition order.
    const WIDE_STATUS_EFFECT_KINDS = new Set(['multiInstance', 'cauterization', 'restrained']);
    // The only predefined statuses with an automatic save of their own -
    // see helpers/statusEffects.mjs#handlePoisonTurnStart/checkConcentration/
    // attemptRestrainedEscape - so the only ones a GM can flag to bypass
    // Spezial-Boni on that specific check (system.attributeBonuses' own
    // Modifikator-tier still always applies).
    const IGNORE_SPECIAL_STATUS_IDS = new Set([
      'poisonMild', 'poisonMedium', 'poisonSevere', 'poisonDeadly', 'concentration', 'restrained',
    ]);
    context.statusEffectRows = getStatusEffectDefinitions().map(def => {
      const row = { id: def.id, name: def.name, img: def.img, description: def.description };
      if (['wound', 'maxLifeDamage'].includes(def.id)) {
        row.kind = 'multiInstance';
        row.instanceCount = getStatusInstances(actor, def.id).length;
        row.total = getStatusInstancesTotal(actor, def.id);
      } else if (def.id === 'cauterization') {
        row.kind = 'cauterization';
        row.stacks = getStatusEffect(actor, def.id)?.getFlag('sksk', 'value') ?? 0;
      } else if (def.id === 'adrenalinDamage') {
        // Read-only here - only ever changed by rollAdrenalin (see
        // helpers/actions.mjs) or healed by a qualifying Pause (see
        // helpers/rest.mjs), never manually.
        row.kind = 'adrenalinDamage';
        row.stacks = getAdrenalinDamage(actor);
      } else if (def.id === 'restrained') {
        row.kind = 'restrained';
        row.stacks = getStatusStacks(actor, def.id);
        const effect = getStatusEffect(actor, def.id);
        row.dc = effect?.getFlag('sksk', 'dc') ?? 10;
        row.timing = effect?.getFlag('sksk', 'timing') ?? 'start';
        row.apCost = effect?.getFlag('sksk', 'apCost') ?? 0;
      } else if (['concentration', 'concealed'].includes(def.id)) {
        // Purely on/off (never multiple stacks), so a slide toggle reads
        // clearer than a +/- stepper - see #toggleStatusEffect.
        row.kind = 'toggle';
        row.active = getStatusStacks(actor, def.id) > 0;
      } else {
        row.kind = 'simple';
        row.stacks = getStatusStacks(actor, def.id);
      }
      row.wide = WIDE_STATUS_EFFECT_KINDS.has(row.kind);
      if (IGNORE_SPECIAL_STATUS_IDS.has(def.id)) {
        const activeEffect = getStatusEffect(actor, def.id);
        if (activeEffect) {
          row.showIgnoreSpecial = true;
          row.ignoreSpecialBonusOnSave = activeEffect.getFlag('sksk', 'ignoreSpecialBonusOnSave') ?? false;
        }
      }
      return row;
    }).sort((a, b) => Number(a.wide) - Number(b.wide));
    context.restrainedTimingChoices = CONFIG.SKSK.restrainedTimingChoices;

    // Hover tooltips over the Life/Negative Life/Mana/AC/MR labels on the
    // resources sidebar, breaking each computed value down into its
    // formula's individual components - see helpers/tooltips.mjs.
    context.lifeTooltip = renderBreakdownHtml(game.i18n.localize('SKSK.Resource.Life'), getLifeBreakdown(actor));
    context.negativeLifeTooltip = renderBreakdownHtml(
      game.i18n.localize('SKSK.Resource.NegativeLife'), getNegativeLifeBreakdown(actor)
    );
    context.manaTooltip = renderBreakdownHtml(game.i18n.localize('SKSK.Resource.Mana'), getManaBreakdown(actor));
    // Lebenszeit (Longevity) sub-tab's own Year/Month/Week/Day display -
    // Character-only (see character.hbs's {{#unless isNpc}} guard), harmless
    // to compute unconditionally since system.longevity.days is just 0 for
    // NPCs (never grown - see helpers/longevity.mjs#applyPendingLongevityGrowth).
    context.longevityBreakdown = daysToBreakdown(actor.system.longevity.days);
    // Barrier layers (helpers/barrier.mjs) on top of the manual pool in the input.
    context.barrierTooltip = renderBarrierTooltip(actor);
    context.barrierTotal = getBarrierTotal(actor);
    // Under the AC: the flat damage reductions (weapon / Kampfkunst from armor skills, magic), shown only when they are above 0.
    const weaponReduction = computeWeaponDamageReductionComponents(actor);
    const magicReduction = computeMagicDamageReductionComponents(actor);
    context.armorClassTooltip = renderBreakdownHtml(game.i18n.localize('SKSK.Resource.AC'), getArmorClassBreakdown(actor))
      + (weaponReduction.total > 0 ? renderBreakdownHtml(game.i18n.localize('SKSK.Breakdown.WeaponReductionTitle'), weaponReduction) : '')
      + (magicReduction.total > 0 ? renderBreakdownHtml(game.i18n.localize('SKSK.Breakdown.MagicReductionTitle'), magicReduction) : '');
    context.magicResistanceTooltip = renderBreakdownHtml(
      game.i18n.localize('SKSK.Resource.MR'), getMagicResistanceBreakdown(actor)
    );

    // Hover tooltip per attribute (attributes.hbs) breaking down its Max,
    // Base/Spezial/Modifikator-Bonus tiers, and "Verbessert X" skill bonus
    // (see helpers/attributes.mjs) - shown on hover instead of inline, to
    // keep the attribute bar compact.
    context.attributeTooltips = {};
    // Whether an attribute's own value/mod display should render in the
    // "has a bonus" blue (same var as skills.hbs' own .skill-bonus - see
    // css/sksk.css) - value only cares about the Spezial tier (the only one
    // that touches "value"); mod cares about either tier, since both
    // Spezial and Modifikator ultimately land in "mod". See
    // attributes.hbs's hover-swap to the Base-only baseValue/baseMod for
    // the "as if only the raw attribute value counted" view (deliberately
    // NOT modExcludingSpecial, which still carries the Modifikator tier).
    context.attributeBonusFlags = {};
    // The "+" next to each attribute while level-up points are available (helpers/attributePoints.mjs).
    const attributePointButtons = getAttributePointButtons(actor);
    for (const key of Object.keys(CONFIG.SKSK.attributes)) {
      const label = game.i18n.localize(CONFIG.SKSK.attributes[key]);
      const attributeData = actor.system.attributes[key];
      const pointRows = [
        { label: game.i18n.localize('SKSK.AttributePoints.Start'), perLevel: null, value: attributeData.rawValue },
        { label: game.i18n.localize('SKSK.AttributePoints.Distributed'), perLevel: null, value: attributeData.levelPoints },
        { label: game.i18n.localize('SKSK.AttributePoints.Bonus'), perLevel: null, value: attributeData.bonusPoints },
      ];
      context.attributeTooltips[key] =
        (actor.type === 'character' ? renderBreakdownHtml(`${label} ${game.i18n.localize('SKSK.AttributePoints.Start')}`, { rows: pointRows, total: attributeData.rawValue + attributeData.levelPoints + attributeData.bonusPoints }) : '')
        + renderBreakdownHtml(`${label} ${game.i18n.localize('SKSK.Breakdown.AttributeMax')}`, getAttributeMaxBreakdown(actor, key))
        + renderBreakdownHtml(`${label} ${game.i18n.localize('SKSK.Breakdown.AttributeBaseBonus')}`, getAttributeBaseBonusBreakdown(actor, key))
        + renderBreakdownHtml(`${label} ${game.i18n.localize('SKSK.Breakdown.AttributeSpecialBonus')}`, getAttributeSpecialBonusBreakdown(actor, key))
        + renderBreakdownHtml(`${label} ${game.i18n.localize('SKSK.Breakdown.AttributeModifierBonus')}`, getAttributeModifierBonusBreakdown(actor, key))
        + renderBreakdownHtml(`${label} ${game.i18n.localize('SKSK.Breakdown.AttributeSkillBonus')}`, getAttributeUnlimitedBonusBreakdown(actor, key));

      const specialBonus = computeSpecialAttributeBonus(actor, key);
      const modifierBonus = computeModifierAttributeBonus(actor, key);
      // rollBonus is a pure Active-Effect-only bonus to just the attribute's
      // own standalone roll button (system.attributeRollBonus.<key>) -
      // deliberately not part of attribute.mod, since mod also feeds skill
      // checks and weapon/spell attribute contributions. Spliced into
      // attributes.hbs's own data-roll/data-roll-excluding-special formula
      // strings, bundled here rather than a separate context map to avoid
      // an extra {{#with}} nesting level in the template.
      context.attributeBonusFlags[key] = {
        // A value taken over from a form (Gestaltwandel) is marked like a bonus.
        value: specialBonus !== 0 || !!attributeData.own, mod: specialBonus !== 0 || modifierBonus !== 0 || !!attributeData.own,
        rollBonus: actor.system.attributeRollBonus?.[key] ?? 0,
        pointShow: !!attributePointButtons[key]?.show, pointEnabled: !!attributePointButtons[key]?.enabled,
        pointOver: !!attributePointButtons[key]?.over, pointChoice: !!attributePointButtons[key]?.choice,
        pointTooltip: attributePointButtons[key]?.tooltip ?? '',
      };
    }

    // NPC tab "Attribute": the planned points and the resulting values.
    if (actor.type === 'npc') {
      context.attributePlanRows = getNpcPlanRows(actor);
      context.attributePlanChoices = CONFIG.SKSK.attributes;
      context.attributePlanSummary = Object.keys(CONFIG.SKSK.attributes).map(key => ({
        key, label: game.i18n.localize(CONFIG.SKSK.attributes[key]),
        start: actor.system.attributes[key].rawValue, points: actor.system.attributes[key].levelPoints, value: actor.system.attributes[key].value,
      }));
    }

    // Abilities tab / GM tab: the Talent slots and the attribute point pool.
    if (actor.type === 'character') {
      context.talentSlotSummary = getTalentSlotSummary(actor).filter(row => row.slots > 0 || row.owned > 0)
        .map(row => ({ ...row, over: Math.max(0, row.owned - row.slots) }));
      // The restricted point pools and the pending choices of the abilities (GM tab).
      const ruleState = actor.system.attributeRuleState;
      context.attributePointPools = (ruleState?.pools ?? []).map(pool => ({
        name: pool.name, amount: pool.amount, spent: pool.spent,
        attributes: pool.attributes.map(key => game.i18n.localize(CONFIG.SKSK.attributes[key])).join(', '),
      }));
      context.attributePointChoices = (ruleState?.choices ?? []).map(choice => ({
        name: choice.name, pending: choice.pending, made: choice.made, amount: choice.amount > 0 ? `+${choice.amount}` : String(choice.amount),
        attributes: choice.attributes.map(key => game.i18n.localize(CONFIG.SKSK.attributes[key])).join(', '),
      }));
      context.attributePointRows = Object.keys(CONFIG.SKSK.attributes).map(key => ({
        key, label: game.i18n.localize(CONFIG.SKSK.attributes[key]), points: actor.system.attributes[key].levelPoints,
      }));
    }

    return context;
  }

  /**
   * Organize and classify Items for Character sheets.
   *
   * @param {Object} context The context to prepare.
   *
   * @return {undefined}
   */
  _prepareCharacterData(context) {
    // Attribute labels and modifiers are prepared by the TypeDataModel.
  }

  /**
   * Organize and classify Items for Character sheets.
   *
   * @param {Object} context The context to prepare.
   *
   * @return {undefined}
   */
  _prepareItems(context) {
    // Initialize containers.
    const gear = [];
    const features = [];
    const classes = [];
    const species = [];
    const talents = [];

    const actorLevel = context.system.resources?.level?.value ?? 1;

    // Whether the actor also holds an Advanced Class raises the Second
    // Class unlock levels from 13/18/24 to 14/19/25.
    const hasAdvancedClass = actorHasAdvancedClass(this.actor);

    // Abilities granted by class/species items, flattened into a single
    // list for the Abilities tab (alongside talents).
    const classAndSpeciesAbilities = [];

    const collectClassAbilities = (source) => {
      const levels = getClassAbilityLevels(source.system.classType, hasAdvancedClass);
      source.system.abilities?.forEach((ability, index) => {
        if (!ability.name && !ability.description) return;
        if (!isAbilityChosen(ability)) return;
        const requiredLevel = getAbilityUnlockLevel(levels, source.system.abilities, index);
        // Not unlocked yet at the actor's current level.
        if (actorLevel < requiredLevel) return;
        // Replaced by another ability (Überwältigende Überlegenheit replaces Überlegenheit).
        if (isAbilitySuperseded(this.actor, ability.name || source.name, source)) return;
        // Glaubensklasse (faith class) - dynamically append the effective
        // Patron's own numbered ability (see data/class.mjs#
        // isFaithClass/faithPatronId/abilities.patronAbilityIndex and
        // helpers/religion.mjs). Nothing is persisted - this re-resolves
        // fresh on every render, so it tracks Patron changes live.
        let description = ability.description;
        // Paktgebundene Klasse: the text of the chosen Paktpartner's numbered pact ability.
        if (source.system.pactPartnerClass && ability.patronAbilityIndex > 0) {
          const pactAbility = getClassPactPartner(this.actor, source)?.pactAbilities?.[ability.patronAbilityIndex - 1];
          if (pactAbility?.name || pactAbility?.description) {
            const pactText = `${pactAbility.name}: ${pactAbility.description}`;
            description = description ? `${description}\n\n${pactText}` : pactText;
          }
        }
        if (source.system.isFaithClass && ability.patronAbilityIndex > 0) {
          const patron = getEffectiveClassPatron(this.actor, source);
          const patronAbility = patron?.abilities?.[ability.patronAbilityIndex - 1];
          if (patronAbility?.name || patronAbility?.description) {
            const patronAbilityText = `${patronAbility.name}: ${patronAbility.description}`;
            description = description ? `${description}\n\n${patronAbilityText}` : patronAbilityText;
          }
        }
        classAndSpeciesAbilities.push({
          name: ability.name || source.name,
          description,
          sourceId: source.id,
          sourceImg: source.img,
          sourceLabel: `${source.name}: Lvl ${requiredLevel}`,
          // Sorted after species abilities, then by unlock level - see the
          // sort below the item-collection loop.
          sortGroup: 1,
          requiredLevel,
          // Activation state (only meaningful for type "active" - see
          // helpers/abilityRolls.mjs#toggleClassSpeciesAbility, which this
          // index addresses back into source.system.abilities).
          index,
          type: ability.type,
          statusLabel: getAbilityStatus(this.actor, source, index, ability),
          actionLabel: getAbilityActionLabel(ability),
          isOption: isOptionEntry(ability),
          choiceLabel: isOptionEntry(ability) ? '' : getChoiceLabel(this.actor, source, index),
        });
      });
    };

    const collectSpeciesAbilities = (source) => {
      source.system.abilities?.forEach((ability, index) => {
        if (!ability.name && !ability.description) return;
        if (!isAbilityChosen(ability)) return;
        classAndSpeciesAbilities.push({
          name: ability.name || source.name,
          description: ability.description,
          sourceId: source.id,
          sourceImg: source.img,
          isOption: isOptionEntry(ability),
          choiceLabel: isOptionEntry(ability) ? '' : getChoiceLabel(this.actor, source, index),
          // Species abilities are labeled with only the species' name.
          sourceLabel: source.name,
          // Always sorted first - see the sort below the item-collection loop.
          sortGroup: 0,
          requiredLevel: 0,
          index,
          type: ability.type,
          statusLabel: getAbilityStatus(this.actor, source, index, ability),
          actionLabel: getAbilityActionLabel(ability),
        });
      });
    };

    // Mythic talents replace others (helpers/talentReplacement.mjs).
    const replacedTalentIds = getReplacedTalentIds(this.actor);
    // Iterate through items, allocating to containers
    for (let i of context.items) {
      i.img = i.img || Item.DEFAULT_ICON;
      // Append to gear.
      if (i.type === 'item') {
        i.typeIcon = CONFIG.SKSK.itemTypeIcon;
        i.typeLabel = game.i18n.localize('TYPES.Item.item');
        gear.push(i);
      }
      // Append to gear - AC bonus and a type icon matching its own
      // armorType (Info tab shows the full breakdown; this is just the
      // Items list's own at-a-glance summary).
      else if (i.type === 'armor') {
        i.typeIcon = CONFIG.SKSK.armorTypeIcons[i.system.armorType] ?? CONFIG.SKSK.itemTypeIcon;
        i.typeLabel = game.i18n.localize(CONFIG.SKSK.armorTypes[i.system.armorType]);
        i.acBonus = computeArmorPieceBonus(i);
        gear.push(i);
      }
      // Append to gear - attack bonus and a type icon matching its own
      // weaponType (system.formula, already derived, is the damage roll
      // string - see data/weapon.mjs#prepareDerivedData).
      else if (i.type === 'weapon') {
        i.typeIcon = CONFIG.SKSK.weaponTypeIcons[i.system.weaponType] ?? CONFIG.SKSK.itemTypeIcon;
        i.typeLabel = game.i18n.localize(CONFIG.SKSK.skills.weapons[i.system.weaponType]?.label ?? '');
        i.attackBonus = computeWeaponAttackBonus(this.actor, i);
        addHandSwitchInfo(this.actor, i);
        addMultiAttackInfo(i);
        gear.push(i);
      }
      // Append to features.
      else if (i.type === 'feature') {
        features.push(i);
      }
      // Append to talents.
      else if (i.type === 'talent') {
        // "Level" is abbreviated to "Lvl" here (but not on the Talent item
        // sheet's own Type dropdown) to save space in the Abilities tab's
        // item-source column, which is shared with class/species abilities.
        i.typeLabel = game.i18n.localize(CONFIG.SKSK.talentTypes[i.system.talentType]).replace('Level ', 'Lvl ');
        i.replaced = replacedTalentIds.has(i._id);
        // Activation state (only meaningful for abilityType "active" - see
        // helpers/abilityRolls.mjs#toggleTalentAbility).
        i.abilityStatusLabel = getAbilityStatus(this.actor, this.actor.items.get(i._id), null, {
          type: i.system.abilityType, active: i.system.abilityActive, roundsRemaining: i.system.abilityRoundsRemaining,
        });
        i.abilityActionLabel = getAbilityActionLabel({ type: i.system.abilityType, active: i.system.abilityActive });
        talents.push(i);
      }
      // Append to classes.
      else if (i.type === 'class') {
        i.typeLabel = game.i18n.localize(CONFIG.SKSK.classTypes[i.system.classType]);
        // Bischof / Kardinal: an ability that counts can name the class differently (abilityResources#classTitle).
        const item = this.actor.items.get(i._id);
        i.displayName = item?.system.abilities?.find((ability, index) => ability.classTitle
          && isAbilityAvailable(this.actor, item, index) && evaluateConditions(this.actor, ability.conditions))?.classTitle ?? i.name;
        classes.push(i);
        collectClassAbilities(i);
      }
      // Append to species.
      else if (i.type === 'species') {
        i.typeLabel = game.i18n.localize(CONFIG.SKSK.speciesTypes[i.system.speciesType]);
        species.push(i);
        collectSpeciesAbilities(i);
      }
      // Spells are handled separately by _prepareSpells - they're grouped
      // and sorted rather than shown as one flat list.
    }

    // Abilities tab order: every species' abilities, then class abilities
    // by the level they unlock at, then talents (rendered separately in
    // abilities.hbs, after this list).
    classAndSpeciesAbilities.sort((a, b) => a.sortGroup - b.sortGroup || a.requiredLevel - b.requiredLevel);

    // Blutlinien (item type "bloodline"): the capacity bar, every line with its share, tier and the ability texts of
    // that tier, and the warning about lines that cannot be combined (see helpers/bloodlines.mjs).
    const bloodlineItems = this.actor.items.filter(item => item.type === 'bloodline');
    context.bloodlines = bloodlineItems.map(item => ({
      id: item.id, name: item.name, img: item.img || Item.DEFAULT_ICON, share: item.system.share,
      tier: lineTier(item, this.actor.items, this.actor.system.bloodlineBoost?.tier), maxShare: maxShareFor(this.actor.items, item.id),
      origin: item.system.origin,
      abilities: currentAbilityTexts(item, this.actor.system.bloodlineBoost?.tier, this.actor.items),
    })).sort((a, b) => b.share - a.share || a.name.localeCompare(b.name));
    const usedShare = usedCapacity(this.actor.items);
    context.bloodlineCapacity = { used: usedShare, free: Math.max(0, BLOODLINE_CAPACITY - usedShare), percent: Math.min(100, usedShare) };
    context.bloodlineConflicts = findExclusiveConflicts(bloodlineItems).map(([a, b]) => game.i18n.format('SKSK.Bloodline.Conflict', { a, b }));
    // A vampire below the Blutreinheit of its rank (only a note, never enforced).
    const purity = purityWarning(this.actor.items);
    if (purity) context.bloodlineConflicts.push(game.i18n.format('SKSK.Vampire.PurityTooLow', { rank: game.i18n.localize(`SKSK.Vampire.Rank.${purity.rank}`), min: purity.min, purity: purity.purity }));

    // Assign and return
    context.gear = gear;
    // Gates the Items tab's own Haltbarkeit (Durability) column - see
    // templates/actor/parts/actor-items.hbs and helpers/materials.mjs#
    // isDurabilityEnabled. Every gear type (item/weapon/armor) already
    // carries its own system.durability.value/maxDurability regardless.
    context.durabilityEnabled = isDurabilityEnabled();
    context.survivalActive = isSurvivalActive(this.actor);
    context.features = features;
    context.talents = talents;
    context.classes = classes;
    context.species = species;
    context.classAndSpeciesAbilities = classAndSpeciesAbilities;
  }

  /**
   * Group the actor's spells for the Spells tab: first by spell type
   * (Simple/Advanced/Combined/Systemless), then by that type's own
   * category (magic school for Simple/Advanced, the Combined school, or
   * the Systemless category). Spells within each leaf are sorted by their
   * level, then alphabetically - e.g. a level 2 spell always precedes a
   * level 3 one regardless of name, but two level-3 spells sort by name.
   *
   * @param {Object} context The context to prepare.
   *
   * @return {undefined}
   */
  _prepareSpells(context) {
    const actor = this.actor;
    // The hidden copies of the spells "once" abilities cast (see helpers/
    // abilitySpell.mjs) are not part of the spellbook.
    const spells = context.items.filter(i => i.type === 'spell' && !foundry.utils.getProperty(i, 'flags.sksk.abilitySpell'));

    // Every spell's actual mana cost (see helpers/spells.mjs#
    // computeSpellManaCost) and, for Simple/Advanced/Combined spells,
    // whether the actor can currently cast it at all (Systemless spells
    // have no prerequisite and are always castable) - both attached
    // directly on the item so the Spells tab can gray out uncastable
    // spells and show their real (possibly penalized/discounted) cost.
    for (const item of spells) decorateSpellForDisplay(item, actor);

    const sortSpells = (list) => list.slice().sort((a, b) => {
      const levelDiff = (a.system.spellLevel ?? 1) - (b.system.spellLevel ?? 1);
      return levelDiff !== 0 ? levelDiff : a.name.localeCompare(b.name);
    });

    const groupBy = (list, keyFn) => {
      const groups = {};
      for (const item of list) {
        const key = keyFn(item);
        (groups[key] ??= []).push(item);
      }
      for (const key of Object.keys(groups)) groups[key] = sortSpells(groups[key]);
      return groups;
    };

    context.spellsBySimpleSchool = groupBy(
      spells.filter(i => i.system.spellType === 'simple'), i => i.system.magicSchool
    );
    context.spellsByAdvancedSchool = groupBy(
      spells.filter(i => i.system.spellType === 'advanced'), i => i.system.magicSchool
    );
    context.spellsByCombinedSchool = groupBy(
      spells.filter(i => i.system.spellType === 'combined'), i => i.system.combinedSchool
    );
    context.spellsBySystemlessCategory = groupBy(
      spells.filter(i => i.system.spellType === 'systemless'), i => i.system.systemlessCategory
    );
  }

  /**
   * Build, per skill category, the list of rows shown in the Skills tab's
   * sub-tabs: for a character, points/toggle are entered directly and the
   * level is derived from them; for an NPC, a formula stands in for
   * points/toggle so the skill scales automatically with the NPC's level.
   *
   * @param {Object} context The context to prepare.
   *
   * @return {undefined}
   */
  _prepareSkills(context) {
    const actor = this.actor;
    const isNpc = actor.type === 'npc';
    const skills = actor.system.skills ?? {};
    const rollData = actor.getRollData();
    // Starting bonuses from equipped Species (always) and first-only Class
    // items. These are whole skill LEVELS (not points) added on top of the
    // level derived from entered points/formula, capped at the skill's max.
    const skillBonusTotals = computeSkillBonusTotals(actor);

    // The actor's own chosen Patrons (see helpers/religion.mjs) - resolved
    // once here rather than per-skill, to mark favored skills with a prayer
    // icon (see templates/actor/parts/skills.hbs).
    const actorPatrons = getActorPatrons(actor);

    const skillCategories = {};
    for (const [category, categorySkills] of Object.entries(CONFIG.SKSK.skills)) {
      skillCategories[category] = Object.entries(categorySkills).map(([key, def]) => {
        const data = skills[key] ?? {};
        const row = {
          key,
          label: def.label,
          maxLevel: def.maxLevel,
          isBinary: def.maxLevel === 1,
          isStackable: !!def.stackable,
          points: data.points ?? 0,
          toggle: data.toggle ?? false,
          formula: data.formula ?? '',
          bonus: skillBonusTotals[key] ?? 0,
          favorite: data.favorite ?? false,
          gain: data.gain ?? 0,
          // Whether this skill carries a skill check at all (see
          // helpers/skillRolls.mjs) - only levelled skills with an
          // attribute assigned via the design sheet's "Attributsnutzung"
          // column do.
          rollable: !!def.attributes?.length,
          // Marks a Patron-favored skill with a prayer icon - see helpers/
          // religion.mjs#isPatronSkill.
          isPatronSkill: actorPatrons.some(({ deity }) => isPatronSkill(deity, key)),
          // "Oder"-choice attribute-bonus thresholds this skill currently
          // has an unresolved, visible dropdown for - see
          // helpers/attributeBonuses.mjs#getVisibleAttributeBonusDropdowns.
          // "all"/"and" mode thresholds need no dropdown at all, so they
          // never appear here.
          attributeBonusDropdowns: getVisibleAttributeBonusDropdowns(actor, key).map(d => ({
            index: d.index,
            level: d.level,
            choices: Object.fromEntries(d.attributes.map(a => [a, CONFIG.SKSK.attributes[a]])),
          })),
        };

        if (row.isStackable) {
          // Weaknesses aren't leveled skills; the raw value IS the stack
          // count (character: entered directly, NPC: formula result) -
          // see helpers/skills.mjs#getSkillStacks.
          row.stacks = getSkillStacks(actor, key);
        } else if (row.isBinary) {
          // See helpers/skills.mjs#isActorSkillUnlocked (character: its own
          // toggle; NPC: formula evaluates to 1).
          row.unlocked = isActorSkillUnlocked(actor, key);
        } else {
          if (isNpc) {
            // The formula computes total points directly; "L" in the
            // formula is replaced with the actor's level, so non-linear
            // scaling (e.g. "L * L") works, not just a flat rate per level.
            row.points = evaluateSkillFormula(row.formula, rollData);
          }
          row.level = getActorSkillLevel(actor, key);
          row.trainingLimit = getSkillTrainingLimit(actor, key, row.bonus);
          row.nextLevelPoints = getNextLevelPoints(row.points, def.maxLevel, row.bonus, row.trainingLimit);
          row.effectLevelBonus = actor.system.skillLevelBonus?.[key] ?? 0;
        }

        return row;
      });
    }

    // Resistance, Immunity, Absorption and Weakness of the same element
    // interact: an active Immunity or Absorption hides (without zeroing)
    // the matching Resistance row, while a Weakness instead stacks on top
    // of whatever Resistance remains visible (+100% damage taken/instance).
    const rowsByKey = {};
    for (const rows of Object.values(skillCategories)) {
      for (const row of rows) rowsByKey[row.key] = row;
    }
    skillCategories.resistances = (skillCategories.resistances ?? []).filter(row => {
      const element = row.key.replace(/Resistance$/, '');
      const blocked = rowsByKey[`${element}Immunity`]?.unlocked || rowsByKey[`${element}Absorption`]?.unlocked;
      if (blocked) return false;
      const stacks = rowsByKey[`${element}Weakness`]?.stacks ?? 0;
      if (stacks > 0) {
        row.weaknessStacks = stacks;
        row.weaknessDamagePercent = stacks * 100;
      }
      return true;
    });

    // Hover text of each levelled skill's own level display - built here
    // (not in the template) so every part is localized. Resistance rows'
    // weakness stacks are only known after the pass above.
    for (const rows of Object.values(skillCategories)) {
      for (const row of rows) {
        if (row.isBinary || row.isStackable) continue;
        const lines = [game.i18n.localize('SKSK.Skill.CurrentLevel')];
        if (row.bonus) lines[0] += game.i18n.format('SKSK.Skill.CurrentLevelBonus', { bonus: row.bonus });
        if (row.effectLevelBonus) lines[0] += game.i18n.format('SKSK.Skill.CurrentLevelEffectBonus', { bonus: row.effectLevelBonus });
        if (row.weaknessStacks) {
          lines[0] += game.i18n.format('SKSK.Skill.CurrentLevelWeakness', { stacks: row.weaknessStacks, percent: row.weaknessDamagePercent });
        }
        const atLimit = row.trainingLimit < row.maxLevel
          ? game.i18n.format('SKSK.Skill.TrainingLimitReached', { limit: row.trainingLimit })
          : game.i18n.localize('SKSK.Skill.MaxLevelReached');
        lines.push(row.nextLevelPoints === null
          ? atLimit
          : game.i18n.format('SKSK.Skill.PointsForNextLevel', { points: row.nextLevelPoints }));
        row.levelTitle = lines.join('\n');
      }
    }

    context.skillCategories = skillCategories;
    context.isNpc = isNpc;
  }

  /**
   * Build the General tab's data: movement speeds, favorited skills (level
   * only - see skills.hbs' favorite toggle), and the actor's user-
   * extensible custom resources list - each entry's own "used instead of
   * Mana" sub-config (data/actor-base.mjs#customResources.
   * manaAlternativeMode and friends) lives in its own small sub-window
   * instead (apps/custom-resource-mana-alternative-dialog.mjs), so none of
   * that needs preparing here. Also resolves the size category shown (and
   * editable) in the sheet header. Must run after _prepareSkills, since it
   * reuses its already-computed skillCategories rows to pull out the
   * favorited ones.
   *
   * @param {Object} context The context to prepare.
   *
   * @return {undefined}
   */
  _prepareGeneral(context) {
    const actor = this.actor;

    const speeds = computeMovementSpeeds(actor);
    context.movementSpeeds = Object.entries(CONFIG.SKSK.movementTypes).map(([key, label]) => ({
      key, label, value: speeds[key],
    }));

    // General tab's Charakter/Daten dropdown (templates/actor/parts/
    // character.hbs) - see getActorSizeCategory.
    context.sizeCategory = actor.system.sizeCategory || 'medium';
    context.sizeCategoryChoices = CONFIG.SKSK.sizeCategories;
    // The languages the character speaks (helpers/languages.mjs) and the items that let it choose some.
    context.actorLanguages = collectActorLanguages(actor);
    context.languageChoiceItems = listLanguageChoiceItems(actor);

    context.passivePerception = computePassivePerception(actor);

    context.favoriteSkills = Object.values(context.skillCategories ?? {})
      .flat()
      .filter(row => row.favorite);

    context.generalResources = GENERAL_RESOURCES
      .filter(r => !r.requiredSkill || getActorSkillLevel(actor, r.requiredSkill) >= 1)
      .map(r => ({ key: r.key, label: r.label, value: actor.system[r.key].value, max: actor.system[r.key].max }));

    // Package 6 of the advanced classes: what the sheet only has to show.
    // Survival rules (helpers/survival.mjs): the store of food and the days without a drink.
    context.survivalInfo = null;
    if (isSurvivalActive(actor)) {
      const profile = getSurvivalProfile(actor);
      context.survivalInfo = {
        showFood: !profile.noFood, np: actor.system.survival.np, need: profile.need,
        showWater: !profile.noWater, dry: actor.system.survival.dry, limit: profile.waterLimit,
        dehydrated: isDehydrated(actor), isGM: game.user.isGM,
      };
    }

    context.fateInfo = [];
    if ((actor.system.omenDice ?? 0) > 0 || actor.system.omenValues?.length) {
      context.fateInfo.push({ label: 'SKSK.Fate.Omen', value: actor.system.omenValues?.join(', ') || '–' });
    }
    if ((actor.system.luckGift ?? 0) > 0) context.fateInfo.push({ label: 'SKSK.Fate.LuckGift', value: actor.system.luckGift });
    if ((actor.system.trueSightFromObservation ?? 0) > 0) {
      const perception = actor.system.attributes?.per?.baseMod ?? actor.system.attributes?.per?.mod ?? 0;
      const distance = Math.max(0, perception * getActorSkillLevel(actor, 'observation'));
      context.fateInfo.push({ label: 'SKSK.Fate.TrueSight', value: `${distance} m` });
    }
    // Mutation des Avatars: a True Sight range of its own.
    if ((actor.system.trueSightRange ?? 0) > 0) context.fateInfo.push({ label: 'SKSK.Fate.TrueSight', value: `${actor.system.trueSightRange} m` });

    // Seelenstärke's own "Seelenmacht" (Soul Power) resource - listed among
    // the Additional Resources (general-overview.hbs) rather than the
    // resources sidebar, since (like Barrier) it's unbounded and has no
    // max - shown under the same condition that gates the Soul Path tab
    // itself (see #isSoulPathUnlocked). canTrade shows its own row's
    // trade-in button (helpers/skillFp.mjs#tradeSoulPowerForFp) - a
    // separate condition from the row's own visibility above: trading
    // only ever makes sense below Seelenstärke's own max level (5), once
    // the GM tab's own soulPowerMechanicEnabled switch is on, regardless
    // of *why* the row itself is currently shown.
    // Charges of "once" abilities (see helpers/abilityCharges.mjs) - listed
    // among the other resources in the overview, where they can be used and
    // corrected by hand.
    // A Blutlinie ability whose conditions fail (Mantel der Toten without Geerbte Macht) shows no charges.
    context.abilityCharges = listChargeAbilities(actor)
      .filter(ability => ability.item?.type !== 'bloodline' || evaluateConditions(actor, ability.conditions))
      .map(ability => {
      const state = getChargeState(actor, ability);
      return {
        itemId: ability.item.id, index: ability.index ?? '', name: ability.name,
        current: state.current, max: state.max,
        recovery: ability.chargeRecovery.map(describeRecovery).join('\n'),
        onCooldown: ability.roundsRemaining > 0,
      };
    });

    if (this.#isSoulPathUnlocked) {
      context.generalResources.push({
        key: 'soulPower', label: 'SKSK.Resource.SoulPower', value: actor.system.soulPower.value, noMax: true,
        canTrade: actor.system.soulPowerMechanicEnabled && getActorSkillLevel(actor, 'soulforce') < 5,
      });
    }
  }

  /**
   * Build the Soul Path tab's data: the bound Item (if any), its icon
   * badges, the visible (unlocked) Path Abilities, and each stage's own
   * "frontier"-filtered Durchbruch list - every already-completed entry
   * (history, read-only) plus at most one more (the next unlocked-but-
   * incomplete entry, carrying its own effective cost/difficulty for the
   * Attempt button) - nothing beyond that is included at all, per the
   * "not shown until reached" design (see helpers/soulPathRolls.mjs#
   * isBreakthroughUnlocked). context.soulPathItem is always resolved (the
   * GM tab's own bind/edit/delete section needs it regardless of whether
   * the Soul Path tab itself is currently unlocked) - only the tab's own
   * richer context (icons/abilities/stage entries) is skipped while locked.
   * @param {Object} context
   * @return {Promise<undefined>}
   */
  async _prepareSoulPath(context) {
    const actor = this.actor;
    const item = getSoulPathItem(actor);
    context.soulPathItem = item;
    if (!item || !this.#isSoulPathUnlocked) return;

    context.soulPathDescriptionHTML = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
      item.system.description ?? '', { relativeTo: item, secrets: item.isOwner }
    );

    context.soulPathTypeIcon = CONFIG.SKSK.pathTypeIcons[item.system.pathType];
    context.soulPathElementIcons = (item.system.elements ?? [])
      .map(key => CONFIG.SKSK.pathElementIcons[key])
      .filter(Boolean);

    context.visiblePathAbilities = (item.system.pathAbilities ?? [])
      .map((entry, index) => ({ entry, index }))
      .filter(({ index }) => isPathAbilityVisible(item, index))
      .map(({ entry, index }) => ({
        ...entry, index,
        statusLabel: getPathAbilityStatusLabel(entry),
        actionLabel: getPathAbilityActionLabel(entry),
      }));

    context.soulPathStageEntries = {};
    for (const stageKey of Object.keys(CONFIG.SKSK.soulPathStages)) {
      const stage = item.system[stageKey] ?? [];
      const rows = [];
      for (let index = 0; index < stage.length; index++) {
        const entry = stage[index];
        const completedAtLeastOnce = (entry.completedCount ?? 0) >= 1;
        if (completedAtLeastOnce) {
          rows.push({ ...entry, index, completedAtLeastOnce, attemptable: false });
          continue;
        }
        if (isBreakthroughUnlocked(item, stageKey, index)) {
          const { cost, difficulty } = getBreakthroughEffectiveValues(item, stageKey, index);
          rows.push({
            ...entry, index, completedAtLeastOnce,
            attemptable: isBreakthroughAttemptable(item, stageKey, index),
            effectiveCost: cost, effectiveDifficulty: difficulty,
          });
        }
        // The first not-yet-completed entry is the frontier (shown if
        // unlocked, hidden entirely otherwise) - nothing past it can be
        // reachable yet, so stop here regardless.
        break;
      }
      context.soulPathStageEntries[stageKey] = rows;
    }
  }

  /* -------------------------------------------- */

  /** @override */
  _onChangeForm(formConfig, event) {
    if (this.#onChooseAttributeBonus(event.target)) return;
    if (event.target?.dataset?.planIndex !== undefined) {
      setAttributePlanEntry(this.actor, Number(event.target.dataset.planIndex), event.target.value);
      return;
    }
    this.#clampStartValueInput(event.target);
    this.#normalizeResourceInput(event.target);
    this.#enforceElementExclusivity(event.target);
    super._onChangeForm(formConfig, event);
  }

  /**
   * A Character's start value of an attribute (attributes.hbs) cannot be above the current
   * maximum: the typed number is corrected before the form is submitted.
   * @param {HTMLElement} target
   */
  #clampStartValueInput(target) {
    if (this.actor.type !== 'character') return;
    const match = target?.name?.match(/^system\.attributes\.(\w+)\.rawValue$/);
    if (!match) return;
    const value = Number(target.value);
    if (!Number.isFinite(value)) return;
    target.value = String(clampStartValue(this.actor, match[1], Math.trunc(value)));
  }

  /**
   * Handle picking an attribute from a skill's attribute-bonus dropdown
   * (skills.hbs) - unlike a normal form field, this has no "name" of its
   * own (there's nothing to persist 1:1), so it's intercepted here rather
   * than submitted normally. See helpers/attributeBonuses.mjs#
   * chooseAttributeBonus for what actually happens (Character: permanent
   * +1; NPC: choice stored, bonus stays dynamic).
   * @param {HTMLElement} target
   * @return {boolean} Whether this event was an attribute-bonus choice
   *                    (and should NOT fall through to normal handling).
   */
  #onChooseAttributeBonus(target) {
    const skillKey = target?.dataset?.attributeBonusSkill;
    if (skillKey === undefined) return false;
    const index = Number(target.dataset.attributeBonusIndex);
    const attributeKey = target.value;
    if (attributeKey) chooseAttributeBonus(this.actor, skillKey, index, attributeKey);
    return true;
  }

  /**
   * Barrier/Life/Negative Life/Mana/AP/RP's value inputs (resources.hbs/
   * resources-npc.hbs) accept "+N"/"-N" to adjust the CURRENT value by
   * that amount, in addition to a plain absolute number - CLAMPED_RESOURCE_
   * KEYS members always clamp to [0, the field's own computed max], while
   * Barrier (no max of its own - see #normalizeBarrierInput) only floors at
   * 0. Rewrites the input's own value in place before the pending
   * submitOnChange form submission fires, so the corrected number is what
   * actually gets saved - mirrors #enforceElementExclusivity below.
   * Barrier, Life and Mana additionally cascade their own overflow into a
   * sibling resource's input rather than just discarding it at the 0 floor
   * - see #spillBarrierOverflow/#spillLifeOverflow/#spillManaOverflow,
   * mirroring helpers/statusEffects.mjs#applyLifeChange/#payManaCost's own
   * cascade for non-manual damage/Mana-cost sources (turn-start effects,
   * Spell casts, ...) - Barrier itself has no such non-manual source today,
   * this input is the only place its own overflow can occur.
   * @param {HTMLElement} target
   */
  #normalizeResourceInput(target) {
    const match = target?.name?.match(/^system\.(\w+)\.value$/);
    if (!match) return;
    const [, key] = match;
    if (key === 'barrier') return this.#normalizeBarrierInput(target);
    if (!CLAMPED_RESOURCE_KEYS.includes(key)) return;

    const resource = this.actor.system[key];
    const raw = target.value.trim();

    let next;
    if (/^[+-]\d+$/.test(raw)) next = resource.value + Number(raw);
    else {
      const parsed = Number(raw);
      next = Number.isFinite(parsed) ? parsed : resource.value;
    }

    if (key === 'life' && next < 0) return this.#spillLifeOverflow(target, -next);
    if (key === 'mana' && next < 0) return this.#spillManaOverflow(target, -next);

    target.value = String(Math.max(0, Math.min(next, resource.max)));
  }

  /**
   * Barrier's own value input - unlike CLAMPED_RESOURCE_KEYS, it has no max
   * of its own (theoretically unbounded), but still accepts "+N"/"-N" the
   * same way, and dropping it below 0 spills the leftover onto Life instead
   * of discarding it - see #spillBarrierOverflow.
   * @param {HTMLElement} target
   */
  #normalizeBarrierInput(target) {
    const barrier = this.actor.system.barrier;
    const raw = target.value.trim();

    let next;
    if (/^[+-]\d+$/.test(raw)) next = barrier.value + Number(raw);
    else {
      const parsed = Number(raw);
      next = Number.isFinite(parsed) ? parsed : barrier.value;
    }

    if (next < 0) return this.#spillBarrierOverflow(target, -next);
    target.value = String(Math.max(0, next));
  }

  /**
   * Drains `overflow` from Life (looked up on the same pending form),
   * cascading further into Negative Life via #spillLifeOverflow if Life
   * itself can't fully absorb it - shared by #spillManaOverflow and
   * #spillBarrierOverflow, the two resources that drain into Life once
   * they're spent.
   * @param {HTMLFormElement|null|undefined} form
   * @param {number} overflow   Positive magnitude the caller's own resource
   *   couldn't absorb.
   */
  #spillIntoLife(form, overflow) {
    const lifeInput = form?.querySelector('[name="system.life.value"]');
    if (!lifeInput) return;
    const newLife = this.actor.system.life.value - overflow;
    if (newLife < 0) this.#spillLifeOverflow(lifeInput, -newLife);
    else lifeInput.value = String(newLife);
  }

  /**
   * Life dropping below 0 via its own value input drains the leftover from
   * Negative Life instead of discarding it - mirrors helpers/
   * statusEffects.mjs#applyLifeChange's own overflow handling (the leftover
   * only drains whatever Negative Life the actor currently has, never a
   * refilled one - see the same function).
   * Rewrites Negative Life's own sibling input in place (rather than a
   * separate actor.update() call) so both land in the one pending form
   * submission this change event already triggers.
   * @param {HTMLElement} lifeInput
   * @param {number} overflow   Positive magnitude Life itself couldn't absorb.
   */
  #spillLifeOverflow(lifeInput, overflow) {
    lifeInput.value = '0';
    const negLifeInput = lifeInput.form?.querySelector('[name="system.negativeLife.value"]');
    if (!negLifeInput) return;
    const negativeLife = this.actor.system.negativeLife;
    negLifeInput.value = String(Math.max(0, negativeLife.value - overflow));
  }

  /**
   * Mana dropping below 0 via its own value input drains the leftover from
   * Life instead - mirrors helpers/statusEffects.mjs#payManaCost's own
   * deficit-from-Life cascade for non-manual Mana costs (e.g. casting a
   * Spell); further overflow past 0 Life continues on into Negative Life
   * via #spillLifeOverflow, same as any other source of Life damage.
   * @param {HTMLElement} manaInput
   * @param {number} overflow   Positive magnitude Mana itself couldn't absorb.
   */
  #spillManaOverflow(manaInput, overflow) {
    manaInput.value = '0';
    this.#spillIntoLife(manaInput.form, overflow);
  }

  /**
   * Barrier dropping below 0 via its own value input drains the leftover
   * from Life instead - same #spillIntoLife cascade #spillManaOverflow
   * uses, continuing on into Negative Life via #spillLifeOverflow if Life
   * itself also overflows.
   * @param {HTMLElement} barrierInput
   * @param {number} overflow   Positive magnitude Barrier itself couldn't absorb.
   */
  #spillBarrierOverflow(barrierInput, overflow) {
    barrierInput.value = '0';
    this.#spillIntoLife(barrierInput.form, overflow);
  }

  /**
   * Weakness, Immunity and Absorption of the same element are mutually
   * exclusive. When a player switches one on for an element, edit the
   * other two's inputs directly (unchecked / zeroed) before the pending
   * submitOnChange form submission fires, so the correction lands in the
   * same document update as the actual change instead of a follow-up write.
   * Only reacts to the character-facing toggle/points inputs - NPC formula
   * fields are left to the GM's own judgement, since a formula's result can
   * vary by level and isn't a fixed on/off state to enforce live.
   * @param {HTMLElement} target   The input that just changed.
   */
  #enforceElementExclusivity(target) {
    const match = target?.name?.match(/^system\.skills\.(\w+)\.(toggle|points)$/);
    if (!match) return;
    const [, key, field] = match;

    let element;
    if (field === 'toggle' && key.endsWith('Immunity') && target.checked) {
      element = key.slice(0, -'Immunity'.length);
    } else if (field === 'toggle' && key.endsWith('Absorption') && target.checked) {
      element = key.slice(0, -'Absorption'.length);
    } else if (field === 'points' && key.endsWith('Weakness') && Number(target.value) > 0) {
      element = key.slice(0, -'Weakness'.length);
    } else {
      return;
    }

    const form = target.form;
    for (const sibling of [`${element}Immunity`, `${element}Absorption`, `${element}Weakness`]) {
      if (sibling === key) continue;
      const toggleInput = form?.querySelector(`[name="system.skills.${sibling}.toggle"]`);
      if (toggleInput) toggleInput.checked = false;
      const pointsInput = form?.querySelector(`[name="system.skills.${sibling}.points"]`);
      if (pointsInput) pointsInput.value = 0;
    }
  }

  /* -------------------------------------------- */

  /** @override */
  async _preRender(context, options) {
    await super._preRender(context, options);
    // Captured here (DOM still the OLD, live element) and reapplied at the
    // end of _onRender below, once every nested tab group has been
    // reactivated - see helpers/scrollPreservation.mjs for why Foundry's
    // own built-in scroll restoration alone isn't enough on this sheet.
    this.#scrollPositions = captureScrollPositions(this);
  }

  /** @override */
  _processFormData(event, form, formData) {
    const data = super._processFormData(event, form, formData);
    // Arrays of objects (resources, attacks ...): keep what the sheet does not show (helpers/formArrays.mjs).
    if (data?.system) data.system = completeFormData(this.document.toObject().system, data.system);
    return data;
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    const shapeButton = this.element.querySelector('.sksk-shape-control');
    if (shapeButton) {
      const shape = getShape(this.actor);
      shapeButton.style.display = game.user.isGM || shape ? '' : 'none';
      const label = game.i18n.localize(shape ? 'SKSK.Shape.End' : 'SKSK.Shape.Title');
      shapeButton.dataset.tooltip = shape ? `${label} (${shape.name})` : label;
      shapeButton.setAttribute('aria-label', label);
      shapeButton.classList.toggle('active', !!shape);
    }

    // Every declared tab group needs its active tab force-applied on first
    // render (Foundry only wires up clicks after that, it doesn't apply an
    // initial state to nested groups on its own).
    for (const group of [
      'primary', 'generalSections', 'characterSections', 'skillCategories', 'spellTypes',
      'spellSimpleSchools', 'spellAdvancedSchools', 'spellCombinedSchools', 'spellSystemlessCategories',
      'soulPathStages',
    ]) {
      const active = this.tabGroups?.[group] ?? this.constructor.TABS[group].initial;
      if (active && this.element.querySelector(`.tab[data-group="${group}"][data-tab="${active}"]`)) {
        this.changeTab(active, group, { force: true, updatePosition: false });
      }
    }

    // Must run AFTER the tab reactivation above - see helpers/
    // scrollPreservation.mjs's own doc comment for why.
    restoreScrollPositions(this, this.#scrollPositions);

    // Drag events for macros. A draggable row otherwise hijacks click-drag
    // gestures that start inside a nested field, breaking native text
    // selection (e.g. dragging across a skill's points value selects
    // nothing, it drags the whole row instead). The dragstart event's own
    // target is always the draggable row itself (not whatever the pointer
    // was actually over), so the real origin has to be captured separately
    // on mousedown, before the browser decides to start a native drag.
    if (this.actor.isOwner) {
      const itemElements = this.element.querySelectorAll('li.item');
      for (const li of itemElements) {
        if (li.classList.contains('inventory-header')) continue;
        li.setAttribute('draggable', true);
        li.addEventListener('mousedown', (ev) => {
          li.dataset.dragBlocked = ev.target.closest('input, textarea, select') ? 'true' : '';
        });
        li.addEventListener('dragstart', (ev) => {
          if (li.dataset.dragBlocked === 'true') {
            ev.preventDefault();
            return;
          }
          this._onDragStart(ev);
        }, false);
      }
    }

    // Every roll this sheet offers (attribute/skill checks, the Actions
    // tab's buttons) can be dragged onto the Hotbar as a macro, like the
    // Item rows above - see helpers/macroRolls.mjs. stopPropagation keeps a
    // roll button that sits INSIDE a draggable Item row from also starting
    // that row's own (Item) drag. The marker attribute keeps a re-render of
    // the persistent window frame (the minimized attribute bar) from
    // stacking duplicate listeners.
    if (this.actor.isOwner) {
      for (const element of this.element.querySelectorAll(ROLL_DRAGGABLE_SELECTOR)) {
        if (element.dataset.macroDraggable) continue;
        element.dataset.macroDraggable = 'true';
        element.setAttribute('draggable', true);
        element.addEventListener('dragstart', (ev) => {
          ev.stopPropagation();
          const dragData = buildRollDragData(this.actor, element);
          if (!dragData) return ev.preventDefault();
          ev.dataTransfer.setData('text/plain', JSON.stringify(dragData));
        });
      }
    }

    // Bind drop handling so existing Items (of any type) can be dragged
    // onto this sheet from the sidebar, a compendium, or another sheet.
    this.#dragDrop.forEach(d => d.bind(this.element));

    // The share of a Blutlinie (abilities.hbs): written on the actor's copy; the preUpdateItem hook in sksk.mjs cuts it
    // down to the free capacity.
    for (const input of this.element.querySelectorAll('.bloodline-share-input')) {
      input.addEventListener('change', async (event) => {
        const item = this.actor.items.get(event.currentTarget.dataset.itemId);
        if (item) await item.update({ 'system.share': normalizeShare(event.currentTarget.value) });
      });
    }

    // Attribute value edit-in-place (attributes.hbs) - revert to the
    // computed display on blur, and treat Enter the same way (plain text
    // inputs don't blur on Enter by themselves) - see #editAttributeValue.
    for (const input of this.element.querySelectorAll('.attribute-value-input')) {
      input.addEventListener('blur', () => {
        input.closest('.attribute-box-wrapper')?.classList.remove('editing');
      });
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        input.blur();
      });
    }

    // Items tab's Haltbarkeit (Durability) edit-in-place (actor-items.hbs) -
    // same revert-on-blur/Enter as the attribute boxes above, but the value
    // itself belongs to the embedded Item, not this Actor, so it's written
    // straight to that Item here instead of relying on the sheet's own
    // submitOnChange form binding. See #editDurability.
    for (const input of this.element.querySelectorAll('.durability-value-input')) {
      input.addEventListener('blur', async () => {
        input.closest('.durability-box-wrapper')?.classList.remove('editing');
        const item = this.actor.items.get(input.closest('.item')?.dataset.itemId);
        if (!item) return;
        const value = Math.max(0, Math.trunc(Number(input.value)) || 0);
        if (value !== item.system.durability.value) await item.update({ 'system.durability.value': value });
      });
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        input.blur();
      });
    }

    // Restrained's DC/timing/AP-cost fields aren't real schema fields (they
    // live as flags on its own ActiveEffect, not system.*), so the sheet's
    // normal submitOnChange form binding can't reach them - read all three
    // from this row directly instead whenever any of them changes.
    const restrainedRow = this.element.querySelector('.status-effect-row[data-status-id="restrained"]');
    restrainedRow?.addEventListener('change', (event) => {
      if (!event.target.matches('.restrained-dc-input, .restrained-timing-select, .restrained-apcost-input')) return;
      event.stopPropagation();
      setRestrainedConfig(this.actor, {
        dc: restrainedRow.querySelector('.restrained-dc-input')?.value,
        timing: restrainedRow.querySelector('.restrained-timing-select')?.value,
        apCost: restrainedRow.querySelector('.restrained-apcost-input')?.value,
      });
    });

    // A Character's "all"/"and" mode attribute-threshold bonuses (no
    // choice to make) have no single "skill level changed" event to hook,
    // so they're lazily detected and applied here instead - a no-op for
    // NPCs (their equivalent bonus stays fully dynamic) and once nothing
    // is left pending. See helpers/attributeBonuses.mjs.
    if (this.actor.isOwner) applyPendingAutoGrants(this.actor);

    // Lebenszeit (Longevity) growth from a permanent max Life/Mana increase
    // has the exact same "no single event to hook" problem as the
    // attribute-threshold bonuses above, and is detected the same lazy way
    // - see helpers/longevity.mjs#applyPendingLongevityGrowth (a no-op for
    // NPCs).
    if (this.actor.isOwner) applyPendingLongevityGrowth(this.actor);

    // Inspiration button's own Right-Click variant (spend a charge, roll
    // the die for yourself) - ApplicationV2's own action map only ever
    // dispatches "click", so this needs its own listener; suppresses the
    // browser's native context menu. See helpers/inspiration.mjs#
    // rollOwnInspirationDie.
    this.element.querySelector('[data-action="grantInspiration"]')?.addEventListener('contextmenu', async event => {
      event.preventDefault();
      await rollOwnInspirationDie(this.actor);
    });

    // Ctrl+Right-click on an attribute value/mod box, a resource field/AC/MR
    // display, or a skill row copies that field's own Foundry Active Effect
    // "Attribute Key" (e.g. "system.attributeBonuses.str.special") to the
    // clipboard - see helpers/effectKeyReference.mjs. Delegated (one
    // listener for every [data-effect-key] element, rather than one per
    // element like the attribute-value-input blur/keydown above) since many
    // elements carry this attribute. A plain right-click still opens
    // Foundry's own context menu untouched.
    this.element.addEventListener('contextmenu', async event => {
      if (!event.ctrlKey) return;
      const target = event.target.closest('[data-effect-key]');
      if (!target) return;
      event.preventDefault();
      await copyEffectKeyToClipboard(target.dataset.effectKey);
    });

    // Items tab's own "+" popup menu (actor-items.hbs) closes itself on any
    // click that isn't the toggle button that owns it - both an outside
    // click AND a menu-option pick (createItem's own handler still fires
    // normally on that same click, the menu being hidden doesn't stop it).
    // Capture phase, so this runs BEFORE the click reaches #toggleCreateItemMenu
    // (a normal bubble-phase action handler) - otherwise a click that OPENS
    // a menu would immediately see its own bubble-phase click "escape" here
    // afterwards and re-close it. A menu the toggle button itself owns is
    // deliberately left untouched here (the "continue" below), so
    // #toggleCreateItemMenu's own open/close toggle always wins for it.
    this.element.addEventListener('click', event => {
      const openMenus = this.element.querySelectorAll('.item-create-menu:not([hidden])');
      if (!openMenus.length) return;
      const toggle = event.target.closest('[data-action="toggleCreateItemMenu"]');
      for (const menu of openMenus) {
        if (toggle && menu.closest('.item-create-dropdown').contains(toggle)) continue;
        menu.hidden = true;
      }
    }, true);

    // A right-click anywhere closes any open "+" popup menu without
    // creating anything - suppresses Foundry's own context menu only while
    // a menu is actually open, so a plain right-click elsewhere on the
    // sheet is unaffected.
    this.element.addEventListener('contextmenu', event => {
      const openMenus = this.element.querySelectorAll('.item-create-menu:not([hidden])');
      if (!openMenus.length) return;
      event.preventDefault();
      openMenus.forEach(menu => { menu.hidden = true; });
    });
  }

  /**
   * Handle dropping an Item onto this sheet, embedding a copy of it on
   * the actor. Works for every item type.
   * @param {DragEvent} event
   * @private
   */
  async _onDropItem(event) {
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (data.type !== 'Item') return;

    const item = await Item.implementation.fromDropData(data);
    if (!item) return;

    // Already an owned item on this actor - nothing to do.
    if (item.actor === this.actor) return;

    // At most one Soul Path per actor - reject a second rather than
    // silently replacing (or duplicating) the GM's already-authored one.
    if (item.type === 'soulPath' && getSoulPathItem(this.actor)) {
      return ui.notifications.warn(game.i18n.localize('SKSK.SoulPath.AlreadyHasOne'));
    }

    const itemData = item.toObject();
    return this.actor.createEmbeddedDocuments('Item', [itemData]);
  }

  /**
   * Handle editing an item.
   * @param {PointerEvent} event   The originating click event.
   * @param {HTMLElement} target   The capturing HTML element.
   * @private
   */
  static #editItem(event, target) {
    const li = target.closest('.item');
    const item = this.actor.items.get(li.dataset.itemId);
    item.sheet.render(true);
  }

  /**
   * Open the dialog to choose the options of a Class/Species ability.
   * @param {PointerEvent} event   The originating click event.
   * @param {HTMLElement} target   The capturing HTML element, carrying data-index.
   * @private
   */
  static async #chooseAbilityOptions(event, target) {
    const li = target.closest('.item');
    const item = this.actor.items.get(li.dataset.itemId);
    if (item) await openAbilityChoice(this.actor, item, Number(target.dataset.index));
  }

  /**
   * Handle creating a new Owned Item for the actor.
   * @param {PointerEvent} event   The originating click event.
   * @param {HTMLElement} target   The capturing HTML element.
   * @private
   */
  static async #createItem(event, target) {
    event.preventDefault();
    // target.dataset is a DOMStringMap, not a plain object - deepClone
    // preserves that prototype, and foundry.utils.isPlainObject then
    // rejects it while cleaning the creation data, silently dropping every
    // field beyond the top-level type/name. Spreading it first yields a
    // genuine plain object.
    const data = { ...target.dataset };
    const type = data.type;
    const name = `New ${type.capitalize()}`;
    const itemData = {
      name: name,
      type: type,
      system: data,
    };
    delete itemData.system['type'];
    delete itemData.system['action'];
    return await Item.create(itemData, { parent: this.actor });
  }

  /**
   * Toggle the Items tab's own "+" popup menu (Item/Weapon/Armor - see
   * actor-items.hbs) open/closed. Closing again (on an outside click, a
   * menu-option pick, or a right-click) is handled separately in _onRender,
   * not here - see its own comment for why the two can't collide.
   * @param {PointerEvent} event
   * @param {HTMLElement} target
   * @private
   */
  static #toggleCreateItemMenu(event, target) {
    const menu = target.closest('.item-create-dropdown').querySelector('.item-create-menu');
    menu.hidden = !menu.hidden;
  }

  /**
   * Toggle a Spell item's own "Wird aufrechterhalten" (sustaining) flag
   * directly from the Spells tab's row controls - a quick end (or resume)
   * for its own per-round Mana drain/Unterhalt (see data/spell.mjs#
   * sustaining/manaCostPerRound/upkeep, helpers/mana.mjs#
   * computeActiveSpellUpkeepTotal, helpers/statusEffects.mjs#
   * handleSpellUpkeepTurnStart) without opening the full Spell item sheet.
   * Only ever rendered at all for a spell with manaCostPerRound or upkeep
   * set (see _prepareSpells' own item.canSustain) - see actor-spells.hbs.
   * @param {PointerEvent} event
   * @param {HTMLElement} target
   * @private
   */
  static async #toggleSpellSustaining(event, target) {
    const li = target.closest('.item');
    const item = this.actor.items.get(li.dataset.itemId);
    // A "?" Unterhalt asks for its amount when switched on.
    await setSpellSustaining(item);
  }

  /**
   * Click on a filled Elementarladung in the bottom bar: consume it (see
   * helpers/elementalCharges.mjs#consumeElementalCharge); Shift+click skips
   * the confirmation.
   * @param {PointerEvent} event
   * @param {HTMLElement} target
   * @private
   */
  static async #consumeElementalCharge(event, target) {
    if (!this.isEditable) return;
    await consumeElementalCharge(this.actor, Number(target.dataset.index), event.shiftKey);
  }

  /**
   * "Niederschreiben" in the extras bar: write a spell into the Zauberbuch (helpers/spellbook.mjs).
   * @param {PointerEvent} event
   * @param {HTMLElement} target
   * @private
   */
  static async #writeSpellbook(event, target) {
    if (!this.isEditable) return;
    await writeSpell(this.actor);
  }

  /**
   * Click on a spell of the Zauberbuch: cast it for 2 AP without Mana.
   * @param {PointerEvent} event
   * @param {HTMLElement} target
   * @private
   */
  static async #castSpellbook(event, target) {
    if (!this.isEditable) return;
    await castFromSpellbook(this.actor, Number(target.dataset.index));
  }

  /**
   * Click on a rune in the bottom bar: use it (see helpers/runes.mjs#useRune).
   * @param {PointerEvent} event
   * @param {HTMLElement} target
   * @private
   */
  static async #useRune(event, target) {
    if (!this.isEditable) return;
    await useRune(this.actor, Number(target.dataset.index));
  }

  /**
   * Handle deleting an item.
   * @param {PointerEvent} event   The originating click event.
   * @param {HTMLElement} target   The capturing HTML element.
   * @private
   */
  static async #eatFood(event, target) {
    const item = this.actor.items.get(target.closest('[data-item-id]')?.dataset.itemId);
    if (item) await eatFromItem(this.actor, item);
  }

  static async #drinkWater(event, target) {
    const item = this.actor.items.get(target.closest('[data-item-id]')?.dataset.itemId);
    if (item) await drinkFromItem(this.actor, item);
  }

  static #openSurvivalConfig() {
    new SKSKSurvivalConfig().render(true);
  }

  static async #deleteItem(event, target) {
    const li = target.closest('.item');
    const item = this.actor.items.get(li.dataset.itemId);
    await item.delete();
    // Use native DOM to hide the element
    li.style.display = 'none';
    this.render(false);
  }

  /**
   * Append a blank entry to the actor's user-extensible custom resources
   * list (General tab).
   * @private
   */
  static async #addResource(event, target) {
    const current = foundry.utils.deepClone(this.actor.system.customResources ?? []);
    current.push({ name: '', value: 0, max: 0 });
    await this.actor.update({ 'system.customResources': current });
  }

  /**
   * Remove an entry from the actor's custom resources list.
   * @param {PointerEvent} event   The originating click event.
   * @param {HTMLElement} target   The capturing HTML element, carrying data-index.
   * @private
   */
  static async #removeResource(event, target) {
    const index = Number(target.dataset.index);
    const current = foundry.utils.deepClone(this.actor.system.customResources ?? []);
    current.splice(index, 1);
    await this.actor.update({ 'system.customResources': current });
  }

  /**
   * Append a blank entry to the actor's user-extensible additional data
   * list (Character tab's Data section).
   * @private
   */
  static async #addAdditionalData(event, target) {
    const current = foundry.utils.deepClone(this.actor.system.additionalData ?? []);
    current.push({ label: '', value: '' });
    await this.actor.update({ 'system.additionalData': current });
  }

  /**
   * Remove an entry from the actor's additional data list.
   * @param {PointerEvent} event   The originating click event.
   * @param {HTMLElement} target   The capturing HTML element, carrying data-index.
   * @private
   */
  static async #removeAdditionalData(event, target) {
    const index = Number(target.dataset.index);
    const current = foundry.utils.deepClone(this.actor.system.additionalData ?? []);
    current.splice(index, 1);
    await this.actor.update({ 'system.additionalData': current });
  }

  /**
   * Open the "Kampfkunstangriffe" (Martial Arts Attacks) dialog (apps/
   * martial-arts-attacks-dialog.mjs) from the GM tab - see data/
   * actor-base.mjs#martialArtsAttacks.
   */
  static #openMartialArtsAttacksDialog(event, target) {
    new SKSKMartialArtsAttacksDialog(this.actor).render(true);
  }

  /**
   * Open the "Mana-Alternative" sub-window (apps/
   * custom-resource-mana-alternative-dialog.mjs) for one row of the General
   * tab's "Zusätzliche Ressourcen" list - see data/actor-base.mjs#
   * customResources.
   */
  static #openCustomResourceManaAlternativeDialog(event, target) {
    const index = Number(target.dataset.index);
    new SKSKCustomResourceManaAlternativeDialog(this.actor, index).render(true);
  }

  /**
   * Roll the Martial Arts Attack currently chosen in the Actions tab's
   * selector - see helpers/actions.mjs#rollMartialArtsAttack.
   * @param {PointerEvent} event
   * @param {HTMLElement} target   The clicked Roll button.
   * @private
   */
  static async #rollMartialArtsAttack(event, target) {
    const select = target.closest('.action-row')?.querySelector('.martial-arts-attack-select');
    if (!select?.value) return;
    await rollMartialArtsAttack(this.actor, Number(select.value));
  }

  /** @private */
  static async #rollRegeneration(event, target) {
    // Shift+click: roll several at once - see helpers/actions.mjs#promptMultiRoll.
    if (event.shiftKey) {
      const options = await promptMultiRoll(this.actor, 'regeneration');
      if (!options) return;
      return rollRegeneration(this.actor, options);
    }
    await rollRegeneration(this.actor);
  }

  /** @private */
  static async #rollMeditation(event, target) {
    if (event.shiftKey) {
      const options = await promptMultiRoll(this.actor, 'meditation');
      if (!options) return;
      return rollMeditation(this.actor, options);
    }
    await rollMeditation(this.actor);
  }

  static async #rollAdrenalin(event, target) {
    await rollAdrenalin(this.actor);
  }

  /**
   * Actions tab's Inspiration button, plain/Shift+Click - see
   * helpers/inspiration.mjs. Right-Click is handled separately via a
   * "contextmenu" listener bound in _onRender (ApplicationV2's own action
   * map only ever dispatches "click").
   * @param {PointerEvent} event
   * @param {HTMLElement} target
   * @private
   */
  static async #grantInspiration(event, target) {
    if (event.shiftKey) return consumeInspirationCharge(this.actor);
    await grantInspirationDie(this.actor);
  }

  /**
   * Sheet header's Inspiration Die field - rolls (and clears) whatever die
   * this actor currently holds. See helpers/inspiration.mjs#
   * rollGrantedInspirationDie.
   * @param {PointerEvent} event
   * @param {HTMLElement} target
   * @private
   */
  static async #rollGrantedInspiration(event, target) {
    await rollGrantedInspirationDie(this.actor);
  }

  /**
   * Use the Move action - either for the movement type currently chosen in
   * the Actions tab's own selector (clicked element carries no
   * movementType of its own, see apps/actions-dialog.hbs), or, clicked
   * directly from one of the General tab's own Movement Speeds labels
   * (general-overview.hbs), for that entry's own type outright - both
   * paths share the exact same helpers/actions.mjs#useMove mechanic (first
   * use per Combat round free, further ones cost AP/RP).
   * @param {PointerEvent} event
   * @param {HTMLElement} target   The clicked Move button or speed label.
   * @private
   */
  static async #useMove(event, target) {
    const movementType = target.dataset.movementType
      ?? target.closest('.action-row')?.querySelector('.move-type-select')?.value
      ?? 'walking';
    await useMove(this.actor, movementType);
  }

  /** @private */
  static async #useDodge(event, target) {
    await useDodge(this.actor);
  }

  /**
   * Use one of the Actions tab's listed equipped Weapons/usable Items -
   * see helpers/actions.mjs#useItem.
   * @param {PointerEvent} event
   * @param {HTMLElement} target   The clicked Use button, carrying data-item-id.
   * @private
   */
  static async #useItem(event, target) {
    const item = this.actor.items.get(target.dataset.itemId);
    if (item) await useItem(this.actor, item);
  }

  /**
   * Formwandelnd's Actions tab button (helpers/actions.mjs#useShapeshifting).
   * @param {PointerEvent} event
   * @param {HTMLElement} target   The clicked button, carrying data-item-id.
   * @private
   */
  static async #useShapeshifting(event, target) {
    const item = this.actor.items.get(target.dataset.itemId);
    if (item) await useShapeshifting(this.actor, item);
  }

  /**
   * Switch a Two-Handed/Flexible weapon between one-handed and two-handed
   * (Items tab and Actions window) - see helpers/weaponProperties.mjs#
   * toggleHeldOneHanded.
   * @param {PointerEvent} event
   * @param {HTMLElement} target   The clicked switch, carrying data-item-id.
   * @private
   */
  static async #toggleHeldOneHanded(event, target) {
    await toggleHeldOneHanded(this.actor, this.actor.items.get(target.dataset.itemId));
  }

  static async #toggleMultiAttack(event, target) {
    await toggleMultiAttack(this.actor.items.get(target.dataset.itemId));
  }

  /**
   * Open the "Aktionen" (Actions) window (apps/actions-dialog.mjs) from the
   * TopBar's first button.
   */
  static #openActionsDialog(event, target) {
    SKSKActionsDialog.open(this.actor);
  }

  /**
   * Open the "spend time / take a Pause" dialog (helpers/rest.mjs) from the
   * sheet header's clock button.
   */
  static #openRestDialog(event, target) {
    new SKSKRestDialog(this.actor).render(true);
  }

  /**
   * Open the Training dialog (helpers/training.mjs) from the sheet
   * header's dumbbell button - Character-only, see header.hbs (the NPC
   * header template has no such button since NPCs don't generate FP).
   */
  static #openTrainingDialog(event, target) {
    new SKSKTrainingDialog(this.actor).render(true);
  }

  /**
   * Open the "Kill Tracking" dialog (apps/mass-kill-dialog.mjs) from the GM
   * tab - covers both a fully manual single-Kill FP grant (independent of
   * the automatic one wired into helpers/damageApplication.mjs#
   * applyDamageFromChat) and Mass Kill FP grants - see helpers/massacre.mjs#
   * grantMassKillFp.
   */
  static #openMassKillDialog(event, target) {
    new SKSKMassKillDialog(this.actor).render(true);
  }

  /**
   * Open the "Religion" dialog (apps/religion-dialog.mjs) from the sheet
   * header - same convention as #openTrainingDialog, but (unlike most
   * header-toolbar buttons) also available for NPCs, via the reduced NPC
   * toolbar - see templates/actor/parts/header-toolbar.hbs.
   */
  static #openReligionDialog(event, target) {
    new SKSKReligionDialog(this.actor).render(true);
  }

  /**
   * Open the "Beschwörung" (Summoning) dialog (apps/summoning-dialog.mjs)
   * from the sheet header - Character-only, same convention as
   * #openTrainingDialog/#openReligionDialog.
   */
  static #openSummoningDialog(event, target) {
    new SKSKSummoningDialog(this.actor).render(true);
  }

  /**
   * Open the "Totem" dialog (apps/totem-dialog.mjs) from the sheet header -
   * Character-only, same convention as #openSummoningDialog.
   */
  static #openTotemDialog(event, target) {
    new SKSKTotemDialog(this.actor).render(true);
  }

  /** Pick the languages of a Spezies/Klasse/Talent (helpers/languages.mjs). */
  static async #chooseLanguages(event, target) {
    const item = this.actor.items.get(target.dataset.itemId);
    if (item) await chooseLanguages(item);
  }

  /** Pick the skills of a Talent (helpers/talentChoices.mjs). */
  static async #chooseTalentSkills(event, target) {
    const item = this.actor.items.get(target.closest('[data-item-id]')?.dataset.itemId);
    if (item?.type === 'talent') await chooseTalentSkills(item);
  }

  /** Pick the ability an Erleuchtet talent doubles (helpers/talentChoices.mjs). */
  static async #chooseTalentCharges(event, target) {
    const item = this.actor.items.get(target.closest('[data-item-id]')?.dataset.itemId);
    if (item?.type === 'talent') await chooseTalentCharges(item);
  }

  /** Verbesserte Schule: pick the ability whose choice gets one more slot (helpers/talentChoices.mjs). */
  static async #chooseTalentChoiceSlot(event, target) {
    const item = this.actor.items.get(target.closest('[data-item-id]')?.dataset.itemId);
    if (item?.type === 'talent') await chooseTalentChoiceSlot(item);
  }

  /** Drittklasse: pick the third class (helpers/talentChoices.mjs). */
  static async #chooseThirdClass(event, target) {
    const item = this.actor.items.get(target.closest('[data-item-id]')?.dataset.itemId);
    if (item?.type === 'talent') await chooseThirdClass(item);
  }

  /** Klassenspezialist: adopt a class ability as a talent (helpers/classAbilityCopy.mjs). */
  static async #adoptClassAbility(event, target) {
    const item = this.actor.items.get(target.closest('[data-item-id]')?.dataset.itemId);
    if (item?.type === 'talent') await adoptClassAbility(item);
  }

  /** Pick the element of a Talent (helpers/talentChoices.mjs). */
  static async #chooseTalentElement(event, target) {
    const item = this.actor.items.get(target.closest('[data-item-id]')?.dataset.itemId);
    if (item?.type === 'talent') await chooseTalentElement(item);
  }

  /** Open the "Gefährten" dialog (apps/companion-dialog.mjs) from the sheet header. */
  static #openCompanionDialog(event, target) {
    new SKSKCompanionDialog(this.actor).render(true);
  }

  /**
   * Open the "Quelle" (Source) dialog (apps/source-dialog.mjs) from the
   * sheet header - Character-only, same convention as #openTotemDialog.
   */
  static #openSourceDialog(event, target) {
    new SKSKSourceDialog(this.actor).render(true);
  }

  /**
   * Open the "Herstellungs-FP" (Production FP) dialog (apps/production-fp-
   * dialog.mjs) from the sheet header - Character-only, same convention as
   * #openSourceDialog.
   */
  static #openProductionFpDialog(event, target) {
    new SKSKProductionFpDialog(this.actor).render(true);
  }

  /**
   * Open the "Lehren" (Lore) dialog (apps/lehren-dialog.mjs) from the sheet
   * header - Character-only, same convention as #openProductionFpDialog.
   */
  static #openLehrenDialog(event, target) {
    new SKSKLehrenDialog(this.actor).render(true);
  }

  /**
   * Toggle the header icon toolbar's collapsed state (see #toolbarCollapsed)
   * - triggered either from the toolbar's own frame arrow button (see
   * _renderFrame) or, in principle, any other element carrying this same
   * action. Re-renders only the "toolbar" PART (cheap - no need to rebuild
   * the rest of the sheet) and flips the frame button's own icon in place.
   */
  static #toggleHeaderToolbar(event, target) {
    this.#toolbarCollapsed = !this.#toolbarCollapsed;
    this.render({ parts: ['toolbar'] });
    const button = this.window.header?.querySelector('[data-action="toggleHeaderToolbar"]');
    button?.classList.toggle('fa-arrow-up', !this.#toolbarCollapsed);
    button?.classList.toggle('fa-arrow-down', this.#toolbarCollapsed);
  }

  /**
   * Open the "Manueller Schaden" (Manual Damage) window (apps/manual-
   * damage-dialog.mjs) - triggered from the frame button added in
   * _renderFrame. Not bound to this.actor at all; the dialog resolves its
   * own target only once its own Roll & Apply button is clicked.
   */
  static async #openShapeshiftDialog(event, target) {
    await openShapeshiftDialog(this.actor);
  }

  static #openManualDamageDialog(event, target) {
    new SKSKManualDamageDialog().render(true);
  }

  /**
   * Open the "Techniken" (Techniques) dialog (apps/technique-dialog.mjs)
   * from the Actions tab - unlike the header dialogs above, available for
   * both Character and NPC sheets (the Actions tab itself is shared).
   */
  static #openTechniqueDialog(event, target) {
    new SKSKTechniqueDialog(this.actor).render(true);
  }

  /**
   * A Durchbruch's own "Attempt" button - see helpers/soulPathRolls.mjs#
   * attemptBreakthrough.
   * @param {PointerEvent} event
   * @param {HTMLElement} target   Carries data-stage/data-index.
   */
  static async #attemptBreakthrough(event, target) {
    const item = getSoulPathItem(this.actor);
    if (!item) return;
    await attemptBreakthrough(this.actor, item, target.dataset.stage, Number(target.dataset.index));
  }

  /**
   * A Path Ability's own Activate/Deactivate button - see helpers/
   * soulPathRolls.mjs#togglePathAbility.
   * @param {PointerEvent} event
   * @param {HTMLElement} target   Carries data-index.
   */
  static async #togglePathAbility(event, target) {
    const item = getSoulPathItem(this.actor);
    if (!item) return;
    await togglePathAbility(this.actor, item, Number(target.dataset.index));
  }

  /**
   * The star on a spell row of the Spells tab: marks/unmarks the spell as a
   * favorite, which lists it in the Actions window (apps/actions-dialog.mjs).
   * @param {PointerEvent} event
   * @param {HTMLElement} target   Inside the spell's own .item row.
   */
  static async #toggleSpellFavorite(event, target) {
    const item = this.actor.items.get(target.closest('.item')?.dataset.itemId);
    if (item) await item.update({ 'system.favorite': !item.system.favorite });
  }

  /**
   * Use a "once" ability from its charges row in the overview.
   * @param {PointerEvent} event
   * @param {HTMLElement} target   Carries data-item-id and data-index (blank for a Talent).
   */
  static async #useAbilityCharge(event, target) {
    const item = this.actor.items.get(target.dataset.itemId);
    if (!item) return;
    const index = target.dataset.index === '' ? null : Number(target.dataset.index);
    await useOnceAbility(this.actor, item, index);
  }

  /**
   * Correct the charges of a "once" ability by hand (+1 / -1).
   * @param {PointerEvent} event
   * @param {HTMLElement} target   Carries data-item-id, data-index and data-delta.
   */
  static async #adjustAbilityCharge(event, target) {
    const item = this.actor.items.get(target.dataset.itemId);
    if (!item) return;
    const index = target.dataset.index === '' ? null : Number(target.dataset.index);
    const ability = readAbility(item, index);
    if (!ability) return;
    await changeCharges(this.actor, ability, Number(target.dataset.delta) || 0);
  }

  /**
   * Open a Path Ability's own linked ActiveEffect in Foundry's native
   * effect config sheet.
   * @param {PointerEvent} event
   * @param {HTMLElement} target   Carries data-index.
   */
  static #openPathAbilityEffect(event, target) {
    const item = getSoulPathItem(this.actor);
    const effectId = item?.system.pathAbilities?.[Number(target.dataset.index)]?.effectId;
    const effect = effectId ? this.actor.effects.get(effectId) : null;
    if (!effect) return ui.notifications.warn(game.i18n.localize('SKSK.SoulPath.NoEffectYet'));
    effect.sheet.render(true);
  }

  /**
   * Open a Durchbruch's own linked ActiveEffect in Foundry's native effect
   * config sheet.
   * @param {PointerEvent} event
   * @param {HTMLElement} target   Carries data-stage/data-index.
   */
  static #openBreakthroughEffect(event, target) {
    const item = getSoulPathItem(this.actor);
    const effectId = item?.system[target.dataset.stage]?.[Number(target.dataset.index)]?.effectId;
    const effect = effectId ? this.actor.effects.get(effectId) : null;
    if (!effect) return ui.notifications.warn(game.i18n.localize('SKSK.SoulPath.NoEffectYet'));
    effect.sheet.render(true);
  }

  /**
   * GM tab's "Create Soul Path" button - guarded against a second one
   * (only one Soul Path Item is ever expected per actor).
   */
  static async #createSoulPath(event, target) {
    if (getSoulPathItem(this.actor)) return;
    await Item.create({ name: game.i18n.localize('SKSK.SoulPath.SectionTitle'), type: 'soulPath' }, { parent: this.actor });
  }

  /**
   * GM tab's "Edit" button for the bound Soul Path.
   */
  static #editSoulPath(event, target) {
    getSoulPathItem(this.actor)?.sheet.render(true);
  }

  /**
   * GM tab's "Delete" button for the bound Soul Path - also cleans up
   * every per-entry ActiveEffect it created (Path Abilities and every
   * stage's own Durchbrüche), since deleting the Item itself doesn't
   * touch the actor-level effects it's merely linked to by id.
   */
  static async #deleteSoulPath(event, target) {
    const item = getSoulPathItem(this.actor);
    if (!item) return;
    const effectIds = [
      ...(item.system.pathAbilities ?? []).map(a => a.effectId),
      ...Object.keys(CONFIG.SKSK.soulPathStages).flatMap(stageKey => (item.system[stageKey] ?? []).map(e => e.effectId)),
    ].filter(Boolean);
    if (effectIds.length) await this.actor.deleteEmbeddedDocuments('ActiveEffect', effectIds);
    await item.delete();
  }

  /**
   * The Additional Resources list's own Soul Power row trade-in button -
   * see helpers/skillFp.mjs#tradeSoulPowerForFp. Warns instead of posting
   * a chat card when there's nothing to trade or the GM hasn't configured
   * a soulPowerTraded rate yet (see apps/skill-usage-fp-config.mjs).
   */
  static async #tradeSoulPower(event, target) {
    const actor = this.actor;
    const spent = actor.system.soulPower.value;
    if (spent <= 0) {
      return ui.notifications.warn(game.i18n.localize('SKSK.Resource.SoulPowerTradeEmpty'));
    }
    const grant = await tradeSoulPowerForFp(actor);
    if (!grant) return ui.notifications.warn(game.i18n.localize('SKSK.Resource.SoulPowerTradeNoRate'));
    const description = game.i18n.format('SKSK.Resource.SoulPowerTradeDescription', { name: actor.name, amount: spent });
    await postActionChatCard(actor, game.i18n.localize('SKSK.Resource.SoulPowerTradeCardTitle'), null, 0, `<div class="sksk-roll-description">${description}</div>`);
  }

  /**
   * Grant Observation's "passiveDetection" FP from the sheet header's
   * Passive Perception field - a flat, freely repeatable grant (same
   * pattern as the Kill dialog's own confirm), no dialog needed since
   * there's nothing to choose.
   */
  static async #grantPassivePerceptionFp(event, target) {
    const grant = await grantSkillUsageFp(this.actor, 'observation', 'passiveDetection');
    if (!grant) return;
    await postActionChatCard(this.actor, game.i18n.localize('SKSK.General.PassivePerception'), null, 0, formatSkillFpGrantLine(grant));
  }

  /**
   * Open this actor's Prototype Token configuration directly from the
   * sheet, without needing a placed token on a scene first - added via
   * DEFAULT_OPTIONS.window.controls to the sheet's "..." header menu.
   */
  static #configureToken(event, target) {
    new CONFIG.Token.prototypeSheetClass({ prototype: this.actor.prototypeToken }).render(true);
  }

  /**
   * GM tab: undo one resolved attribute-bonus threshold, letting its
   * dropdown (if "choice" mode) reappear for re-selection - doesn't touch
   * the underlying skill level/points. See helpers/attributeBonuses.mjs#
   * resetAttributeBonusChoice.
   */
  static async #resetAttributeBonus(event, target) {
    await resetAttributeBonusChoice(this.actor, target.dataset.skill, Number(target.dataset.index));
  }

  /** The "+" next to an attribute: put one level-up point into it. */
  static async #addAttributePoint(event, target) {
    await addAttributePoint(this.actor, target.dataset.attributeKey);
  }

  /** NPC tab: forget the whole plan of attribute points. */
  static async #clearAttributePlan(event, target) {
    await this.actor.update({ 'system.attributePlan': [] });
  }

  /** GM tab: take back the distributed level-up points (of one attribute, or all). */
  static async #resetAttributePoints(event, target) {
    await resetAttributePoints(this.actor, target.dataset.attributeKey || null);
  }

  /** GM tab: undo every resolved attribute-bonus threshold on this actor at once. */
  static async #resetAllAttributeBonuses(event, target) {
    await resetAllAttributeBonusChoices(this.actor);
  }

  /**
   * +/- one stack of a status effect (helpers/statusEffects.mjs) from the
   * Effects tab's Status Effects section.
   */
  static async #increaseStatusStack(event, target) {
    await increaseStatusStacks(this.actor, target.dataset.statusId, 1);
  }

  static async #decreaseStatusStack(event, target) {
    await decreaseStatusStacks(this.actor, target.dataset.statusId, 1);
  }

  /**
   * ±N Year/Month/Week/Day button on the Lebenszeit (Longevity) sub-tab
   * (templates/actor/parts/general-longevity.hbs) - N comes from that same
   * row's own free-entry amount input (data-unit's sibling), defaulting to
   * 1 when left blank/0, so this one handler covers both the "+/-1" and the
   * "free entry" behavior requested for each unit.
   */
  static async #adjustLongevity(event, target) {
    const unit = target.dataset.unit;
    const direction = target.dataset.direction === 'decrease' ? -1 : 1;
    const input = target.closest('.longevity-unit-row')?.querySelector('.longevity-amount-input');
    const amount = Math.max(1, Number(input?.value) || 1);
    await adjustLongevity(this.actor, unit, amount * direction);
  }

  /**
   * GM-Tab "Lebenszeit zurücksetzen" button (gm.hbs) - see
   * helpers/longevity.mjs#resetLongevityToFull.
   */
  static async #resetLongevity(event, target) {
    await resetLongevityToFull(this.actor);
  }

  /**
   * Restrained's own "+1" control, in place of the generic +/- stepper
   * every other simple status effect uses (see actor-effects.hbs's
   * "restrained" row kind) - Restrained is genuinely binary (present or
   * not, never multiple stacks), and its own config (Befreiungs-SG/
   * Check-Zeitpunkt/AP-Kosten) must be saved together with activation via
   * helpers/statusEffects.mjs#setRestrainedConfig (which this shares with
   * the change-listener wired in _onRender, for editing an ALREADY-active
   * instance's own config afterward), reading whatever this row's own
   * config inputs currently show (defaults, if untouched). Using the
   * generic increaseStatusStacks here (as this row's own "-1" button
   * still correctly does, for removal - see #decreaseStatusStack) would
   * create the effect with only a stacks flag - no dc/timing/apCost -
   * silently breaking every one of its own automatic checks, since they
   * all read those flags directly and treat a missing "timing" as never
   * matching "start"/"end".
   */
  static async #applyRestrained(event, target) {
    const row = target.closest('.status-effect-row');
    if (!row) return;
    await setRestrainedConfig(this.actor, {
      dc: row.querySelector('.restrained-dc-input')?.value,
      timing: row.querySelector('.restrained-timing-select')?.value,
      apCost: row.querySelector('.restrained-apcost-input')?.value,
    });
  }

  /**
   * Flip whether this specific status instance's own automatic save (Poison
   * recheck/Concentration check/Restrained escape) bypasses Spezial-Boni -
   * see helpers/statusEffects.mjs#setStatusIgnoreSpecialBonus.
   */
  static async #toggleIgnoreSpecialBonus(event, target) {
    await setStatusIgnoreSpecialBonus(this.actor, target.dataset.statusId, target.checked);
  }

  /**
   * Reveal an attribute's raw editable input in place of its computed
   * display (attributes.hbs's "attribute-value-display"/"attribute-value-
   * input" pair) - the input reverts to the display on blur/Enter (see the
   * listener bound in _onRender), whether or not the value actually
   * changed (a real change also triggers a full re-render via submitOnChange,
   * which resets to the display state on its own - this just avoids a
   * flash of the stale input in the no-change case).
   */
  static #editAttributeValue(event, target) {
    const wrapper = target.closest('.attribute-box-wrapper');
    if (!wrapper) return;
    wrapper.classList.add('editing');
    const input = wrapper.querySelector('.attribute-value-input');
    input?.focus();
    input?.select();
  }

  /**
   * Items tab's Haltbarkeit (Durability) column edit-in-place - same
   * click-to-reveal-input pattern as #editAttributeValue, just targeting an
   * embedded Item's own system.durability.value rather than an Actor field,
   * so the commit itself has to happen manually (see _onRender's paired
   * blur/keydown listeners) rather than through the sheet's own
   * submitOnChange form binding.
   */
  static #editDurability(event, target) {
    const wrapper = target.closest('.durability-box-wrapper');
    if (!wrapper) return;
    wrapper.classList.add('editing');
    const input = wrapper.querySelector('.durability-value-input');
    input?.focus();
    input?.select();
  }

  /**
   * Flip a purely on/off status effect (Concentration/Concealed) between
   * 0 and 1 stack - the Effects tab's slide toggle, in place of the
   * usual +/- stepper (see actor-effects.hbs's "toggle" row kind).
   */
  static async #toggleStatusEffect(event, target) {
    const id = target.dataset.statusId;
    await setStatusStacks(this.actor, id, getStatusStacks(this.actor, id) > 0 ? 0 : 1);
  }

  /**
   * Add a new independent instance of a multi-instance status effect
   * (Wound/Schaden am maximalen Leben), with the value entered in this
   * row's own paired number input.
   */
  static async #addStatusInstance(event, target) {
    const input = target.closest('.status-effect-row')?.querySelector('.status-effect-add-value');
    const value = Number(input?.value) || 0;
    if (value <= 0) return;
    await addStatusInstance(this.actor, target.dataset.statusId, value);
  }

  static async #applyCauterization(event, target) {
    const input = target.closest('.status-effect-row')?.querySelector('.status-effect-add-value');
    const value = Number(input?.value) || 0;
    if (value <= 0) return;
    await applyCauterization(this.actor, value);
  }

  static async #attemptRestrainedEscape(event, target) {
    // Shift+click excludes Spezial-Boni from this escape check - see
    // helpers/statusEffects.mjs#attemptRestrainedEscapeManual.
    await attemptRestrainedEscapeManual(this.actor, event.shiftKey);
  }

  /**
   * Handle active effect management.
   * @param {PointerEvent} event   The originating click event.
   * @param {HTMLElement} target   The capturing HTML element.
   * @private
   */
  static #onEffectAction(event, target) {
    const row = target.closest('li');
    const document =
      row.dataset.parentId === this.actor.id
        ? this.actor
        : this.actor.items.get(row.dataset.parentId);
    onManageActiveEffect(event, document, target);
  }

  /**
   * Handle clickable rolls - Shift+clicking a spell opens a dialog to pick
   * Überladen (Overcharge), an "Es kann mehr Mana gezahlt werden" extra-cost
   * tier, and/or a custom resource to spend instead of Mana, all together -
   * see helpers/spell-rolls.mjs#chooseSpellCastOptions, which returns every
   * choice at once (including a "cast without Überladen" option, for using
   * the dialog's other choices without also overcharging). Skipped entirely
   * if this actor is already mid-cast (same condition rollSpellItem itself
   * guards on) to avoid popping the dialog pointlessly. A plain click, or
   * Shift+click on any non-spell item, behaves exactly as before.
   * @param {PointerEvent} event   The originating click event.
   * @param {HTMLElement} target   The capturing HTML element.
   * @private
   */
  static async #onRoll(event, target) {
    event.preventDefault();
    const dataset = target.dataset;

    // Handle item rolls.
    if (dataset.rollType) {
      if (dataset.rollType == 'item') {
        const itemId = target.closest('.item').dataset.itemId;
        const item = this.actor.items.get(itemId);
        if (!item) return;

        if (item.type === 'spell') return castSpellFromSheet(this.actor, item, event.shiftKey);

        return item.roll();
      }
    }

    // Handle rolls that supply the formula directly - attribute checks
    // (attributes.hbs) carry their own attribute key too, so Exhaustion's
    // universal D20 malus and Dazed's Str/Dex/Con/App-specific one (see
    // helpers/statusEffects.mjs) can be folded in.
    if (dataset.roll) {
      // Rolling a raw attribute in Combat costs its own AP (on the actor's
      // own turn) or RP (off it) - see helpers/skillRollCost.mjs#
      // computeAttributeRollCost, waived entirely outside of Combat.
      // Checked before anything else so an unaffordable roll aborts up
      // front, same as helpers/skillRolls.mjs#rollSkillCheck.
      const offTurn = !isActorsOwnTurn(this.actor);
      const { apCost, rpCost } = dataset.attributeKey
        ? computeAttributeRollCost(this.actor, dataset.attributeKey)
        : { apCost: 0, rpCost: 0 };
      if (offTurn ? !hasEnoughReactionPoints(this.actor, rpCost) : !hasEnoughActionPoints(this.actor, apCost)) return;

      const mode = await chooseGenericRollMode(
        recommendRollMode(this.actor, { attributes: dataset.attributeKey ? [dataset.attributeKey] : [] })
      );
      if (!mode) return;

      let label = dataset.label ? `[attribute] ${dataset.label}` : '';
      // Shift+click excludes Spezial-Boni for this one roll (see
      // data-roll-excluding-special in attributes.hbs) - Modifikator-Boni
      // still apply, only the "value"-inflating tier is skipped.
      const rollFormula = (event.shiftKey && dataset.rollExcludingSpecial) ? dataset.rollExcludingSpecial : dataset.roll;
      const formula = applyD20Malus(rollFormula, this.actor, dataset.attributeKey ?? null);
      const result = await evaluateD20WithMode(formula, this.actor.getRollData(), mode);
      const { roll, criticalType, doubleCritical } = result;
      // Meisterhafte Fähigkeiten: the roll counts at least as much as the attribute's value.
      const rollFloor = getAttributeRollFloor(this.actor, dataset.attributeKey ? [dataset.attributeKey] : []);
      const floorRaised = raiseRollToFloor(roll, criticalType, rollFloor);
      await this.actor.update(offTurn ? spendReactionPoints(this.actor, rpCost) : spendActionPoints(this.actor, apCost));

      // A pure attribute roll (not a skill check) generates FP for that
      // attribute's own "Unbegrenzte X" skill, if configured - see
      // helpers/skillFp.mjs and CONFIG.SKSK.unlimitedAttributeSkills.
      let fpHTML = floorRaised ? floorNoteHTML(rollFloor) : '';
      const unlimitedSkill = dataset.attributeKey ? CONFIG.SKSK.unlimitedAttributeSkills[dataset.attributeKey] : null;
      if (unlimitedSkill) {
        fpHTML = formatSkillFpGrantLine(await grantSkillUsageFp(this.actor, unlimitedSkill, 'attributeRoll'));
      }
      // Luck's own "criticalRoll"/"doubleCriticalRoll" FP - any generic (non-
      // Angriffswurf) D20 roll's critical success/double critical, see
      // helpers/criticalRolls.mjs#evaluateD20WithMode.
      if (criticalType === 'success') {
        fpHTML += formatSkillFpGrantLine(await grantSkillUsageFp(this.actor, 'luck', 'criticalRoll'));
      }
      if (doubleCritical) {
        fpHTML += formatSkillFpGrantLine(await grantSkillUsageFp(this.actor, 'luck', 'doubleCriticalRoll'));
      }

      const apCostHTML = !offTurn && apCost
        ? `<div class="sksk-roll-ap-cost"><strong>${game.i18n.localize('SKSK.Spell.APCost')}:</strong> ${apCost}</div>`
        : '';
      const rpCostHTML = offTurn && rpCost
        ? `<div class="sksk-roll-rp-cost"><strong>${game.i18n.localize('SKSK.Spell.RPCost')}:</strong> ${rpCost}</div>`
        : '';
      const headingLabel = dataset.label ?? label;
      const attributeKeys = dataset.attributeKey ? [dataset.attributeKey] : [];
      const rerollPayload = { formula, mode, label: headingLabel, attributeKeys };
      const rerollIcons = renderAttributeRerollButton(this.actor, attributeKeys, 'generic', rerollPayload)
        + renderRerollButton(this.actor, 'generic', rerollPayload);
      const messageData = {
        speaker: ChatMessage.getSpeaker({ actor: this.actor }),
        flavor: label,
        content: `<div class="sksk-chat-card sksk-action-card">${formatRollCardHeading(headingLabel, wrapRerollIcons(rerollIcons))}${apCostHTML}${rpCostHTML}${wrapCriticalBlock(await roll.render(), criticalType)}${fpHTML}</div>`,
        rolls: [roll],
        flags: { sksk: { checkRoll: true } },
      };
      ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
      return ChatMessage.create(messageData);
    }
  }

  /**
   * Handle clicking a skill (skills.hbs' name, or general-overview.hbs'
   * favorited skill row) to roll its skill check: 1d20 + skill level +
   * attribute modifier(s). Some skills (see helpers/skillRolls.mjs#
   * SKILL_ROLL_VARIANTS) first prompt for which variant of their roll is
   * being made (e.g. Fallen: setting vs. disarming a trap) - same roll,
   * different flavor/FP trigger; skipped entirely for skills with none
   * defined. A skill with a single fixed attribute then only prompts for
   * the roll mode (Neutral/Vorteil/Nachteil - rollSkillCheck's own
   * chooseGenericRollMode dialog). A skill with more than one possible
   * attribute instead prompts for attribute AND mode together, in one
   * dialog (see helpers/skillRolls.mjs#chooseSkillRollAttributeAndMode /
   * apps/skill-roll-dialog.mjs): a Neutral/Vorteil/Nachteil toggle row
   * (Neutral active by default) plus one button per attribute option below
   * it - clicking an attribute button rolls immediately with whichever
   * mode is currently toggled active. An "oder" skill (attributeMode
   * "choice") offers one option per individual attribute; an "und/oder"
   * skill ("combine") offers one option per non-empty combination of its
   * attributes (each summed together), since the player may want any
   * subset, not just a single attribute.
   * @param {PointerEvent} event   The originating click event.
   * @param {HTMLElement} target   The capturing HTML element, carrying data-skill.
   * @private
   */
  static async #rollSkill(event, target) {
    event.preventDefault();
    // Shift+click excludes Spezial-Boni from this roll's attribute
    // modifier(s) - see helpers/skillRolls.mjs#rollSkillCheck.
    await rollSkillFromSheet(this.actor, target.dataset.skill, event.shiftKey);
  }

  /**
   * Handle drag start for macros.
   * @param {DragEvent} event   The drag start event
   * @private
   */
  _onDragStart(event) {
    const target = event.currentTarget;
    if ("link" in event.target.dataset) return;

    let dragData;
    if (target.dataset.itemId) {
      const item = this.actor.items.get(target.dataset.itemId);
      dragData = item.toDragData();
    }

    if (dragData) {
      event.dataTransfer.setData("text/plain", JSON.stringify(dragData));
    }
  }
}
