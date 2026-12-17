import { findSkillDefinition, getActorSkillLevel, getSkillLabel } from './skills.mjs';

/**
 * Skill choices of a Talent (system.skillChoices, e.g. Anfänger der Kriegskunst: "any weapon skill"). The talent entry says
 * how many skills of which pool are chosen and what they get; the chosen keys are stored on the entry of the actor's copy and
 * turned into one managed ActiveEffect on that copy: skillLevelMin (gains the skill at that level if lower), skillLevelBonus
 * (levels on top) and fpGainBonuses (doubled FP, extra FP per gain).
 */

/** Marks the managed effect of a talent's skill choices. */
const EFFECT_FLAG = 'skillChoiceEffect';

function tokensOf(text) {
  return String(text ?? '').split(/[,;\s]+/).map(token => token.trim()).filter(Boolean);
}

/** The skill keys a pool token stands for: a category name, a skill key or "any" (every multi-level skill). */
function expandToken(token) {
  const categories = CONFIG.SKSK.skills;
  if (token === 'any') {
    return Object.values(categories).flatMap(category => Object.entries(category))
      .filter(([, def]) => def.maxLevel > 1).map(([key]) => key);
  }
  if (categories[token]) return Object.keys(categories[token]);
  return findSkillDefinition(token) ? [token] : [];
}

/**
 * The skills a choice entry may pick from, sorted by label.
 * @param {Actor} actor
 * @param {object} entry   A system.skillChoices entry.
 * @return {Array<{key: string, label: string}>}
 */
export function getSkillChoicePool(actor, entry) {
  const pool = new Set(tokensOf(entry.pool).flatMap(expandToken));
  for (const key of tokensOf(entry.exclude).flatMap(expandToken)) pool.delete(key);
  const chosen = new Set(entry.chosen ?? []);
  return [...pool]
    .filter(key => chosen.has(key) || !entry.newOnly || getActorSkillLevel(actor, key) < 1)
    .map(key => ({ key, label: game.i18n.localize(getSkillLabel(key)) }))
    .sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang));
}

/**
 * Write the effect of a talent copy's chosen skills (replacing the earlier one, none if nothing is chosen).
 * @param {Item} item   A Talent owned by an actor.
 * @return {Promise<void>}
 */
export async function syncSkillChoiceEffect(item) {
  if (!(item.parent instanceof Actor)) return;
  const changes = [];
  const fpGainBonuses = [];
  for (const entry of item.system.skillChoices ?? []) {
    for (const skill of entry.chosen ?? []) {
      if (entry.grantLevel > 0) changes.push({ key: `system.skillLevelMin.${skill}`, type: 'upgrade', value: String(entry.grantLevel), phase: 'initial', priority: 20 });
      if (entry.levelBonus) changes.push({ key: `system.skillLevelBonus.${skill}`, type: 'add', value: String(entry.levelBonus), phase: 'initial', priority: 20 });
      if (entry.fpDouble || entry.fpPercent > 0) fpGainBonuses.push({ skill, bonusType: 'multiplicative', amount: Math.max(100 * !!entry.fpDouble, entry.fpPercent), allowZero: false });
      if (entry.fpExtra) fpGainBonuses.push({ skill, bonusType: 'positive', amount: entry.fpExtra, allowZero: false });
    }
  }
  const existing = item.effects.filter(effect => effect.getFlag('sksk', EFFECT_FLAG));
  if (!changes.length && !fpGainBonuses.length) {
    if (existing.length) await item.deleteEmbeddedDocuments('ActiveEffect', existing.map(effect => effect.id));
    return;
  }
  const data = { name: item.name, img: item.img, transfer: true, disabled: false, 'system.changes': changes, 'flags.sksk': { [EFFECT_FLAG]: true, fpGainBonuses } };
  if (existing.length) {
    await existing[0].update(data);
    if (existing.length > 1) await item.deleteEmbeddedDocuments('ActiveEffect', existing.slice(1).map(effect => effect.id));
  } else {
    await item.createEmbeddedDocuments('ActiveEffect', [foundry.utils.expandObject({ ...data, type: 'base' })]);
  }
}

/**
 * Let the user pick the skills of a talent's choice entries. Free slots can be filled by the owner; slots that are filled
 * can only be changed by the GM.
 * @param {Item} item   A Talent owned by an actor.
 * @return {Promise<void>}
 */
export async function chooseTalentSkills(item) {
  const actor = item.parent;
  const entries = foundry.utils.deepClone(item.system.skillChoices ?? []);
  if (!entries.length || !(actor instanceof Actor)) return;
  const esc = foundry.utils.escapeHTML;
  const isGM = game.user.isGM;
  let html = `<form class="sksk-skill-choice">`;
  entries.forEach((entry, index) => {
    const pool = getSkillChoicePool(actor, entry);
    html += `<fieldset><legend>${esc(entry.label || item.name)}</legend>`;
    for (let slot = 0; slot < entry.count; slot++) {
      const current = entry.chosen?.[slot] ?? '';
      const locked = current && !isGM;
      html += `<select name="choice-${index}-${slot}" ${locked ? 'disabled' : ''}><option value="">-</option>`;
      for (const option of pool) html += `<option value="${option.key}" ${option.key === current ? 'selected' : ''}>${esc(option.label)}</option>`;
      html += `</select> `;
    }
    html += `</fieldset>`;
  });
  html += `</form>`;
  const result = await foundry.applications.api.DialogV2.prompt({
    window: { title: `${item.name}: ${game.i18n.localize('SKSK.TalentChoice.Title')}` },
    content: html,
    ok: {
      label: game.i18n.localize('SKSK.TalentChoice.Confirm'),
      callback: (event, button) => {
        const picks = {};
        for (const select of button.form.elements) {
          if (select.tagName === 'SELECT') picks[select.name] = select.disabled ? select.value : select.value;
        }
        return picks;
      },
    },
    rejectClose: false,
  });
  if (!result) return;
  entries.forEach((entry, index) => {
    const chosen = [];
    for (let slot = 0; slot < entry.count; slot++) {
      const key = result[`choice-${index}-${slot}`];
      if (key && !chosen.includes(key)) chosen.push(key);
    }
    entry.chosen = chosen;
  });
  await item.update({ 'system.skillChoices': entries });
  await syncSkillChoiceEffect(item);
}
