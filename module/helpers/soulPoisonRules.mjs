/** The pure rules of Seelenraubendes Gift (helpers/soulPoison.mjs). */

/** The rounds a poison lasted (6 seconds each), at least 1. */
export function poisonRounds(start, now) {
  return Math.max(1, Math.ceil((Number(now) - Number(start)) / 6) || 1);
}

/**
 * How `rounds` Fertigkeitspunkte are taken from a skill: first the pending gain, then the points; what is missing
 * becomes damage to the maximum Life.
 * @param {number} rounds
 * @param {{points?: number, gain?: number}} skill
 * @return {{points: number, gain: number, missing: number}}   The new points and gain, and the rest.
 */
export function drainPoints(rounds, skill) {
  const points = Math.max(0, Number(skill?.points) || 0);
  const gain = Math.max(0, Number(skill?.gain) || 0);
  const fromGain = Math.min(gain, rounds);
  const fromPoints = Math.min(points, rounds - fromGain);
  return { points: points - fromPoints, gain: gain - fromGain, missing: rounds - fromGain - fromPoints };
}
