/**
 * Languages: the world setting "languages" is the list of possible languages ({id, name}); Spezies, Klassen and Talente grant
 * some (system.languages) and let the owner choose more (system.languageChoice, data/languages.mjs). The actor sheet shows
 * what the character speaks (Allgemein > Charakter).
 */

const esc = foundry.utils.escapeHTML;

/** @return {Array<{id: string, name: string}>} */
export function getWorldLanguages() {
  return game.settings.get('sksk', 'languages') ?? [];
}

/**
 * @param {string} id
 * @return {string}   The language's name (the id itself if it no longer exists).
 */
export function getLanguageName(id) {
  return getWorldLanguages().find(language => language.id === id)?.name || id;
}

/**
 * The languages an actor speaks, each with the items that grant it.
 * @param {Actor} actor
 * @return {Array<{id: string, name: string, sources: string[]}>}
 */
export function collectActorLanguages(actor) {
  const found = new Map();
  for (const item of actor.items) {
    if (!['species', 'class', 'talent'].includes(item.type)) continue;
    for (const id of [...(item.system.languages ?? []), ...(item.system.languageChoice?.chosen ?? [])]) {
      if (!found.has(id)) found.set(id, { id, name: getLanguageName(id), sources: [] });
      if (!found.get(id).sources.includes(item.name)) found.get(id).sources.push(item.name);
    }
  }
  // Languages lent by an effect (Dämonische Einsicht: flags.sksk.languages).
  for (const effect of actor.effects ?? []) {
    if (effect.disabled) continue;
    for (const id of effect.flags?.sksk?.languages ?? []) {
      if (!found.has(id)) found.set(id, { id, name: getLanguageName(id), sources: [] });
      if (!found.get(id).sources.includes(effect.name)) found.get(id).sources.push(effect.name);
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
}

/**
 * The items of an actor that let the owner choose languages.
 * @param {Actor} actor
 * @return {Array<{id: string, name: string, count: number, chosen: string[], names: string}>}
 */
export function listLanguageChoiceItems(actor) {
  return actor.items
    .filter(item => ['species', 'class', 'talent'].includes(item.type) && (item.system.languageChoice?.count ?? 0) > 0)
    .map(item => {
      const chosen = item.system.languageChoice.chosen ?? [];
      return { id: item.id, name: item.name, count: item.system.languageChoice.count, chosen, names: chosen.map(getLanguageName).join(', ') };
    });
}

/**
 * Let the user pick the languages of an item. Free slots can be filled by the owner; chosen ones only changed by the GM. A
 * language the character already speaks from another source is not offered again.
 * @param {Item} item   A Spezies, Klasse or Talent owned by an actor.
 * @return {Promise<void>}
 */
export async function chooseLanguages(item) {
  const actor = item.parent;
  const count = item.system.languageChoice?.count ?? 0;
  if (!(actor instanceof Actor) || count <= 0) return;
  const world = getWorldLanguages();
  if (!world.length) return ui.notifications.warn(game.i18n.localize('SKSK.Language.NoneConfigured'));
  const current = item.system.languageChoice.chosen ?? [];
  const known = new Set();
  for (const other of actor.items) {
    if (other.id === item.id || !['species', 'class', 'talent'].includes(other.type)) continue;
    for (const id of [...(other.system.languages ?? []), ...(other.system.languageChoice?.chosen ?? [])]) known.add(id);
  }
  for (const id of item.system.languages ?? []) known.add(id);
  const isGM = game.user.isGM;
  let html = '<form class="sksk-language-choice">';
  for (let slot = 0; slot < count; slot++) {
    const chosen = current[slot] ?? '';
    const locked = chosen && !isGM;
    html += `<div class="form-group"><select name="slot-${slot}" ${locked ? 'disabled' : ''}><option value="">-</option>`;
    for (const language of world) {
      if (known.has(language.id) && language.id !== chosen) continue;
      html += `<option value="${esc(language.id)}" ${language.id === chosen ? 'selected' : ''}>${esc(language.name)}</option>`;
    }
    html += '</select></div>';
  }
  html += '</form>';
  const result = await foundry.applications.api.DialogV2.prompt({
    window: { title: `${item.name}: ${game.i18n.localize('SKSK.Language.ChooseTitle')}` },
    content: html,
    ok: {
      label: game.i18n.localize('SKSK.TalentChoice.Confirm'),
      callback: (event, button) => {
        const picks = [];
        for (let slot = 0; slot < count; slot++) {
          const value = button.form.elements[`slot-${slot}`]?.value;
          if (value && !picks.includes(value)) picks.push(value);
        }
        return picks;
      },
    },
    rejectClose: false,
  });
  if (!result) return;
  await item.update({ 'system.languageChoice.chosen': result });
}
