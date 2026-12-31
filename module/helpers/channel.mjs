/**
 * Wirken über mehrere Runden: a "once" ability that costs more AP than the actor has left on its own
 * turn can be paid across turns, like a spell. The AP left are paid at once, the rest at the start of
 * the following turns while Concentration holds. When all is paid, a chat button releases the
 * ability; charges, Mana and resources are only paid then, so a broken Concentration costs the AP.
 *
 * State: the actor flag `sksk.channel` {key, itemId, index, name, paid, remaining, combatId, keepConcentration}.
 */
import { getStatusStacks, setStatusStacks, isCombatActive, isActorsOwnTurn } from './statusEffects.mjs';
import { releaseConcentration } from './concentration.mjs';
import { checkReflexActionTrigger, formatSkillFpGrantLine } from './skillFp.mjs';
import { postActionChatCard } from './actions.mjs';
import { useOnceAbility } from './abilityRolls.mjs';

/** AP already paid by the release that is running right now, per actor uuid. */
const prepaid = new Map();

const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = text => `<div class="sksk-roll-line">${text}</div>`;

/** The key of one ability: its item and its place in the item's list ("" for a talent). */
export function channelKey(item, index) {
  return `${item.id}:${index ?? ''}`;
}

/**
 * The actor's channelled ability of the running Combat, or null (a left-over of an earlier Combat
 * does not count).
 * @param {Actor} actor
 * @return {object|null}
 */
export function getChannel(actor) {
  const channel = actor?.getFlag?.('sksk', 'channel');
  if (!channel || !isCombatActive() || channel.combatId !== game.combat?.id) return null;
  return channel;
}

/** Whether AP are still owed for a channelled ability (and Concentration holds). */
export function isChannelRunning(actor) {
  const channel = getChannel(actor);
  return !!channel && channel.remaining > 0 && getStatusStacks(actor, 'concentration') > 0;
}

/**
 * A broken Concentration: drop a channelled ability that is not fully paid yet.
 * @param {Actor} actor
 * @return {Promise<boolean>}   True if there was one.
 */
export async function cancelChannel(actor) {
  const channel = getChannel(actor);
  if (!channel || !(channel.remaining > 0)) return false;
  await actor.unsetFlag('sksk', 'channel');
  return true;
}

/** The AP a running release has already paid. */
export function getPrepaidAp(actor) {
  return prepaid.get(actor.uuid) ?? 0;
}

/** The release is paid: its chat line, and the channel is over. */
export async function consumePrepaidAp(actor) {
  const amount = getPrepaidAp(actor);
  if (!amount) return [];
  prepaid.delete(actor.uuid);
  await actor.unsetFlag('sksk', 'channel');
  return [line(game.i18n.format('SKSK.Channel.Paid', { paid: amount }))];
}

/**
 * Run an ability with the AP its channel has paid.
 * @param {Actor} actor
 * @param {number} amount
 * @param {() => Promise<*>} run
 * @return {Promise<*>}
 */
export async function withPrepaidAp(actor, amount, run) {
  if (!(amount > 0)) return run();
  prepaid.set(actor.uuid, amount);
  try {
    return await run();
  } finally {
    prepaid.delete(actor.uuid);
  }
}

/**
 * Before a "once" ability is used: whether it is (or has to be) cast over several turns.
 * @param {Actor} actor
 * @param {Item} item
 * @param {number|null} index
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @param {boolean} startable   False if the use would not cost the ability's AP (it ends an effect) or could not be paid anyway.
 * @return {Promise<{handled: boolean, credit: number}>}   handled: nothing else to do now; credit: AP already paid.
 */
