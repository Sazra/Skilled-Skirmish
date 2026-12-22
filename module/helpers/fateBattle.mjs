/**
 * Held, Schlacht des Schicksals (resourceUse kind "fateBattle"): against one great enemy the user starts a fight that
 * doubles the damage of every critical hit between the two of them. Both get an effect naming the other; using the
 * ability again ends the fight. That the enemy cannot flee stays a matter of the text.
 */
import { registerGmRelayAction, requestGmAction } from './gmRelay.mjs';
import { payPlainAbility, renderAbilityNote } from './abilityRolls.mjs';
import { postActionChatCard } from './actions.mjs';

const FLAG = 'fateBattle';

const battleEffects = actor => (actor?.effects ?? []).filter(effect => effect.flags?.sksk?.[FLAG]);

/**
 * The factor of a critical hit of an attacker against a defender: the fate battle's own factor if the two are its
 * parties, else 1.
 * @param {Actor|null} attacker
 * @param {Actor|null} defender
 * @return {number}
 */
export function getFateBattleFactor(attacker, defender) {
  if (!attacker || !defender) return 1;
  const own = battleEffects(attacker).find(effect => !effect.disabled && effect.flags.sksk[FLAG].partnerUuid === defender.uuid);
  return own ? Math.max(1, Number(own.flags.sksk[FLAG].factor) || 2) : 1;
}

async function writeBattle(target, data) {
  await target.createEmbeddedDocuments('ActiveEffect', [{
    name: data.name, img: data.img, origin: data.origin, transfer: false, disabled: false,
    flags: { sksk: { [FLAG]: { partnerUuid: data.partnerUuid, factor: data.factor } } },
  }]);
}
async function removeBattle(target, partnerUuid) {
  const ids = battleEffects(target).filter(effect => effect.flags.sksk[FLAG].partnerUuid === partnerUuid).map(effect => effect.id);
  if (ids.length) await target.deleteEmbeddedDocuments('ActiveEffect', ids);
}

/** Do it with the own permissions, or ask the GM for a creature the user does not own. */
async function onTarget(target, action, data) {
  if (target.isOwner) return action === 'fateBattleStart' ? writeBattle(target, data) : removeBattle(target, data.partnerUuid);
  if (!requestGmAction(action, { actorUuid: target.uuid, ...data })) ui.notifications.warn(game.i18n.localize('SKSK.Fate.NoGm'));
}
registerGmRelayAction('fateBattleStart', async (data) => {
  const target = await fromUuid(data.actorUuid);
  if (target) await writeBattle(target, data);
});
registerGmRelayAction('fateBattleEnd', async (data) => {
  const target = await fromUuid(data.actorUuid);
  if (target) await removeBattle(target, data.partnerUuid);
});

/**
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useFateBattleAbility(actor, item, ability) {
  const name = ability.name;
  const running = battleEffects(actor);
  if (running.length) {
    for (const effect of running) {
      const partner = await fromUuid(effect.flags.sksk[FLAG].partnerUuid);
      if (partner) await onTarget(partner, 'fateBattleEnd', { partnerUuid: actor.uuid });
    }
    await actor.deleteEmbeddedDocuments('ActiveEffect', running.map(effect => effect.id));
    return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0,
      `<div class="sksk-roll-line">${game.i18n.localize('SKSK.Fate.BattleEnded')}</div>`);
  }

  const target = Array.from(game.user.targets ?? [])[0]?.actor ?? null;
  if (!target || target === actor) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoDefender'));
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  const factor = Math.max(1, Number(ability.resourceUse.rate) || 2);
  const data = { img: item.img, origin: item.uuid, factor };
  await writeBattle(actor, { ...data, name: `${name}: ${target.name}`, partnerUuid: target.uuid });
  await onTarget(target, 'fateBattleStart', { ...data, name: `${name}: ${actor.name}`, partnerUuid: actor.uuid });
  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0, costLines.join('')
    + `<div class="sksk-roll-line">${game.i18n.format('SKSK.Fate.BattleStarted', { name: foundry.utils.escapeHTML(target.name), factor })}</div>`
    + renderAbilityNote(ability.resourceUse.note, actor));
}
