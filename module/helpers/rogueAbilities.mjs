/**
 * Abilities of the Schurken classes:
 * - resourceUse kind "sale" (Schlangenzunge): sell above the value - the skill of `bonus` plus two freely chosen
 *   attribute modifiers against 10 + 1 per started `rate` percent; `cures` lists the excluded attributes.
 * - resourceUse kind "targetStatus" (Schemen): the targeted creature gets the status `bonus` until the end of its next
 *   turn; `rate` = range in m (0 = any). With `offerConcealment` the user may state to be outside the target's
 *   perception: it then counts as concealed towards that creature only (isConcealedFrom), until its next attack or the
 *   end of that status. The token stays visible - only the rules of concealment apply.
 * - Gefühl für die Schatten (system.combatStartConcealment): a button at the start of a combat to begin it concealed.
 * - Andauernde Tarnung (system.concealmentKeptOnKill): a kill with an attack from concealment leaves the creature
 *   concealed.
 */

import { postActionChatCard } from './actions.mjs';
import { payPlainAbility, evaluateAbilityFormula } from './abilityRolls.mjs';
import { descriptionOf } from './magicAbilities.mjs';
import { chooseGenericRollMode, evaluateD20WithMode, resolveCheckSuccess } from './criticalRolls.mjs';
import { recommendRollMode } from './rollRecommendation.mjs';
import { getActorSkillLevel } from './skills.mjs';
import { computePatronRollBonus } from './religion.mjs';
import { grantSkillUsageFp, formatSkillFpGrantLine } from './skillFp.mjs';
import { renderRerollButton, wrapRerollIcons } from './luck.mjs';
import { renderAttributeRerollButton } from './attributeReroll.mjs';
import { getStatusStacks, getStatusEffect, setStatusStacks, applyD20Malus, getStatusEffectName } from './statusEffects.mjs';
import { registerGmRelayAction, requestGmAction } from './gmRelay.mjs';
import { getActorToken, measureTokenDistance } from './tokenDistance.mjs';
import { computeSaleDc } from './rogueRules.mjs';

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));

/**
 * Ask how far above the value and with which two attributes.
 * @param {Actor} actor
 * @param {string} name
 * @param {string[]} excluded
 * @return {Promise<{percent: number, attributes: string[]}|null>}
 */
async function promptSale(actor, name, excluded) {
  const keys = Object.keys(CONFIG.SKSK.attributes).filter(key => !excluded.includes(key));
  // The two best modifiers are preselected.
  const best = [...keys].sort((a, b) => (actor.system.attributes[b]?.mod ?? 0) - (actor.system.attributes[a]?.mod ?? 0));
  const options = selected => keys.map(key => `<option value="${key}"${key === selected ? ' selected' : ''}>${L(CONFIG.SKSK.attributes[key])} (${actor.system.attributes[key]?.mod ?? 0})</option>`).join('');
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: esc(name) },
    content: `<div class="form-group"><label>${L('SKSK.Rogue.SalePercent')}</label><input type="number" name="percent" value="10" min="0" step="1" autofocus></div>
      <div class="form-group"><label>${L('SKSK.Rogue.SaleFirst')}</label><select name="first">${options(best[0])}</select></div>
      <div class="form-group"><label>${L('SKSK.Rogue.SaleSecond')}</label><select name="second">${options(best[1])}</select></div>`,
    buttons: [{
      action: 'ok', label: L('SKSK.ResourceUse.Confirm'), default: true,
      callback: (event, button) => ({ percent: Number(button.form.elements.percent.value) || 0, attributes: [button.form.elements.first.value, button.form.elements.second.value] }),
    }],
    rejectClose: false,
  });
  if (!choice || typeof choice !== 'object') return null;
  if (choice.attributes[0] === choice.attributes[1]) {
    ui.notifications.warn(L('SKSK.Rogue.SaleSame'));
    return null;
  }
  return choice;
}

