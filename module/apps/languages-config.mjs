const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * GM-only settings menu app for the world's list of languages ({id, name}). Spezies, Klassen and Talente grant languages from it
 * (data/languages.mjs); same add/remove-array-entry pattern as apps/combat-styles-config.mjs.
 */
export class SKSKLanguagesConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    id: 'sksk-languages-config',
    tag: 'form',
    classes: ['sksk', 'languages-config'],
    window: {
      title: 'SKSK.Settings.Languages.Name',
      icon: 'fas fa-language',
    },
    position: { width: 420, height: 'auto' },
    form: {
      handler: SKSKLanguagesConfig.#onSubmit,
      submitOnChange: true,
      closeOnSubmit: false,
    },
    actions: {
      addLanguage: SKSKLanguagesConfig.#addLanguage,
      removeLanguage: SKSKLanguagesConfig.#removeLanguage,
    },
  };

  /** @override */
  static PARTS = {
    form: {
      template: 'systems/sksk/templates/settings/languages-config.hbs',
      scrollable: [''],
    },
  };

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    context.languages = game.settings.get('sksk', 'languages') ?? [];
    return context;
  }

  /** @private */
  static async #onSubmit(event, form, formData) {
    const expanded = foundry.utils.expandObject(formData.object);
    const existing = game.settings.get('sksk', 'languages') ?? [];
    const languages = Object.entries(expanded.languages ?? {}).map(([index, entry]) => ({
      id: existing[index]?.id ?? foundry.utils.randomID(),
      name: entry.name ?? '',
    }));
    await game.settings.set('sksk', 'languages', languages);
  }

  /** @private */
  static async #addLanguage(event, target) {
    const languages = foundry.utils.deepClone(game.settings.get('sksk', 'languages') ?? []);
    languages.push({ id: foundry.utils.randomID(), name: '' });
    await game.settings.set('sksk', 'languages', languages);
    this.render();
  }

  /** @private */
  static async #removeLanguage(event, target) {
    const index = Number(target.dataset.index);
    const languages = foundry.utils.deepClone(game.settings.get('sksk', 'languages') ?? []);
    languages.splice(index, 1);
    await game.settings.set('sksk', 'languages', languages);
    this.render();
  }
}
