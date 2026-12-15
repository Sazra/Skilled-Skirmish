import { isAbilityAvailable } from './abilityChoice.mjs';
import { evaluateConditions } from './conditions.mjs';
import { evaluateChargeFormula, readAbility, getChargeState, changeCharges, startChargeClocks } from './abilityCharges.mjs';
import { grantBarrier } from './barrier.mjs';

/**
 * Barrier that an ability gives its owner by itself (data/abilityResources.mjs "barrierGrant", Krieger der Natur
 * Lebende Rüstung): after a Pause, and - while the ability has charges - again at the start of the owner's turn once
 * the Barrier fell to 0 by damage.
 */

/** The Pause tiers from the lowest to the highest. */
const TIER_ORDER = ['erholung', 'anpassung', 'genesung'];

/** The flag that remembers that the Barrier of the actor was used up by damage. */
export const BARRIER_DEPLETED_FLAG = 'barrierDepleted';

/**
 * The abilities of the actor with a barrierGrant that count now.
 * @param {Actor} actor
 * @return {Array<{item: Item, index: number, entry: object}>}
 */
function activeBarrierGrants(actor) {
  const result = [];
  for (const item of actor.items) {
    if (item.type !== 'class' && item.type !== 'species') continue;
    (item.system.abilities ?? []).forEach((entry, index) => {
      if (!entry.barrierGrant?.enabled) return;
      if (!isAbilityAvailable(actor, item, index) || !evaluateConditions(actor, entry.conditions)) return;
      result.push({ item, index, entry });
    });
  }
  return result;
}

/**
 * A Pause: every barrierGrant whose lowest Pause is reached gives its Barrier (not stackable, no duration).
 * @param {Actor} actor
 * @param {"erholung"|"anpassung"|"genesung"|null} tier
 * @return {Promise<string[]>}   Lines for the rest card.
 */
export async function grantBarrierOnRest(actor, tier) {
  const lines = [];
  if (!tier) return lines;
  for (const { item, entry } of activeBarrierGrants(actor)) {
    const from = entry.barrierGrant.onRest;
    if (!from || TIER_ORDER.indexOf(tier) < TIER_ORDER.indexOf(from)) continue;
    const amount = Math.floor(evaluateChargeFormula(entry.barrierGrant.amount || '@lvl', actor));
    if (amount <= 0) continue;
    const { line } = await grantBarrier(actor, { amount, stackable: false, name: entry.name || item.name, origin: item.uuid });
    if (line) lines.push(line);
    await actor.unsetFlag('sksk', BARRIER_DEPLETED_FLAG);
  }
  return lines;
}

/**
 * The start of the owner's turn: a barrierGrant with turnRefill gives its Barrier again if the Barrier fell to 0 by
 * damage since and the ability has a charge left (it costs one).
 * @param {Actor} actor
 * @return {Promise<string[]>}   Lines for the turn-start card.
 */
export async function refillBarrierAtTurnStart(actor) {
  const lines = [];
  if (!actor.getFlag('sksk', BARRIER_DEPLETED_FLAG)) return lines;
  for (const { item, index, entry } of activeBarrierGrants(actor)) {
    if (!entry.barrierGrant.turnRefill) continue;
    const ability = readAbility(item, index);
    const charges = getChargeState(actor, ability);
    if (charges.has && charges.current <= 0) continue;
    const amount = Math.floor(evaluateChargeFormula(entry.barrierGrant.amount || '@lvl', actor));
    if (amount <= 0) continue;
    if (charges.has) {
      await changeCharges(actor, ability, -1);
      if (charges.used === 0) await startChargeClocks(ability);
    }
    const { line } = await grantBarrier(actor, { amount, stackable: false, name: entry.name || item.name, origin: item.uuid });
    await actor.unsetFlag('sksk', BARRIER_DEPLETED_FLAG);
    if (line) lines.push(line.replace(/<[^>]+>/g, ''));
    break;
  }
  return lines;
}
