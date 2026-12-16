import { getCompanionActors, syncCompanionEffects } from '../helpers/companions.mjs';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * The "Gefährten" window opened from the sheet header of a creature that has companions (system.companionsEnabled,
 * Bändiger: Tierpartner). Drop an Actor on it to link it as a companion, remove it with the trash icon. Every change
 * (and the sync button) writes the companion bonuses of the owner to the companions - see helpers/companions.mjs.
 */
export class SKSKCompanionDialog extends HandlebarsApplicationMixin(ApplicationV2) {
  constructor(actor, options = {}) {
    super(options);
    this.actor = actor;
  }

  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ['sksk', 'companion-dialog'],
    window: { icon: 'fas fa-paw' },
    position: { width: 480, height: 'auto' },
    actions: {
      removeCompanion: SKSKCompanionDialog.#onRemoveCompanion,
      syncCompanions: SKSKCompanionDialog.#onSyncCompanions,
    },
  };

  /** @override */
  static PARTS = {
    form: { template: 'systems/sksk/templates/apps/companion-dialog.hbs' },
  };

  /** @override */
  get title() {
    return `${game.i18n.localize('SKSK.Companion.Title')}: ${this.actor.name}`;
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    context.companions = (this.actor.system.companions ?? []).map((entry, index) => {
      const companion = entry.uuid ? fromUuidSync(entry.uuid) : null;
      return { index, name: companion?.name ?? entry.name, missing: !companion, img: companion?.img ?? '' };
    });
    context.lifeBonus = Math.round(Number(this.actor.system.companionLifeBonus) || 0);
    context.damageBonus = Math.round(Number(this.actor.system.companionDamageBonus) || 0);
    return context;
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    const area = this.element.querySelector('.sksk-companion-dialog');
    area?.addEventListener('dragover', event => event.preventDefault());
    area?.addEventListener('drop', event => this.#onDrop(event));
  }

  async #onDrop(event) {
    event.preventDefault();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (data?.type !== 'Actor') return;
    const actor = await fromUuid(data.uuid);
    if (!actor) return;
    if (actor.id === this.actor.id) return ui.notifications.warn(game.i18n.localize('SKSK.Companion.NotSelf'));
    const companions = (this.actor.system.companions ?? []).map(entry => ({ ...entry }));
    if (companions.some(entry => entry.uuid === actor.uuid)) return ui.notifications.warn(game.i18n.localize('SKSK.Companion.Already'));
    companions.push({ uuid: actor.uuid, name: actor.name });
    await this.actor.update({ 'system.companions': companions });
    await syncCompanionEffects(this.actor);
    this.render();
  }

  static async #onRemoveCompanion(event, target) {
    const index = Number(target.dataset.index);
    const companions = (this.actor.system.companions ?? []).map(entry => ({ ...entry }));
    if (!companions[index]) return;
    companions.splice(index, 1);
    await this.actor.update({ 'system.companions': companions });
    await syncCompanionEffects(this.actor);
    this.render();
  }

  static async #onSyncCompanions() {
    await syncCompanionEffects(this.actor);
    ui.notifications.info(game.i18n.format('SKSK.Companion.Synced', { count: getCompanionActors(this.actor).length }));
  }
}