export async function checkChannel(actor, item, index, ability, startable) {
  const done = { handled: true, credit: 0 };
  const channel = getChannel(actor);
  const same = channel?.key === channelKey(item, index);
  if (same && !(channel.remaining > 0)) return { handled: false, credit: channel.paid };
  const concentrating = getStatusStacks(actor, 'concentration') > 0;
  if (same && concentrating) {
    ui.notifications.warn(game.i18n.format('SKSK.Channel.Still', { name: ability.name, remaining: channel.remaining }));
    return done;
  }

  const normal = { handled: false, credit: 0 };
  if (!startable || !isCombatActive() || !isActorsOwnTurn(actor)) return normal;
  const ap = actor.system.actionPoints.value;
  if (!(ability.apCost > ap)) return normal;

  const spell = actor.system.pendingSpell;
  if (concentrating && (isChannelRunning(actor) || (spell?.apCost ?? 0) > 0 || (spell?.roundsRemaining ?? 0) > 0)) {
    ui.notifications.warn(game.i18n.localize('SKSK.Channel.Busy'));
    return done;
  }
  if (actor.system.concentrationBlocked) {
    ui.notifications.warn(game.i18n.format('SKSK.StatusEffect.ConcentrationBlocked', { name: actor.name }));
    return done;
  }
  const remaining = ability.apCost - ap;
  const confirmed = await foundry.applications.api.DialogV2.confirm({
    window: { title: escape(ability.name) },
    content: `<p>${game.i18n.format('SKSK.Channel.Prompt', { cost: ability.apCost, ap, remaining })}</p>`,
    rejectClose: false,
  });
  if (!confirmed) return done;

  await actor.update({ 'system.actionPoints.value': 0 });
  await actor.setFlag('sksk', 'channel', {
    key: channelKey(item, index), itemId: item.id, index: index ?? '', name: ability.name,
    paid: ap, remaining, combatId: game.combat.id, keepConcentration: concentrating,
  });
  await setStatusStacks(actor, 'concentration', 1);
  const reflexGrant = ap > 0 ? await checkReflexActionTrigger(actor) : null;
  await postActionChatCard(actor, escape(ability.name), null, 0,
    line(game.i18n.format('SKSK.Channel.Started', { paid: ap, remaining })) + formatSkillFpGrantLine(reflexGrant));
  return done;
}

/** The card with the button that releases a fully paid ability. */
async function postReady(actor, channel, extra = '') {
  const button = `<button type="button" data-sksk-channel data-actor-uuid="${escape(actor.uuid)}" data-key="${escape(channel.key)}">${game.i18n.localize('SKSK.Channel.Release')}</button>`;
  return postActionChatCard(actor, escape(channel.name), null, 0, line(game.i18n.localize('SKSK.Channel.Ready')) + extra + button);
}

/**
 * Turn start: pay what is still owed for a channelled ability (after a spell's own AP debt).
 * @param {Actor} actor
 * @return {Promise<void>}
 */
export async function handleChannelTurnStart(actor) {
  const channel = getChannel(actor);
  if (!channel) return;
  // Fully paid but not released yet: offer it again.
  if (!(channel.remaining > 0)) return void await postReady(actor, channel);
  if (getStatusStacks(actor, 'concentration') <= 0) return void await actor.unsetFlag('sksk', 'channel');

  const ap = actor.system.actionPoints.value;
  const paid = Math.min(ap, channel.remaining);
  const remaining = channel.remaining - paid;
  await actor.update({
    'system.actionPoints.value': ap - paid,
    'flags.sksk.channel.remaining': remaining,
    'flags.sksk.channel.paid': channel.paid + paid,
  });
  const reflexLine = formatSkillFpGrantLine(paid > 0 ? await checkReflexActionTrigger(actor) : null);
  if (remaining > 0) {
    return void await postActionChatCard(actor, escape(channel.name), null, 0,
      line(game.i18n.format('SKSK.Channel.Progress', { paid, remaining })) + reflexLine);
  }
  if (!channel.keepConcentration) await releaseConcentration(actor);
  await postReady(actor, { ...channel, remaining }, reflexLine);
}

/** The release button of the chat cards. Register once at init (see sksk.mjs). */
export function registerChannelHooks() {
  document.addEventListener('click', async (event) => {
    const button = event.target.closest?.('[data-sksk-channel]');
    if (!button) return;
    event.preventDefault();
    const actor = await fromUuid(button.dataset.actorUuid);
    if (!actor?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.Channel.NotOwner'));
    const channel = getChannel(actor);
    const item = actor.items.get(channel?.itemId);
    if (!item || channel.key !== button.dataset.key || channel.remaining > 0) {
      return ui.notifications.warn(game.i18n.localize('SKSK.Channel.Gone'));
    }
    return useOnceAbility(actor, item, channel.index === '' ? null : Number(channel.index));
  });
}
