import { isAbilityAvailable } from './abilityChoice.mjs';
import { evaluateConditions } from './conditions.mjs';
import { evaluateChargeFormula, readAbility, getChargeState, changeCharges, startChargeClocks } from './abilityCharges.mjs';
import { findResource, changeResource } from './resourceUse.mjs';

/**
 * The free Überladung of an ability (data/abilityResources.mjs "freeOvercharge"): the spell is Überladen by a number of
 * levels without extra Mana, AP or duration. Without a cost the user takes 1 point of the resource (Leerenmaid: Leere)
 * and gets all its levels; with a cost the user picks the levels and pays for each (Blutnacht: Blutpool). An ability
 * with charges spends one per use.
 */

/** The Mana the spell costs before anything else, for "@spellMana". */
const baseMana = spell => Math.max(0, Number(spell?.manaCostVariable ? spell.variableManaPaid : spell?.manaCost) || 0);

/**
 * The free Überladung the actor can use right now for a spell.
 * @param {Actor|null} actor
 * @param {object} [spell]   The spell's system data.
 * @return {{name: string, resource: string, resourceName: string, levels: number, paid: boolean, price: number,
 *   value: number, ability: object|null}|null}   paid: every level costs "price" points (else 1 point is taken).
 */
export function findFreeOvercharge(actor, spell = null) {
  if (!actor) return null;
  for (const item of actor.items) {
    if (!['class', 'species', 'bloodline'].includes(item.type)) continue;
    for (const [index, entry] of (item.system.abilities ?? []).entries()) {
      const free = entry.freeOvercharge;
      if (!free?.enabled || !free.resource) continue;
      if (!isAbilityAvailable(actor, item, index) || !evaluateConditions(actor, entry.conditions)) continue;
      const resource = findResource(actor, free.resource);
      if (!resource) continue;
      const name = entry.name || item.name;
      const levels = Math.max(0, Math.floor(evaluateChargeFormula(free.levels || '1', actor, name, item)));
      if (levels <= 0) continue;
      const paid = !!String(free.cost ?? '').trim();
      let price = 0;
      if (paid) {
        price = evaluateChargeFormula(String(free.cost).replace(/@spellMana/g, String(baseMana(spell))), actor, name, item);
        if (resource.value < price) continue;
      } else if (resource.max > 0 && resource.value >= resource.max) continue;
      const ability = readAbility(item, index);
      const charges = ability ? getChargeState(actor, ability) : { has: false };
      if (charges.has && charges.current <= 0) continue;
      return { name, resource: free.resource, resourceName: resource.name, levels, paid, price, value: resource.value, ability: charges.has ? ability : null };
    }
  }
  return null;
}

/**
 * The options of the cast dialog: the number of levels (with its price), or the one fixed option of an ability without cost.
 * @param {object} option   See findFreeOvercharge.
 * @param {number} max      The actor's maximum Überladung.
 * @return {Array<{value: number, label: string}>}
 */
export function freeOverchargeChoices(option, max) {
  if (!option.paid) {
    return [{ value: 1, label: game.i18n.format('SKSK.FreeOvercharge.Option', { resource: option.resourceName, levels: Math.min(option.levels, max + 1) }) }];
  }
  const choices = [];
  for (let levels = 1; levels <= Math.min(option.levels, max); levels++) {
    const cost = levels * option.price;
    if (cost > option.value) break;
    choices.push({ value: levels, label: game.i18n.format('SKSK.FreeOvercharge.Paid', { levels, cost, resource: option.resourceName }) });
  }
  return choices;
}

/**
 * Pay for a chosen free Überladung.
 * @param {Actor} actor
 * @param {object} option     See findFreeOvercharge.
 * @param {number} chosen     The value picked in the dialog.
 * @param {number} max        The actor's maximum Überladung.
 * @param {number} already    Überladungen the spell has already.
 * @return {Promise<{levels: number, line: string}>}
 */
export async function payFreeOvercharge(actor, option, chosen, max, already) {
  const paid = option.paid;
  // Without a price the total may reach the maximum + 1 (Leere), a paid one stays within the maximum.
  const levels = Math.max(0, Math.min(paid ? chosen : option.levels, max + (paid ? 0 : 1) - already));
  if (!(levels > 0)) return { levels: 0, line: '' };
  const cost = paid ? levels * option.price : 0;
  if (paid && (findResource(actor, option.resource)?.value ?? 0) < cost) return { levels: 0, line: '' };
  await changeResource(actor, option.resource, paid ? -cost : 1);
  if (option.ability) {
    const charges = getChargeState(actor, option.ability);
    await changeCharges(actor, option.ability, -1);
    if (charges.used === 0) await startChargeClocks(option.ability);
  }
  const data = { name: foundry.utils.escapeHTML(option.name), resource: foundry.utils.escapeHTML(option.resourceName), levels, cost };
  return { levels, line: `<div class="sksk-roll-line">${game.i18n.format(paid ? 'SKSK.FreeOvercharge.PaidTaken' : 'SKSK.FreeOvercharge.Taken', data)}</div>` };
}