/**
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useSaleAbility(actor, item, ability) {
  const use = ability.resourceUse;
  const name = ability.name;
  const step = Math.max(1, Math.floor(evaluateAbilityFormula(use.rate || '5', actor)));
  const skillKey = String(use.bonus || 'rhetoric').trim();
  const excluded = String(use.cures || 'dex,con').split(/[,\n]/).map(key => key.trim()).filter(Boolean);
  const choice = await promptSale(actor, name, excluded);
  if (!choice) return;
  const attributes = choice.attributes;
  const mode = await chooseGenericRollMode(recommendRollMode(actor, { attributes, skillKey }));
  if (!mode) return;
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;

  const level = getActorSkillLevel(actor, skillKey) + (actor.system.skillRollBonus?.[skillKey] ?? 0) + computePatronRollBonus(actor, skillKey);
  const formula = applyD20Malus(`d20 + ${level} + ${attributes.map(key => `@attributes.${key}.mod`).join(' + ')}`, actor, attributes[0]);
  const { roll, criticalType, doubleCritical } = await evaluateD20WithMode(formula, actor.getRollData(), mode);
  const dc = computeSaleDc(choice.percent, step);
  const success = resolveCheckSuccess(roll.total, dc, criticalType);
  let extraHTML = `<div class="sksk-roll-line">${L('SKSK.Rogue.SaleLine', { percent: choice.percent, dc, outcome: L(success ? 'SKSK.Spell.Roll.Success' : 'SKSK.Spell.Roll.Failure') })}</div>`;
  if (criticalType === 'success') extraHTML += formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'luck', 'criticalRoll'));
  if (doubleCritical) extraHTML += formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'luck', 'doubleCriticalRoll'));
  const label = L('SKSK.Ability.Used', { name });
  const payload = { formula, mode, label, attributeKeys: attributes, dc };
  const icons = renderAttributeRerollButton(actor, attributes, 'generic', payload) + renderRerollButton(actor, 'generic', payload);
  return postActionChatCard(actor, label, roll, 0, costLines.join('') + extraHTML + await descriptionOf(item, ability),
    criticalType, 0, wrapRerollIcons(icons));
}

/**
 * Whether the attacker counts as concealed towards this one creature: it said so when using the ability (flag
 * concealedFrom) and the status it put on that creature is still there (flag concealers of the effect).
 * @param {Actor|null} attacker
 * @param {Actor|null} defender
 * @return {boolean}
 */
export function isConcealedFrom(attacker, defender) {
  if (!attacker || !defender || !(attacker.getFlag('sksk', 'concealedFrom') ?? []).includes(defender.uuid)) return false;
  return defender.effects.some(effect => !effect.disabled && (effect.getFlag('sksk', 'concealers') ?? []).includes(attacker.uuid));
}

/**
 * Whether the attacker has any concealment towards single creatures that an attack would end.
 * @param {Actor|null} attacker
 * @return {boolean}
 */
export function hasTargetedConcealment(attacker) {
  return !!attacker?.getFlag('sksk', 'concealedFrom')?.length;
}

/**
 * The attacker is noticed: end the concealment towards single creatures.
 * @param {Actor} attacker
 * @return {Promise<void>}
 */
export async function endTargetedConcealment(attacker) {
  if (attacker.isOwner && hasTargetedConcealment(attacker)) await attacker.unsetFlag('sksk', 'concealedFrom');
}

/**
 * Put a status on a creature until the end of its next turn (the current one not counted, if it is its turn).
 * @param {Actor} actor
 * @param {string} statusId
 * @param {string} [concealerUuid]   The creature that counts as concealed towards this one while the status lasts.
 * @return {Promise<void>}
 */
