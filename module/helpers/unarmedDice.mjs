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

/** The average of a damage formula of dice and flat numbers ("2d6 + 1" = 8). */
function averageDamage(formula) {
  let total = 0;
  for (const term of String(formula ?? '').replace(/\s/g, '').split('+')) {
    const dice = term.match(/^(\d*)d(\d+)$/i);
    if (dice) total += (Number(dice[1]) || 1) * (Number(dice[2]) + 1) / 2;
    else total += Number(term) || 0;
  }
  return total;
}

/**
 * A new base for unarmed attacks (Linie der Langkrallen: 1d8 Schnitt): the attack's dice are at least `base` (the
 * bigger average counts) and its damage type is `damageType`; blank values change nothing.
 * @param {{formula: string, damageType: string}} attack
 * @param {string} [base]
 * @param {string} [damageType]
 * @return {object}   A copy, or the attack itself if nothing changes.
 */
export function applyUnarmedBase(attack, base = '', damageType = '') {
  const die = String(base ?? '').trim();
  const type = String(damageType ?? '').trim();
  if (!die && !type) return attack;
  return {
    ...attack,
    formula: die && averageDamage(die) > averageDamage(attack.formula) ? die : attack.formula,
    damageType: type || attack.damageType,
  };
}
