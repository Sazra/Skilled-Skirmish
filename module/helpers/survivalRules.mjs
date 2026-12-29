/**
 * The pure numbers of the optional survival rules (food as Nahrungspunkte/NP, water as days without a drink) - no
 * Foundry calls here, see helpers/survival.mjs for what acts on actors.
 */

/** The attributes whose sum makes the daily need of food. */
export const SURVIVAL_ATTRIBUTES = ['str', 'dex', 'con', 'per', 'app'];

/** The daily need is the attribute sum times this (size "medium"). */
export const NEED_PER_ATTRIBUTE_POINT = 8;

export const SURVIVAL_SIZE_FACTORS = { tiny: 0.4, small: 0.7, medium: 1, large: 1.3, huge: 2, gigantic: 3, titanic: 6 };

/** The days without a drink after which a creature suffers (before any bonus). */
export const BASE_WATER_DAYS = 3;

export const SEARCH_TARGETS = ['food', 'water', 'both'];
export const SEARCH_ENVIRONMENTS = ['barren', 'normal', 'rich'];

/** DC of the Überleben check by what is searched and where; 0 = no check is needed for the success. */
export const SEARCH_DCS = {
  food: { barren: 0, normal: 0, rich: 0 },
  water: { barren: 20, normal: 10, rich: 0 },
  both: { barren: 25, normal: 15, rich: 10 },
};

export const SEARCH_NP_FACTORS = { barren: 0.5, normal: 1, rich: 2 };
export const SEARCH_NP_PER_POINT = 10;

/** Searches allowed in one Pause of a tier, and in one day altogether. */
export const SEARCHES_PER_TIER = { anpassung: 1, genesung: 3 };
export const SEARCHES_PER_DAY = 3;

/** ceil() that does not turn 130.00000000000003 into 131. */
const up = value => Math.ceil(value - 1e-9);

const number = value => Number(value) || 0;

export const sizeFactor = size => SURVIVAL_SIZE_FACTORS[size] ?? 1;

/** Überleben from level 5 on: 10 % less food, from level 10 on 25 % less. */
export const survivalSkillFactor = level => (level >= 10 ? 0.75 : level >= 5 ? 0.9 : 1);

/** Überleben from level 5 on: one day longer without water, from level 10 on three days. */
export const survivalWaterBonus = level => (level >= 10 ? 3 : level >= 5 ? 1 : 0);

/**
 * The days without a drink at which the thirst sets in.
 * @param {{survivalLevel?: number, extraDays?: number}} state
 */
export function waterLimit({ survivalLevel = 0, extraDays = 0 } = {}) {
  return Math.max(1, BASE_WATER_DAYS + survivalWaterBonus(survivalLevel) + number(extraDays));
}

/**
 * The food a creature needs per day, in NP.
 * @param {{sum: number, size?: string, survivalLevel?: number, multiplier?: number, noFood?: boolean}} state
 */
export function dailyNeed({ sum, size = 'medium', survivalLevel = 0, multiplier = 1, noFood = false }) {
  if (noFood) return 0;
  const factor = multiplier === undefined || multiplier === null ? 1 : Math.max(0, number(multiplier));
  return up(Math.max(0, number(sum)) * NEED_PER_ATTRIBUTE_POINT * sizeFactor(size) * survivalSkillFactor(survivalLevel) * factor);
}

/** The store never holds more or lacks more than one day's need. */
export const clampBalance = (np, need) => Math.max(-need, Math.min(need, Math.round(number(np))));

/**
 * What one unit of each thing a Pause gives back costs in NP (size only, mana is 1 NP per point and not listed).
 * @param {{sum: number, aura: number, size?: string}} state
 */
export function pauseUnitCosts({ sum, aura, size = 'medium' }) {
  const factor = sizeFactor(size);
  return {
    regeneration: up(sum / 2 * factor),
    meditation: up(aura * factor),
    exhaustion: up(sum * 2 * factor),
    adrenalin: up(10 * factor),
  };
}

/**
 * How many Regeneration dice can still be restored: one after the other while the store (with the food at hand) is above
 * the lowest it can get - the last one may take it below.
 */
export function restorableDice(wanted, store, need, costPerDie) {
  if (wanted <= 0) return 0;
  if (need <= 0 || costPerDie <= 0) return wanted;
  if (store <= -need) return 0;
  return Math.min(wanted, Math.ceil((store + need) / costPerDie));
}

/**
 * The costs of a Pause. The creature is "starved" when even all the food it has does not cover what the Pause costs
 * without healing Exhaustion - then none is healed. Healing paid with the last food may take the store below zero.
 * @param {{np: number, available: number, need: number, costs: object, regeneration?: number, meditation?: number,
 *   adrenalin?: number, mana?: number, exhaustion?: number, dayNeed?: number}} state
 */
