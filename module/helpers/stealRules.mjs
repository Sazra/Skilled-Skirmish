/** The pure rules of the kind "steal" (helpers/steal.mjs). */

export const STEAL_KINDS = Object.freeze(['attribute', 'skill', 'life', 'mana']);

/** How much can be taken: what is wanted, at most what is there, never below 0. */
export function stolenAmount(wanted, available) {
  return Math.max(0, Math.floor(Math.min(Number(wanted) || 0, Number(available) || 0)));
}
