/**
 * The resource use kind "steal" (Raub): the user takes one thing from the targeted creature for `count` rounds -
 * `rate` points of an attribute, up to `rate` levels of a skill, or `bonus` Life (the user gets it as Barrier) or
 * Mana. `cures` may limit the choice ("attribute, skill, life, mana"). Afterwards the target gets back what was
 * taken and the user loses it.
 *
 * Both creatures carry a marker (flags.sksk.steal) that undoes its own side when it ends; attributes and skill
 * levels are changes of that effect itself.
 */
import { gainedMana } from './deathRules.mjs';
import { evaluateChargeFormula } from './abilityCharges.mjs';
import { payPlainAbility } from './abilityRolls.mjs';
import { postActionChatCard } from './actions.mjs';
import { grantBarrier } from './barrier.mjs';
import { getActorSkillLevel, getSkillLabel } from './skills.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { registerTimedMarker, markerDuration } from './timedMarkers.mjs';
import { STEAL_KINDS, stolenAmount } from './stealRules.mjs';

const FLAG = 'steal';
const line = text => `<div class="sksk-roll-line">${text}</div>`;
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));

const change = (key, value) => ({ key, type: 'add', value: String(value), phase: 'initial', priority: 20 });

/** What the stolen thing is called in the chat and on the effects. */
function thingLabel(kind, key) {
  if (kind === 'attribute') return game.i18n.localize(CONFIG.SKSK.attributes[key]);
  if (kind === 'skill') return game.i18n.localize(getSkillLabel(key));
  return game.i18n.localize(kind === 'life' ? 'SKSK.Steal.Life' : 'SKSK.Steal.Mana');
}

/** The options of the dialog: "kind:key" with its label and what would be taken at most. */
function stealOptions(target, kinds, points, pool) {
  const options = [];
  const add = (kind, key, amount) => {
    if (amount > 0) options.push({ value: `${kind}:${key}`, label: `${thingLabel(kind, key)} (${amount})` });
  };
  if (kinds.includes('attribute')) {
    for (const key of Object.keys(CONFIG.SKSK.attributes)) add('attribute', key, stolenAmount(points, (target.system.attributes[key]?.value ?? 0) - 1));
  }
  if (kinds.includes('skill')) {
    for (const key of Object.values(CONFIG.SKSK.skills).flatMap(category => Object.keys(category))) add('skill', key, stolenAmount(points, getActorSkillLevel(target, key)));
  }
  if (kinds.includes('life')) add('life', '', stolenAmount(pool, target.system.life?.value));
  if (kinds.includes('mana')) add('mana', '', stolenAmount(pool, target.system.mana?.value));
  return options;
}

async function promptSteal(name, target, options) {
  const picked = await foundry.applications.api.DialogV2.wait({
    window: { title: name },
    rejectClose: false,
    content: `<div class="form-group"><label>${esc(game.i18n.format('SKSK.Steal.What', { name: target.name }))}</label>
      <select name="thing">${options.map(option => `<option value="${option.value}">${esc(option.label)}</option>`).join('')}</select></div>`,
    buttons: [{ action: 'ok', label: game.i18n.localize('SKSK.ManaBoost.Confirm'), default: true, callback: (event, button) => button.form.elements.thing.value }],
  });
  return typeof picked === 'string' && picked.includes(':') ? picked.split(':') : null;
}

async function createMarker(actor, { name, img, originUuid, rounds, data, changes = [] }) {
  return actor.createEmbeddedDocuments('ActiveEffect', [{
    name, img: img || 'icons/svg/aura.svg', type: 'base', origin: originUuid, transfer: false,
    duration: markerDuration(rounds), system: { changes }, flags: { sksk: { [FLAG]: data } },
  }]);
}

/**
 * Take the thing and mark both sides. Needs the right to change both creatures.
 * @return {Promise<string[]>}   Chat lines.
 */