async function applyStatusUntilTurnEnd(actor, statusId, concealerUuid = '') {
  await setStatusStacks(actor, statusId, Math.max(1, getStatusStacks(actor, statusId)));
  const effect = getStatusEffect(actor, statusId);
  if (!effect) return;
  const inCombat = !!game.combat?.started;
  await effect.update({
    // Two rounds only as a backstop - the end of the creature's turn removes it (statusEffects.mjs#handleCombatTurnEnd).
    duration: inCombat ? { value: 2, units: 'rounds' } : { value: 6, units: 'seconds' },
    'start.time': game.time.worldTime,
    'flags.sksk.statusDuration': true,
    'flags.sksk.endsAtTurnEnd': inCombat && game.combat.combatant?.actor === actor ? 1 : 0,
    ...(concealerUuid ? { 'flags.sksk.concealers': [...new Set([...(effect.getFlag('sksk', 'concealers') ?? []), concealerUuid])] } : {}),
  });
}

registerGmRelayAction('statusUntilTurnEnd', async (data) => {
  const actor = await fromUuid(data.actorUuid);
  if (actor) await applyStatusUntilTurnEnd(actor, data.statusId, data.concealerUuid);
});

/**
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useTargetStatusAbility(actor, item, ability) {
  const name = ability.name;
  const statusId = String(ability.resourceUse.bonus ?? '').trim();
  const target = [...(game.user.targets ?? [])].find(token => token.actor && token.actor !== actor) ?? null;
  if (!statusId || !target) return ui.notifications.warn(L('SKSK.Rogue.NeedTarget', { name }));
  const range = Math.max(0, Math.floor(evaluateAbilityFormula(ability.resourceUse.rate || '0', actor)));
  const own = getActorToken(actor);
  if (range > 0 && own && measureTokenDistance(own, target) > range) return ui.notifications.warn(L('SKSK.Rogue.TooFar', { name, range }));
  let unnoticed = false;
  if (ability.resourceUse.offerConcealment) {
    const answer = await foundry.applications.api.DialogV2.wait({
      window: { title: esc(name) },
      content: `<label class="checkbox"><input type="checkbox" name="unnoticed"> ${L('SKSK.Rogue.OutsidePerception', { name: esc(target.actor.name) })}</label>`,
      buttons: [{ action: 'ok', label: L('SKSK.ResourceUse.Confirm'), default: true, callback: (event, button) => ({ unnoticed: button.form.elements.unnoticed.checked }) }],
      rejectClose: false,
    });
    if (!answer || typeof answer !== 'object') return;
    unnoticed = answer.unnoticed;
  }
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  const concealerUuid = unnoticed ? actor.uuid : '';
  if (target.actor.isOwner) await applyStatusUntilTurnEnd(target.actor, statusId, concealerUuid);
  else requestGmAction('statusUntilTurnEnd', { actorUuid: target.actor.uuid, statusId, concealerUuid });
  // Kept on the user itself, so its own attack can end it without rights on the target.
  const others = (actor.getFlag('sksk', 'concealedFrom') ?? []).filter(uuid => uuid !== target.actor.uuid);
  if (unnoticed) await actor.setFlag('sksk', 'concealedFrom', [...others, target.actor.uuid]);
  else if (others.length !== (actor.getFlag('sksk', 'concealedFrom') ?? []).length) await actor.setFlag('sksk', 'concealedFrom', others);
  const resultHTML = `<div class="sksk-roll-line">${L('SKSK.Rogue.StatusUntilTurnEnd', { name: esc(target.actor.name), status: esc(getStatusEffectName(statusId)) })}</div>`
    + (unnoticed ? `<div class="sksk-roll-line">${L('SKSK.Rogue.ConcealedTowards', { name: esc(actor.name), target: esc(target.actor.name) })}</div>` : '');
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + resultHTML + await descriptionOf(item, ability));
}

/**
 * The offer to begin a combat concealed (Gefühl für die Schatten): the card goes to the GM and the creature's owners.
 * @param {Actor} actor
 * @return {Promise<void>}
 */
