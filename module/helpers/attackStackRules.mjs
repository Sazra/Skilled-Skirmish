/** The pure rule of Blutrausch (helpers/attackStack.mjs). */

/** Lost once more than `keep` rounds passed since the last attack: with keep 1 an attack is needed every round. */
export function stackIsLost(lastRound, round, keep) {
  return Number(round) - Number(lastRound) > Number(keep);
}
