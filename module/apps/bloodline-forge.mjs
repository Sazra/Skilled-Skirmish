/**
 * "Erschaffung einer Blutlinie" (Hexenmeister): the user picks which Blutlinien merge. A star grows with one spike per
 * chosen line, the new line "???" sits in its middle with the summed purity and the chosen skills. Creating it removes
 * the merged lines; its name and ability are left for the GM. Rules: helpers/hexenmeisterRules.mjs.
 */

import {
  FORGE_MAX_SKILLS, FORGE_SKILL_BONUS, forgeCandidates, forgeShare, forgeStar, buildForgedLine,
} from '../helpers/hexenmeisterRules.mjs';
import { normalizeShare } from '../helpers/bloodlines.mjs';
import { getActorSkillLevel } from '../helpers/skills.mjs';

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));

const SIZE = Object.freeze({ cx: 360, cy: 270, outer: 218, inner: 80, short: 150 });
const CORE_RADIUS = 100;

/** A colour of its own for each owned line, spread around the colour wheel. */
const lineColor = index => `hsl(${(index * 67 + 345) % 360} 72% 56%)`;

/** Skill key -> localized label over every skill category. */
function skillLabel(key) {
  for (const category of Object.values(CONFIG.SKSK.skills)) if (category[key]) return L(category[key].label);
  return key;
}

/** The actor's level of every skill. */
function skillLevels(actor) {
  const levels = {};
  for (const category of Object.values(CONFIG.SKSK.skills)) {
    for (const key of Object.keys(category)) levels[key] = getActorSkillLevel(actor, key);
  }
  return levels;
}

export default class SKSKBloodlineForge extends foundry.applications.api.ApplicationV2 {

  static DEFAULT_OPTIONS = {
    classes: ['sksk', 'sksk-forge'],
    window: { title: 'SKSK.Forge.Title', resizable: true },
    position: { width: 760, height: 860 },
    actions: {
      toggleLine: SKSKBloodlineForge.#toggleLine,
      toggleSkill: SKSKBloodlineForge.#toggleSkill,
      create: SKSKBloodlineForge.#create,
    },
  };

  /**
   * @param {Actor} actor
   * @param {Item} classItem   The Class item holding the ability (remembers that the line was created).
   * @param {object} [options]
   */
  constructor(actor, classItem, options = {}) {
    super({ id: `sksk-forge-${actor.id}`, ...options });
    this.actor = actor;
    this.classItem = classItem;
    this.lineIds = [];
    this.skills = [];
    this.spell = '';
  }

  /** The actor's lines, in their order on the sheet. */
  get ownedLines() {
    return this.actor.items.filter(item => item.type === 'bloodline').sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  }

