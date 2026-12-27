/** The pure rule of moving Fertigkeitspunkte (helpers/fpTransfer.mjs): a skill's level may not drop. */

/**
 * How many of a skill's points can be taken away without lowering its level.
 * @param {number} points
 * @param {(points: number) => number} levelOf   The level for a number of points (never falls with more points).
 * @return {number}
 */
export function surplusPoints(points, levelOf) {
  const level = levelOf(points);
  let low = 0;
  let high = Math.max(0, Math.floor(points));
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (levelOf(middle) >= level) high = middle;
    else low = middle + 1;
  }
  return Math.max(0, points - low);
}
