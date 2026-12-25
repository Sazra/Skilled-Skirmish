import { findSkillDefinition, getActorSkillLevel, getSkillLabel } from './skills.mjs';
import { listChargeAbilities } from './abilityCharges.mjs';
import { getChoiceGroups } from './abilityChoice.mjs';

/**
 * Skill choices of a Talent (system.skillChoices, e.g. Anfänger der Kriegskunst: "any weapon skill"). The talent entry says
 * how many skills of which pool are chosen and what they get; the chosen keys are stored on the entry of the actor's copy and
 * turned into one managed ActiveEffect on that copy: skillLevelMin (gains the skill at that level if lower), skillLevelBonus
 * (levels on top) and fpGainBonuses (doubled FP, extra FP per gain).
 */

/** Marks the managed effect of a talent's skill choices. */
const EFFECT_FLAG = 'skillChoiceEffect';
/** Marks the managed effect of a talent's element choice. */
const ELEMENT_EFFECT_FLAG = 'elementChoiceEffect';

/** The damage types an element choice offers when the talent names none. */
export const DEFAULT_CHOICE_ELEMENTS = ['fire', 'water', 'earth', 'air', 'light', 'dark', 'death', 'life', 'mental', 'nature', 'poison', 'acid', 'electricity', 'cold', 'heat', 'ice'];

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
      // A Resistance from a talent is permanent: training counts from it (helpers/trainingRules.mjs).
      const levelKey = skill in (CONFIG.SKSK.skills.resistances ?? {}) ? 'skillLevelPermanent' : 'skillLevelBonus';
      if (entry.levelBonus) changes.push({ key: `system.${levelKey}.${skill}`, type: 'add', value: String(entry.levelBonus), phase: 'initial', priority: 20 });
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

/**
 * The simple magic school of an element (the school of the same name), or null.
 * @param {string} element
 * @return {string|null}
 */
export function schoolOfElement(element) {
  return element && element in CONFIG.SKSK.simpleMagicSchools ? element : null;
}

/**
 * The Active Effect changes of an element choice: its "[type:]key=value" lines with {element}/{school} filled in.
 * @param {string} text
 * @param {string} element
 * @return {object[]}
 */
export function buildElementChanges(text, element) {
  const school = schoolOfElement(element);
  const changes = [];
  for (const raw of String(text ?? '').split('\n')) {
    let line = raw.trim();
    if (!line || !element) continue;
    if (line.includes('{school}') && !school) continue;
    line = line.replaceAll('{element}', element).replaceAll('{school}', school ?? '');
    const match = line.match(/^(final:)?(?:(add|override|upgrade|downgrade|multiply):)?([\w.]+)\s*=\s*(.+)$/);
    if (match) changes.push({ key: match[3], type: match[2] ?? 'add', value: match[4].trim(), phase: match[1] ? 'final' : 'initial', priority: 20 });
  }
  return changes;
}

/**
 * The damage types of a talent's element choice that the actor's other copies of the same talent already took.
 * @param {Item} item
 * @return {Set<string>}
 */
function takenElements(item) {
  const actor = item.parent;
  return new Set(actor.items.filter(other => other.id !== item.id && other.type === 'talent' && other.name === item.name)
    .map(other => other.system.elementChoice?.chosen).filter(Boolean));
}

/**
 * Write the effect of a talent copy's chosen element (replacing the earlier one, none if nothing is chosen).
 * @param {Item} item   A Talent owned by an actor.
 * @return {Promise<void>}
 */
export async function syncElementChoiceEffect(item) {
  if (!(item.parent instanceof Actor)) return;
  const choice = item.system.elementChoice;
  const changes = choice?.enabled ? buildElementChanges(choice.changes, choice.chosen) : [];
  const existing = item.effects.filter(effect => effect.getFlag('sksk', ELEMENT_EFFECT_FLAG));
  if (!changes.length) {
    if (existing.length) await item.deleteEmbeddedDocuments('ActiveEffect', existing.map(effect => effect.id));
    return;
  }
  const label = game.i18n.localize(CONFIG.SKSK.damageTypes[choice.chosen] ?? CONFIG.SKSK.attributes[choice.chosen] ?? choice.chosen);
  const data = { name: `${item.name}: ${label}`, img: item.img, transfer: true, disabled: false, 'system.changes': changes, 'flags.sksk': { [ELEMENT_EFFECT_FLAG]: true } };
  if (existing.length) {
    await existing[0].update(data);
    if (existing.length > 1) await item.deleteEmbeddedDocuments('ActiveEffect', existing.slice(1).map(effect => effect.id));
  } else {
    await item.createEmbeddedDocuments('ActiveEffect', [foundry.utils.expandObject({ ...data, type: 'base' })]);
  }
}

