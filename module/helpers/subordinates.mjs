/**
 * Meister der Untergebenen (data/resourceUse.mjs):
 * - "markSubordinates" (Meisterstück, Horde): the targeted creatures carry an effect with the changes of every such
 *   ability the user has, until they are unmarked again.
 * - "swapPlaces" (Marionettenspieler): the user's token and the targeted one swap their places.
 */

import { payPlainAbility, renderAbilityNote } from './abilityRolls.mjs';
import { postActionChatCard } from './actions.mjs';
import { holdsAbilityList, isAbilityAvailable } from './abilityChoice.mjs';
import { evaluateConditions } from './conditions.mjs';
import { getActorToken } from './tokenDistance.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';

const FLAG = 'subordinateOf';
const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const line = text => `<div class="sksk-roll-line">${text}</div>`;
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));

/** The changes a marked creature gets: the "key=value" lines of every markSubordinates ability the user has. */
function subordinateChanges(actor) {
  const changes = new Map();
  for (const item of actor.items.filter(holdsAbilityList)) {
    (item.system.abilities ?? []).forEach((ability, index) => {
      if (ability.resourceUse?.kind !== 'markSubordinates' || !isAbilityAvailable(actor, item, index)) return;
      for (const entry of String(ability.resourceUse.cures ?? '').split('\n')) {
        const match = entry.trim().match(/^([\w.]+)\s*=\s*(.+)$/);
        if (!match) continue;
        const value = match[2].trim();
        changes.set(match[1], { key: match[1], type: value === 'true' ? 'override' : 'add', value, phase: 'initial' });
      }
    });
  }
  return [...changes.values()];
}

/** Put the mark on a creature, or take it off; returns whether it is marked afterwards. */
async function toggleMark(target, masterUuid, masterName, changes) {
  const marked = target.effects.filter(effect => effect.getFlag('sksk', FLAG) === masterUuid);
  if (marked.length) {
    await target.deleteEmbeddedDocuments('ActiveEffect', marked.map(effect => effect.id));
    return false;
  }
  await target.createEmbeddedDocuments('ActiveEffect', [{
    name: L('SKSK.Subordinate.EffectName', { name: masterName }),
    img: 'icons/svg/upgrade.svg', disabled: false, transfer: false,
    system: { changes },
    flags: { sksk: { [FLAG]: masterUuid } },
  }]);
  return true;
}

registerGmRelayAction('toggleSubordinate', async ({ targetUuid, masterUuid, masterName, changes }) => {
  const target = await fromUuid(targetUuid);
  if (target) await toggleMark(target, masterUuid, masterName, changes);
});

/**
 * Mark (or unmark) the targeted creatures as the user's subordinates.
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useMarkSubordinatesAbility(actor, item, ability) {
  const name = ability.name;
  const targets = [...new Set(Array.from(game.user.targets ?? []).map(token => token.actor).filter(other => other && other !== actor))];
  if (!targets.length) return ui.notifications.warn(L('SKSK.Subordinate.NoTarget'));
  if (targets.some(target => !target.isOwner) && !game.users.activeGM) return ui.notifications.warn(L('SKSK.Fate.NoGm'));
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  const changes = subordinateChanges(actor);
  const lines = [];
  for (const target of targets) {
    const wasMarked = target.effects.some(effect => effect.getFlag('sksk', FLAG) === actor.uuid);
    if (target.isOwner) await toggleMark(target, actor.uuid, actor.name, changes);
    else requestGmAction('toggleSubordinate', { targetUuid: target.uuid, masterUuid: actor.uuid, masterName: actor.name, changes });
    lines.push(line(L(wasMarked ? 'SKSK.Subordinate.Unmarked' : 'SKSK.Subordinate.Marked', { name: esc(target.name) })));
  }
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0,
    costLines.join('') + lines.join('') + renderAbilityNote(ability.resourceUse.note, actor));
}

/** Both tokens teleport to where the other one stood. */
async function swapTokens(first, second) {
  const a = { x: first.x, y: first.y, elevation: first.elevation };
  const b = { x: second.x, y: second.y, elevation: second.elevation };
  await first.move({ ...b, action: 'displace' });
  await second.move({ ...a, action: 'displace' });
}

registerGmRelayAction('swapPlaces', async ({ firstUuid, secondUuid }) => {
  const [first, second] = await Promise.all([fromUuid(firstUuid), fromUuid(secondUuid)]);
  if (first && second) await swapTokens(first, second);
});

/**
 * Swap places with the targeted creature (only while the conditions of the ability hold).
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useSwapPlacesAbility(actor, item, ability) {
  const name = ability.name;
  const conditions = ability.index === null ? [] : (item.system.abilities?.[ability.index]?.conditions ?? []);
  if (conditions.length && !evaluateConditions(actor, conditions)) return ui.notifications.warn(L('SKSK.Subordinate.NotControlling', { name }));
  const own = getActorToken(actor)?.document;
  const other = Array.from(game.user.targets ?? []).find(token => token.actor && token.actor !== actor)?.document;
  if (!own || !other || own.parent !== other.parent) return ui.notifications.warn(L('SKSK.Subordinate.NoTarget'));
  const owned = own.isOwner && other.isOwner;
  if (!owned && !game.users.activeGM) return ui.notifications.warn(L('SKSK.Fate.NoGm'));
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  if (owned) await swapTokens(own, other);
  else requestGmAction('swapPlaces', { firstUuid: own.uuid, secondUuid: other.uuid });
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0,
    costLines.join('') + line(L('SKSK.Subordinate.Swapped', { name: esc(other.name) })) + renderAbilityNote(ability.resourceUse.note, actor));
}
