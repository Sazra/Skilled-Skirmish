/**
 * The wound burst of a Class/Species ability (data/abilityResources.mjs#woundBurst, Blutvortex): when the owner
 * hits a wounded creature with a weapon or Martial Arts, every wounded creature within the radius suffers the
 * damage of its Wounds at once and the owner heals the damage dealt. Called from
 * helpers/damageApplication.mjs#applyResolvedDamageEntries.
 */

import { isAbilityAvailable } from './abilityChoice.mjs';
import { evaluateConditions } from './conditions.mjs';
import { applyLifeChange, getStatusInstancesTotal } from './statusEffects.mjs';
import { isSelfEffectRunning } from './selfEffect.mjs';
import { getActorToken, measureTokenDistance } from './tokenDistance.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';

/**
 * The largest radius of the actor's wound burst abilities that count now, or null if it has none.
 * @param {Actor|null} actor
 * @return {{name: string, radius: number}|null}
 */
export function findWoundBurst(actor) {
  if (!actor) return null;
  let found = null;
  for (const item of actor.items) {
    if (item.type !== 'class' && item.type !== 'species') continue;
    (item.system.abilities ?? []).forEach((entry, index) => {
      if (!entry.woundBurst?.enabled || !isAbilityAvailable(actor, item, index)) return;
      if (!evaluateConditions(actor, entry.conditions)) return;
      const requires = String(entry.woundBurst.requires ?? '').trim();
      if (requires && !isSelfEffectRunning(actor, requires)) return;
      const radius = Number(entry.woundBurst.radius) || 0;
      if (!found || radius > found.radius) found = { name: entry.name || item.name, radius };
    });
  }
  return found;
}

/**
 * Let an actor lose (or regain) Life, directly if the user may change it, else through the GM.
 * @param {Actor} actor
 * @param {number} delta
 * @return {Promise<void>}
 */
async function changeLife(actor, delta) {
  if (actor.isOwner) await applyLifeChange(actor, delta);
  else requestGmAction('woundBurstLife', { actorUuid: actor.uuid, delta });
}

registerGmRelayAction('woundBurstLife', async (data) => {
  const actor = await fromUuid(data.actorUuid);
  if (actor) await applyLifeChange(actor, data.delta);
});

/**
 * Run the owner's wound burst after a hit on a creature that was wounded.
 * @param {Actor} attacker
 * @param {Actor} defender   The creature that was hit.
 * @return {Promise<string[]>}   Chat lines.
 */
export async function runWoundBurst(attacker, defender) {
  const burst = findWoundBurst(attacker);
  if (!burst) return [];

  // The wounded creatures within the radius: the one hit always, the others by the distance of their tokens.
  const victims = new Map([[defender.uuid, defender]]);
  const origin = getActorToken(attacker);
  if (origin && canvas?.ready) {
    for (const token of canvas.tokens.placeables) {
      const actor = token.actor;
      // The same creature may be given as its world Actor or as the Actor of its token.
      if (!actor || actor === attacker || victims.has(actor.uuid) || token.document.actorId === attacker.id) continue;
      if (!defender.isToken && token.document.actorId === defender.id) continue;
      if (getStatusInstancesTotal(actor, 'wound') <= 0) continue;
      if (measureTokenDistance(origin, token) <= burst.radius) victims.set(actor.uuid, actor);
    }
  }

  const lines = [];
  let dealt = 0;
  for (const actor of victims.values()) {
    const wounds = getStatusInstancesTotal(actor, 'wound');
    if (wounds <= 0) continue;
    const damage = Math.min(wounds, (actor.system.life?.value ?? 0) + (actor.system.negativeLife?.value ?? 0));
    await changeLife(actor, -wounds);
    dealt += damage;
    lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.WoundBurst.Suffers', { name: foundry.utils.escapeHTML(actor.name), amount: damage })}</div>`);
  }
  if (dealt > 0) {
    await changeLife(attacker, dealt);
    lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.WoundBurst.Healed', { name: foundry.utils.escapeHTML(attacker.name), amount: dealt, ability: foundry.utils.escapeHTML(burst.name) })}</div>`);
  }
  return lines;
}