export async function postConcealmentOffer(actor) {
  if (!((actor.system.combatStartConcealment ?? 0) > 0) || getStatusStacks(actor, 'concealed') > 0) return;
  const whisper = game.users.filter(user => user.isGM || actor.testUserPermission(user, 'OWNER')).map(user => user.id);
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    whisper,
    content: `<div class="sksk-chat-card sksk-action-card"><div class="sksk-roll-line">${L('SKSK.Rogue.StartConcealedPrompt', { name: esc(actor.name) })}</div>`
      + `<button type="button" data-action="startConcealed" data-actor-uuid="${actor.uuid}">${L('SKSK.Rogue.StartConcealedButton')}</button></div>`,
  });
}

/**
 * The button of that offer.
 * @param {HTMLElement} button
 * @return {Promise<void>}
 */
export async function handleStartConcealedFromChat(button) {
  const actor = await fromUuid(button.dataset.actorUuid);
  if (!actor?.isOwner) return;
  if (getStatusStacks(actor, 'concealed') > 0) return;
  button.disabled = true;
  await setStatusStacks(actor, 'concealed', 1);
  await postActionChatCard(actor, getStatusEffectName('concealed'), null, 0,
    `<div class="sksk-roll-line">${L('SKSK.Rogue.StartedConcealed', { name: esc(actor.name) })}</div>`);
}

/**
 * Remember whether an attack on this defender came out of concealment (Andauernde Tarnung).
 * @param {Actor} attacker
 * @param {Actor|null} defender
 * @param {boolean} fromConcealment
 * @return {Promise<void>}
 */
export async function noteConcealedAttack(attacker, defender, fromConcealment) {
  if (!((attacker?.system?.concealmentKeptOnKill ?? 0) > 0) || !attacker.isOwner) return;
  const key = defender?.uuid ?? '';
  const list = attacker.getFlag('sksk', 'concealedAttacks') ?? [];
  if (fromConcealment === list.includes(key)) return;
  await attacker.setFlag('sksk', 'concealedAttacks', fromConcealment ? [...list, key] : list.filter(entry => entry !== key));
}

/**
 * A kill: conceal the attacker again, if the attack on this creature came out of concealment.
 * @param {Actor|null} attacker
 * @param {Actor|null} defender   null for a kill confirmed by hand.
 * @return {Promise<string>}   The chat line, or "".
 */
export async function restoreConcealmentOnKill(attacker, defender) {
  if (!((attacker?.system?.concealmentKeptOnKill ?? 0) > 0) || !attacker.isOwner) return '';
  const key = defender?.uuid ?? '';
  const list = attacker.getFlag('sksk', 'concealedAttacks') ?? [];
  if (!list.includes(key)) return '';
  await attacker.setFlag('sksk', 'concealedAttacks', list.filter(entry => entry !== key));
  if (getStatusStacks(attacker, 'concealed') > 0) return '';
  await setStatusStacks(attacker, 'concealed', 1);
  return `<div class="sksk-roll-line">${L('SKSK.Rogue.ConcealmentKept', { name: esc(attacker.name) })}</div>`;
}

/**
 * Remember whether the last attack on this creature was an Attentat (a hit from Concealment): the Tarnung is usually
 * gone by the time the damage - and so the kill - is applied.
 * @param {Actor|null} attacker
 * @param {Actor|null} defender
 * @param {boolean} assassinated
 * @return {Promise<void>}
 */
export async function noteAssassination(attacker, defender, assassinated) {
  if (!attacker?.isOwner || !defender) return;
  const marked = attacker.getFlag('sksk', 'assassinationTarget') === defender.uuid;
  if (assassinated && !marked) await attacker.setFlag('sksk', 'assassinationTarget', defender.uuid);
  else if (!assassinated && marked) await attacker.unsetFlag('sksk', 'assassinationTarget');
}

/**
 * Whether a kill of this creature is an Attentat kill.
 * @param {Actor} attacker
 * @param {Actor} defender
 * @return {boolean}
 */
export function isAssassinationKill(attacker, defender) {
  return getStatusStacks(attacker, 'concealed') > 0 || attacker.getFlag('sksk', 'assassinationTarget') === defender.uuid;
}
