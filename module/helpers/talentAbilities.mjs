/**
 * Abilities of the "Ressource einsetzen" kinds "heroism" (Talent Heroisch) and "rally" (Talent Inspirierender Anführer):
 * - "heroism": the user spends points of the resource (Heldenhaftigkeit, abbreviation in resourceUse.resource) on one of a
 *   list of options - Vorteil/Nachteil announcements, a Regeneration die, a restored use of an ability that needs a
 *   Pause, preventing negative Life, the benefits of a Genesungspause, healing half of the negative Life, an extra turn.
 * - "rally": a speech - every targeted creature (at most the formula in resourceUse.rate) gets an Inspiration die of the
 *   speaker's Inspiration skill and Barrier of the formula in resourceUse.bonus.
 */

import { cappedMana, gainedMana } from './deathRules.mjs';
import { postActionChatCard, rollRegeneration } from './actions.mjs';
import { payAbilityCost, evaluateAbilityFormula, payPlainAbility, renderAbilityNote } from './abilityRolls.mjs';
import { findResource, changeResource } from './resourceUse.mjs';
import { isCombatActive } from './statusEffects.mjs';
import { listChargeAbilities, getChargeState, changeCharges } from './abilityCharges.mjs';
import { registerGmRelayAction, requestGmAction } from './gmRelay.mjs';
import { getInspirationDieSize, getInspirationBarrier, isUpgrade, setInspirationDie } from './inspiration.mjs';
import { grantBarrier } from './barrier.mjs';
import { placeDodgeEffect, getDodgeEffect } from './dodge.mjs';
import { EXTRA_DAMAGE_USE_EVENT } from './extraDamage.mjs';
import { computePassiveManaRegenPerSegment } from './rest.mjs';

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = text => `<div class="sksk-roll-line">${text}</div>`;

/** Genesungspause: the Pause length that counts as one (helpers/rest.mjs, 32 segments of 30 minutes). */
const GENESUNG_SEGMENTS = 32;

/**
 * The heroism options: points of the resource, AP/RP (ap: -1 = the whole round), and what they do.
 * Index = the option's order in the dialog.
 */
const HEROISM_OPTIONS = [
  { key: 'advantage', hp: 1, ap: 0, rp: 0 },
  { key: 'disadvantageSave', hp: 1, ap: 1, rp: 0 },
  { key: 'disadvantageAttack', hp: 1, ap: 1, rp: 0 },
  { key: 'regeneration', hp: 1, ap: 1, rp: 0 },
  { key: 'restoreErholung', hp: 2, ap: 1, rp: 0 },
  { key: 'preventSelf', hp: 2, ap: 0, rp: 3 },
  { key: 'restoreAnpassung', hp: 3, ap: 2, rp: 0 },
  { key: 'preventOther', hp: 3, ap: 0, rp: 3 },
  { key: 'genesung', hp: 4, ap: -1, rp: 0 },
  { key: 'healNegative', hp: 4, ap: -1, rp: 0 },
  { key: 'extraTurn', hp: 5, ap: 2, rp: 0 },
];

/**
 * The Pause tier an ability's uses come back with (1 Erholung, 2 Anpassung, 3 Genesung), 0 if none of its recoveries
 * is tied to a Pause.
 * @param {object} ability
 * @return {number}
 */
function pauseTierOf(ability) {
  let best = 0;
  for (const entry of ability.chargeRecovery ?? []) {
    let tier = 0;
    if (entry.mode === 'segments') tier = entry.interval >= 32 ? 3 : entry.interval >= 16 ? 2 : 1;
    else if (entry.mode === 'day' || entry.mode === 'rest') tier = 2;
    if (tier && (!best || tier < best)) best = tier;
  }
  return best;
}

/**
 * The abilities with used charges whose recovery needs a Pause of at most the given tier.
 * @param {Actor} actor
 * @param {number} maxTier
 * @return {object[]}
 */
function restorableAbilities(actor, maxTier) {
  return listChargeAbilities(actor).filter(ability => {
    const tier = pauseTierOf(ability);
    return tier > 0 && tier <= maxTier && getChargeState(actor, ability).used > 0;
  });
}

async function pickOne(title, prompt, options) {
  const content = `<p>${esc(prompt)}</p><div class="form-group"><select name="choice">${options.map(option => `<option value="${esc(option.value)}">${esc(option.label)}</option>`).join('')}</select></div>`;
  const value = await foundry.applications.api.DialogV2.prompt({
    window: { title: esc(title) },
    content,
    ok: { label: L('SKSK.ResourceUse.Confirm'), callback: (event, button) => button.form.elements.choice.value },
    rejectClose: false,
  });
  return value ?? null;
}

