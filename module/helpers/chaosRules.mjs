/**
 * The pure rules of Chaos magic (helpers/chaosSpells.mjs; data/spell.mjs#rules), kept apart so they can be tested.
 */

/** Schools that oppose each other ("duale Schulen"). */
export const DUAL_SCHOOL_PAIRS = Object.freeze([
  Object.freeze(['fire', 'water']), Object.freeze(['air', 'earth']), Object.freeze(['life', 'death']),
  Object.freeze(['light', 'dark']), Object.freeze(['space', 'time']),
]);

/**
 * The pair the caster is best in: both schools count, so the weaker one decides.
 * @param {(skill: string) => number} levelOf
 * @return {{level: number, pair: string[]}}
 */
export function bestDualPair(levelOf) {
  let best = { level: 0, pair: [...DUAL_SCHOOL_PAIRS[0]] };
  for (const pair of DUAL_SCHOOL_PAIRS) {
    const level = Math.min(...pair.map(skill => levelOf(skill) || 0));
    if (level > best.level) best = { level, pair: [...pair] };
  }
  return best;
}

/** The school a damage type comes from; physical damage and Aether have none. */
export const ELEMENT_SCHOOLS = Object.freeze({
  fire: 'fire', water: 'water', earth: 'earth', air: 'air', life: 'life', death: 'death', light: 'light', dark: 'dark',
  nature: 'nature', electricity: 'air', heat: 'fire', acid: 'dark', poison: 'nature', mental: 'trickery', cold: 'water', ice: 'water',
});

/** The D20 table of damage types of Chaosbolzen and Chaoswelle, in its order. */
export const CHAOS_ELEMENTS = Object.freeze([
  'life', 'electricity', 'heat', 'acid', 'poison', 'mental', 'death', 'dark', 'fire', 'water',
  'earth', 'air', 'nature', 'light', 'sharp', 'piercing', 'blunt', 'cold', 'ice', 'aether',
]);

/** The given elements in the order of the D20 table (others stay behind). */
export function tableOrder(elements) {
  const at = element => (CHAOS_ELEMENTS.includes(element) ? CHAOS_ELEMENTS.indexOf(element) : CHAOS_ELEMENTS.length);
  return [...elements].sort((a, b) => at(a) - at(b));
}

/**
 * Tiers of a spell that grows with a skill level: "0:10:1, 3:15:2" = from level 3 it costs 15 Mana and has value "2".
 * @return {Array<{level: number, mana: number, value: string}>}   Sorted by level.
 */
export function parseCastTiers(text) {
  return String(text ?? '').split(',').map(part => part.split(':').map(piece => piece.trim()))
    .filter(pieces => pieces.length === 3 && pieces[2] && Number.isFinite(Number(pieces[0])) && Number.isFinite(Number(pieces[1])))
    .map(([level, mana, value]) => ({ level: Number(level), mana: Number(mana), value }))
    .sort((a, b) => a.level - b.level);
}

/** The tiers a caster of this level can choose from. */
export const reachedTiers = (tiers, level) => tiers.filter(tier => tier.level <= level);

/** How many rays a cast has: the formula of the spell ("(1 + @steps)d4"), "@steps" being the paid extra-cost steps. */
export function rayFormula(text, steps = 0) {
  return String(text ?? '').replaceAll('@steps', String(Math.max(0, Math.floor(steps))));
}

const COMPASS = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];

/**
 * How the Chaossturm moves: 1d4 (1 stays, 2 level, 3 up, 4 down), 1d8 direction clockwise from the top of the map,
 * 1d10 times 2 metres.
 * @return {{moves: boolean, dx: number, dy: number, dz: number, metres: number}}   dx/dy/dz in metres.
 */
export function stormDrift(height, direction, speed) {
  if (height === 1) return { moves: false, dx: 0, dy: 0, dz: 0, metres: 0 };
  const metres = 2 * speed;
  const [x, y] = COMPASS[(direction - 1 + COMPASS.length) % COMPASS.length];
  const length = Math.hypot(x, y);
  return {
    moves: true, metres,
    dx: x / length * metres, dy: y / length * metres,
    dz: height === 3 ? metres : height === 4 ? -metres : 0,
  };
}

/** The band of metres (from the caster) the Chaoswelle covers at its n-th step (1 = at the cast), null once past its reach. */
export function waveBand(step, width, reach) {
  const from = (step - 1) * width;
  if (step < 1 || width <= 0 || from >= reach) return null;
  return { from, to: Math.min(reach, step * width) };
}

/** Is a creature at this distance inside the band (the far edge counts for this band, the near one for the one before)? */
export const inBand = (distance, band) => distance <= band.to && (band.from <= 0 ? distance >= 0 : distance > band.from);

const CAGE_UNITS = ['minutes', 'hours', 'days', 'weeks', 'months', 'years'];
const CAGE_DICE = [4, 6, 8, 10, 12, 20];
const CAGE_SECONDS = { minutes: 60, hours: 3600, days: 86400, weeks: 7 * 86400, months: 30 * 86400, years: 365 * 86400 };

/** The duration of the Chaos-Käfig from its three dice: unit (1d6), die (1d6), number of dice (1d20). */
export function cageDuration(unitRoll, dieRoll, countRoll) {
  const unit = CAGE_UNITS[unitRoll - 1] ?? 'minutes';
  const faces = CAGE_DICE[dieRoll - 1] ?? 4;
  return { unit, formula: `${Math.max(1, countRoll)}d${faces}` };
}

export const cageSeconds = (unit, amount) => Math.max(0, Math.floor(amount)) * (CAGE_SECONDS[unit] ?? 60);

/** The casting time of the Chaosbeschwörung by the level of the summoned creature. */
export function summonCastTime(level) {
  if (level <= 5) return { apCost: 30, apCostUnit: 'ap' };
  if (level <= 11) return { apCost: 1, apCostUnit: 'hours' };
  if (level <= 17) return { apCost: 6, apCostUnit: 'hours' };
  if (level <= 24) return { apCost: 12, apCostUnit: 'hours' };
  return { apCost: 1, apCostUnit: 'days' };
}

/**
 * What binding a creature of a level costs: "12:50, 18:100" = 50 per level up to 12, 100 per level from there to 18.
 */
export function summonMana(level, text) {
  let total = 0;
  let from = 0;
  for (const [upTo, each] of String(text ?? '').split(',').map(part => part.split(':').map(Number))) {
    if (!Number.isFinite(upTo) || !Number.isFinite(each)) continue;
    total += Math.max(0, Math.min(level, upTo) - from) * each;
    from = upTo;
  }
  return total;
}

/** The creatures of a summoning: "Nullchaos, Seher, Dreadnought:30:96000" (a fixed level and price). */
export function parseSummonChoices(text) {
  return String(text ?? '').split(',').map(part => part.split(':').map(piece => piece.trim()))
    .filter(([name]) => name)
    .map(([name, level, mana]) => ({ name, level: Number(level) || 0, mana: Number(mana) || 0 }));
}
