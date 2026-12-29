import {
  getSupplies, getSurvivalEnvironment, isWaterPlentiful, isItemPile, isSurvivalTracked, getSurvivalProfile,
  waterEveryone, feedEveryone,
} from '../helpers/survival.mjs';
import { SEARCH_ENVIRONMENTS } from '../helpers/survivalRules.mjs';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * The GM's "Versorgung" window of the survival rules (helpers/survival.mjs): where the party searches for food, whether
 * water is at hand, the supply actors (an Item Pile such as a camp store, or any actor), who eats from each, and who
 * takes part at all. Every change is saved at once.
 */
export class SKSKSurvivalConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    id: 'sksk-survival-config',
    classes: ['sksk', 'survival-config'],
    window: { title: 'SKSK.Survival.Config.Name', icon: 'fas fa-drumstick-bite', resizable: true },
    position: { width: 520, height: 640 },
    actions: {
      addSupply: SKSKSurvivalConfig.#onAddSupply,
      removeSupply: SKSKSurvivalConfig.#onRemoveSupply,
      openSupply: SKSKSurvivalConfig.#onOpenSupply,
      feedAll: SKSKSurvivalConfig.#onFeedAll,
    },
  };

  /** @override */
  static PARTS = {
    form: { template: 'systems/sksk/templates/apps/survival-config.hbs', scrollable: [''] },
  };

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const supplies = getSupplies();
    const supplyIds = new Set(supplies.map(entry => entry.id));
    const characters = game.actors.filter(actor => actor.type === 'character' && !isItemPile(actor))
      .sort((a, b) => a.name.localeCompare(b.name));
    const participants = characters.filter(isSurvivalTracked);

    context.environment = getSurvivalEnvironment();
    context.environmentChoices = Object.fromEntries(SEARCH_ENVIRONMENTS.map(key => [key, `SKSK.Survival.Environment.${key}`]));
    context.waterAvailable = isWaterPlentiful();
    context.supplies = supplies.map(entry => ({
      id: entry.id, name: game.actors.get(entry.id)?.name ?? '?', available: !!entry.available,
      eaters: participants.map(actor => ({ id: actor.id, name: actor.name, checked: !!entry.eaters?.includes(actor.id) })),
    }));
    // Item Piles first, they are the natural stores.
    context.candidates = game.actors.filter(actor => !supplyIds.has(actor.id))
      .sort((a, b) => (isItemPile(b) - isItemPile(a)) || a.name.localeCompare(b.name))
      .map(actor => ({ id: actor.id, label: isItemPile(actor) ? `${actor.name} (Item Pile)` : actor.name }));
    context.characters = characters.map(actor => {
      const tracked = isSurvivalTracked(actor);
      const profile = tracked ? getSurvivalProfile(actor) : null;
      return {
        id: actor.id, name: actor.name, tracked,
        np: actor.system.survival.np, need: profile?.need, dry: actor.system.survival.dry, limit: profile?.waterLimit,
      };
    });
    return context;
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    for (const element of this.element.querySelectorAll('[data-survival]')) {
      element.addEventListener('change', event => this.#onChange(event.currentTarget));
    }
  }

  async #onChange(element) {
    const { survival, id, eater } = element.dataset;
    if (survival === 'environment') await game.settings.set('sksk', 'survivalEnvironment', element.value);
    else if (survival === 'water') {
      await game.settings.set('sksk', 'survivalWaterAvailable', element.checked);
      if (element.checked) await waterEveryone();
    } else if (survival === 'tracked') {
      await game.actors.get(id)?.update({ 'system.survival.tracked': element.checked ? 'yes' : 'no' });
    } else {
      const supplies = foundry.utils.deepClone(getSupplies());
      const entry = supplies.find(candidate => candidate.id === id);
      if (!entry) return;
      if (survival === 'available') entry.available = element.checked;
      else if (survival === 'eater') {
        const eaters = new Set(entry.eaters ?? []);
        if (element.checked) eaters.add(eater);
        else eaters.delete(eater);
        entry.eaters = [...eaters];
      }
      await game.settings.set('sksk', 'survivalSupplies', supplies);
    }
    this.render();
  }

  static async #onAddSupply() {
    const id = this.element.querySelector('[data-supply-add]')?.value;
    if (!id) return;
    await game.settings.set('sksk', 'survivalSupplies', [...getSupplies(), { id, available: true, eaters: [] }]);
    this.render();
  }

  static async #onRemoveSupply(event, target) {
    await game.settings.set('sksk', 'survivalSupplies', getSupplies().filter(entry => entry.id !== target.dataset.id));
    this.render();
  }

  static async #onOpenSupply(event, target) {
    const actor = game.actors.get(target.dataset.id);
    if (!actor) return;
    const piles = game.itempiles?.API;
    if (piles && isItemPile(actor)) return piles.renderItemPileInterface(actor, { useDefaultCharacter: true });
    actor.sheet.render(true);
  }

  static async #onFeedAll() {
    await feedEveryone();
    ui.notifications.info(game.i18n.localize('SKSK.Survival.Config.FedAll'));
    this.render();
  }
}