/**
 * Prevent a creature's negative Life (its buffer is filled up again) and give it 1 Life if it has none. Relayed to the GM
 * for a creature the user does not own.
 * @param {Actor} target
 * @return {Promise<boolean>}
 */
async function preventNegativeLife(target) {
  if (!target.isOwner) {
    if (requestGmAction('preventNegativeLife', { actorUuid: target.uuid })) return true;
    ui.notifications.warn(L('SKSK.Heroism.NoGm'));
    return false;
  }
  await applyPreventNegativeLife(target);
  return true;
}
async function applyPreventNegativeLife(target) {
  await target.update({
    'system.negativeLife.value': target.system.negativeLife.max,
    'system.life.value': Math.max(1, target.system.life.value),
  });
}
registerGmRelayAction('preventNegativeLife', async (data) => {
  const target = await fromUuid(data.actorUuid);
  if (target) await applyPreventNegativeLife(target);
});

/**
 * Heldenhaftigkeit einsetzen (kind "heroism").
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useHeroismAbility(actor, item, ability) {
  const name = ability.name;
  const key = ability.resourceUse.resource || 'HP';
  const found = findResource(actor, key);
  if (!found) return ui.notifications.warn(L('SKSK.ResourceUse.NoResource', { name, resource: key }));

  const combatActive = isCombatActive();
  const available = HEROISM_OPTIONS.map(option => ({ ...option, enough: option.hp <= found.value }));
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: esc(name) },
    content: `<p>${L('SKSK.Heroism.Prompt', { value: found.value, resource: esc(found.name) })}</p><div class="form-group"><select name="option">${
      available.map((option, index) => `<option value="${index}" ${option.enough ? '' : 'disabled'}>${esc(L(`SKSK.Heroism.Option.${option.key}`, { hp: option.hp }))}</option>`).join('')}</select></div>`,
    buttons: [{ action: 'ok', label: L('SKSK.ResourceUse.Confirm'), default: true, callback: (event, button) => Number(button.form.elements.option.value) }],
    rejectClose: false,
  });
  const option = Number.isInteger(choice) ? available[choice] : null;
  if (!option?.enough) return;

  // What the option needs beforehand (nothing is paid if it cannot be done).
  const lines = [];
  let state = {};
  if (option.key === 'regeneration' && (actor.system.regenerationCharges?.value ?? 0) < 1) return ui.notifications.warn(L('SKSK.Action.NotEnoughRegenerationCharges'));
  if (option.key === 'restoreErholung' || option.key === 'restoreAnpassung') {
    const candidates = restorableAbilities(actor, option.key === 'restoreErholung' ? 1 : 2);
    if (!candidates.length) return ui.notifications.warn(L('SKSK.Heroism.NothingToRestore'));
    const picked = await pickOne(name, L('SKSK.Heroism.RestorePrompt'), candidates.map((candidate, index) => ({ value: index, label: candidate.name })));
    if (picked === null) return;
    state.ability = candidates[Number(picked)];
  }
  if (option.key === 'preventOther') {
    state.target = Array.from(game.user.targets ?? [])[0]?.actor ?? null;
    if (!state.target) return ui.notifications.warn(L('SKSK.AttackRoll.NoDefender'));
  }
  if (option.key === 'healNegative' && actor.system.negativeLife.value >= actor.system.negativeLife.max) {
    return ui.notifications.warn(L('SKSK.Heroism.NoNegativeLife'));
  }

  const ap = option.ap < 0 ? (combatActive ? actor.system.actionPoints.value : 0) : option.ap;
  // Regeneration pays its own AP (rollRegeneration), everything else is paid here.
  const paidLines = option.key === 'regeneration' ? [] : await payAbilityCost(actor, ap, option.rp, 0, null);
  if (paidLines === null) return;
  const change = await changeResource(actor, key, -option.hp);
  lines.push(line(L('SKSK.ResourceUse.CostPaid', { amount: option.hp, resource: esc(found.name), from: change?.from ?? 0, to: change?.to ?? 0 })));
  if (change?.inspiration) lines.push(line(L('SKSK.Fate.InspirationBack', { amount: change.inspiration })));
  lines.push(...paidLines);

  switch (option.key) {
    case 'disadvantageAttack':
      if (!getDodgeEffect(actor)) {
        await placeDodgeEffect(actor, 1, { label: name, acBonus: false });
        lines.push(line(L('SKSK.Heroism.DisadvantageAttackSet')));
      }
      break;
    case 'regeneration':
      await rollRegeneration(actor, { count: 1, apCost: ap });
      break;
    case 'restoreErholung':
    case 'restoreAnpassung': {
      const restored = await changeCharges(actor, state.ability, 1);
      lines.push(line(L('SKSK.Heroism.Restored', { name: esc(state.ability.name), count: restored })));
      break;
    }
    case 'preventSelf':
      if (await preventNegativeLife(actor)) lines.push(line(L('SKSK.Heroism.Prevented', { name: esc(actor.name) })));
      break;
    case 'preventOther':
      if (await preventNegativeLife(state.target)) lines.push(line(L('SKSK.Heroism.Prevented', { name: esc(state.target.name) })));
      break;
    case 'genesung': {
      const { applyRest } = await import('./rest.mjs');
      await applyRest(actor, { segments: GENESUNG_SEGMENTS, isBreak: true });
      lines.push(line(L('SKSK.Heroism.Genesung')));
      break;
    }
    case 'healNegative': {
      const negative = actor.system.negativeLife;
      const healed = Math.ceil((negative.max - negative.value) / 2);
      await actor.update({ 'system.negativeLife.value': Math.min(negative.max, negative.value + healed) });
      lines.push(line(L('SKSK.Heroism.HealedNegative', { amount: healed })));
      break;
    }
    default:
      break;
  }
  const effect = L(`SKSK.Heroism.Option.${option.key}`, { hp: option.hp });
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0, line(`<strong>${esc(effect)}</strong>`) + lines.join('') + renderAbilityNote(ability.resourceUse.note, actor));
}

/**
 * Hand the speech's gifts to one creature: its Inspiration die (if that is an improvement) and its Barrier. Relayed to the
 * GM for a creature the user does not own.
 * @param {Actor} target
 * @param {{dieSize: number, granterUuid: string, granterName: string, barrier: number, name: string, origin: string}} gift
 * @return {Promise<void>}
 */
