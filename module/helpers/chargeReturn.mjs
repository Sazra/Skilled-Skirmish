/**
 * Abilities that get a charge back for using certain spells (data/abilityResources.mjs#chargeOnSpells, Inquisitor
 * Bannbrecher: Zauberkontrolle, Hebe Fluch auf): the chat card of such a spell carries a button - whether the spell
 * had its effect is decided at the table.
 */

import { listOnceAbilities, getChargeState, changeCharges, readAbility } from './abilityCharges.mjs';
import { evaluateConditions } from './conditions.mjs';

/**
 * @param {Actor} actor
 * @param {string} spellName
 * @return {import("./abilityCharges.mjs").AbilityDescriptor[]}   The abilities with charges that name the spell.
 */
function abilitiesFor(actor, spellName) {
  return listOnceAbilities(actor).filter(ability => {
    if (ability.index === null || !ability.chargesFormula?.trim()) return false;
    const entry = ability.item.system.abilities?.[ability.index];
    const names = String(entry?.chargeOnSpells ?? '').split('\n').map(line => line.trim()).filter(Boolean);
    return names.includes(spellName) && evaluateConditions(actor, entry.conditions);
  });
}

/**
 * The buttons for the chat card of a spell.
 * @param {Actor|null} actor
 * @param {string} spellName
 * @return {string}
 */
export function renderChargeReturnButtons(actor, spellName) {
  if (!actor) return '';
  return abilitiesFor(actor, spellName).map(ability => `<button type="button" data-action="returnAbilityCharge"
    data-actor-uuid="${actor.uuid}" data-item-id="${ability.item.id}" data-index="${ability.index}">
    ${game.i18n.format('SKSK.ChargeReturn.Button', { name: foundry.utils.escapeHTML(ability.name) })}
  </button>`).join('');
}

/**
 * Click on such a button: one charge back.
 * @param {HTMLButtonElement} button
 * @return {Promise<void>}
 */
export async function handleChargeReturnFromChat(button) {
  const actor = await fromUuid(button.dataset.actorUuid);
  if (!actor?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.ChargeReturn.NotOwner'));
  const ability = listOnceAbilities(actor).find(entry => entry.item.id === button.dataset.itemId && entry.index === Number(button.dataset.index));
  if (!ability) return;
  if (!(await changeCharges(actor, ability, 1))) return ui.notifications.warn(game.i18n.format('SKSK.ChargeReturn.Full', { name: ability.name }));
  button.disabled = true;
  const state = getChargeState(actor, readAbility(ability.item, ability.index));
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="sksk-chat-card sksk-action-card"><div class="sksk-roll-line">${game.i18n.format('SKSK.ChargeReturn.Returned', {
      name: foundry.utils.escapeHTML(ability.name), current: state.current, max: state.max,
    })}</div></div>`,
  });
}