  async _renderHTML() {
    const owned = this.ownedLines;
    const chosen = this.lineIds.map(id => owned.find(line => line.id === id)).filter(Boolean);
    this.lineIds = chosen.map(line => line.id);
    const candidates = forgeCandidates(chosen, skillLevels(this.actor));
    this.skills = this.skills.filter(skill => candidates.some(candidate => candidate.skill === skill));
    const share = forgeShare(chosen);

    const orbs = owned.map((line, index) => `
      <button type="button" class="forge-orb ${this.lineIds.includes(line.id) ? 'chosen' : ''}" data-action="toggleLine" data-id="${line.id}" style="--line:${lineColor(index)}">
        <span class="orb"></span><span>${esc(line.name)}</span><strong>${normalizeShare(line.system.share)} %</strong>
      </button>`).join('');

    const { points, tips } = forgeStar(chosen.length, SIZE);
    const beams = tips.map((tip, i) => {
      const line = chosen[i];
      const color = lineColor(owned.indexOf(line));
      const below = tip.y > SIZE.cy + 40;
      return `
        <line class="beam" x1="${SIZE.cx}" y1="${SIZE.cy}" x2="${tip.x}" y2="${tip.y}" style="stroke:${color}"></line>
        <g class="node" data-action="toggleLine" data-id="${line.id}">
          <circle cx="${tip.x}" cy="${tip.y}" r="17" style="fill:${color}"></circle>
          <text class="node-share" x="${tip.x}" y="${tip.y + 4}">${normalizeShare(line.system.share)}</text>
          <text class="node-name" x="${tip.x}" y="${tip.y + (below ? 34 : -25)}">${esc(line.name)}</text>
        </g>`;
    }).join('');

    // The chosen skills inside the core, in two columns.
    const coreSkills = this.skills.map((skill, i) => `<text class="core-skill" x="${SIZE.cx + (i % 2 ? 42 : -42)}" y="${SIZE.cy + 4 + Math.floor(i / 2) * 17}">${esc(skillLabel(skill))}</text>`).join('');

    const star = `
      <svg class="forge-star" viewBox="0 0 720 540" role="img" aria-label="${esc(L('SKSK.Forge.Title'))}">
        <defs>
          <radialGradient id="forge-blood" gradientUnits="userSpaceOnUse" cx="${SIZE.cx}" cy="${SIZE.cy}" r="${SIZE.outer}">
            <stop offset="0%" stop-color="#ff4d5e"></stop>
            <stop offset="55%" stop-color="#8f0f24"></stop>
            <stop offset="100%" stop-color="#2a030b"></stop>
          </radialGradient>
        </defs>
        <circle class="ring" cx="${SIZE.cx}" cy="${SIZE.cy}" r="${SIZE.outer}"></circle>
        <circle class="ring inner" cx="${SIZE.cx}" cy="${SIZE.cy}" r="${SIZE.short}"></circle>
        <polygon class="shape" points="${points.map(point => point.join(',')).join(' ')}" fill="url(#forge-blood)"></polygon>
        ${beams}
        <circle class="core" cx="${SIZE.cx}" cy="${SIZE.cy}" r="${CORE_RADIUS}"></circle>
        <text class="core-name" x="${SIZE.cx}" y="${SIZE.cy - 56}">???</text>
        <text class="core-share" x="${SIZE.cx}" y="${SIZE.cy - 33}">${esc(L('SKSK.Forge.Purity', { share }))}</text>
        <text class="core-count" x="${SIZE.cx}" y="${SIZE.cy - 16}">${esc(L('SKSK.Forge.SkillCount', { count: this.skills.length, max: FORGE_MAX_SKILLS }))}</text>
        ${coreSkills}
      </svg>`;

    const full = this.skills.length >= FORGE_MAX_SKILLS;
    const chips = candidates
      .sort((a, b) => skillLabel(a.skill).localeCompare(skillLabel(b.skill), game.i18n.lang))
      .map((candidate) => {
        const on = this.skills.includes(candidate.skill);
        const source = [...candidate.lines, candidate.maxed ? L('SKSK.Forge.Level10') : ''].filter(Boolean).join(', ');
        return `<button type="button" class="forge-chip ${on ? 'chosen' : ''}" data-action="toggleSkill" data-skill="${candidate.skill}" data-tooltip="${esc(source)}" ${!on && full ? 'disabled' : ''}>${esc(skillLabel(candidate.skill))}</button>`;
      }).join('');

    const spells = this.actor.items.filter(item => item.type === 'spell').map(item => item.name).sort((a, b) => a.localeCompare(b, game.i18n.lang));
    const spellOptions = [`<option value="">${esc(L('SKSK.Forge.NoSpell'))}</option>`,
      ...spells.map(name => `<option value="${esc(name)}" ${name === this.spell ? 'selected' : ''}>${esc(name)}</option>`)].join('');

    return `
      <p class="forge-hint">${esc(L(owned.length ? 'SKSK.Forge.Hint' : 'SKSK.Forge.NoLines'))}</p>
      <div class="forge-orbs">${orbs}</div>
      ${star}
      <p class="forge-hint">${esc(L(chosen.length ? 'SKSK.Forge.SkillHint' : 'SKSK.Forge.ChooseFirst', { max: FORGE_MAX_SKILLS, bonus: FORGE_SKILL_BONUS }))}</p>
      <div class="forge-chips">${chips}</div>
      ${spells.length ? `<div class="form-group forge-spell"><label>${esc(L('SKSK.Forge.BoundSpell'))}</label><select name="spell">${spellOptions}</select></div>` : ''}
      <button type="button" class="forge-create" data-action="create" ${chosen.length && this.skills.length ? '' : 'disabled'}><i class="fa-solid fa-droplet"></i> ${esc(L('SKSK.Forge.Create'))}</button>`;
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
    content.querySelector('select[name="spell"]')?.addEventListener('change', (event) => { this.spell = event.target.value; });
  }

