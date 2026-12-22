/**
 * The pure rules of the abilities that change a d20 roll after it was made (helpers/fateRolls.mjs): Omen (the roll is
 * replaced by a remembered value), "Dumm gelaufen!" (a d20 is taken off), the repeat of a critical failure with
 * disadvantage, the luck reroll that is better than the first one, and the quick casting of spells.
 */

/**
 * The die and total of a roll whose d20 is replaced by another value.
 * @param {number} natural   The d20 shown.
 * @param {number} total     The roll's total.
 * @param {number} value     The new d20 (1-20).
 * @return {{natural: number, total: number}}
 */
export function replaceDie(natural, total, value) {
  const die = Math.min(20, Math.max(1, Math.floor(value)));
  return { natural: die, total: total - natural + die };
}

/**
 * The die and total of a roll another creature takes a d20 off: the die counts as a 1 (critical failure) if it would
 * fall to 1 or lower, the total falls by the whole amount.
 * @param {number} natural
 * @param {number} total
 * @param {number} amount   The sabotage d20.
 * @return {{natural: number, total: number}}
 */
export function subtractFromDie(natural, total, amount) {
  const cut = Math.max(0, Math.floor(amount));
  return { natural: Math.max(1, natural - cut), total: total - cut };
}

/**
 * Whether a second roll is worse than the first (the luck reroll may then be repeated once for free).
 * @param {number[]} before   The naturals of the first roll (one for a check, two for an attack pair).
 * @param {number[]} after
 * @return {boolean}
 */
export function isWorseRoll(before, after) {
  const sum = list => list.reduce((total, value) => total + value, 0);
  return sum(after) < sum(before);
}

/**
 * The spells an ability lets its owner cast quickly: one line per spell, "Name" or "Name=rounds" (the duration then
 * counts that many rounds).
 * @param {string} text
 * @return {Array<{name: string, rounds: number}>}
 */
export function parseQuickSpells(text) {
  return String(text ?? '').split('\n').map(line => {
    const [name, rounds] = line.split('=').map(part => part?.trim() ?? '');
    return name ? { name, rounds: Math.max(0, Math.floor(Number(rounds) || 0)) } : null;
  }).filter(Boolean);
}

/**
 * The quick-cast entry for a spell name, or null.
 * @param {Array<{apCost: number, spells: string}>} quickCasts
 * @param {string} spellName
 * @return {{apCost: number, rounds: number}|null}
 */
export function findQuickCast(quickCasts, spellName) {
  const wanted = String(spellName ?? '').trim().toLowerCase();
  let best = null;
  for (const entry of quickCasts) {
    const found = parseQuickSpells(entry.spells).find(spell => spell.name.toLowerCase() === wanted);
    if (found && (!best || entry.apCost < best.apCost)) best = { apCost: entry.apCost, rounds: found.rounds };
  }
  return best;
}
