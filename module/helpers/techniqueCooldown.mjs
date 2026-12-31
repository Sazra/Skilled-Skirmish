/** The cooldown of the Technique, or the one its last use set (data/technique.mjs#automation). */
function baseCooldownRounds(item) {
  return item.flags?.sksk?.cooldownOverride ?? item.system.cooldownRounds ?? 0;
}

/**
 * The roundsRemaining a Technique gets when its cooldown starts in a Combat: its cooldown plus one "grace" round, since
 * the round it goes on cooldown never counts as a tick (a 1-round cooldown used in round 2 is ready again in round 4).
 * With system.techniqueMastery 2 or more (Meister der Techniken learned twice) a cooldown above 1 becomes 1, and a
 * cooldown of 1 becomes none - but the Technique can still only be used once per round.
 * @param {Item} item   A Technique item.
 * @return {number}
 */
export function techniqueCooldownStart(item) {
  const own = baseCooldownRounds(item);
  if (own <= 0) return 0;
  // Treibende Melodie (system.songCooldownReduction): shorter down to none - the grace round stays, once per round.
  const song = Math.floor(Number(item.actor?.system?.songCooldownReduction) || 0);
  if ((Number(item.actor?.system?.techniqueMastery) || 0) >= 2) return Math.max(1, (own > 1 ? 2 : 1) - song);
  return Math.max(0, effectiveCooldownRounds(item) - song) + 1;
}

/**
 * The cooldown of a Technique for its owner: its own cooldownRounds scaled by the owner's system.techniqueCooldownFactor
 * (Ritter Meister der Techniken: 0.5 = halved, rounded up, never below 1 while the Technique has a cooldown at all).
 * @param {Item} item   A Technique item.
 * @return {number}
 */
export function effectiveCooldownRounds(item) {
  let rounds = baseCooldownRounds(item);
  if (rounds <= 0) return rounds;
  const factor = Number(item.actor?.system?.techniqueCooldownFactor ?? 1);
  if (Number.isFinite(factor) && factor !== 1) rounds = Math.max(1, Math.ceil(rounds * Math.max(0, factor) - 1e-9));
  // Technikmeister: so many rounds less (at least 1 - the Technique can then be used once per round).
  const reduction = Math.floor(Number(item.actor?.system?.techniqueCooldownReduction) || 0);
  if (reduction > 0) rounds = Math.max(1, rounds - reduction);
  return rounds;
}
