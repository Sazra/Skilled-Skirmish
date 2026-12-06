/**
 * Kampfstärke (combat strength) - the pure rules part: how the ratings
 * (Einschätzungen/Grade) given by Class, Species and Talent items for one
 * attribute or skill are combined into ONE grade, and how many points that
 * grade is worth. Deliberately free of any Foundry global so it can be
 * tested with plain Node (see tests/combatRatings.test.mjs); the part that
 * reads an actor lives in helpers/combatStrength.mjs.
 *
 * The grades (Stufen): disadvantage (Nachteil), neutral, weak (Schwacher
 * Vorteil), advantage (Vorteil), strong (Starker Vorteil), extreme (Extremer
 * Vorteil). Every source simply contributes one "mark" per target; the order
 * the marks arrive in (Class, then Species, then Talents) does not matter -
 * only how many marks of which grade there are:
 *
 *  - Neutral is the baseline and changes nothing.
 *  - 3x Vorteil become one Starker Vorteil.
 *  - Two Starke Vorteile become one Extremer Vorteil.
 *  - A higher grade overrides the lower ones (Extrem > Stark > Vorteil >
 *    Schwacher Vorteil > Neutral); several marks of the same grade stay that
 *    grade (Vorteil + Vorteil = Vorteil), apart from the promotions above.
 *  - A Starker/Extremer Vorteil removes every Nachteil: the grade stays.
 *  - A Vorteil cancels one Nachteil stack and is used up by it (Vorteil +
 *    Nachteil = Neutral); an unused Vorteil stays a Vorteil.
 *  - A Schwacher Vorteil does not cancel a Nachteil stack but halves it
 *    (-2 becomes -1); a weak mark not needed for that stays a Schwacher
 *    Vorteil.
 *  - Nachteile that are left count as a flat penalty per stack (not per
 *    level) - see computeRatingPoints.
 */

/** The grades from worst to best (Nachteil first - it is the only negative one). */
export const COMBAT_RATING_TIERS = ['disadvantage', 'neutral', 'weak', 'advantage', 'strong', 'extreme'];

/** The points per attribute point/skill level of each grade, and the flat Nachteil penalties. */
export const DEFAULT_COMBAT_RATES = {
  neutral: 1,
  weak: 1.5,
  advantage: 2,
  strong: 4,
  extreme: 6,
  // Flat penalty of one Nachteil stack, and of one that a Schwacher Vorteil halved.
  disadvantage: -2,
  disadvantageReduced: -1,
};

/**
 * Combine the grades of all marks on one target.
 * @param {string[]} tiers   One grade per mark (unknown/neutral ones are ignored).
 * @return {{tier: "neutral"|"weak"|"advantage"|"strong"|"extreme", stacks: number, reduced: number}}
 *   tier: the resulting grade (never "disadvantage"); stacks: Nachteil stacks
 *   left; reduced: how many of those a Schwacher Vorteil halved.
 */
export function resolveRating(tiers) {
  const count = { disadvantage: 0, weak: 0, advantage: 0, strong: 0, extreme: 0 };
  for (const tier of tiers) if (tier in count) count[tier]++;

  const strong = count.strong + Math.floor(count.advantage / 3);
  if (count.extreme > 0 || strong >= 2) return { tier: 'extreme', stacks: 0, reduced: 0 };
  if (strong === 1) return { tier: 'strong', stacks: 0, reduced: 0 };

  let stacks = count.disadvantage;
  const cancelled = Math.min(count.advantage, stacks);
  const advantage = count.advantage - cancelled;
  stacks -= cancelled;
  if (advantage > 0) return { tier: 'advantage', stacks, reduced: 0 };

  const reduced = Math.min(count.weak, stacks);
  const weak = count.weak - reduced;
  return { tier: weak > 0 ? 'weak' : 'neutral', stacks, reduced };
}

/**
 * The points of one attribute/skill: rate of the grade per attribute point
 * (modifier) or skill level, plus the flat Nachteil penalties.
 * @param {{tier: string, stacks: number, reduced: number}} rating   From resolveRating.
 * @param {number} value   The attribute modifier or skill level (below 0 counts as 0).
 * @param {typeof DEFAULT_COMBAT_RATES} [rates]
 * @return {number}
 */
export function computeRatingPoints(rating, value, rates = DEFAULT_COMBAT_RATES) {
  const base = (rates[rating.tier] ?? rates.neutral) * Math.max(0, value);
  const penalty = (rating.stacks - rating.reduced) * rates.disadvantage + rating.reduced * rates.disadvantageReduced;
  return base + penalty;
}