async function giveRallyGift(target, gift) {
  if (gift.dieSize > 0 && isUpgrade(target, gift.dieSize)) {
    await setInspirationDie(target, { size: gift.dieSize, grantedByUuid: gift.granterUuid, grantedByName: gift.granterName });
  }
  if (gift.barrier > 0) {
    if (target.isOwner) await grantBarrier(target, { amount: gift.barrier, name: gift.name, origin: gift.origin });
    else if (!requestGmAction('rallyBarrier', { actorUuid: target.uuid, amount: gift.barrier, name: gift.name, origin: gift.origin })) ui.notifications.warn(L('SKSK.Heroism.NoGm'));
  }
}
registerGmRelayAction('rallyBarrier', async (data) => {
  const target = await fromUuid(data.actorUuid);
  if (target) await grantBarrier(target, { amount: data.amount, name: data.name, origin: data.origin });
});

/**
 * Inspirierende Rede (kind "rally").
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useRallyAbility(actor, item, ability) {
  const name = ability.name;
  const use = ability.resourceUse;
  const targets = Array.from(game.user.targets ?? []).map(token => token.actor).filter(Boolean);
  if (!targets.length) return ui.notifications.warn(L('SKSK.AttackRoll.NoDefender'));
  const limit = Math.max(0, Math.floor(evaluateAbilityFormula(use.rate || '1', actor)));
  if (limit < 1) return ui.notifications.warn(L('SKSK.ResourceUse.NoRate', { name }));
  const chosen = targets.slice(0, limit);
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  // Held (Heldenhafte Aura): the Barrier of every die it gives comes on top of the speech's own.
  const barrier = Math.max(0, Math.floor(evaluateAbilityFormula(use.bonus || '0', actor))) + getInspirationBarrier(actor);
  const dieSize = getInspirationDieSize(actor);
  const gift = { dieSize, granterUuid: actor.uuid, granterName: actor.name, barrier, name, origin: item.uuid };
  for (const target of chosen) await giveRallyGift(target, gift);
  const names = chosen.map(target => esc(target.name)).join(', ');
  const result = line(L('SKSK.Heroism.Rallied', { names, die: dieSize || '-', barrier }))
    + (targets.length > chosen.length ? line(L('SKSK.Heroism.RallyLimit', { limit })) : '');
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + result + renderAbilityNote(use.note, actor));
}

/**
 * "Leylinie anzapfen" (kind "nextSpell"): one option of a list - a marker for the next spell or Mana regeneration.
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useNextSpellAbility(actor, item, ability) {
  const name = ability.name;
  const use = ability.resourceUse;
  const options = [];
  for (const raw of String(use.cures ?? '').split('\n')) {
    const [label, spellName] = raw.split('=').map(part => part.trim());
    if (!label || !spellName) continue;
    const spell = game.items.find(entry => entry.type === 'spell' && entry.name === spellName);
    if (spell) options.push({ value: `spell:${spell.uuid}`, label, spell });
  }
  const manaFormula = String(use.rate ?? '').trim();
  const mana = manaFormula && manaFormula !== '1'
    ? Math.max(0, Math.floor(evaluateAbilityFormula(manaFormula, actor, { manaRegen: Math.max(0, computePassiveManaRegenPerSegment(actor)) })))
    : 0;
  if (mana > 0) options.unshift({ value: 'mana', label: L('SKSK.NextSpell.Mana', { amount: mana }) });
  if (!options.length) return ui.notifications.warn(L('SKSK.NextSpell.NoOptions', { name }));
  const picked = await pickOne(name, L('SKSK.NextSpell.Prompt'), options);
  if (!picked) return;
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  let result = '';
  if (picked === 'mana') {
    const before = actor.system.mana.value;
    const after = cappedMana(actor.system.mana, gainedMana(actor, mana));
    await actor.update({ 'system.mana.value': after });
    result = line(L('SKSK.NextSpell.ManaRestored', { amount: after - before }));
  } else {
    const option = options.find(entry => entry.value === picked);
    await actor.createEmbeddedDocuments('ActiveEffect', [{
      name: `${name}: ${option.label}`, img: option.spell.img, origin: option.spell.uuid, disabled: false, transfer: false,
      duration: { expiry: EXTRA_DAMAGE_USE_EVENT },
    }]);
    result = line(L('SKSK.NextSpell.MarkerPlaced', { label: esc(option.label) }));
  }
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + result + renderAbilityNote(use.note, actor));
}

/**
 * Legendäre Resistenz einsetzen (kind "legendaryResistance"): a failed saving throw counts as passed. Costs 1 point of the resource,
 * nothing if the creature that caused the save is at least 12 levels below the user.
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useLegendaryResistanceAbility(actor, item, ability) {
  const name = ability.name;
  const use = ability.resourceUse;
  const key = use.resource || 'LR';
  const found = findResource(actor, key);
  if (!found) return ui.notifications.warn(L('SKSK.ResourceUse.NoResource', { name, resource: key }));
  const ownLevel = actor.system.resources?.level?.value ?? 0;
  const guess = Array.from(game.user.targets ?? [])[0]?.actor?.system?.resources?.level?.value ?? Array.from(game.user.targets ?? [])[0]?.actor?.system?.level;
  const causer = await foundry.applications.api.DialogV2.prompt({
    window: { title: esc(name) },
    content: `<p>${L('SKSK.Legendary.ResistancePrompt', { level: ownLevel })}</p><div class="form-group"><label>${L('SKSK.Legendary.CauserLevel')}</label><input type="number" name="level" value="${Number.isFinite(guess) ? guess : ''}" min="0" step="1" autofocus></div>`,
    ok: { label: L('SKSK.ResourceUse.Confirm'), callback: (event, button) => button.form.elements.level.value },
    rejectClose: false,
  });
  if (causer === null || causer === undefined || causer === '') return;
  const causerLevel = Math.max(0, Math.floor(Number(causer) || 0));
  const free = ownLevel - causerLevel >= 12;
  if (!free && found.value < 1) return ui.notifications.warn(L('SKSK.Legendary.NoResistance', { resource: found.name }));
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  let result;
  if (free) {
    result = line(L('SKSK.Legendary.ResistanceFree', { level: causerLevel }));
  } else {
    const change = await changeResource(actor, key, -1);
    result = line(L('SKSK.ResourceUse.CostPaid', { amount: 1, resource: esc(found.name), from: change?.from ?? 0, to: change?.to ?? 0 }));
  }
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + line(`<strong>${L('SKSK.Legendary.ResistanceUsed', { name: esc(actor.name) })}</strong>`) + result + renderAbilityNote(use.note, actor));
}