/**
 * Let the user pick the element of a talent. A free choice can be made by the owner; a made one only by the GM.
 * Elements another copy of the same talent already took are not offered (Elementexperte: a new element each time).
 * @param {Item} item   A Talent owned by an actor.
 * @return {Promise<void>}
 */
export async function chooseTalentElement(item) {
  const actor = item.parent;
  const choice = item.system.elementChoice;
  if (!choice?.enabled || !(actor instanceof Actor)) return;
  const current = choice.chosen ?? '';
  if (current && !game.user.isGM) return ui.notifications.warn(game.i18n.localize('SKSK.TalentChoice.ElementLocked'));
  const keys = tokensOf(choice.elements).length ? tokensOf(choice.elements) : DEFAULT_CHOICE_ELEMENTS;
  const taken = takenElements(item);
  // The choice may also be an attribute (Meisterhafte Fähigkeiten): keys of CONFIG.SKSK.attributes.
  const options = keys.filter(key => (key in CONFIG.SKSK.damageTypes || key in CONFIG.SKSK.attributes) && !taken.has(key))
    .map(key => ({ key, label: game.i18n.localize(CONFIG.SKSK.damageTypes[key] ?? CONFIG.SKSK.attributes[key]) }))
    .sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang));
  const esc = foundry.utils.escapeHTML;
  const content = `<form><div class="form-group"><label>${game.i18n.localize('SKSK.TalentChoice.Element')}</label><select name="element"><option value="">-</option>${
    options.map(option => `<option value="${option.key}" ${option.key === current ? 'selected' : ''}>${esc(option.label)}</option>`).join('')}</select></div></form>`;
  const result = await foundry.applications.api.DialogV2.prompt({
    window: { title: `${item.name}: ${game.i18n.localize('SKSK.TalentChoice.ElementTitle')}` },
    content,
    ok: { label: game.i18n.localize('SKSK.TalentChoice.Confirm'), callback: (event, button) => button.form.elements.element.value },
    rejectClose: false,
  });
  if (result === null || result === undefined) return;
  await item.update({ 'system.elementChoice.chosen': result });
  await syncElementChoiceEffect(item);
}

/**
 * Let the user pick the ability of an Erleuchtet talent: one with a limited number of uses that no other copy of the talent
 * took. A free choice can be made by the owner; a made one only by the GM.
 * @param {Item} item   A Talent owned by an actor.
 * @return {Promise<void>}
 */
