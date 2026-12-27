/** The pure rules of zones (helpers/zones.mjs). */

/**
 * The entry of a table of `length` entries for a random number in [0, 1).
 * @param {number} random
 * @param {number} length
 * @return {number}
 */
export function tableIndex(random, length) {
  return Math.max(0, Math.min(length - 1, Math.floor(random * length)));
}
