import { SKSKMaterialsConfig } from '../apps/materials-config.mjs';
import { SKSKModelsConfig } from '../apps/models-config.mjs';
import { SKSKStatusEffectsConfig } from '../apps/status-effects-config.mjs';
import { SKSKTrainingMethodsConfig } from '../apps/training-methods-config.mjs';
import { SKSKCombatStylesConfig } from '../apps/combat-styles-config.mjs';
import { SKSKLanguagesConfig } from '../apps/languages-config.mjs';
import { SKSKSettingsExportImport } from '../apps/settings-export-import.mjs';
import { SKSKSkillUsageFpConfig } from '../apps/skill-usage-fp-config.mjs';
import { SKSKSkillRollApCostConfig } from '../apps/skill-roll-ap-cost-config.mjs';
import { SKSKLehrenConfig } from '../apps/lehren-config.mjs';
import { SKSKEffectKeyReference } from '../apps/effect-key-reference.mjs';
import { SKSKGeneralSettingsConfig } from '../apps/general-settings-config.mjs';
import { SKSKDeitiesConfig } from '../apps/deities-config.mjs';
import { SKSKResourcesConfig } from '../apps/resources-config.mjs';
import { SKSKSurvivalConfig } from '../apps/survival-config.mjs';
import { SKSKCombatStrengthConfig } from '../apps/combat-strength-config.mjs';
import { DEFAULT_COMBAT_RATES } from './combatRatings.mjs';
import { DEFAULT_COMBAT_EXCLUSIONS } from './combatStrength.mjs';
import { onResourceDefinitionsChanged } from './resourceDefinitions.mjs';

/**
 * Register world-scoped game settings for the system.
 */
