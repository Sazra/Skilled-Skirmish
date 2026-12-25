/**
 * The pure rules of how far a skill can be raised with FP (skill points), kept apart from the actor code
 * (helpers/skills.mjs#getSkillTrainingLimit) so they can be tested.
 */

/** A Resistance can be raised this many levels above its permanent level. */
export const RESISTANCE_TRAINING_STEPS = 3;

/**
 * The highest level FP can reach. Temporary bonuses are not part of it, they are added on top of the trained level.
 * @param {object} data
 * @param {number} data.maxLevel    The skill's maximum level.
 * @param {number} data.permanent   The permanent levels (items and permanent effects) the training starts from.
 * @param {number} [data.ownLimit]  A training limit of its own (system.skillTrainingMax); replaces the rule below.
 * @param {number|null} [data.steps]  How many levels above the permanent level can be trained; null = no limit.
 * @return {number}  Never below the permanent level, never above the maximum level.
 */
export function computeTrainingLimit({ maxLevel, permanent, ownLimit = 0, steps = null }) {
  const start = Math.max(0, Math.min(maxLevel, permanent));
  if (ownLimit > 0) return Math.max(start, Math.min(maxLevel, ownLimit));
  if (steps === null) return maxLevel;
  return Math.min(maxLevel, start + steps);
}
