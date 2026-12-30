/**
 * The Avatar der Leere's abilities (data/resourceUse.mjs):
 * - "gainRestore" (Gestalt des Avatars): take 1 Leere, then restore Life or Mana by the formula `rate`.
 * - "combo" (Mutation des Avatars): the Mutation abilities of the three Leeren classes at once.
 */

import { gainedMana } from './deathRules.mjs';
import { postActionChatCard } from './actions.mjs';
import { payPlainAbility, evaluateAbilityFormula } from './abilityRolls.mjs';
import { findResource, changeResource } from './resourceUse.mjs';
import { applyLifeChange, isCombatActive } from './statusEffects.mjs';
import { listOnceAbilities, updateAbility } from './abilityCharges.mjs';
import { descriptionOf } from './magicAbilities.mjs';

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const line = text => `<div class="sksk-roll-line">${text}</div>`;

/**
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useGainRestoreAbility(actor, item, ability) {
  const use = ability.resourceUse;
  const name = ability.name;
  const found = findResource(actor, use.resource);
  if (!found) return ui.notifications.warn(L('SKSK.ResourceUse.NoResource', { name, resource: use.resource }));
  if (found.max > 0 && found.value >= found.max) return ui.notifications.warn(L('SKSK.ResourceUse.ResourceFull'));
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content: `<p>${L('SKSK.Void.RestorePrompt', { resource: found.name })}</p>`,
    buttons: [
      { action: 'life', label: L('SKSK.Void.RestoreLife'), default: true },
      { action: 'mana', label: L('SKSK.Void.RestoreMana') },
    ],
    rejectClose: false,
  });
  if (!choice) return;
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  const change = await changeResource(actor, use.resource, 1);
  // Worked out after the point was taken: the new Leere counts, and so does the lower maximum Life.
  const amount = Math.max(0, Math.floor(evaluateAbilityFormula(use.rate || '0', actor)));
  let result;
  if (choice === 'mana') {
    const mana = actor.system.mana;
    const value = Math.min(mana.max, mana.value + gainedMana(actor, amount));
    await actor.update({ 'system.mana.value': value });
    result = L('SKSK.Void.ManaRestored', { amount: Math.max(0, value - mana.value) });
  } else {
    await applyLifeChange(actor, amount);
    result = L('SKSK.Void.LifeRestored', { amount });
  }
  const gained = L('SKSK.Void.Taken', { resource: found.name, from: change?.from ?? 0, to: change?.to ?? 0 });
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0,
    costLines.join('') + line(gained) + line(result) + await descriptionOf(item, ability));
}

/**
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @param {{weaponAttack: Function, resource: Function}} run   The usual handlers (abilityRolls.mjs).
 * @return {Promise<ChatMessage|void>}
 */
export async function useComboAbility(actor, item, ability, run) {
  const name = ability.name;
  const wanted = String(ability.resourceUse.rate ?? '').split(/[\n;]/).map(entry => entry.trim()).filter(Boolean);
  const owned = listOnceAbilities(actor).filter(entry => wanted.includes(entry.name));
  const ready = owned.filter(entry => !(entry.roundsRemaining > 0));
  if (!ready.length) return ui.notifications.warn(L(owned.length ? 'SKSK.Void.AllUsed' : 'SKSK.Void.NoneOwned', { name }));
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  await postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0,
    costLines.join('') + line(L('SKSK.Void.Combined', { names: ready.map(entry => entry.name).join(', ') })) + await descriptionOf(item, ability));
  for (const entry of ready) {
    // Without its own costs; the round's use is spent even if its dialog is cancelled.
    const free = { ...entry, apCost: 0, rpCost: 0, manaCost: 0, cooldownRounds: 1 };
    const handler = free.weaponAttack?.enabled ? run.weaponAttack : run.resource;
    await handler(actor, entry.item, free);
    if (isCombatActive()) await updateAbility(free, { roundsRemaining: 1 });
  }
}
