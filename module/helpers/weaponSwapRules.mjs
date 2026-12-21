/**
 * The pure rules of the cost of drawing and sheathing weapons in a combat (helpers/weaponSwap.mjs), kept apart from the hooks so
 * they can be tested: every step (a weapon drawn or sheathed) costs 1 AP on the creature's own turn and 1 RP outside it.
 * - free (system.weaponSwapFree above 0, Inventarmeister): no step costs anything.
 * - pairKey (system.weaponSwapPair above 0, Zweiwaffenkämpfer): the first step of a direction costs 1, the second step of the same
 *   direction in the same turn is free (two weapons for one AP).
 */

/**
 * @param {object} state
 * @param {boolean} state.free   The creature's swaps are free.
 * @param {boolean} state.pairs   Two weapons can be drawn/sheathed in one step.
 * @param {"equip"|"unequip"} state.direction
 * @param {{direction: string, round: number, turn: number, used: boolean}|null} state.pending   The first step of a pair that is still open.
 * @param {number} state.round
 * @param {number} state.turn
 * @return {{cost: number, pending: {direction: string, round: number, turn: number, used: boolean}|null}}
 *   The cost of this step (0 or 1) and the pair state to remember afterwards (null = none).
 */
export function weaponSwapStep({ free, pairs, direction, pending, round, turn }) {
  if (free) return { cost: 0, pending: null };
  if (!pairs) return { cost: 1, pending: null };
  const open = pending && !pending.used && pending.direction === direction && pending.round === round && pending.turn === turn;
  if (open) return { cost: 0, pending: { ...pending, used: true } };
  return { cost: 1, pending: { direction, round, turn, used: false } };
}
