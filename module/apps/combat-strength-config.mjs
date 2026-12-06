import { COMBAT_RATING_TIERS, DEFAULT_COMBAT_RATES } from '../helpers/combatRatings.mjs';
import { getCombatStrengthRates, getCombatStrengthExclusions } from '../helpers/combatStrength.mjs';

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
    return context;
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
    await game.settings.set('sksk', 'combatStrengthExclusions', {
      skillCategories: Object.keys(CONFIG.SKSK.skillCategories).filter(key => data.excludeSkillCategory?.[key]),
      attributes: Object.keys(CONFIG.SKSK.attributes).filter(key => data.excludeAttribute?.[key]),
    });
  }

  /** Back to the default points per grade. @private */
  static async #onResetRates() {
    await game.settings.set('sksk', 'combatStrengthRates', { ...DEFAULT_COMBAT_RATES });
    this.render();
  }
}
