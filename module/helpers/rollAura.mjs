/**
 * Auras that weaken every d20 roll of the creatures around their owner (ability field "rollAura", Tyrannische Aura):
 * allies as well, the owner itself not. Several of them do not add up - the strongest counts.
 */
import { rollAuraValue } from './rollAuraRules.mjs';
import { runningAbilities } from './runningAbilities.mjs';
import { getActorToken, measureTokenDistance } from './tokenDistance.mjs';

const level = actor => Number(actor.system?.resources?.level?.value) || 0;

/**
 * The malus (0 or below) the auras around this actor put on its d20 rolls. 0 without a token on the scene.
 * @param {Actor} actor
 * @return {number}
 */
export function computeRollAuraMalus(actor) {
  if (typeof canvas === 'undefined' || !canvas?.ready) return 0;
  const own = getActorToken(actor);
  if (!own) return 0;
  let worst = 0;
  for (const token of canvas.tokens?.placeables ?? []) {
    const source = token.actor;
    if (token === own || !source || source === actor || source.statuses?.has('dead')) continue;
    for (const { entry } of runningAbilities(source, ability => ability.rollAura?.radius > 0)) {
      if (measureTokenDistance(own, token) > entry.rollAura.radius) continue;
      worst = Math.min(worst, rollAuraValue(level(source), level(actor), entry.rollAura));
    }
  }
  return worst;
}
