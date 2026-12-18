/**
 * The cooldown of a Technique for its owner: its own cooldownRounds scaled by the owner's system.techniqueCooldownFactor
 * (Ritter Meister der Techniken: 0.5 = halved, rounded up, never below 1 while the Technique has a cooldown at all).
 * @param {Item} item   A Technique item.
 * @return {number}
 */
export function effectiveCooldownRounds(item) {
  let rounds = item.system.cooldownRounds ?? 0;
  if (rounds <= 0) return rounds;
  const factor = Number(item.actor?.system?.techniqueCooldownFactor ?? 1);
  if (Number.isFinite(factor) && factor !== 1) rounds = Math.max(1, Math.ceil(rounds * Math.max(0, factor) - 1e-9));
  // Technikmeister: so many rounds less (at least 1 - the Technique can then be used once per round).
  const reduction = Math.floor(Number(item.actor?.system?.techniqueCooldownReduction) || 0);
  if (reduction > 0) rounds = Math.max(1, rounds - reduction);
  return rounds;
}