export function planPauseCosts({ np, available, need, costs, regeneration = 0, meditation = 0, adrenalin = 0, mana = 0, exhaustion = 0, dayNeed = 0 }) {
  const store = np - dayNeed;
  const regen = restorableDice(regeneration, store + available, need, costs.regeneration);
  const parts = {
    day: dayNeed,
    regeneration: regen * costs.regeneration,
    meditation: meditation * costs.meditation,
    adrenalin: adrenalin * costs.adrenalin,
    mana,
  };
  const base = parts.regeneration + parts.meditation + parts.adrenalin + parts.mana;
  const starved = store + available - base < 0;
  const healed = starved ? 0 : exhaustion;
  parts.exhaustion = healed * costs.exhaustion;
  return { regeneration: regen, exhaustion: healed, starved, parts, total: base + parts.exhaustion };
}

/**
 * Eat from the given stacks, in their order, until the store is no longer negative.
 * @param {number} balance
 * @param {{np: number, quantity: number}[]} sources   Not changed.
 * @return {{balance: number, used: object[]}}   used: the source entries with "units" eaten.
 */
export function planEating(balance, sources) {
  const used = [];
  let store = balance;
  for (const source of sources) {
    if (store >= 0) break;
    if (!(source.np > 0) || !(source.quantity > 0)) continue;
    const units = Math.min(source.quantity, Math.ceil(-store / source.np));
    store += units * source.np;
    used.push({ ...source, units });
  }
  return { balance: store, used };
}

/**
 * One day of thirst.
 * @param {number} dry   Days without a drink so far.
 * @param {boolean} drank
 * @param {number} limit
 * @return {{dry: number, thirsting: boolean}}   thirsting: a level of Exhaustion for this day.
 */
export function thirstDay(dry, drank, limit) {
  if (drank) return { dry: 0, thirsting: false };
  const days = number(dry) + 1;
  return { dry: days, thirsting: days >= limit };
}

/** Searches still possible in a Pause of this tier, with those already made today. */
export function searchesLeft(tier, usedToday) {
  return Math.max(0, Math.min(SEARCHES_PER_TIER[tier] ?? 0, SEARCHES_PER_DAY - number(usedToday)));
}

/**
 * What one search finds.
 * @param {number} total   Result of the Überleben check.
 * @param {"food"|"water"|"both"} target
 * @param {"barren"|"normal"|"rich"} environment
 */
export function searchResult(total, target, environment) {
  const dc = SEARCH_DCS[target]?.[environment] ?? 0;
  const success = total >= dc;
  const np = success && target !== 'water'
    ? Math.max(0, Math.round(total * SEARCH_NP_PER_POINT * (SEARCH_NP_FACTORS[environment] ?? 1))) : 0;
  return { dc, success, np, water: success && target !== 'food' };
}

/**
 * The mana a stretch of time gives through its passing and Pauses. With a running calendar the clock gives the normal
 * rate and the Pause only what it adds on top, so the same hours never count twice.
 * A Pause gives twice the rate, at least 1.
 * @param {{segments: number, baseRate: number, isPause: boolean, clock: boolean}} state
 */
export function restManaGain({ segments, baseRate, isPause, clock }) {
  const normal = Math.max(0, baseRate);
  const total = isPause ? Math.max(1, baseRate * 2) : normal;
  return segments * (total - (clock ? normal : 0));
}

/** The price of a long Pause paid in a resource (vampires): the species formula times the actor's factor, rounded up. */
export function tollCost(value, multiplier = 1) {
  return Math.max(0, Math.ceil((Number(value) || 0) * multiplier - 1e-9));
}

/** The attributes of a creature that make its blood worth something (Vampirische Natur). */
export const BLOOD_ATTRIBUTES = Object.freeze(['str', 'dex', 'con', 'per', 'aur', 'app']);

/**
 * The points 200 ml of a creature's blood give: the sum of its attribute values x rate, rounded up. A creature
 * without any modifier in them gives exactly 1.
 * @param {Object<string, {value: number, mod: number}>} attributes
 * @param {number} rate
 * @return {number}
 */
export function bloodPoints(attributes, rate) {
  if (BLOOD_ATTRIBUTES.every(key => !(attributes?.[key]?.mod ?? 0))) return 1;
  const sum = BLOOD_ATTRIBUTES.reduce((total, key) => total + (attributes?.[key]?.value ?? 0), 0);
  // The margin keeps 70 x 0.1 (7.000000000000001) at 7.
  return Math.max(0, Math.ceil(sum * rate - 1e-9));
}
