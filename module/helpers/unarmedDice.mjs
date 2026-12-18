/**
 * Tavernenschläger: unarmed attacks use dice one step higher (d4 -> d6 -> d8 -> d10 -> d12, never above d12).
 */

const STEPS = [4, 6, 8, 10, 12];

/**
 * Raise every die of a damage formula by steps (dice that are no standard die, or already at d12 or above, stay as they are).
 * @param {string} formula
 * @param {number} steps
 * @return {string}
 */
export function stepDamageDice(formula, steps) {
  const count = Math.floor(Number(steps) || 0);
  if (count <= 0 || !formula) return formula;
  return String(formula).replace(/(\d*)d(\d+)/gi, (match, number, faces) => {
    const index = STEPS.indexOf(Number(faces));
    if (index < 0) return match;
    return `${number}d${STEPS[Math.min(STEPS.length - 1, index + count)]}`;
  });
}
