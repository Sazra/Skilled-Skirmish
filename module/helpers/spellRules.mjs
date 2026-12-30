/**
 * The pure rules of spell treatments and computed spell costs (helpers/spellTreatment.mjs), kept apart so they can be
 * tested.
 */

/**
 * A formula with tiers by level, "12: a; 24: b; : c": the formula of the first tier the level does not exceed. A text
 * without tiers is the formula itself.
 * @param {string} text
 * @param {number} level
 * @return {string}
 */
export function tierFormula(text, level) {
  for (const part of String(text ?? '').split(';').map(part => part.trim()).filter(Boolean)) {
    const at = part.indexOf(':');
    if (at < 0) return part;
    const limit = part.slice(0, at).trim();
    if (!limit || level <= Number(limit)) return part.slice(at + 1).trim();
  }
  return '';
}

/**
 * Which stacks a cure takes: the statuses in the order of the list, until the count is used up.
 * @param {string[]} ids
 * @param {(id: string) => number} stacksOf
 * @param {number} count
 * @return {Array<{id: string, take: number, left: number}>}
 */
export function planCure(ids, stacksOf, count) {
  const plan = [];
  let budget = Math.max(0, Math.floor(Number(count) || 0));
  for (const id of ids) {
    if (budget <= 0) break;
    const have = stacksOf(id);
    const take = Math.min(have, budget);
    if (take <= 0) continue;
    budget -= take;
    plan.push({ id, take, left: have - take });
  }
  return plan;
}

/** Überladen raises what a paid amount heals the way it raises its Mana (rounded up). */
export function overchargedAmount(amount, percent, count) {
  return amount + Math.ceil(amount * Math.max(0, percent) * Math.max(0, count) / 100 - 1e-9);
}

/** "a, b" or one per line. */
export function parseList(text) {
  return String(text ?? '').split(/[,\n]/).map(entry => entry.trim()).filter(Boolean);
}

/**
 * The effect changes of an after-effect, "key = value" per line (or separated by ";" outside of "{...}").
 * @param {string} text
 * @return {Array<{key: string, value: string}>}
 */
export function parseChangeLines(text) {
  return String(text ?? '').split(/[;\n](?![^{]*\})/).map(line => {
    const at = line.indexOf('=');
    if (at < 0) return null;
    return { key: line.slice(0, at).trim(), value: line.slice(at + 1).trim() };
  }).filter(change => change?.key && change.value);
}
