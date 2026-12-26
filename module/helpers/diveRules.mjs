/**
 * The pure rules of a Sturzangriff (helpers/diveAttack.mjs, Sturmflug): no imports, so they can be tested alone.
 */

/** A damage term ("1d6" or "1") taken `times` times. */
export function multiplyDamage(term, times) {
  const text = String(term ?? '').replace(/\s/g, '');
  const dice = text.match(/^(\d*)d(\d+)$/i);
  if (dice) return `${(Number(dice[1]) || 1) * times}d${dice[2]}`;
  return String((Number(text) || 0) * times);
}

/**
 * What a dive from this height gives.
 * @param {number} height   Metres.
 * @param {{rate?: string|number, bonus?: string, count?: string|number, cures?: string}} use   The data of the
 *   ability: rate = metres per step (2), bonus = the target's damage per step ("1d6"), count = metres per +1 attack
 *   bonus (6), cures = the diver's own damage per step on a hit and on a miss ("1, 1d4").
 * @return {{height: number, steps: number, damage: string, attackBonus: number, selfHit: string, selfMiss: string}}
 */
export function diveValues(height, use = {}) {
  const metres = Math.max(0, Math.floor(Number(height) || 0));
  const perStep = Math.max(1, Math.floor(Number(use.rate) || 2));
  const perBonus = Math.floor(Number(use.count) || 0);
  const [hit = '1', miss = '1d4'] = String(use.cures || '1, 1d4').split(',').map(part => part.trim());
  const steps = Math.floor(metres / perStep);
  return {
    height: metres,
    steps,
    damage: multiplyDamage(use.bonus || '1d6', steps),
    attackBonus: perBonus > 0 ? Math.floor(metres / perBonus) : 0,
    selfHit: multiplyDamage(hit, steps),
    selfMiss: multiplyDamage(miss, steps),
  };
}
