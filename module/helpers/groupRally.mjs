/**
 * The resource use kind "groupRally" (Ruf der Herde): the user and the chosen allies within `rate` metres lose the
 * statuses of `cures` and get Barrier (`bonus`) for `count` rounds. When that time is up the Barrier is gone and the
 * statuses come back as they were.
 *
 * What a creature lost is kept in a marker effect on it (flags.sksk.rally). Deleting the marker - when it runs out,
 * when the combat ends or by hand - gives the statuses back.
 */
import { getActorToken, getAllyTokens } from './tokenDistance.mjs';
import { getStatusStacks, setStatusStacks, increaseStatusStacks, getStatusEffectName } from './statusEffects.mjs';
import { grantBarrier } from './barrier.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { evaluateChargeFormula } from './abilityCharges.mjs';
import { registerTimedMarker, markerDuration, KEEP_MARKER } from './timedMarkers.mjs';
import { payPlainAbility } from './abilityRolls.mjs';
import { postActionChatCard } from './actions.mjs';

const FLAG = 'rally';
const line = text => `<div class="sksk-roll-line">${text}</div>`;

/**
 * The stacks lost over two rallies: what an earlier marker still holds plus what is removed now.
 * @param {Object<string, number>} earlier
 * @param {Object<string, number>} now
 * @return {Object<string, number>}
 */
export function mergeRemoved(earlier = {}, now = {}) {
  const merged = { ...earlier };
  for (const [status, stacks] of Object.entries(now)) merged[status] = (merged[status] ?? 0) + stacks;
  return Object.fromEntries(Object.entries(merged).filter(([, stacks]) => stacks > 0));
}

/** Who can be rallied: the user and its allies within range; without a token the user and its targets. */
function rallyCandidates(actor, radius) {
  const others = getActorToken(actor)
    ? getAllyTokens(actor, radius).map(token => token.actor)
    : [...(game.user.targets ?? [])].map(token => token.actor);
  return [...new Set([actor, ...others].filter(Boolean))];
}

export async function promptRallyTargets(name, candidates) {
  const rows = candidates.map(target => `<div class="form-group"><label><input type="checkbox" name="target" value="${target.uuid}" checked />
    ${foundry.utils.escapeHTML(target.name)}</label></div>`).join('');
  return foundry.applications.api.DialogV2.wait({
    window: { title: name },
    rejectClose: false,
    content: rows,
    buttons: [{
      action: 'ok', label: game.i18n.localize('SKSK.ManaBoost.Confirm'), default: true,
      callback: (event, button) => [...button.form.querySelectorAll('input[name="target"]:checked')].map(input => input.value),
    }],
  });
}

/**
 * Apply a rally to creatures the current user may change.
 * @param {{targets: string[], statuses: string[], amount: number, rounds: number, name: string, img: string, originUuid: string}} data
 * @return {Promise<string[]>}   Chat lines.
 */
async function applyRally({ targets, statuses, amount, rounds, name, img, originUuid }) {
  const lines = [];
  for (const uuid of targets) {
    const target = await fromUuid(uuid);
    if (!target) continue;
    const removed = {};
    for (const status of statuses) {
      const stacks = getStatusStacks(target, status);
      if (stacks <= 0) continue;
      removed[status] = stacks;
      await setStatusStacks(target, status, 0);
    }

    // A second call while the first still runs keeps what that one holds.
    const old = target.effects.filter(effect => effect.getFlag('sksk', FLAG)?.originUuid === originUuid);
    const held = old.reduce((sum, effect) => mergeRemoved(sum, effect.getFlag('sksk', FLAG).removed), {});
    if (old.length) await target.deleteEmbeddedDocuments('ActiveEffect', old.map(effect => effect.id), KEEP_MARKER);
    await target.createEmbeddedDocuments('ActiveEffect', [{
      name,
      img: img || 'icons/svg/aura.svg',
      origin: originUuid,
      duration: markerDuration(rounds),
      flags: { sksk: { [FLAG]: { originUuid, removed: mergeRemoved(held, removed) } } },
    }]);

    const barrier = await grantBarrier(target, { amount, stackable: false, duration: { value: rounds, units: 'rounds' }, name, origin: originUuid });
    const lost = Object.entries(removed).map(([status, stacks]) => `${getStatusEffectName(status)} ${stacks}`).join(', ');
    lines.push(line(game.i18n.format('SKSK.GroupRally.Result', {
      name: foundry.utils.escapeHTML(target.name), removed: lost || '—',
    })), barrier.line);
  }
  return lines;
}
registerGmRelayAction('groupRally', data => applyRally(data));

/**
 * @param {Actor} actor
 * @param {Item} item
 * @param {import('./abilityCharges.mjs').AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useGroupRallyAbility(actor, item, ability) {
  const use = ability.resourceUse;
  const name = ability.name;
  const radius = evaluateChargeFormula(use.rate, actor, name, item) || Infinity;
  const picked = await promptRallyTargets(name, rallyCandidates(actor, radius));
  if (!picked?.length) return;

  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;

  const data = {
    targets: picked,
    statuses: String(use.cures ?? '').split(',').map(status => status.trim()).filter(Boolean),
    amount: evaluateChargeFormula(use.bonus, actor, name, item),
    rounds: Math.max(1, evaluateChargeFormula(use.count, actor, name, item)),
    name,
    img: item.img,
    originUuid: item.uuid,
  };
  const actors = await Promise.all(picked.map(uuid => fromUuid(uuid)));
  let lines;
  if (actors.every(target => target?.isOwner)) lines = await applyRally(data);
  else if (requestGmAction('groupRally', data)) {
    lines = [line(game.i18n.format('SKSK.GroupRally.Sent', { names: actors.map(target => foundry.utils.escapeHTML(target?.name ?? '')).join(', ') }))];
  } else return ui.notifications.warn(game.i18n.localize('SKSK.Inspiration.NoGm'));

  const summary = line(game.i18n.format('SKSK.GroupRally.Summary', { amount: data.amount, rounds: data.rounds }));
  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + summary + lines.join(''));
}

/** Give a creature back what its rally marker holds and take away what is left of the Barrier. */
async function endRally(effect) {
  const actor = effect.parent;
  const data = effect.getFlag('sksk', FLAG);
  if (!actor || !data) return;
  const barriers = actor.effects.filter(other => other.getFlag('sksk', 'barrier') && other.origin === data.originUuid);
  if (barriers.length) await actor.deleteEmbeddedDocuments('ActiveEffect', barriers.map(other => other.id));
  for (const [status, stacks] of Object.entries(data.removed ?? {})) await increaseStatusStacks(actor, status, stacks);
}

registerTimedMarker(FLAG, endRally);
