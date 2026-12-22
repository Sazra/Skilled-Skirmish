import { grantSkillUsageFp, grantExtraPatronPrayerFp, formatSkillFpGrantText } from '../helpers/skillFp.mjs';
import { changeResource } from '../helpers/resourceUse.mjs';
import { postActionChatCard } from '../helpers/actions.mjs';
import {
  getWorldDeities, getActorDeitySlots, getDeitySlotCounts, getDeityKindField, canDeityServeAs, isPatronKind,
  getPatronGunstLevel, getExtraFaithList,
} from '../helpers/religion.mjs';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * The "Religion" window opened from a Character's own sheet header -
 * replaces the old "Gebet" (Prayer) window. Lets the player choose their
 * Patron and, where the actor has slots for them, Paktpartner, Zusatzpatrone
 * and Zusatzpaktpartner (system.religion, written immediately on change - see
 * data/actor-base.mjs#religion and helpers/religion.mjs), read the Patrons' description/domains/
 * elements, perform the original hours-of-prayer FP grant unchanged (see
 * helpers/skillFp.mjs#grantSkillUsageFp), and pick one of the Patron's
 * configured "Dinge und Taten" (deeds, of any of their Patrons) to immediately adjust their Glaube
 * (faith) skill's own invested points (positive or negative) - unlike
 * Prayer's FP, deeds are discrete events, not a rate to be trained, so they
 * write system.skills.faith.points directly rather than through the
 * pending "gain" pool.
 */
export class SKSKReligionDialog extends HandlebarsApplicationMixin(ApplicationV2) {
  constructor(actor, options = {}) {
    super(options);
    this.actor = actor;
    this.hours = 1;
    this.deedId = '';
    this.prayerKey = '';
  }

  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ['sksk', 'religion-dialog'],
    window: { icon: 'fas fa-hands-praying' },
    position: { width: 380, height: 'auto' },
    actions: {
      confirmPrayer: SKSKReligionDialog.#onConfirmPrayer,
      confirmDeed: SKSKReligionDialog.#onConfirmDeed,
    },
  };

  /** @override */
  static PARTS = {
    form: { template: 'systems/sksk/templates/apps/religion-dialog.hbs' },
  };

  /** @override */
  get title() {
    return `${game.i18n.localize('SKSK.Religion.Title')}: ${this.actor.name}`;
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    context.hours = this.hours;

    const slots = getActorDeitySlots(this.actor);
    const counts = getDeitySlotCounts(this.actor);
    const deities = getWorldDeities();
    context.slots = slots.map(slot => {
      const choices = { '': game.i18n.localize(isPatronKind(slot.kind) ? 'SKSK.Religion.NoPatron' : 'SKSK.Religion.NoPactPartner') };
      for (const deity of deities) {
        if (canDeityServeAs(deity, slot.kind)) choices[deity.id] = deity.name;
      }
      // A chosen deity that may no longer serve in this role stays visible instead of silently blanking.
      if (slot.deity && !(slot.deity.id in choices)) choices[slot.deity.id] = slot.deity.name;
      const label = game.i18n.localize(`SKSK.Religion.Kind.${slot.kind}`);
      return { ...slot, choices, label: counts[slot.kind] > 1 ? `${label} ${slot.index + 1}` : label };
    });

    const describe = (deity, slot) => ({
      name: deity.name,
      description: deity.description,
      domains: deity.domains?.filter(d => d) ?? [],
      elementLabels: (deity.elements ?? []).map(key => game.i18n.localize(CONFIG.SKSK.damageTypes[key] ?? key)),
    });
    const extraFaith = getExtraFaithList(this.actor);
    const patronSlots = slots.filter(slot => slot.deity && isPatronKind(slot.kind));
    context.patrons = patronSlots.map(slot => {
      const isExtra = slot.kind === 'extraPatron';
      const record = isExtra ? extraFaith[slot.index] : null;
      return {
        ...describe(slot.deity, slot),
        gunstLevel: getPatronGunstLevel(this.actor, slot.kind, slot.index),
        isExtra,
        index: slot.index,
        points: record?.points ?? 0,
        gain: record?.gain ?? 0,
      };
    });
    context.pactPartners = slots.filter(slot => slot.deity && !isPatronKind(slot.kind)).map(slot => describe(slot.deity, slot));
    context.hasPatron = context.patrons.length > 0;
    context.showPatronNames = context.patrons.length > 1;

    // Which Patron a prayer is for (only asked if there are several).
    const slotKey = slot => `${slot.kind}:${slot.index}`;
    if (!patronSlots.some(slot => slotKey(slot) === this.prayerKey)) this.prayerKey = patronSlots[0] ? slotKey(patronSlots[0]) : '';
    context.prayerChoices = Object.fromEntries(patronSlots.map(slot => [slotKey(slot), slot.deity.name]));
    context.prayerKey = this.prayerKey;

    // Deeds of every chosen Patron slot (named after the Patron if there are several); a deed adds its points
    // to the Gunst of the slot it is picked in.
    context.deedChoices = { '': game.i18n.localize('SKSK.Religion.SelectDeed') };
    for (const slot of patronSlots) {
      for (const deed of slot.deity.deeds ?? []) {
        context.deedChoices[`${slotKey(slot)}:${deed.id}`] = context.showPatronNames ? `${slot.deity.name}: ${deed.name}` : deed.name;
      }
    }
    context.deedId = this.deedId;

    return context;
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    this.element.querySelector('[data-religion-field="hours"]')?.addEventListener('change', event => {
      this.hours = Number(event.target.value) || 0;
    });
    for (const select of this.element.querySelectorAll('[data-religion-slot]')) {
      select.addEventListener('change', async event => {
        this.deedId = '';
        await this.#setSlot(select.dataset.religionSlot, Number(select.dataset.slotIndex), event.target.value);
        this.render();
      });
    }
    this.element.querySelector('[data-religion-field="prayerKey"]')?.addEventListener('change', event => {
      this.prayerKey = event.target.value;
    });
    for (const input of this.element.querySelectorAll('[data-religion-points]')) {
      input.addEventListener('change', async event => {
        const list = getExtraFaithList(this.actor);
        const index = Number(input.dataset.religionPoints);
        if (!list[index]) return;
        list[index].points = Math.max(0, Math.floor(Number(event.target.value) || 0));
        await this.actor.update({ 'system.religion.extraFaith': list });
        this.render();
      });
    }
    this.element.querySelector('[data-religion-field="deedId"]')?.addEventListener('change', event => {
      this.deedId = event.target.value;
    });
  }

  /**
   * Write the deity chosen in one slot: the main Patron is a plain id, every other kind an id array that is
   * padded to the slot count before the slot is set.
   * @param {string} kind
   * @param {number} index
   * @param {string} deityId   Blank for no deity.
   */
  async #setSlot(kind, index, deityId) {
    const field = getDeityKindField(kind);
    if (kind === 'patron') return this.actor.update({ [`system.religion.${field}`]: deityId });
    const count = getDeitySlotCounts(this.actor)[kind];
    const ids = Array.from({ length: count }, (_, i) => this.actor.system.religion[field]?.[i] ?? '');
    ids[index] = deityId;
    return this.actor.update({ [`system.religion.${field}`]: ids });
  }

  static async #onConfirmPrayer(event, target) {
    if (!(this.hours > 0)) return;
    const [kind, index] = (this.prayerKey || 'patron:0').split(':');
    const grant = kind === 'extraPatron'
      ? await grantExtraPatronPrayerFp(this.actor, Number(index), this.hours)
      : await grantSkillUsageFp(this.actor, 'faith', 'prayer', this.hours);
    let grantText = formatSkillFpGrantText(grant) || game.i18n.localize('SKSK.Religion.NoGain');
    // Bischof (Macht des Glaubens): every hour of prayer also gives Glaube.
    const perHour = this.actor.system.prayerFaithPerHour ?? 0;
    if (perHour > 0) {
      const change = await changeResource(this.actor, 'Glaube', Math.floor(this.hours * perHour));
      if (change) grantText += ` ${game.i18n.format('SKSK.Patron.PrayerFaith', { amount: change.to - change.from, value: change.to })}`;
    }
    const description = `${game.i18n.format('SKSK.Religion.PrayerDescription', { name: this.actor.name, hours: this.hours })} ${grantText}`;
    const extraHTML = `<div class="sksk-roll-description">${description}</div>`;
    await postActionChatCard(this.actor, game.i18n.localize('SKSK.Religion.PrayerTitle'), null, 0, extraHTML);
  }

  static async #onConfirmDeed(event, target) {
    const [kind, index, deedId] = (this.deedId || '').split(':');
    const slot = getActorDeitySlots(this.actor).find(s => s.kind === kind && s.index === Number(index));
    const deed = slot?.deity?.deeds?.find(d => d.id === deedId);
    if (!deed) return;
    if (kind === 'extraPatron') {
      const list = getExtraFaithList(this.actor);
      list[slot.index].points = Math.max(0, list[slot.index].points + deed.amount);
      await this.actor.update({ 'system.religion.extraFaith': list });
    } else {
      const current = this.actor.system.skills.faith?.points ?? 0;
      await this.actor.update({ 'system.skills.faith.points': Math.max(0, current + deed.amount) });
    }
    const description = game.i18n.format('SKSK.Religion.DeedDescription', {
      name: this.actor.name, deed: deed.name, amount: deed.amount,
    });
    const extraHTML = `<div class="sksk-roll-description">${description}</div>`;
    await postActionChatCard(this.actor, game.i18n.localize('SKSK.Religion.DeedTitle'), null, 0, extraHTML);
  }
}
