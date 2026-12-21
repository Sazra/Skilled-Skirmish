/**
 * The pure rules of the life save (Unsterbliche Wut, helpers/lifeSave.mjs), kept apart so they can be tested.
 */

/**
 * The saving throw DC of the n-th use since the last rest.
 * @param {number} base   The first DC.
 * @param {number} step   What every further use adds.
 * @param {number} uses   How many uses came before.
 * @return {number}
 */
export function lifeSaveDc(base, step, uses) {
  return Math.max(0, Math.floor(Number(base) || 0)) + Math.max(0, Math.floor(Number(step) || 0)) * Math.max(0, Math.floor(Number(uses) || 0));
}

/**
 * Whether a Life change takes the Life to 0 (or below).
 * @param {number} life   The current Life.
 * @param {number} delta   The change (negative = damage).
 * @return {boolean}
 */
export function wouldReachZeroLife(life, delta) {
  return delta < 0 && life > 0 && life + delta <= 0;
}

/**
 * The Life after damage with a Life floor (system.lifeFloor): damage cannot take it below the floor - but a creature that is already
 * below the floor is not protected.
 * @param {number} life
 * @param {number} delta   The change (negative = damage).
 * @param {number} floor
 * @return {number}
 */
export function lifeAfterDamage(life, delta, floor) {
  const wanted = Math.max(0, Number(floor) || 0);
  const next = life + delta;
  return life >= wanted && wanted > 0 ? Math.max(next, wanted) : next;
}