export function registerSettings() {
  // Bundled behind the General Settings menu below (apps/general-settings-
  // config.mjs) rather than rendered as separate config:true fields by
  // Foundry's own Settings dialog - config:false hides them from that
  // native list.
  game.settings.register('sksk', 'skillPointsLevel10', {
    scope: 'world',
    config: false,
    type: Number,
    default: 200,
  });

  game.settings.register('sksk', 'skillPointsLevel5', {
    scope: 'world',
    config: false,
    type: Number,
    default: 400,
  });

  // The base max carry weight, before the size-category multiplier (see
  // helpers/inventory.mjs#computeMaxCarryWeight). Evaluated as a real Roll
  // formula against the actor's own roll data, so it can reference
  // "@attributes.str.value", "@attributes.str.mod", "@skills.<key>",
  // "@lvl", etc. Carry weight is a resource (see data/actor-base.mjs's
  // attribute schema), so the default deliberately references
  // "@attributes.str.baseValue" (Base-tier bonus only) rather than
  // ".value" - a GM authoring a custom formula should do the same unless
  // they specifically want Spezial-/Modifikator-Boni to affect it too.
  game.settings.register('sksk', 'carryWeightFormula', {
    scope: 'world',
    config: false,
    type: String,
    default: '@attributes.str.baseValue * 5',
  });

  // Whether Haltbarkeit (Durability) is tracked at all - see helpers/
  // materials.mjs#isDurabilityEnabled, consulted everywhere Weapon/Armor/
  // Item's own maxDurability is computed (data/weapon.mjs/armor.mjs/
  // item.mjs#prepareDerivedData) and everywhere it's spent (helpers/
  // actions.mjs#rollWeaponItem/rollItemUsage, helpers/damageApplication.mjs#
  // applyDamageFromChat) or shown on a sheet. Off by default so existing
  // worlds aren't suddenly shown/spending a stat they never configured
  // Material/Model values for.
  game.settings.register('sksk', 'durabilityEnabled', {
    scope: 'world',
    config: false,
    type: Boolean,
    default: false,
  });

  // The optional survival rules (food and water, helpers/survival.mjs) and their table state: where the party searches
  // for food, whether water is at hand, and the supply actors (edited in apps/survival-config.mjs).
  game.settings.register('sksk', 'survivalEnabled', {
    scope: 'world',
    config: false,
    type: Boolean,
    default: false,
  });
  game.settings.register('sksk', 'survivalEnvironment', {
    scope: 'world',
    config: false,
    type: String,
    default: 'normal',
  });
  game.settings.register('sksk', 'survivalWaterAvailable', {
    scope: 'world',
    config: false,
    type: Boolean,
    default: false,
  });
  game.settings.register('sksk', 'survivalSupplies', {
    scope: 'world',
    config: false,
    type: Array,
    default: [],
  });
  game.settings.registerMenu('sksk', 'survivalMenu', {
    name: 'SKSK.Survival.Config.Name',
    hint: 'SKSK.Survival.Config.Hint',
    label: 'SKSK.Survival.Config.Label',
    icon: 'fas fa-drumstick-bite',
    type: SKSKSurvivalConfig,
    restricted: true,
  });

  // Whether Beschwörung's "Tag der Beschwörungs-Existenz" and Manakapazität/
  // -regeneration's "Tagesabrechnung" FP settle automatically on every real
  // calendar day change via the optional Calendaria module, instead of only
  // at the next manually confirmed Anpassungs-/Genesungspause - see helpers/
  // calendarIntegration.mjs. Off by default (and inert without Calendaria
  // active regardless), so existing worlds see no behavior change.
  game.settings.register('sksk', 'calendariaDailySettlementEnabled', {
    scope: 'world',
    config: false,
    type: Boolean,
    default: false,
  });

  // Kampfstärke (combat strength, see helpers/combatStrength.mjs): the points
  // each grade is worth, and what is left out of the strength - edited via the
  // menu registered below.
  game.settings.register('sksk', 'combatStrengthRates', {
    scope: 'world',
    config: false,
    type: Object,
    default: { ...DEFAULT_COMBAT_RATES },
  });

  game.settings.register('sksk', 'combatStrengthExclusions', {
    scope: 'world',
    config: false,
    type: Object,
    default: { ...DEFAULT_COMBAT_EXCLUSIONS },
  });

  game.settings.registerMenu('sksk', 'combatStrengthMenu', {
    name: 'SKSK.CombatStrength.Config.Name',
    hint: 'SKSK.CombatStrength.Config.MenuHint',
    label: 'SKSK.CombatStrength.Config.Label',
    icon: 'fas fa-gauge-high',
    type: SKSKCombatStrengthConfig,
    restricted: true,
  });

  // GM-only menu bundling the four plain settings above into one dialog -
  // see apps/general-settings-config.mjs. Registered first so its button is
  // the first entry in the Skilled Skirmish settings list.
  game.settings.registerMenu('sksk', 'generalSettingsMenu', {
    name: 'SKSK.Settings.GeneralSettings.Name',
    hint: 'SKSK.Settings.GeneralSettings.Hint',
    label: 'SKSK.Settings.GeneralSettings.Label',
    icon: 'fas fa-sliders-h',
    type: SKSKGeneralSettingsConfig,
    restricted: true,
  });

  // GM-configurable list of materials selectable on Item/Armor/Weapon
  // items - see apps/materials-config.mjs and helpers/materials.mjs.
  // No native config UI for an array setting, so it's edited via the menu
  // registered below instead (config: false hides it from the normal
  // settings list).
  game.settings.register('sksk', 'materials', {
    scope: 'world',
    config: false,
    type: Array,
    default: [],
  });

  game.settings.registerMenu('sksk', 'materialsMenu', {
    name: 'SKSK.Settings.Materials.Name',
    hint: 'SKSK.Settings.Materials.Hint',
    label: 'SKSK.Settings.Materials.Label',
    icon: 'fas fa-gem',
    type: SKSKMaterialsConfig,
    restricted: true,
  });

  // GM-configurable lists of Weapon Models (by weapon type) and Armor
  // Models (Light Armor/Heavy Armor/Shield) - see apps/models-config.mjs
  // and helpers/models.mjs.
  game.settings.register('sksk', 'weaponModels', {
    scope: 'world',
    config: false,
    type: Array,
    default: [],
  });

  game.settings.register('sksk', 'armorModels', {
    scope: 'world',
    config: false,
    type: Array,
    default: [],
  });

  game.settings.registerMenu('sksk', 'modelsMenu', {
    name: 'SKSK.Settings.Models.Name',
    hint: 'SKSK.Settings.Models.Hint',
    label: 'SKSK.Settings.Models.Label',
    icon: 'fas fa-shapes',
    type: SKSKModelsConfig,
    restricted: true,
  });

  // GM-configurable list of Kampfstile (each entry {id, name}) - see
  // apps/combat-styles-config.mjs and data/technique.mjs. A Technique item
  // stores the chosen style's id and resolves it against this live list at
  // render/roll time, same convention as Training Methods below.
  game.settings.register('sksk', 'combatStyles', {
    scope: 'world',
    config: false,
    type: Array,
    default: [],
  });

  game.settings.registerMenu('sksk', 'combatStylesMenu', {
    name: 'SKSK.Settings.CombatStyles.Name',
    hint: 'SKSK.Settings.CombatStyles.Hint',
    label: 'SKSK.Settings.CombatStyles.Label',
    icon: 'fas fa-fist-raised',
    type: SKSKCombatStylesConfig,
    restricted: true,
  });

  // GM-configurable list of languages (each entry {id, name}) - see apps/languages-config.mjs and helpers/languages.mjs. Spezies,
  // Klassen and Talente grant languages from it; the actor sheet shows them (Allgemein > Charakter).
  game.settings.register('sksk', 'languages', {
    scope: 'world',
    config: false,
    type: Array,
    default: [],
  });

  game.settings.registerMenu('sksk', 'languagesMenu', {
    name: 'SKSK.Settings.Languages.Name',
    hint: 'SKSK.Settings.Languages.Hint',
    label: 'SKSK.Settings.Languages.Label',
    icon: 'fas fa-language',
    type: SKSKLanguagesConfig,
    restricted: true,
  });

  // GM-configurable list of Training methods (each entry {id, name,
  // mainSkill, mainRate, secondarySkills: [{skill, rate}]}) - see
  // apps/training-methods-config.mjs and helpers/training.mjs. Characters
  // use the header's Training button to spend hours training via one of
  // these, generating FP/hour into the trained skills' pending "gain".
  game.settings.register('sksk', 'trainingMethods', {
    scope: 'world',
    config: false,
    type: Array,
    default: [],
  });

  game.settings.registerMenu('sksk', 'trainingMethodsMenu', {
    name: 'SKSK.Settings.TrainingMethods.Name',
    hint: 'SKSK.Settings.TrainingMethods.Hint',
    label: 'SKSK.Settings.TrainingMethods.Label',
    icon: 'fas fa-dumbbell',
    type: SKSKTrainingMethodsConfig,
    restricted: true,
  });

  // GM-configurable catalog of Lehren (Lore), per skill - see apps/lehren-
  // config.mjs and helpers/lehren.mjs. Each skill has its own list; a
  // Character freely distributes a shared pool of 5 levels across one
  // skill's own Lehren (apps/lehren-dialog.mjs), gated per-Lehre by its own
  // minSkillLevel.
  game.settings.register('sksk', 'lehren', {
    scope: 'world',
    config: false,
    type: Object,
    default: {},
  });

  game.settings.registerMenu('sksk', 'lehrenMenu', {
    name: 'SKSK.Settings.Lehren.Name',
    hint: 'SKSK.Settings.Lehren.Hint',
    label: 'SKSK.Settings.Lehren.Label',
    icon: 'fas fa-book',
    type: SKSKLehrenConfig,
    restricted: true,
  });

  // GM-configurable FP-per-usage rates, keyed by skill - see
  // apps/skill-usage-fp-config.mjs and helpers/skillFp.mjs. Characters only
  // (like Training); NPCs never generate FP this way.
  game.settings.register('sksk', 'skillUsageFp', {
    scope: 'world',
    config: false,
    type: Object,
    default: {},
  });

  game.settings.registerMenu('sksk', 'skillUsageFpMenu', {
    name: 'SKSK.Settings.SkillUsageFp.Name',
    hint: 'SKSK.Settings.SkillUsageFp.Hint',
    label: 'SKSK.Settings.SkillUsageFp.Label',
    icon: 'fas fa-bolt',
    type: SKSKSkillUsageFpConfig,
    restricted: true,
  });

  // GM-configurable AP/RP-cost rates for rolling a skill check or a raw
  // attribute check while a Combat is active, keyed by skill+trigger or by
  // attribute - see helpers/skillRollCost.mjs and apps/skill-roll-ap-cost-
  // config.mjs. 2 by default wherever unconfigured (helpers/skillRollCost.mjs#
  // DEFAULT_AP_COST), not 0 - unlike skillUsageFp above, an unconfigured
  // rate here still costs something.
  game.settings.register('sksk', 'skillRollApCost', {
    scope: 'world',
    config: false,
    type: Object,
    default: {},
  });

  game.settings.registerMenu('sksk', 'skillRollApCostMenu', {
    name: 'SKSK.Settings.SkillRollApCost.Name',
    hint: 'SKSK.Settings.SkillRollApCost.Hint',
    label: 'SKSK.Settings.SkillRollApCost.Label',
    icon: 'fas fa-shoe-prints',
    type: SKSKSkillRollApCostConfig,
    restricted: true,
  });

  // GM-configurable list of status effects (each entry {id, predefined,
  // name, img, description}) - see apps/status-effects-config.mjs and
  // helpers/statusEffects.mjs. Seeded with the system's predefined,
  // mechanically-automated effects (CONFIG.SKSK.predefinedStatusEffects) on
  // "ready" if missing; a GM can also add fully custom, flavor-only ones.
  game.settings.register('sksk', 'statusEffects', {
    scope: 'world',
    config: false,
    type: Array,
    default: [],
  });

  // GM-configurable resource definitions (Leere, Glaube, ...) that Class/
  // Species/Talent items grant to their owner - see apps/resources-config.mjs
  // and helpers/resourceDefinitions.mjs.
  game.settings.register('sksk', 'resourceDefinitions', {
    scope: 'world',
    config: false,
    type: Array,
    default: [],
    onChange: () => onResourceDefinitionsChanged(),
  });

  game.settings.registerMenu('sksk', 'resourcesMenu', {
    name: 'SKSK.Settings.Resources.Name',
    hint: 'SKSK.Settings.Resources.Hint',
    label: 'SKSK.Settings.Resources.Label',
    icon: 'fas fa-gem',
    type: SKSKResourcesConfig,
    restricted: true,
  });

  game.settings.registerMenu('sksk', 'statusEffectsMenu', {
    name: 'SKSK.Settings.StatusEffects.Name',
    hint: 'SKSK.Settings.StatusEffects.Hint',
    label: 'SKSK.Settings.StatusEffects.Label',
    icon: 'fas fa-skull-crossbones',
    type: SKSKStatusEffectsConfig,
    restricted: true,
  });

  // GM-configurable list of Patrone (Deities) - see apps/deities-config.mjs
  // and helpers/religion.mjs. Each entry is a plain object: {id, name,
  // description, elements: [damageType], skills: [skillKey],
  // combinedSchoolOverride, canBePatron (default true), canBePactPartner,
  // combatRatings / pactCombatRatings (Kampfstärke as Patron / as Paktpartner),
  // domains: [string], deeds: [{id, name, amount,
  // type}], abilities: [{name, description}, ...]} - the "abilities" array
  // is always kept exactly deityAbilityCount entries long (see below), so
  // every Deity offers the same fixed number of numbered Patron abilities
  // for a Glaubensklasse to reference by index.
  game.settings.register('sksk', 'deities', {
    scope: 'world',
    config: false,
    type: Array,
    default: [],
  });

  // The fixed number of numbered "Fähigkeiten" every Deity's abilities
  // array must have - set once for the whole world (see apps/deities-
  // config.mjs, which resizes every Deity's abilities array to match
  // whenever this changes), not per-Deity.
  game.settings.register('sksk', 'deityAbilityCount', {
    scope: 'world',
    config: false,
    type: Number,
    default: 3,
  });

  game.settings.registerMenu('sksk', 'deitiesMenu', {
    name: 'SKSK.Settings.Deities.Name',
    hint: 'SKSK.Settings.Deities.Hint',
    label: 'SKSK.Settings.Deities.Label',
    icon: 'fas fa-hands-praying',
    type: SKSKDeitiesConfig,
    restricted: true,
  });

  // GM-only export/import of every world setting above as one JSON file -
  // see apps/settings-export-import.mjs. No backing setting of its own,
  // just a menu opening the export/import app.
  game.settings.registerMenu('sksk', 'exportImportMenu', {
    name: 'SKSK.Settings.ExportImport.Name',
    hint: 'SKSK.Settings.ExportImport.Hint',
    label: 'SKSK.Settings.ExportImport.Label',
    icon: 'fas fa-file-export',
    type: SKSKSettingsExportImport,
    restricted: true,
  });

  // GM-only read-only reference: every real system.* path a Foundry Active
  // Effect can target on an SKSK actor - see apps/effect-key-reference.mjs.
  // No backing setting - purely derived from CONFIG.SKSK at render time.
  game.settings.registerMenu('sksk', 'effectKeyReferenceMenu', {
    name: 'SKSK.Settings.EffectKeyReference.Name',
    hint: 'SKSK.Settings.EffectKeyReference.Hint',
    label: 'SKSK.Settings.EffectKeyReference.Label',
    icon: 'fas fa-key',
    type: SKSKEffectKeyReference,
    restricted: true,
  });
}
