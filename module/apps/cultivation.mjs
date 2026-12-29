/**
 * "Kultivierung der Gesetze" (Wuxia-Meister, data/resourceUse.mjs kind "cultivate"): the window meditates for points
 * of the ability's resource (`rate` per hour) and spends them on an attribute (up to its maximum), skill points, the
 * maximum Mana or the maximum Life. Prices: helpers/package11Rules.mjs.
 */

import { findResource, changeResource } from '../helpers/resourceUse.mjs';
import {
  findSkillDefinition, getSkillLabel, getActorSkillLevel, getSkillLevel, getSkillTrainingLimit, computeSkillBonusTotals,
} from '../helpers/skills.mjs';
import { postActionChatCard } from '../helpers/actions.mjs';
import {
  cultivationAttributeCost, cultivationSkillCost, CULTIVATION_MANA_COST, CULTIVATION_LIFE_COST,
} from '../helpers/package11Rules.mjs';

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));

/** The skills the actor owns (has points in), with their points and level. */
function ownedSkills(actor) {
  if (actor.type !== 'character') return [];
  return Object.entries(actor.system.skills ?? {})
    .filter(([key, data]) => (data.points ?? 0) > 0 && [5, 10].includes(findSkillDefinition(key)?.maxLevel))
    .map(([key, data]) => ({ key, label: L(getSkillLabel(key)), points: data.points, level: getActorSkillLevel(actor, key) }))
    .sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang));
}

export default class SKSKCultivation extends foundry.applications.api.ApplicationV2 {

  static DEFAULT_OPTIONS = {
    classes: ['sksk', 'sksk-cultivation'],
    window: { title: 'SKSK.Cultivation.Title', resizable: true },
    position: { width: 640, height: 820 },
    actions: {
      meditate: SKSKCultivation.#meditate,
      attribute: SKSKCultivation.#attribute,
      skill: SKSKCultivation.#skill,
      mana: SKSKCultivation.#mana,
      life: SKSKCultivation.#life,
    },
  };

  /**
   * @param {Actor} actor
   * @param {object} use   The ability's resourceUse (resource, rate).
   * @param {object} [options]
   */
  constructor(actor, use, options = {}) {
    super({ id: `sksk-cultivation-${actor.id}`, ...options });
    this.actor = actor;
    this.use = use;
    this.hours = 1;
    this.skillKey = '';
    this.skillPoints = 1;
  }

  get resource() {
    return findResource(this.actor, this.use.resource);
  }

  get perHour() {
    return Math.max(0, Number(this.use.rate) || 0);
  }

  async _renderHTML() {
    const have = this.resource?.value ?? 0;
    const system = this.actor.system;
    const attributes = Object.entries(CONFIG.SKSK.attributes).map(([key, label]) => {
      const attribute = system.attributes[key];
      const full = attribute.totalUnclamped >= attribute.max;
      const cost = cultivationAttributeCost(attribute.baseValue + 1);
      return `
        <button type="button" class="jade-tile" data-action="attribute" data-key="${key}" ${full || have < cost ? 'disabled' : ''}>
          <span class="name">${esc(L(label))}</span>
          <span class="value">${attribute.baseValue}<small>/${attribute.max}</small></span>
          <span class="cost">${full ? esc(L('SKSK.Cultivation.Maximum')) : esc(L('SKSK.Cultivation.Cost', { cost }))}</span>
        </button>`;
    }).join('');

    const skills = ownedSkills(this.actor);
    if (!skills.some(entry => entry.key === this.skillKey)) this.skillKey = skills[0]?.key ?? '';
    const skillCost = cultivationSkillCost(this.skillPoints);
    const skillBlock = skills.length ? `
      <div class="row">
        <select name="skill">${skills.map(entry => `<option value="${entry.key}" ${entry.key === this.skillKey ? 'selected' : ''}>${esc(entry.label)} · ${entry.points} (${entry.level})</option>`).join('')}</select>
        <input type="number" name="skillPoints" value="${this.skillPoints}" min="1" step="1" />
        <button type="button" class="seal-button" data-action="skill" ${this.skillPoints > 0 && have >= skillCost ? '' : 'disabled'}>${esc(L('SKSK.Cultivation.Comprehend'))} <em>${skillCost}</em></button>
      </div>` : `<p class="hint">${esc(L('SKSK.Cultivation.NoSkills'))}</p>`;

    const vessel = (action, glyph, label, bought, cost) => `
      <button type="button" class="jade-tile vessel" data-action="${action}" ${have >= cost ? '' : 'disabled'}>
        <span class="glyph">${glyph}</span>
        <span class="name">${esc(L(label))}</span>
        <span class="value">+1</span>
        <span class="cost">${esc(L('SKSK.Cultivation.Cost', { cost }))} · ${esc(L('SKSK.Cultivation.Bought', { amount: bought }))}</span>
      </button>`;

    return `
      <div class="dantian">
        <div class="bagua"><span>☰</span><span>☱</span><span>☲</span><span>☳</span><span>☷</span><span>☶</span><span>☵</span><span>☴</span></div>
        <div class="core"><span class="glyph">☯</span><strong>${have}</strong><small>${esc(this.resource?.name ?? this.use.resource)}</small></div>
      </div>
      <section>
        <h3><span class="glyph">悟</span> ${esc(L('SKSK.Cultivation.Meditation'))}</h3>
        <div class="row">
          <label>${esc(L('SKSK.Cultivation.Hours'))}</label>
          <input type="number" name="hours" value="${this.hours}" min="1" step="1" />
          <button type="button" class="seal-button" data-action="meditate">${esc(L('SKSK.Cultivation.Meditate'))} <em>+${this.hours * this.perHour}</em></button>
        </div>
      </section>
      <section>
        <h3><span class="glyph">体</span> ${esc(L('SKSK.Cultivation.Body'))}</h3>
        <div class="tiles">${attributes}</div>
      </section>
      <section>
        <h3><span class="glyph">术</span> ${esc(L('SKSK.Cultivation.Arts'))}</h3>
        ${skillBlock}
      </section>
      <section>
        <h3><span class="glyph">气</span> ${esc(L('SKSK.Cultivation.Vessels'))}</h3>
        <div class="tiles two">
          ${vessel('mana', '气', 'SKSK.Cultivation.ManaSea', system.cultivation.mana, CULTIVATION_MANA_COST)}
          ${vessel('life', '命', 'SKSK.Cultivation.LifeEssence', system.cultivation.life, CULTIVATION_LIFE_COST)}
        </div>
      </section>`;
  }

