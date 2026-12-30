/**
 * The pure rules behind temperature and the fire spells (helpers/temperature.mjs, helpers/fireSpells.mjs). No Foundry
 * calls, so they can be tested on their own.
 */

/** A change of temperature without a duration wears off by so much each round. */
export const HEAT_DECAY = 5;

/** Energie gewinnen cannot cool below this, takes at least this much and each Überladung multiplies the Mana. */
export const HARVEST_FLOOR = 10;
export const HARVEST_MIN = 10;
export const HARVEST_PER_FIRE_LEVEL = 5;
export const HARVEST_OVERCHARGE_FACTOR = 8;

/** The mean of a damage formula of dice and flat numbers, to compare two of them. */
export function averageOf(formula) {
  let sum = 0;
  for (const [, sign, count, faces, flat] of String(formula ?? '').matchAll(/([+-]?)\s*(?:(\d+)d(\d+)|(\d+))/g)) {
    const value = faces ? Number(count) * (Number(faces) + 1) / 2 : Number(flat);
    sum += sign === '-' ? -value : value;
  }
  return sum;
}

/**
 * A change of temperature after so many rounds without being kept up: it moves towards 0.
 * @param {number} value
 * @param {number} rounds
 * @return {number}
 */
export function decayHeat(value, rounds) {
  const left = Math.max(0, Math.abs(value) - HEAT_DECAY * Math.max(0, Math.floor(rounds)));
  return left ? Math.sign(value) * left : 0;
}

/**
 * The temperature of a spot: the natural one plus every change there; an "at least" zone then raises it to its value.
 * @param {number} base
 * @param {Array<{value: number, mode?: "add"|"atLeast"}>} zones
 * @return {number}
 */
export function combineTemperature(base, zones) {
  let result = base;
  for (const zone of zones) if (zone.mode !== 'atLeast') result += zone.value;
  for (const zone of zones) if (zone.mode === 'atLeast') result = Math.max(result, zone.value);
  return Math.round(result);
}

/**
 * How much maximum Life a cauterized Wound takes: half the fire damage (rounded down, at least 1), for every Wound.
 * @param {number} damage   The fire damage the creature suffered.
 * @param {number} [wounds=1]
 * @return {number}   0 without damage: a creature the fire did not hurt is not cauterized.
 */
export function cauterizationValue(damage, wounds = 1) {
  if (!(damage > 0)) return 0;
  return Math.max(1, Math.floor(damage / 2)) * Math.max(0, Math.floor(wounds));
}

/**
 * Kauterisiere Wunden: the Wounds of a creature become a cauterized Wound.
 * @param {number} total   The damage value of all its Wounds.
 * @return {{value: number, mana: number}}
 */
export function woundConversion(total) {
  const wounds = Math.max(0, Math.floor(total));
  return { value: Math.ceil(wounds / 3), mana: Math.ceil(wounds / 5) };
}

/** Kauterisiere Wunden in the heat: the fire damage comes once per started 10 of Wound value. */
export function heatedWoundDamage(modifier, total) {
  return Math.max(0, modifier) * Math.ceil(Math.max(0, total) / 10);
}

/**
 * Energie gewinnen: what can be drawn out of the air.
 * @param {object} options
 * @param {number} options.temperature   Where the caster stands.
 * @param {number} options.fireLevel
 * @param {number} [options.overcharge=0]
 * @param {number|null} [options.wanted=null]   The chosen cooling; null = as much as possible.
 * @return {{possible: boolean, max: number, reduction: number, mana: number, dice: number, dc: number}}
 */
export function harvestPlan({ temperature, fireLevel, overcharge = 0, wanted = null }) {
  const max = Math.floor(Math.min(temperature - HARVEST_FLOOR, fireLevel * HARVEST_PER_FIRE_LEVEL));
  if (max < HARVEST_MIN) return { possible: false, max: Math.max(0, max), reduction: 0, mana: 0, dice: 0, dc: 0 };
  const reduction = Math.min(max, Math.max(HARVEST_MIN, Math.floor(wanted ?? max)));
  const mana = reduction * HARVEST_OVERCHARGE_FACTOR ** Math.max(0, overcharge);
  return { possible: true, max, reduction, mana, dice: Math.floor(mana / 10), dc: 10 + Math.floor(mana / 10) };
}

/**
 * Grausame Hand: how badly the Dexterity save against the attack went.
 * @return {0|1|2|3}   0 passed, 1 failed by 1-3, 2 by 4-7, 3 by 8 or more.
 */
export function cruelHandTier(dc, total) {
  const short = dc - total;
  if (short <= 0) return 0;
  if (short <= 3) return 1;
  return short <= 7 ? 2 : 3;
}

/** What each tier of Grausame Hand does. "saveWound": cauterized Wounds only if the Constitution save fails. */
export const CRUEL_HAND = [
  { dice: 5, wounds: 0, saveWound: 1, saveCrippled: false, crippled: false, blind: false },
  { dice: 7, wounds: 0, saveWound: 1, saveCrippled: true, crippled: false, blind: false },
  { dice: 8, wounds: 1, saveWound: 1, saveCrippled: true, crippled: false, blind: false },
  { dice: 10, wounds: 3, saveWound: 0, saveCrippled: false, crippled: true, blind: true },
];

/** Vaporisieren in the heat: one AP less for every 10 °C above 40. */
export function vapourSteps(temperature) {
  return Math.max(0, Math.floor((temperature - 40) / 10));
}

/**
 * Zauberkontrolle on a burning area: 5 Mana for every started m² that stops burning.
 * @param {number} radius   Metres now.
 * @param {number} newRadius   Metres afterwards (0 = all of it).
 */
export function burnShrinkCost(radius, newRadius) {
  const removed = Math.PI * (Math.max(0, radius) ** 2 - Math.max(0, Math.min(radius, newRadius)) ** 2);
  return Math.max(0, Math.ceil(removed - 1e-9) * 5);
}

/**
 * The reinforced Feuerschild: what it does to who attacks in melee.
 * @param {object} shield
 * @param {number} shield.level   Reinforcements.
 * @param {number} shield.overcharge
 * @param {boolean} shield.hot   D10 instead of D8.
 * @param {boolean} shield.doubled   Simple clothing or none.
 * @return {string}   A damage formula.
 */
export function fireShieldFormula({ level = 0, overcharge = 0, hot = false, doubled = false }) {
  const factor = doubled ? 2 : 1;
  const dice = (2 + level) * factor;
  const bonus = (overcharge + overcharge * level) * factor;
  return `${dice}d${hot ? 10 : 8}${bonus ? ` + ${bonus}` : ''}`;
}
