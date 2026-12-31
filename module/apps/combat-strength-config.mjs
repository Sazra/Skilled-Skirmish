import { COMBAT_RATING_TIERS, DEFAULT_COMBAT_RATES } from '../helpers/combatRatings.mjs';
import {
  getCombatStrengthRates, getCombatStrengthExclusions, DEFAULT_COMBAT_EXCLUSIONS,
} from '../helpers/combatStrength.mjs';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * GM-only settings menu for the Kampfstärke (combat strength) simulation
 * values - see helpers/combatStrength.mjs: the points each grade is worth per
 * attribute point/skill level, the flat Nachteil penalties, and which
 * attributes/skill categories do not count towards the strength at all.
 */
export class SKSKCombatStrengthConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    id: 'sksk-combat-strength-config',
    tag: 'form',
    classes: ['sksk', 'combat-strength-config'],
    window: {
      title: 'SKSK.CombatStrength.Config.Name',
      icon: 'fas fa-gauge-high',
    },
    position: { width: 460, height: 'auto' },
    form: {
      handler: SKSKCombatStrengthConfig.#onSubmit,
      submitOnChange: true,
      closeOnSubmit: false,
    },
    actions: {
      resetRates: SKSKCombatStrengthConfig.#onResetRates,
    },
  };

  /** @override */
  static PARTS = {
    form: {
      template: 'systems/sksk/templates/settings/combat-strength-config.hbs',
      scrollable: [''],
    },
  };

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const rates = getCombatStrengthRates();
    const exclusions = getCombatStrengthExclusions();
    context.rateRows = COMBAT_RATING_TIERS.map(tier => ({
      tier, label: `SKSK.CombatStrength.Tier.${tier}`, value: rates[tier],
    }));
    context.disadvantageReduced = rates.disadvantageReduced;
    context.skillCategories = Object.entries(CONFIG.SKSK.skillCategories).map(([key, label]) => ({
      key, label, excluded: exclusions.skillCategories.includes(key),
    }));
    context.attributes = Object.entries(CONFIG.SKSK.attributes).map(([key, label]) => ({
      key, label, excluded: exclusions.attributes.includes(key),
    }));
    const categories = SKSKCombatStrengthConfig.#exceptionCategories(exclusions);
    context.ratedCategories = categories.map(key => ({
      key, label: CONFIG.SKSK.skillCategories[key], rated: exclusions.ratedCategories.includes(key),
    }));
    context.countedSkills = categories.flatMap(category => Object.entries(CONFIG.SKSK.skills[category] ?? {})
      .map(([key, def]) => ({ key, label: def.label, counted: exclusions.countedSkills.includes(key) })));
    return context;
  }

  /**
   * The categories the exception lists offer: those excluded by default or right now.
   * @param {{skillCategories: string[]}} exclusions
   * @return {string[]}
   * @private
   */
  static #exceptionCategories(exclusions) {
    return Object.keys(CONFIG.SKSK.skillCategories).filter(key =>
      DEFAULT_COMBAT_EXCLUSIONS.skillCategories.includes(key) || exclusions.skillCategories.includes(key));
  }

  /** @private */
  static async #onSubmit(event, form, formData) {
    const data = foundry.utils.expandObject(formData.object);
    const rates = {};
    for (const tier of COMBAT_RATING_TIERS) rates[tier] = Number(data.rate?.[tier]);
    rates.disadvantageReduced = Number(data.rate?.disadvantageReduced);
    for (const key of Object.keys(rates)) {
      if (!Number.isFinite(rates[key])) rates[key] = DEFAULT_COMBAT_RATES[key];
    }
    await game.settings.set('sksk', 'combatStrengthRates', rates);
    // An exception the form does not show (its category is not excluded) is kept as it is.
    const exclusions = getCombatStrengthExclusions();
    const categories = SKSKCombatStrengthConfig.#exceptionCategories(exclusions);
    const skills = categories.flatMap(category => Object.keys(CONFIG.SKSK.skills[category] ?? {}));
    const merge = (saved, offered, checked) => [
      ...saved.filter(key => !offered.includes(key)),
      ...offered.filter(key => checked?.[key]),
    ];
    await game.settings.set('sksk', 'combatStrengthExclusions', {
      skillCategories: Object.keys(CONFIG.SKSK.skillCategories).filter(key => data.excludeSkillCategory?.[key]),
      attributes: Object.keys(CONFIG.SKSK.attributes).filter(key => data.excludeAttribute?.[key]),
      ratedCategories: merge(exclusions.ratedCategories, categories, data.ratedCategory),
      countedSkills: merge(exclusions.countedSkills, skills, data.countSkill),
    });
    // A newly excluded category brings its own exception boxes.
    this.render();
  }

  /** Back to the default points per grade. @private */
  static async #onResetRates() {
    await game.settings.set('sksk', 'combatStrengthRates', { ...DEFAULT_COMBAT_RATES });
    this.render();
  }
}
