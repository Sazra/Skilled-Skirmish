/**
 * Klingentänzer "Infusion": a dagger or sword is infused with one element until the next rest. Every attack with
 * an infused weapon adds elemental damage (1d8 + the school level + Willenskraft modifier) and - for most elements
 * - a saving throw of the target with a side effect (the effects themselves stay text on the card).
 *
 * The infusion lives on the weapon: flag "flags.sksk.bladeInfusion" = the element key. Different weapons can carry
 * different (or the same) elements. The ability that sets it is a resourceUse kind "infuseWeapon" (abilityRolls.mjs).
 */
import { getActorSkillLevel } from './skills.mjs';


/** The weapon skills an infusion can go into. */
export const INFUSION_WEAPON_TYPES = Object.freeze(['dagger', 'sword']);

/**
 * The elements: the school (= skill key) the user needs, the damage type, the die and the save of the target.
 * `heal` elements heal instead of damaging; `hitBonus` adds the Willenskraft modifier to the attack roll.
 */
export const INFUSION_ELEMENTS = Object.freeze({
  air: { school: 'air', damageType: 'air', die: 8 },
  earth: { school: 'earth', damageType: 'earth', die: 8, save: 'str' },
  fire: { school: 'fire', damageType: 'fire', die: 8, save: 'con' },
  water: { school: 'water', damageType: 'water', die: 6 },
  light: { school: 'light', damageType: 'light', die: 8, save: 'con' },
  dark: { school: 'dark', damageType: 'dark', die: 8 },
  life: { school: 'life', damageType: 'life', die: 4, heal: true },
  death: { school: 'death', damageType: 'death', die: 8, save: 'con' },
  trickery: { school: 'trickery', damageType: 'mental', die: 8, hitBonus: true },
  nature: { school: 'nature', damageType: 'nature', die: 8, save: 'str' },
});

/**
 * @param {Item} weapon
 * @return {string|null}   The element the weapon is infused with.
 */
export function getWeaponInfusion(weapon) {
  const element = weapon?.getFlag?.('sksk', 'bladeInfusion') ?? null;
  return element && INFUSION_ELEMENTS[element] ? element : null;
}

/**
 * The elements the actor may infuse (the school at level 1 or higher).
 * @param {Actor} actor
 * @return {string[]}
 */
export function availableInfusionElements(actor) {
  return Object.entries(INFUSION_ELEMENTS)
    .filter(([, def]) => getActorSkillLevel(actor, def.school) >= 1)
    .map(([key]) => key);
}

/**
 * The daggers and swords of the actor.
 * @param {Actor} actor
 * @return {Item[]}
 */
export function infusableWeapons(actor) {
  return actor.items.filter(item => item.type === 'weapon' && INFUSION_WEAPON_TYPES.includes(item.system.weaponType));
}

/**
 * Ask which weapon gets which element.
 * @param {string} name   The ability.
 * @param {Item[]} weapons
 * @param {string[]} elements
 * @return {Promise<{weaponId: string, element: string}|null>}
 */
async function promptInfusion(name, weapons, elements) {
  const esc = foundry.utils.escapeHTML;
  const weaponOptions = weapons.map(weapon => {
    const current = getWeaponInfusion(weapon);
    const suffix = current ? ` (${game.i18n.localize(`SKSK.BladeInfusion.Element.${current}`)})` : '';
    return `<option value="${weapon.id}">${esc(weapon.name)}${suffix}</option>`;
  }).join('');
  const elementOptions = elements.map(key => `<option value="${key}">${game.i18n.localize(`SKSK.BladeInfusion.Element.${key}`)}</option>`).join('');
  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: esc(name) },
    content: `<div class="form-group"><label>${game.i18n.localize('SKSK.BladeInfusion.Weapon')}</label><select name="weapon">${weaponOptions}</select></div>`
      + `<div class="form-group"><label>${game.i18n.localize('SKSK.BladeInfusion.ElementLabel')}</label><select name="element">${elementOptions}</select></div>`,
    buttons: [{
      action: 'ok', label: game.i18n.localize('SKSK.BladeInfusion.Infuse'), default: true,
      callback: (event, button) => ({ weaponId: button.form.elements.weapon.value, element: button.form.elements.element.value }),
    }],
    rejectClose: false,
  });
  return result ?? null;
}

/**
 * Let the user pick a weapon and element for an infusion (the caller pays and sets it).
 * @param {Actor} actor
 * @param {string} name   The ability's name.
 * @return {Promise<{weapon: Item, element: string}|null>}
 */