export async function chooseTalentCharges(item) {
  const actor = item.parent;
  const choice = item.system.chargeDoubling;
  if (!choice?.enabled || !(actor instanceof Actor)) return;
  const current = choice.chosen ?? '';
  if (current && !game.user.isGM) return ui.notifications.warn(game.i18n.localize('SKSK.TalentChoice.ChargesLocked'));
  const taken = new Set(actor.items.filter(other => other.id !== item.id && other.type === 'talent').map(other => other.system.chargeDoubling?.chosen).filter(Boolean));
  const names = [...new Set(listChargeAbilities(actor).map(ability => ability.name))].filter(name => !taken.has(name)).sort((a, b) => a.localeCompare(b, game.i18n.lang));
  if (!names.length) return ui.notifications.warn(game.i18n.localize('SKSK.TalentChoice.ChargesNone'));
  const esc = foundry.utils.escapeHTML;
  const content = `<form><div class="form-group"><label>${game.i18n.localize('SKSK.TalentChoice.ChargesAbility')}</label><select name="ability"><option value="">-</option>${
    names.map(name => `<option value="${esc(name)}" ${name === current ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select></div></form>`;
  const result = await foundry.applications.api.DialogV2.prompt({
    window: { title: `${item.name}: ${game.i18n.localize('SKSK.TalentChoice.ChargesTitle')}` },
    content,
    ok: { label: game.i18n.localize('SKSK.TalentChoice.Confirm'), callback: (event, button) => button.form.elements.ability.value },
    rejectClose: false,
  });
  if (result === null || result === undefined) return;
  await item.update({ 'system.chargeDoubling.chosen': result });
}

/**
 * Let the user pick the ability of their Class/Species whose choice gets one more slot (Verbesserte Schule): an ability with options
 * of an item of the actor. Every Class/Species can get at most one such extra slot. A free choice can be made by the owner; a made
 * one only by the GM.
 * @param {Item} item   A Talent owned by an actor.
 * @return {Promise<void>}
 */
export async function chooseTalentChoiceSlot(item) {
  const actor = item.parent;
  const choice = item.system.extraChoiceSlot;
  if (!choice?.enabled || !(actor instanceof Actor)) return;
  const current = choice.chosen ?? '';
  if (current && !game.user.isGM) return ui.notifications.warn(game.i18n.localize('SKSK.TalentChoice.ChoiceSlotLocked'));
  const takenItems = new Set(actor.items
    .filter(other => other.id !== item.id && other.type === 'talent' && other.system.extraChoiceSlot?.enabled && other.system.extraChoiceSlot.chosen)
    .map(other => other.system.extraChoiceSlot.chosen.split(':')[0]));
  const options = [];
  for (const owned of actor.items) {
    if (owned.type !== 'class' && owned.type !== 'species') continue;
    if (takenItems.has(owned.id)) continue;
    for (const group of getChoiceGroups(actor, owned)) {
      if (group.own.length) options.push({ value: `${owned.id}:${group.parentIndex}`, label: `${owned.name}: ${group.name || owned.name}` });
    }
  }
  if (!options.length) return ui.notifications.warn(game.i18n.localize('SKSK.TalentChoice.ChoiceSlotNone'));
  const esc = foundry.utils.escapeHTML;
  const content = `<form><div class="form-group"><label>${game.i18n.localize('SKSK.TalentChoice.ChoiceSlotAbility')}</label><select name="ability"><option value="">-</option>${
    options.map(option => `<option value="${esc(option.value)}" ${option.value === current ? 'selected' : ''}>${esc(option.label)}</option>`).join('')}</select></div></form>`;
  const result = await foundry.applications.api.DialogV2.prompt({
    window: { title: `${item.name}: ${game.i18n.localize('SKSK.TalentChoice.ChoiceSlotTitle')}` },
    content,
    ok: { label: game.i18n.localize('SKSK.TalentChoice.Confirm'), callback: (event, button) => button.form.elements.ability.value },
    rejectClose: false,
  });
  if (result === null || result === undefined) return;
  await item.update({ 'system.extraChoiceSlot.chosen': result });
}

/** The flag of the class copy a Drittklasse talent made. */
export const THIRD_CLASS_FLAG = 'thirdClassOf';

/**
 * Drittklasse: pick the class of the third class. Offered are the classes of which the owner's Klassenspezialist talents adopted
 * abilities (two or more talents); the class is added as a third class (abilities only - no Life die, no skills; see
 * helpers/talentReplacement.mjs for the talents that are replaced). A made choice can only be changed by the GM.
 * @param {Item} item   The Drittklasse talent, owned by an actor.
 * @return {Promise<void>}
 */
export async function chooseThirdClass(item) {
  const actor = item.parent;
  const third = item.system.thirdClass;
  if (!third?.enabled || !(actor instanceof Actor)) return;
  if (third.chosen && !game.user.isGM) return ui.notifications.warn(game.i18n.format('SKSK.ThirdClass.Locked', { name: third.chosen }));
  const counts = new Map();
  for (const talent of actor.items) {
    if (talent.type !== 'talent' || !talent.system.classSpecialist?.enabled) continue;
    const className = String(talent.system.classSpecialist.chosen ?? '').split(':')[0].trim();
    if (className) counts.set(className, (counts.get(className) ?? 0) + 1);
  }
  const options = [...counts.entries()].filter(([name, count]) => count >= 2 && game.items.some(other => other.type === 'class' && other.name === name)).map(([name]) => name);
  if (!options.length) return ui.notifications.warn(game.i18n.localize('SKSK.ThirdClass.None'));
  const esc = foundry.utils.escapeHTML;
  const choice = await foundry.applications.api.DialogV2.prompt({
    window: { title: `${item.name}: ${game.i18n.localize('SKSK.ThirdClass.Title')}` },
    content: `<form><div class="form-group"><label>${game.i18n.localize('SKSK.ThirdClass.Class')}</label><select name="class">${
      options.map(name => `<option value="${esc(name)}" ${name === third.chosen ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select></div></form>`,
    ok: { label: game.i18n.localize('SKSK.TalentChoice.Confirm'), callback: (event, button) => button.form.elements.class.value },
    rejectClose: false,
  });
  if (!choice) return;
  const source = game.items.find(other => other.type === 'class' && other.name === choice);
  if (!source) return;
  const old = actor.items.filter(other => other.getFlag('sksk', THIRD_CLASS_FLAG) === item.id).map(other => other.id);
  if (old.length) await actor.deleteEmbeddedDocuments('Item', old);
  const data = source.toObject();
  delete data._id;
  data.system.classType = 'third';
  data.flags = foundry.utils.mergeObject(data.flags ?? {}, { sksk: { [THIRD_CLASS_FLAG]: item.id } });
  await actor.createEmbeddedDocuments('Item', [data]);
  await item.update({ 'system.thirdClass.chosen': choice });
}
