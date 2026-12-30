import { manaPrice } from '../helpers/deathRules.mjs';
import { grantSkillUsageFp } from '../helpers/skillFp.mjs';
import { getSkillLabel } from '../helpers/skills.mjs';
import { postActionChatCard } from '../helpers/actions.mjs';
import {
  getResizedTotems, getTotemAttributeChoices, syncTotemAttributeEffect, addTotemTalent, removeTotemTalent,
} from '../helpers/totem.mjs';
import { isCombatActive } from '../helpers/statusEffects.mjs';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * The "Totem" window opened from a Character's own sheet header - a list of
 * totem slots sized to the Totem skill's own level (GM-tab adjustable via
 * system.totemSlotsBonus/totemSlotsMultiplier - see helpers/totem.mjs#
 * computeTotemSlots). An empty slot lets the player freely name a totem
 * (orientation only); "Totem binden" locks the name, grants Totem's
 * "totemBond" FP, and creates a linked, initially-disabled ActiveEffect on
 * the actor - the row's Effects button opens that effect's own native
 * Foundry config sheet for free-form Changes. Once bound, "Totem aktivieren"
 * pays 2 AP + the row's own Mana-per-round cost up front, flips the linked
 * effect's disabled flag off, and grants "totemUsed" FP; "Totem
 * deaktivieren" reverses both (no FP). Every still-active totem drains its
 * own Mana-per-round cost at this actor's own Combat turn start,
 * auto-deactivating on insufficient Mana - see helpers/statusEffects.mjs#
 * handleTotemTurnStart. "Zeile löschen/freigeben" clears the slot AND
 * deletes its linked effect. Like SKSKSummoningDialog, each row writes
 * immediately (no separate Confirm step); the dialog stays open and
 * re-renders after each action.
 */