  static #toggleLine(event, target) {
    const id = target.closest('[data-id]').dataset.id;
    this.lineIds = this.lineIds.includes(id) ? this.lineIds.filter(entry => entry !== id) : [...this.lineIds, id];
    this.render();
  }

  static #toggleSkill(event, target) {
    const skill = target.dataset.skill;
    if (this.skills.includes(skill)) this.skills = this.skills.filter(entry => entry !== skill);
    else if (this.skills.length < FORGE_MAX_SKILLS) this.skills = [...this.skills, skill];
    this.render();
  }

  static async #create() {
    const lines = this.lineIds.map(id => this.actor.items.get(id)).filter(Boolean);
    if (!lines.length || !this.skills.length) return;
    const names = lines.map(line => esc(line.name)).join(', ');
    const sure = await foundry.applications.api.DialogV2.confirm({
      window: { title: L('SKSK.Forge.Title') },
      content: `<p>${L('SKSK.Forge.Confirm', { names })}</p>`,
      rejectClose: false,
    });
    if (!sure) return;

    const data = buildForgedLine({
      lines: lines.map(line => line.toObject()),
      skills: this.skills,
      name: L('SKSK.Forge.NewName', { actor: this.actor.name }),
      abilityName: '???',
      textHead: [L('SKSK.Forge.AbilityHint'), this.spell ? L('SKSK.Forge.BoundSpellLine', { spell: this.spell }) : ''],
      note: L('SKSK.Forge.Note', { names: lines.map(line => line.name).join(', ') }),
      tierBonus: this.actor.system.bloodlineBoost?.tier ?? 0,
    });
    // The merged lines go first: their shares make room for the new one (capacity hook in sksk.mjs).
    await this.actor.deleteEmbeddedDocuments('Item', lines.map(line => line.id));
    const [created] = await this.actor.createEmbeddedDocuments('Item', [data]);
    if (!created) return;
    await this.classItem.setFlag('sksk', 'forgedBloodline', created.name);
    await this.close();
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: this.actor }),
      content: `<div class="sksk-chat-card sksk-action-card"><div class="sksk-roll-line">${L('SKSK.Forge.Created', { actor: esc(this.actor.name), names, share: created.system.share })}</div>`
        + `<div class="sksk-roll-line">${L('SKSK.Forge.GmTodo', { link: `@UUID[${created.uuid}]{${esc(created.name)}}` })}</div></div>`,
    });
  }
}

/**
 * The ability "Erschaffung einer Blutlinie": opens the window. Once per character (the GM may open it again).
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<*>}
 */
export async function useForgeBloodlineAbility(actor, item, ability) {
  const made = item.getFlag('sksk', 'forgedBloodline');
  if (made && !game.user.isGM) return ui.notifications.warn(L('SKSK.Forge.Already', { name: ability.name, line: made }));
  if (!actor.items.some(entry => entry.type === 'bloodline')) return ui.notifications.warn(L('SKSK.Forge.NoLines'));
  return new SKSKBloodlineForge(actor, item).render({ force: true });
}
