/**
 * The resource use kind "areaStatus" (Melodie des Friedens): every creature within `rate` metres of the user - the
 * user included, friend and foe - gets the statuses of `cures` for `count` rounds. The user can take creatures out
 * of the list before it is applied.
 */
import { getActorToken, measureTokenDistance } from './tokenDistance.mjs';
import { getStatusEffectName, isStatusImmune, getStatusEffectDefinitions } from './statusEffects.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { evaluateChargeFormula } from './abilityCharges.mjs';
import { payPlainAbility } from './abilityRolls.mjs';
import { postActionChatCard } from './actions.mjs';
import { promptRallyTargets } from './groupRally.mjs';
import { registerTimedMarker, markerDuration, KEEP_MARKER } from './timedMarkers.mjs';

const FLAG = 'areaStatus';
const line = text => `<div class="sksk-roll-line">${text}</div>`;
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));

registerTimedMarker(FLAG);

/** The creatures within range; hidden tokens only show up for the GM. Without a token: the user and its targets. */
function areaCandidates(actor, radius) {
  const own = getActorToken(actor);
  const others = own
    ? (canvas.tokens?.placeables ?? [])
      .filter(token => token.actor && (game.user.isGM || !token.document.hidden) && (token === own || measureTokenDistance(own, token) <= radius))
      .map(token => token.actor)
    : [...(game.user.targets ?? [])].map(token => token.actor);
  return [...new Set([actor, ...others].filter(Boolean))];
}

/**
 * @param {{targets: string[], statuses: string[], rounds: number, name: string, originUuid: string}} data
 * @return {Promise<string[]>}   Chat lines.
 */
async function applyAreaStatus({ targets, statuses, rounds, name, originUuid }) {
  const lines = [];
  const definitions = getStatusEffectDefinitions();
  for (const uuid of targets) {
    const target = await fromUuid(uuid);
    if (!target) continue;
    const old = target.effects.filter(effect => effect.getFlag('sksk', FLAG)?.originUuid === originUuid);
    if (old.length) await target.deleteEmbeddedDocuments('ActiveEffect', old.map(effect => effect.id), KEEP_MARKER);

    const given = statuses.filter(status => !isStatusImmune(target, status));
    if (!given.length) {
      lines.push(line(game.i18n.format('SKSK.AreaStatus.Immune', { name: esc(target.name) })));
      continue;
    }
    const names = given.map(status => getStatusEffectName(status)).join(', ');
    await target.createEmbeddedDocuments('ActiveEffect', [{
      name: `${name}: ${names}`,
      img: definitions.find(definition => definition.id === given[0])?.img || 'icons/svg/aura.svg',
      origin: originUuid,
      statuses: given,
      duration: markerDuration(rounds),
      flags: { sksk: { [FLAG]: { originUuid } } },
    }]);
    lines.push(line(game.i18n.format('SKSK.AreaStatus.Gained', { name: esc(target.name), statuses: esc(names) })));
  }
  return lines;
}
registerGmRelayAction('areaStatus', data => applyAreaStatus(data));

/**
 * @param {Actor} actor
 * @param {Item} item
 * @param {import('./abilityCharges.mjs').AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useAreaStatusAbility(actor, item, ability) {
  const use = ability.resourceUse;
  const name = ability.name;
  const radius = evaluateChargeFormula(use.rate, actor, name, item) || Infinity;
  const picked = await promptRallyTargets(name, areaCandidates(actor, radius));
  if (!picked?.length) return;

  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;

  const data = {
    targets: picked,
    statuses: String(use.cures ?? '').split(',').map(status => status.trim()).filter(Boolean),
    rounds: Math.max(1, evaluateChargeFormula(use.count, actor, name, item)),
    name,
    originUuid: item.uuid,
  };
  const actors = await Promise.all(picked.map(uuid => fromUuid(uuid)));
  let lines;
  if (actors.every(target => target?.isOwner)) lines = await applyAreaStatus(data);
  else if (requestGmAction('areaStatus', data)) {
    lines = [line(game.i18n.format('SKSK.GroupRally.Sent', { names: actors.map(target => esc(target?.name)).join(', ') }))];
  } else return ui.notifications.warn(game.i18n.localize('SKSK.Inspiration.NoGm'));

  const summary = line(game.i18n.format('SKSK.AreaStatus.Summary', { rounds: data.rounds }));
  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + summary + lines.join(''));
}
