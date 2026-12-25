/**
 * Klassenspezialist: the owner adopts one ability of a class (a "Klassenfähigkeit übernehmen") as a talent of their own. The
 * ability is copied from the class entry into a new Talent item on the actor - costs, charges, conditions, effects and all the
 * other "once" ability settings; the class entry's own fields are turned into the flat "ability..." fields of a Talent. A
 * Klassenspezialist talent allows an ability of level 1; once the actor already adopted one, the next one may be up to level 6.
 * The new Talent item carries the flag sksk.classSpecialistOf (the id of the talent that made it).
 */

import { getClassAbilityLevels, actorHasAdvancedClass } from './abilities.mjs';
import { isOptionEntry, getAbilityUnlockLevel } from './abilityChoice.mjs';

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));

/** The highest ability level a Klassenspezialist may adopt: 1 for the first one, 6 for every further one. */
const FIRST_MAX_LEVEL = 1;
const FURTHER_MAX_LEVEL = 6;

/** Class entry fields that are bookkeeping of the class itself and never move to the talent. */
const BOOKKEEPING = new Set(['name', 'description', 'patronAbilityIndex', 'optionOf', 'chosen', 'choiceCount', 'choiceExtraFrom', 'effectId', 'active', 'roundsRemaining', 'chargesUsed']);
/** Class entry fields a talent cannot hold - reported if the adopted ability uses them. */
const UNSUPPORTED = new Set(['element', 'elementsFrom', 'elementChanges', 'resourceTriggers', 'woundBurst', 'attackStatus', 'statusGain', 'attackBonus', 'sneakSave', 'lifeSave', 'barrierGrant', 'freeOvercharge', 'inspirationUse', 'turnRegeneration', 'saveEffect']);

/** Whether a field value says anything (a switched-on flag, a number, a text, a list entry). */
function hasContent(value) {
  if (Array.isArray(value)) return value.some(hasContent);
  if (value && typeof value === 'object') return Object.values(value).some(hasContent);
  if (typeof value === 'string') return value !== '' && value !== 'none';
  if (typeof value === 'number') return value > 0;
  return value === true;
}

/**
 * Turn a class/species ability entry into the data of a Talent item.
 * @param {object} entry   system.abilities[index] (plain data).
 * @param {Item} source   The Klassenspezialist talent.
 * @return {{system: object, dropped: string[]}}
 */
export function buildTalentDataFromEntry(entry, source) {
  const fields = CONFIG.Item.dataModels.talent.schema.fields;
  const system = {
    ability: entry.description ?? '',
    description: entry.description ?? '',
    talentType: 'bonus',
    prerequisites: '',
    gmNotes: L('SKSK.ClassSpecialist.GmNote', { talent: source.name }),
    abilityChargesUsed: 0,
  };
  const dropped = [];
  for (const [key, value] of Object.entries(foundry.utils.deepClone(entry))) {
    if (BOOKKEEPING.has(key)) continue;
    if (UNSUPPORTED.has(key)) {
      // saveEffect has filled defaults (attribute, stacks); only one with a DC is in use.
      if (key === 'saveEffect' ? !!value?.dc : hasContent(value)) dropped.push(key);
      continue;
    }
    const prefixed = `ability${key[0].toUpperCase()}${key.slice(1)}`;
    if (fields[prefixed]) system[prefixed] = value;
    else if (['lifeBonusFormula', 'manaBonusFormula', 'grantedResources', 'damageRerollMode', 'damageRerollElement', 'damageRerollThreshold', 'damageRerollCount'].includes(key) && fields[key]) system[key] = value;
  }
  return { system, dropped };
}

/**
 * The abilities of the actor's classes (and species) that a Klassenspezialist may adopt.
 * @param {Actor} actor
 * @param {number} maxLevel
 * @return {Array<{item: Item, index: number, entry: object, level: number}>}
 */
export function listAdoptableAbilities(actor, maxLevel) {
  const result = [];
  const hasAdvanced = actorHasAdvancedClass(actor);
  for (const item of game.items.filter(i => i.type === 'class')) {
    const levels = getClassAbilityLevels(item.system.classType, hasAdvanced);
    (item.system.abilities ?? []).forEach((entry, index) => {
      // Only the three main abilities of a class (the later entries belong to a choice or a sub-system of them).
      if (index >= levels.length || isOptionEntry(entry) || (entry.choiceCount ?? '')) return;
      const level = getAbilityUnlockLevel(levels, item.system.abilities, index);
      if (level <= maxLevel) result.push({ item, index, entry, level });
    });
  }
  return result;
}

/**
 * "Klassenfähigkeit übernehmen": ask for the class and the ability, then create the Talent copy.
 * @param {Item} source   The Klassenspezialist talent (owned by an actor).
 * @return {Promise<Item|void>}
 */
