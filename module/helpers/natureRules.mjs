/**
 * The rules of the nature spells that need no Foundry: the poison chain, breathing, doubled damage dice, what a
 * Zweigling cast summons and which weapons count as natural. The side effects are in natureSpells.mjs.
 */

/** The poisons from the weakest to the strongest. */
export const POISON_CHAIN = ['poisonMild', 'poisonMedium', 'poisonSevere', 'poisonDeadly'];

/**
 * Which weaker poison a new poisoning moves one step up: the strongest one below it that the creature has.
 * @param {string} poison   The new poison.
 * @param {function(string): number} stacksOf   The stacks of a poison on the creature, before the new one.
 * @return {{from: string, to: string}|null}
 */
export function poisonUpgrade(poison, stacksOf) {
  for (let index = POISON_CHAIN.indexOf(poison) - 1; index >= 0; index--) {
    if (stacksOf(POISON_CHAIN[index]) > 0) return { from: POISON_CHAIN[index], to: POISON_CHAIN[index + 1] };
  }
  return null;
}

/** Undead and constructs do not breathe, nor does whoever has the key for it: a poison cloud does not poison them. */
export const isBreathless = (categories, noBreathing = 0) => noBreathing > 0 || categories.has('undead') || categories.has('construct');

/**
 * Natürlicher Strom: every dice term of a formula rolls twice as many dice, the first one so many more.
 * @param {string} formula
 * @param {number} [extra=0]
 * @return {string}
 */
export function doubleDice(formula, extra = 0) {
  let first = true;
  return String(formula ?? '').replace(/(\([^()]*\)|\b\d+)?d(\d+)/g, (match, count, faces) => {
    const dice = count?.startsWith('(') ? `2 * ${count}` : String(2 * Number(count ?? 1));
    const added = first ? extra : 0;
    first = false;
    const total = !added ? dice : /^\d+$/.test(dice) ? String(Number(dice) + added) : `${dice} + ${added}`;
    return /^\d+$/.test(total) ? `${total}d${faces}` : `(${total})d${faces}`;
  });
}

/** The sizes a Zweigling can have, from the smallest. */
export const SUMMON_SIZES = ['small', 'medium', 'large', 'huge'];

/**
 * How many creatures a summoning brings, and how large.
 * @param {string} steps   One step per Überladung from none on ("1,1+,2,2+,3,3+"; "+" = one size larger).
 * @param {number} overcharge
 * @param {string} size   The size that was chosen.
 * @return {{count: number, size: string}}
 */
export function summonPlan(steps, overcharge, size) {
  const list = String(steps || '1').split(',').map(step => step.trim()).filter(Boolean);
  const step = list[Math.min(Math.max(0, overcharge), list.length - 1)] ?? '1';
  const index = Math.max(0, SUMMON_SIZES.indexOf(size));
  const larger = step.endsWith('+') ? Math.min(SUMMON_SIZES.length - 1, index + 1) : index;
  return { count: Math.max(1, parseInt(step, 10) || 1), size: SUMMON_SIZES[larger] };
}

/** Gift der Lähmung: all but 2 of the maximum AP are lost. */
export const dazedStacks = maxAp => Math.max(0, (Number(maxAp) || 0) - 2);

/**
 * Whether a weapon is made of one of the listed materials (parts of names, "holz, hölz, knochen").
 * @return {boolean|null}   null: the weapon names no material.
 */
export function hasMaterial(material, list) {
  const name = String(material ?? '').trim().toLowerCase();
  if (!name) return null;
  return String(list ?? '').split(',').map(part => part.trim().toLowerCase()).filter(Boolean).some(part => name.includes(part));
}

/** Where a straight move first enters a shape: the last point before it. `inside` tests a point. */
export function lastPointOutside(from, to, inside, steps = 100) {
  let last = { x: from.x, y: from.y };
  for (let step = 1; step <= steps; step++) {
    const point = { x: from.x + (to.x - from.x) * step / steps, y: from.y + (to.y - from.y) * step / steps };
    if (inside(point)) return last;
    last = point;
  }
  return null;
}