async function applySteal({ thiefUuid, targetUuid, kind, key, points, pool, rounds, name, img, originUuid }) {
  const [thief, target] = await Promise.all([fromUuid(thiefUuid), fromUuid(targetUuid)]);
  if (!thief || !target) return [];
  const lines = [];
  let taken = 0;
  let given = 0;
  let changeKey = '';
  if (kind === 'attribute') {
    taken = given = stolenAmount(points, (target.system.attributes[key]?.value ?? 0) - 1);
    changeKey = `system.attributeBonuses.${key}.base`;
  } else if (kind === 'skill') {
    taken = given = stolenAmount(points, getActorSkillLevel(target, key));
    changeKey = `system.skillLevelBonus.${key}`;
  } else if (kind === 'life') {
    taken = given = stolenAmount(pool, target.system.life.value);
    if (taken) await target.update({ 'system.life.value': target.system.life.value - taken });
  } else if (kind === 'mana') {
    taken = stolenAmount(pool, target.system.mana.value);
    given = stolenAmount(taken, thief.system.mana.max - thief.system.mana.value);
    if (taken) await target.update({ 'system.mana.value': target.system.mana.value - taken });
    if (given) await thief.update({ 'system.mana.value': thief.system.mana.value + gainedMana(thief, given) });
  }
  const thing = thingLabel(kind, key);
  if (!taken) return [line(game.i18n.format('SKSK.Steal.Nothing', { name: esc(target.name), thing: esc(thing) }))];

  await createMarker(target, {
    name: `${name}: ${thing} −${taken}`, img, originUuid, rounds,
    data: { role: 'target', kind, amount: taken, originUuid },
    changes: changeKey ? [change(changeKey, -taken)] : [],
  });
  await createMarker(thief, {
    name: `${name}: ${thing} +${given}`, img, originUuid, rounds,
    data: { role: 'thief', kind, amount: given, originUuid },
    changes: changeKey ? [change(changeKey, given)] : [],
  });
  lines.push(line(game.i18n.format('SKSK.Steal.Taken', { name: esc(target.name), thing: esc(thing), amount: taken })));
  if (kind === 'life') {
    const barrier = await grantBarrier(thief, { amount: given, stackable: false, duration: { value: rounds, units: 'rounds' }, name, origin: originUuid });
    lines.push(barrier.line);
  }
  return lines;
}
registerGmRelayAction('steal', data => applySteal(data));

/** The end of one side: the target gets Life/Mana back, the thief loses the Barrier/Mana. */
async function endSteal(effect) {
  const actor = effect.parent;
  const data = effect.getFlag('sksk', FLAG);
  if (!actor || !data) return;
  if (data.kind === 'life') {
    if (data.role === 'target') {
      await actor.update({ 'system.life.value': Math.min(actor.system.life.max, actor.system.life.value + data.amount) });
    } else {
      const barriers = actor.effects.filter(other => other.getFlag('sksk', 'barrier') && other.origin === data.originUuid);
      if (barriers.length) await actor.deleteEmbeddedDocuments('ActiveEffect', barriers.map(other => other.id));
    }
  } else if (data.kind === 'mana') {
    const value = data.role === 'target'
      ? Math.min(actor.system.mana.max, actor.system.mana.value + data.amount)
      : Math.max(0, actor.system.mana.value - data.amount);
    await actor.update({ 'system.mana.value': value });
  }
}
registerTimedMarker(FLAG, endSteal);

/**
 * @param {Actor} actor
 * @param {Item} item
 * @param {import('./abilityCharges.mjs').AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useStealAbility(actor, item, ability) {
  const use = ability.resourceUse;
  const name = ability.name;
  const targets = [...(game.user.targets ?? [])].map(token => token.actor).filter(other => other && other !== actor);
  if (targets.length !== 1) return ui.notifications.warn(game.i18n.localize('SKSK.SpecialAbility.OneTarget'));
  const target = targets[0];

  const listed = String(use.cures ?? '').split(',').map(kind => kind.trim()).filter(kind => STEAL_KINDS.includes(kind));
  const points = evaluateChargeFormula(use.rate, actor, name, item);
  const pool = evaluateChargeFormula(use.bonus, actor, name, item);
  const options = stealOptions(target, listed.length ? listed : STEAL_KINDS, points, pool);
  if (!options.length) return ui.notifications.warn(game.i18n.format('SKSK.Steal.NothingToTake', { name: target.name }));
  const picked = await promptSteal(name, target, options);
  if (!picked) return;

  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;

  const [kind, key] = picked;
  const data = {
    thiefUuid: actor.uuid, targetUuid: target.uuid, kind, key, points, pool,
    rounds: Math.max(1, evaluateChargeFormula(use.count, actor, name, item)),
    name, img: item.img, originUuid: item.uuid,
  };
  let lines;
  if (actor.isOwner && target.isOwner) lines = await applySteal(data);
  else if (requestGmAction('steal', data)) lines = [line(game.i18n.format('SKSK.GroupRally.Sent', { names: esc(target.name) }))];
  else return ui.notifications.warn(game.i18n.localize('SKSK.Inspiration.NoGm'));

  const summary = line(game.i18n.format('SKSK.Steal.Summary', { rounds: data.rounds }));
  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + lines.join('') + summary);
}