export async function adoptClassAbility(source) {
  const actor = source.parent;
  if (!source.system.classSpecialist?.enabled || !(actor instanceof Actor)) return;
  const done = source.system.classSpecialist.chosen ?? '';
  if (done && !game.user.isGM) return ui.notifications.warn(L('SKSK.ClassSpecialist.Locked', { name: done }));

  // The first adopted ability is limited to level 1, every further one to level 6.
  const alreadyAdopted = actor.items.filter(item => item.type === 'talent' && item.system.classSpecialist?.enabled && item.system.classSpecialist.chosen && item.id !== source.id).length;
  const maxLevel = alreadyAdopted > 0 ? FURTHER_MAX_LEVEL : FIRST_MAX_LEVEL;
  const candidates = listAdoptableAbilities(actor, maxLevel);
  if (!candidates.length) return ui.notifications.warn(L('SKSK.ClassSpecialist.None'));

  const groups = new Map();
  for (const candidate of candidates) {
    if (!groups.has(candidate.item.id)) groups.set(candidate.item.id, { item: candidate.item, list: [] });
    groups.get(candidate.item.id).list.push(candidate);
  }
  const classOptions = [...groups.values()].sort((a, b) => a.item.name.localeCompare(b.item.name, game.i18n.lang))
    .map(group => `<option value="${group.item.id}">${esc(group.item.name)}</option>`).join('');
  const abilityData = JSON.stringify(Object.fromEntries([...groups.entries()].map(([id, group]) => [id, group.list.map(c => ({ index: c.index, label: `${c.entry.name} (${L('SKSK.ClassSpecialist.Level', { level: c.level })})` }))])));
  const content = `<form>
    <p>${esc(L('SKSK.ClassSpecialist.Prompt', { max: maxLevel }))}</p>
    <div class="form-group"><label>${esc(L('SKSK.ClassSpecialist.Class'))}</label><select name="class">${classOptions}</select></div>
    <div class="form-group"><label>${esc(L('SKSK.ClassSpecialist.Ability'))}</label><select name="ability"></select></div>
    <script type="application/json" class="sksk-adopt-data">${esc(abilityData)}</script>
  </form>`;
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: `${source.name}: ${L('SKSK.ClassSpecialist.Title')}` },
    content,
    render: (event, dialog) => {
      const form = dialog.element.querySelector('form');
      const data = JSON.parse(form.querySelector('.sksk-adopt-data').textContent);
      const classSelect = form.elements.class;
      const abilitySelect = form.elements.ability;
      const fill = () => { abilitySelect.innerHTML = (data[classSelect.value] ?? []).map(entry => `<option value="${entry.index}">${esc(entry.label)}</option>`).join(''); };
      classSelect.addEventListener('change', fill);
      fill();
    },
    ok: { label: L('SKSK.ClassSpecialist.Confirm'), callback: (event, button) => ({ classId: button.form.elements.class.value, index: Number(button.form.elements.ability.value) }) },
    rejectClose: false,
  });
  if (!picked) return;
  const classItem = game.items.get(picked.classId);
  const entry = classItem?.system.abilities?.[picked.index];
  if (!entry) return;

  const { system, dropped } = buildTalentDataFromEntry(entry.toObject?.() ?? foundry.utils.deepClone(entry), source);
  system.classSpecialist = { enabled: false, chosen: '' };
  // A re-choice (GM) replaces the earlier copy.
  const old = actor.items.filter(item => item.getFlag('sksk', 'classSpecialistOf') === source.id).map(item => item.id);
  if (old.length) await actor.deleteEmbeddedDocuments('Item', old);

  const effects = classItem.effects.filter(effect => effect.getFlag('sksk', 'abilityIndex') === picked.index).map(effect => {
    const data = effect.toObject();
    delete data._id;
    delete data.origin;
    foundry.utils.setProperty(data, 'flags.sksk.abilityIndex', null);
    data.flags.sksk = Object.fromEntries(Object.entries(data.flags.sksk).filter(([, value]) => value !== null));
    return data;
  });
  const [created] = await actor.createEmbeddedDocuments('Item', [{
    name: `${entry.name} (${source.name})`,
    type: 'talent',
    img: classItem.img,
    system,
    flags: { sksk: { classSpecialistOf: source.id } },
  }]);
  if (created && effects.length) await created.createEmbeddedDocuments('ActiveEffect', effects);
  await source.update({ 'system.classSpecialist.chosen': `${classItem.name}: ${entry.name}` });
  if (dropped.length) ui.notifications.warn(L('SKSK.ClassSpecialist.Dropped', { name: entry.name, fields: dropped.join(', ') }));
  else ui.notifications.info(L('SKSK.ClassSpecialist.Adopted', { name: entry.name }));
  return created;
}
