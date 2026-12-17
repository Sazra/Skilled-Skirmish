import { buildElementChanges } from './talentChoices.mjs';
import { isOptionEntry } from './abilityChoice.mjs';

/**
 * Elements of a Class/Species ability that come from the choice of ANOTHER ability (Elementarmagier: the magic schools chosen
 * with Elementarladung decide what Elementare Affinität does). The chosen options of the source ability carry their key in
 * `element`; the dependent ability names its source in `elementsFrom` (the source's index, -1 = none) and writes what it does
 * per element in `elementChanges` (lines "[final:][type:]key=value", {element} and {school} = the option's key) - kept as one
 * managed Active Effect on the actor's copy of the item. A self effect of the dependent ability may use {element} lines too:
 * they are filled in with the element the user picks when the ability is used.
 */

/** Marks the managed effect of a dependent ability. */
const FLAG = 'elementEntryEffect';

/**
 * The element keys an ability entry gets from the chosen options of its source ability.
 * @param {Item} item   A Class/Species item.
 * @param {number} index   The dependent entry.
 * @return {string[]}
 */
export function getEntryElements(item, index) {
  const abilities = item.system.abilities ?? [];
  const source = abilities[index]?.elementsFrom ?? -1;
  if (!(source >= 0)) return [];
  return abilities
    .filter(entry => isOptionEntry(entry) && entry.optionOf === source && entry.chosen && entry.element)
    .map(entry => entry.element);
}

/**
 * Write the managed effects of all dependent entries of an item copy (replacing the old ones, none for no element).
 * @param {Item} item   A Class/Species item owned by an actor.
 * @return {Promise<void>}
 */
export async function syncAbilityElementEffects(item) {
  if (!(item.parent instanceof Actor) || (item.type !== 'class' && item.type !== 'species')) return;
  const abilities = item.system.abilities ?? [];
  const existing = item.effects.filter(effect => effect.getFlag('sksk', FLAG));
  const keep = new Set();
  for (const [index, entry] of abilities.entries()) {
    if (!(entry.elementsFrom >= 0) || !String(entry.elementChanges ?? '').trim()) continue;
    const changes = getEntryElements(item, index).flatMap(element => buildElementChanges(entry.elementChanges, element));
    const old = existing.find(effect => effect.getFlag('sksk', 'abilityIndex') === index);
    if (!changes.length) continue;
    const data = { name: entry.name || item.name, img: item.img, transfer: true, disabled: false, 'system.changes': changes, 'flags.sksk': { abilityIndex: index, [FLAG]: true } };
    if (old) {
      await old.update(data);
      keep.add(old.id);
    } else {
      const [created] = await item.createEmbeddedDocuments('ActiveEffect', [foundry.utils.expandObject({ ...data, type: 'base' })]);
      keep.add(created.id);
    }
  }
  const stale = existing.filter(effect => !keep.has(effect.id)).map(effect => effect.id);
  if (stale.length) await item.deleteEmbeddedDocuments('ActiveEffect', stale);
}

/**
 * Fill {element}/{school} into the lines of a self effect; a line is dropped if there is no (fitting) element.
 * @param {string} text
 * @param {string|null} element
 * @return {string}
 */
export function expandElementText(text, element) {
  const isDamageType = !!element && element in CONFIG.SKSK.damageTypes;
  const isSchool = !!element && element in CONFIG.SKSK.simpleMagicSchools;
  return String(text ?? '').split('\n').flatMap(line => {
    if (line.includes('{element}') && !isDamageType) return [];
    if (line.includes('{school}') && !isSchool) return [];
    return [line.replaceAll('{element}', element ?? '').replaceAll('{school}', element ?? '')];
  }).join('\n');
}

/**
 * Which of the elements of a dependent ability to use now (asked if there are several).
 * @param {string} name   The ability's name.
 * @param {string[]} elements
 * @return {Promise<string|null|false>}   false = cancelled, null = there is none.
 */
export async function pickAbilityElement(name, elements) {
  if (!elements.length) return null;
  if (elements.length === 1) return elements[0];
  const label = key => game.i18n.localize(CONFIG.SKSK.damageTypes[key] ?? CONFIG.SKSK.simpleMagicSchools[key] ?? key);
  const result = await foundry.applications.api.DialogV2.prompt({
    window: { title: foundry.utils.escapeHTML(name) },
    content: `<div class="form-group"><label>${game.i18n.localize('SKSK.TalentChoice.Element')}</label><select name="element">${
      elements.map(key => `<option value="${key}">${foundry.utils.escapeHTML(label(key))}</option>`).join('')}</select></div>`,
    ok: { label: game.i18n.localize('SKSK.TalentChoice.Confirm'), callback: (event, button) => button.form.elements.element.value },
    rejectClose: false,
  });
  return result || false;
}
