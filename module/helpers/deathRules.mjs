/**
 * The rules of the Death magic curses and spells (helpers/deathSpells.mjs, helpers/curses.mjs): what a curse does to
 * healing and Mana, and the numbers some spells work with. No imports, so they can be tested on their own.
 */

const value = (system, key) => Number(system?.[key]) || 0;

/**
 * Heilungsreduzierung and Verfall (Active Effect keys system.healingReductionFlat / system.healingHarms) on one healing.
 * @return {{amount: number, reducedBy: number, harms: boolean}}   harms: the amount is lost as Life instead.
 */
export function adjustHealing(system, amount) {
  const full = Math.max(0, Math.round(Number(amount) || 0));
  const left = Math.max(0, full - Math.max(0, value(system, 'healingReductionFlat')));
  return { amount: left, reducedBy: full - left, harms: value(system, 'healingHarms') > 0 };
}

/** Manabremse (system.manaGainHalved): every Mana gain counts half, rounded down. */
export function manaGain(system, amount) {
  const full = Number(amount) || 0;
  return full > 0 && value(system, 'manaGainHalved') > 0 ? Math.floor(full / 2) : full;
}

// Manafrost (system.manaGainBlocked): nothing fills the Mana.
export const gainedMana = (actor, amount) => (Number(actor?.system?.manaGainBlocked) > 0 ? 0 : manaGain(actor?.system, amount));

/** The Mana after a gain that stops at the maximum - what is above it already (Vergossenes Blut) stays. */
export const cappedMana = (pool, gained) => Math.max(pool.value, Math.min(pool.max, pool.value + gained));

/** Manaverschwendung (system.manaCostIncreasePercent): what a Mana price becomes, rounded up. */
export function manaCostWith(system, cost) {
  const base = Number(cost) || 0;
  const percent = Math.max(0, value(system, 'manaCostIncreasePercent'));
  return base > 0 && percent > 0 ? Math.ceil(base * (100 + percent) / 100 - 1e-9) : base;
}

/** Fluch der Sperre (system.manaBlocked): nothing that costs Mana can be used. */
export const isManaBlocked = system => value(system, 'manaBlocked') > 0;

/**
 * The price of something that costs Mana, for this creature; null (with a warning) if it may not use Mana at all.
 * @param {Actor} actor
 * @param {number} cost
 * @param {{warn?: boolean}} [options]
 * @return {number|null}
 */
export function manaPrice(actor, cost, { warn = true } = {}) {
  if (cost > 0 && isManaBlocked(actor?.system)) {
    if (warn) globalThis.ui?.notifications?.warn(game.i18n.format('SKSK.Curse.ManaBlocked', { name: actor.name }));
    return null;
  }
  return manaCostWith(actor?.system, cost);
}

/** How many whole periods passed since a moment (Pein: every 6 days). */
export function decayPeriods(since, now, period) {
  return period > 0 && now > since ? Math.floor((now - since) / period) : 0;
}

/**
 * Untoter Champion: what the champion gets for the extra Mana steps of 150 (at most 6).
 * @return {{regenDice: number, meleeDice: number, magicDice: number, saveBonus: number}}
 */
export function championTiers(steps) {
  const n = Math.max(0, Math.min(6, Math.floor(Number(steps) || 0)));
  const big = Math.floor(n / 2);
  return { regenDice: 1 + n, meleeDice: 1 + n, magicDice: 1 + big, saveBonus: 2 + 2 * big };
}

/** Energie des Todes: whether what was recovered makes the caster ill (more than half at once, or 200 % in a day). */
export function energyIllness(maxMana, restored, restoredToday = 0) {
  if (!(restored > 0) || !(maxMana > 0)) return false;
  return restored > maxMana / 2 || restoredToday + restored > maxMana * 2;
}

/**
 * Damage entries as they reach this creature: the pain of a Death spell does nothing to who feels none, "living only"
 * spells pass over undead and constructs, and Trockenheit hits plants and water beings twice as hard.
 * @param {Array<object>} entries
 * @param {{categories: Set<string>, painImmune: boolean, waterBeing: boolean}} creature
 * @return {{entries: Array<object>, spared: boolean}}   spared: something passed over the creature.
 */
export function entriesForCreature(entries, { categories, painImmune, waterBeing }) {
  const lifeless = categories.has('undead') || categories.has('construct');
  // Tötungsfluch: only the recognized kinds of creatures (one without a Species counts).
  const unknown = entry => !!entry.onlyCategories?.length && categories.size > 0 && !entry.onlyCategories.some(category => categories.has(category));
  const kept = entries.filter(entry => !(entry.pain && painImmune) && !(entry.livingOnly && lifeless) && !unknown(entry));
  const double = waterBeing || categories.has('plant');
  return {
    entries: kept.map(entry => (entry.doubleVsPlantsWater && double ? { ...entry, amount: entry.amount * 2 } : entry)),
    spared: kept.length < entries.length,
  };
}

/** Auslöschung: whom it takes - six or more levels below the caster, neither undead nor construct. */
export function extinctionTakes(casterLevel, level, categories) {
  if (categories.has('undead') || categories.has('construct')) return false;
  return level <= casterLevel - 6;
}

/** Tod allem: Diera, immortals and demons drop to 0 Life instead of dying. */
export function deathToAllOutcome(categories) {
  return ['demon', 'diera', 'immortal'].some(category => categories.has(category)) ? 'zero' : 'kill';
}