  _replaceHTML(result, content) {
    const scroll = content.scrollTop;
    content.innerHTML = result;
    content.scrollTop = scroll;
    const bind = (selector, handler) => content.querySelector(selector)?.addEventListener('change', (event) => {
      handler(event.target.value);
      this.render();
    });
    bind('input[name="hours"]', value => { this.hours = Math.max(1, Math.floor(Number(value) || 1)); });
    bind('select[name="skill"]', value => { this.skillKey = value; });
    bind('input[name="skillPoints"]', value => { this.skillPoints = Math.max(1, Math.floor(Number(value) || 1)); });
  }

  /** Pay the price (false if it is not there) and tell the table. */
  async #spend(cost, text) {
    if ((this.resource?.value ?? 0) < cost) return false;
    const change = await changeResource(this.actor, this.use.resource, -cost);
    if (!change) return false;
    await postActionChatCard(this.actor, L('SKSK.Cultivation.Title'), null, 0,
      `<div class="sksk-roll-line">${text}</div><div class="sksk-roll-line">${L('SKSK.Cultivation.Spent', { resource: esc(change.name), from: change.from, to: change.to })}</div>`);
    return true;
  }

  static async #meditate() {
    const gain = this.hours * this.perHour;
    const change = await changeResource(this.actor, this.use.resource, gain);
    if (!change) return;
    await postActionChatCard(this.actor, L('SKSK.Cultivation.Title'), null, 0,
      `<div class="sksk-roll-line">${L('SKSK.Cultivation.Meditated', { name: esc(this.actor.name), hours: this.hours, amount: change.to - change.from, resource: esc(change.name) })}</div>`);
    this.render();
  }

  static async #attribute(event, target) {
    const key = target.dataset.key;
    const attribute = this.actor.system.attributes[key];
    if (attribute.totalUnclamped >= attribute.max) return;
    const value = attribute.baseValue + 1;
    const text = L('SKSK.Cultivation.AttributeRaised', { attribute: esc(L(CONFIG.SKSK.attributes[key])), value });
    if (await this.#spend(cultivationAttributeCost(value), text)) {
      await this.actor.update({ [`system.attributes.${key}.rawValue`]: this.actor.system.attributes[key].rawValue + 1 });
    }
    this.render();
  }

  static async #skill() {
    const key = this.skillKey;
    const points = this.skillPoints;
    if (!key || points < 1) return;
    const text = L('SKSK.Cultivation.SkillRaised', { skill: esc(L(getSkillLabel(key))), points });
    if (await this.#spend(cultivationSkillCost(points), text)) {
      const total = (this.actor.system.skills[key].points ?? 0) + points;
      const update = { [`system.skills.${key}.points`]: total };
      // Himmelsmacht may go beyond the training limit: the limit follows the level bought with it.
      const permanent = computeSkillBonusTotals(this.actor)[key] ?? 0;
      const reached = getSkillLevel(total, findSkillDefinition(key).maxLevel, permanent);
      if (reached > getSkillTrainingLimit(this.actor, key, permanent)) update[`system.cultivation.skillLevel.${key}`] = reached;
      await this.actor.update(update);
    }
    this.render();
  }

  static async #mana() {
    if (await this.#spend(CULTIVATION_MANA_COST, L('SKSK.Cultivation.ManaRaised'))) {
      await this.actor.update({ 'system.cultivation.mana': this.actor.system.cultivation.mana + 1 });
    }
    this.render();
  }

  static async #life() {
    if (await this.#spend(CULTIVATION_LIFE_COST, L('SKSK.Cultivation.LifeRaised'))) {
      await this.actor.update({ 'system.cultivation.life': this.actor.system.cultivation.life + 1 });
    }
    this.render();
  }
}

/**
 * The ability "Kultivierung der Gesetze": opens the window.
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<*>}
 */
export async function useCultivateAbility(actor, item, ability) {
  if (!findResource(actor, ability.resourceUse.resource)) {
    return ui.notifications.warn(L('SKSK.ResourceUse.NoResource', { name: ability.name, resource: ability.resourceUse.resource }));
  }
  return new SKSKCultivation(actor, ability.resourceUse).render({ force: true });
}
