/**
 * The pure rules of ability charges (helpers/abilityCharges.mjs): the maximum, losses that last a while and which recovery
 * rules count.
 */

/**
 * The cuts of a maximum that still count: one without an end (0) stays until it is taken away.
 * @param {Array<{until: number}>|undefined} cuts
 * @param {number} now   World time in seconds.
 * @return {Array<{until: number}>}
 */
export function activeCuts(cuts, now) {
  return (cuts ?? []).filter(cut => cut && (!cut.until || cut.until > now));
}

/**
 * @param {object} parts
 * @param {number} parts.base      The charges formula.
 * @param {number} [parts.factor]  The charge factor of the blood (Geerbte Macht, Meister).
 * @param {number} [parts.extra]   Extra uses (Starkes Blut).
 * @param {boolean} [parts.doubled]
 * @param {boolean} [parts.fixed]  Neither factor, extra uses nor doubling.
 * @param {number} [parts.cuts]    Charges lost for now.
 * @return {number}
 */
export function chargeMaximum({ base, factor = 1, extra = 0, doubled = false, fixed = false, cuts = 0 }) {
  const full = fixed ? base : (base * factor + extra) * (doubled ? 2 : 1);
  return Math.max(0, full - cuts);
}

/** Whether a recovery rule counts for a blood grade (0 none, 1 Starkes Blut, 2 Geerbte Macht, 3 Meister). */
export function recoveryCounts(entry, grade) {
  return grade >= (entry.minGrade ?? 0) && grade <= (entry.maxGrade ?? 3);
}