export class SKSKTotemDialog extends HandlebarsApplicationMixin(ApplicationV2) {
  constructor(actor, options = {}) {
    super(options);
    this.actor = actor;
  }

  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ['sksk', 'totem-dialog'],
    window: { icon: 'fas fa-monument' },
    position: { width: 560, height: 'auto' },
    actions: {
      bindTotem: SKSKTotemDialog.#onBindTotem,
      unbindTotem: SKSKTotemDialog.#onUnbindTotem,
      toggleTotemActive: SKSKTotemDialog.#onToggleTotemActive,
      openTotemEffect: SKSKTotemDialog.#onOpenTotemEffect,
      clearTotemItem: SKSKTotemDialog.#onClearTotemItem,
    },
  };

  /** @override */
  static PARTS = {
    form: { template: 'systems/sksk/templates/apps/totem-dialog.hbs' },
  };

  /** @override */
  get title() {
    return `${game.i18n.localize('SKSK.TotemDialog.Title')}: ${this.actor.name}`;
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const bonus = this.actor.system.totemAttributeBonus ?? 0;
    context.showAttribute = bonus !== 0;
    context.totems = getResizedTotems(this.actor).map(entry => ({
      ...entry, attributeChoices: getTotemAttributeChoices(entry.attribute),
    }));
    return context;
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    this.element.querySelectorAll('[data-totem-attribute]').forEach(el => {
      el.addEventListener('change', async event => {
        const index = Number(event.target.dataset.index);
        const totems = getResizedTotems(this.actor);
        if (!totems[index]) return;
        totems[index].attribute = event.target.value;
        await this.actor.update({ 'system.totems': totems });
        await syncTotemAttributeEffect(this.actor, totems[index]);
      });
    });
    this.element.querySelectorAll('.totem-row').forEach(row => {
      row.addEventListener('dragover', event => event.preventDefault());
      row.addEventListener('drop', event => this.#onDropOnRow(event, Number(row.dataset.index)));
    });
    this.element.querySelectorAll('[data-totem-mana-cost]').forEach(el => {
      el.addEventListener('change', async event => {
        const index = Number(event.target.dataset.index);
        const totems = getResizedTotems(this.actor);
        if (!totems[index]) return;
        totems[index].manaCostPerRound = Math.max(0, Number(event.target.value) || 0);
        await this.actor.update({ 'system.totems': totems });
      });
    });
  }

  /** The Talent dropped on a bound row gives its ability while the totem is active. */
  async #onDropOnRow(event, index) {
    event.preventDefault();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (data?.type !== 'Item') return;
    const item = await fromUuid(data.uuid);
    if (item?.type !== 'talent') return ui.notifications.warn(game.i18n.localize('SKSK.TotemDialog.TalentOnly'));
    const totems = getResizedTotems(this.actor);
    if (!totems[index]?.bound) return ui.notifications.warn(game.i18n.localize('SKSK.TotemDialog.BindFirst'));
    // Replacing a Talent of an active totem: the old copy goes, the new one comes.
    const used = await removeTotemTalent(this.actor, index);
    totems[index] = { ...totems[index], itemUuid: item.uuid, itemName: item.name, abilityChargesUsed: 0 };
    await this.actor.update({ 'system.totems': totems });
    if (totems[index].active) await addTotemTalent(this.actor, totems[index], index);
    this.render();
  }

  static async #onClearTotemItem(event, target) {
    const index = Number(target.dataset.index);
    const totems = getResizedTotems(this.actor);
    if (!totems[index]) return;
    await removeTotemTalent(this.actor, index);
    totems[index] = { ...totems[index], itemUuid: '', itemName: '', abilityChargesUsed: 0 };
    await this.actor.update({ 'system.totems': totems });
    this.render();
  }

  static async #onBindTotem(event, target) {
    const index = Number(target.dataset.index);
    const row = target.closest('.totem-row');
    const name = row.querySelector('[data-totem-name]').value.trim();

    const totems = getResizedTotems(this.actor);
    if (!totems[index] || totems[index].bound) return;

    const [effect] = await this.actor.createEmbeddedDocuments('ActiveEffect', [{
      name: name || game.i18n.localize('SKSK.TotemDialog.Title'),
      img: 'icons/svg/aura.svg',
      disabled: true,
    }]);

    totems[index] = {
      name, bound: true, active: false, effectId: effect.id, manaCostPerRound: this.actor.system.totemManaCostPerRound || 0,
      attribute: '', itemUuid: '', itemName: '', abilityChargesUsed: 0,
    };
    await this.actor.update({ 'system.totems': totems });

    const grant = await grantSkillUsageFp(this.actor, 'totem', 'totemBond');
    const skillLabel = game.i18n.localize(getSkillLabel('totem'));
    const descriptionHTML = `<div class="sksk-roll-description">${game.i18n.format('SKSK.TotemDialog.BindDescription', {
      name: this.actor.name, totemName: name || '?', amount: grant?.amount ?? 0, skill: skillLabel,
    })}</div>`;
    await postActionChatCard(this.actor, game.i18n.localize('SKSK.TotemDialog.Bind'), null, 0, descriptionHTML);

    this.render();
  }

  static async #onUnbindTotem(event, target) {
    const index = Number(target.dataset.index);
    const totems = getResizedTotems(this.actor);
    const entry = totems[index];
    if (!entry || !entry.bound) return;

    if (entry.effectId) {
      const effect = this.actor.effects.get(entry.effectId);
      if (effect) await effect.delete();
    }

    await removeTotemTalent(this.actor, index);
    totems[index] = { name: '', bound: false, active: false, effectId: '', manaCostPerRound: 0, attribute: '', itemUuid: '', itemName: '', abilityChargesUsed: 0 };
    await this.actor.update({ 'system.totems': totems });
    this.render();
  }

  static async #onOpenTotemEffect(event, target) {
    const index = Number(target.dataset.index);
    const totems = getResizedTotems(this.actor);
    const entry = totems[index];
    if (!entry?.effectId) return;

    const effect = this.actor.effects.get(entry.effectId);
    if (!effect) return;
    effect.sheet.render(true);
  }

  static async #onToggleTotemActive(event, target) {
    const index = Number(target.dataset.index);
    const totems = getResizedTotems(this.actor);
    const entry = totems[index];
    if (!entry || !entry.bound) return;

    const effect = entry.effectId ? this.actor.effects.get(entry.effectId) : null;

    if (entry.active) {
      if (effect) await effect.update({ disabled: true });
      const used = await removeTotemTalent(this.actor, index);
      totems[index] = { ...entry, active: false, ...(used === null ? {} : { abilityChargesUsed: used }) };
      await this.actor.update({ 'system.totems': totems });
      await postActionChatCard(this.actor, game.i18n.localize('SKSK.TotemDialog.Deactivate'),
        null, 0, `<div class="sksk-roll-line"><strong>${entry.name || '?'}</strong></div>`);
      this.render();
      return;
    }

    // Outside of Combat entirely (see helpers/statusEffects.mjs#
    // isCombatActive), AP is never checked/spent at all - only Mana still
    // applies normally, mirroring helpers/technique-rolls.mjs#payTechniqueCost.
    const combatActive = isCombatActive();
    const ap = this.actor.system.actionPoints.value;
    if (combatActive && ap < 2) return ui.notifications.warn(game.i18n.localize('SKSK.Action.NotEnoughAP'));
    // A creature with a fixed totem cost (Ulfsark) pays that.
    if (this.actor.system.totemManaCostPerRound > 0) entry.manaCostPerRound = this.actor.system.totemManaCostPerRound;
    const price = manaPrice(this.actor, entry.manaCostPerRound);
    if (price === null) return;
    const mana = this.actor.system.mana.value;
    if (mana < price) return ui.notifications.warn(game.i18n.localize('SKSK.TotemDialog.NotEnoughMana'));

    await syncTotemAttributeEffect(this.actor, entry);
    if (effect) await effect.update({ disabled: false });
    totems[index] = { ...entry, active: true };
    await this.actor.update({
      'system.totems': totems,
      ...(combatActive ? { 'system.actionPoints.value': ap - 2 } : {}),
      'system.mana.value': mana - price,
    });

    await addTotemTalent(this.actor, totems[index], index);
    const grant = await grantSkillUsageFp(this.actor, 'totem', 'totemUsed');
    const skillLabel = game.i18n.localize(getSkillLabel('totem'));
    const descriptionHTML = `<div class="sksk-roll-description">${game.i18n.format('SKSK.TotemDialog.ActivateDescription', {
      name: this.actor.name, totemName: entry.name || '?', amount: grant?.amount ?? 0, skill: skillLabel,
    })}</div>`;
    await postActionChatCard(this.actor, game.i18n.localize('SKSK.TotemDialog.Activate'), null, 0, descriptionHTML);

    this.render();
  }
}
