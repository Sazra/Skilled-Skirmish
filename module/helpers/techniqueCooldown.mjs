/**
 * The cooldown of a Technique for its owner: its own cooldownRounds scaled by the owner's system.techniqueCooldownFactor
 * (Ritter Meister der Techniken: 0.5 = halved, rounded up, never below 1 while the Technique has a cooldown at all).
 * @param {Item} item   A Technique item.
 * @return {number}
 */
export function effectiveCooldownRounds(item) {
  const rounds = item.system.cooldownRounds ?? 0;
  const factor = Number(item.actor?.system?.techniqueCooldownFactor ?? 1);
  if (rounds <= 0 || !Number.isFinite(factor) || factor === 1) return rounds;
  return Math.max(1, Math.ceil(rounds * Math.max(0, factor) - 1e-9));
}