export async function chooseInfusion(actor, name) {
  const weapons = infusableWeapons(actor);
  if (!weapons.length) {
    ui.notifications.warn(game.i18n.format('SKSK.BladeInfusion.NoWeapon', { name }));
    return null;
  }
  const elements = availableInfusionElements(actor);
  if (!elements.length) {
    ui.notifications.warn(game.i18n.format('SKSK.BladeInfusion.NoElement', { name }));
    return null;
  }
  const choice = await promptInfusion(name, weapons, elements);
  const weapon = choice ? weapons.find(item => item.id === choice.weaponId) : null;
  return weapon ? { weapon, element: choice.element } : null;
}

/**
 * Infuse a weapon.
 * @param {Item} weapon
 * @param {string} element
 */
export async function setWeaponInfusion(weapon, element) {
  await weapon.setFlag('sksk', 'bladeInfusion', element);
}

/**
 * The attack bonus an infusion gives (Trickkunst: the Willenskraft modifier).
 * @param {Actor} actor
 * @param {Item} weapon
 * @return {number}
 */
export function computeInfusionHitBonus(actor, weapon) {
  const element = getWeaponInfusion(weapon);
  if (!element || !INFUSION_ELEMENTS[element].hitBonus) return 0;
  return actor.system.attributes?.wil?.mod ?? 0;
}

/**
 * What an attack with an infused weapon adds: the rolled elemental damage, a line per effect and - for the
 * elements with a side effect - the button for the target's saving throw.
 * @param {Actor} actor
 * @param {Item} weapon
 * @param {object} [entryFlags]   Flags for the damage entry (the weapon's own).
 * @return {Promise<{html: string, entries: Array<{damageType: string, amount: number}>}|null>}
 */
export async function rollBladeInfusion(actor, weapon, entryFlags = {}, { maximize = false } = {}) {
  const element = getWeaponInfusion(weapon);
  if (!element) return null;
  const def = INFUSION_ELEMENTS[element];
  const level = getActorSkillLevel(actor, def.school);
  const willMod = actor.system.attributes?.wil?.mod ?? 0;
  const label = game.i18n.localize(`SKSK.BladeInfusion.Element.${element}`);
  const roll = await new Roll(`1d${def.die} + ${level} + ${willMod}`).evaluate({ maximize });
  const amount = Math.max(0, roll.total);
  const entries = [];
  let html = `<div class="sksk-roll-damage sksk-roll-extra-damage"><strong>${game.i18n.format('SKSK.BladeInfusion.Damage', { element: label })}</strong></div>${await roll.render()}`;
  if (def.heal) {
    html += `<div class="sksk-roll-line">${game.i18n.format('SKSK.BladeInfusion.Heals', { amount })}</div>`;
  } else {
    entries.push({ damageType: def.damageType, amount, ...entryFlags });
  }
  const note = game.i18n.localize(`SKSK.BladeInfusion.Effect.${element}`);
  if (note && !note.startsWith('SKSK.')) {
    html += `<div class="sksk-roll-line">${foundry.utils.escapeHTML(note).replace('{range}', String(2 * level)).replace('{radius}', String(2 * willMod))}</div>`;
  }
  if (def.save) {
    const dc = 10 + willMod;
    const attribute = game.i18n.localize(CONFIG.SKSK.attributes[def.save] ?? def.save);
    const payload = encodeURIComponent(JSON.stringify({
      attackerUuid: actor.uuid, name: label, attribute: def.save, dc, failKills: false, successMultiplier: 0,
      failNote: game.i18n.localize(`SKSK.BladeInfusion.Fail.${element}`), entries: [], killSkillKey: null,
    }));
    html += `<button type="button" class="sksk-roll-save" data-action="rollWeaponSave" data-payload="${payload}">`
      + `${game.i18n.format('SKSK.WeaponAttack.SaveButton', { attribute, dc })}</button>`;
  }
  return { html, entries };
}

/**
 * The chat line when a rest ends the infusions.
 * @param {Actor} actor
 * @param {"erholung"|"anpassung"|"genesung"|null} tier
 * @param {number} level   The Character level (from Level 12 an Erholungspause is enough).
 * @return {Promise<string[]>}
 */
export async function clearInfusionsOnRest(actor, tier, level) {
  if (!tier) return [];
  const long = tier === 'anpassung' || tier === 'genesung';
  if (!long && !(tier === 'erholung' && level >= 12)) return [];
  const lines = [];
  for (const weapon of actor.items) {
    if (!getWeaponInfusion(weapon)) continue;
    await weapon.unsetFlag('sksk', 'bladeInfusion');
    lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.BladeInfusion.Ended', { weapon: foundry.utils.escapeHTML(weapon.name) })}</div>`);
  }
  return lines;
}
