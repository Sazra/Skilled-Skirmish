/**
 * The numbers of Blutmagie (helpers/bloodSpells.mjs), without Foundry.
 */

/** Creatures of these categories have no blood (the key system.bloodless marks single creatures on top). */
export const BLOODLESS_CATEGORIES = Object.freeze(['object', 'construct', 'elemental', 'plant']);

/** Whether a creature has no blood: by its creature categories or the key. */
export function isBloodlessCreature(categories, marked = 0) {
  return Number(marked) > 0 || BLOODLESS_CATEGORIES.some(category => categories?.has?.(category) ?? categories?.includes?.(category));
}

/**
 * 1 if the creature has exactly one Blutlinie with an effect and is its Ursprung (generation 1), else 0.
 * @param {Array<{generation: number}>} lines   Only the lines that count (at least 20 %).
 */
export const soloProgenitor = lines => (lines.length === 1 && Number(lines[0].generation) === 1 ? 1 : 0);

/** How many times something comes "je angefangene N Punkte Wundwert". */
export const woundSteps = (value, step = 10) => (value > 0 && step > 0 ? Math.ceil(value / step) : 0);

/** How many full steps a saving throw was missed by (Innblutstachel: every 2 below the DC). */
export const marginSteps = (dc, total, step) => (step > 0 ? Math.max(0, Math.floor((dc - total) / step)) : 0);

/**
 * Vergossenes Blut: the Mana afterwards (up to twice the maximum, never less than before) and the DC of the save
 * against Manavergiftung (15, plus 1 per full 10 % of the maximum above it), null without an overflow.
 */
export function spilledMana(amount, current, max) {
  const value = Math.max(current, Math.min(2 * max, current + Math.max(0, Math.floor(amount))));
  const over = Math.max(0, value - max);
  return { value, gained: value - current, dc: over > 0 && value > current ? 15 + Math.floor((over * 10) / Math.max(1, max)) : null };
}

/** Leben anzapfen: how much Life can be given (all but 1), and what comes of it. */
export function tappedLife(amount, life, mode = 'mana') {
  const given = Math.max(0, Math.min(Math.floor(amount) || 0, life - 1));
  return { life: given, gain: given * (mode === 'bp' ? 3 : 2) };
}

/**
 * Autophagie: X days of Lebenszeit for X Mana and X x (Konstitutionsmodifikator + Gesundheit) Life. With Blutpunkte
 * the days cost 4 BP each and/or the Mana 1 BP each.
 * @return {{days: number, mana: number, bp: number, heal: number}}
 */
export function autophagy({ days, conMod = 0, health = 0, daysByBp = false, manaByBp = false }) {
  const x = Math.max(0, Math.floor(days) || 0);
  return {
    days: daysByBp ? 0 : x,
    mana: manaByBp ? 0 : x,
    bp: (daysByBp ? 4 * x : 0) + (manaByBp ? x : 0),
    heal: x * Math.max(0, conMod + health),
  };
}

/** Lebensblut: Blutpunkte heal 1.5 times their number; days of Lebenszeit heal 5 each. */
export const lifeblood = (amount, byDays = false) => Math.max(0, Math.floor((Math.floor(amount) || 0) * (byDays ? 5 : 1.5)));

/** Verlangen für Mana: the stage of the addiction ("" below 20). */
export const addictionStage = points => (points >= 60 ? 'heavy' : points >= 40 ? 'medium' : points >= 20 ? 'light' : '');

/** Every day without drawing Mana takes the higher of the two modifiers off. */
export const addictionAfter = (points, conMod, wilMod, days) => Math.max(0, points - Math.max(0, days) * Math.max(0, conMod, wilMod));

/**
 * Manavampirismus: what the roll takes. A passed save halves it. What the current Mana cannot cover comes off the
 * maximum at half its amount; a maximum at 0 costs a point of Aurastabilität.
 * @return {{mana: number, max: number, gained: number, stability: number}}
 */
export function manaSiphon(roll, passed, current, max) {
  const amount = passed ? Math.floor(roll / 2) : roll;
  const mana = Math.max(0, Math.min(current, amount));
  const rest = amount - mana;
  const lostMax = rest > 0 ? Math.max(0, Math.min(max, Math.floor(rest / 2))) : 0;
  const stability = rest > 0 && max - lostMax <= 0 ? 1 : 0;
  return { mana, max: lostMax, gained: mana + lostMax, stability };
}

/**
 * Blutbindung: how long the Geas holds and what it costs, by the generations (1 = Ursprung, smaller = older,
 * 0 = unknown). The blood used is the caster's own or that of an Opfermedium.
 * @return {{allowed: boolean, days: number|null, manaFactor: number}}   days null = permanent.
 */
export function bloodBinding({ casterGeneration = 0, mediumGeneration = null, targetGeneration = 0 }) {
  const own = mediumGeneration === null;
  const source = own ? casterGeneration : mediumGeneration;
  if (targetGeneration === 1) return { allowed: false, days: 0, manaFactor: 1 };
  if (source === 1) return { allowed: true, days: null, manaFactor: own ? 0.5 : 1 };
  if (source > 0 && targetGeneration > 0) {
    if (targetGeneration < source) return { allowed: true, days: 1, manaFactor: 1 };
    if (source < targetGeneration) return { allowed: true, days: 365, manaFactor: own ? 0.5 : 1 };
  }
  return { allowed: true, days: 30, manaFactor: 1 };
}

/** Bluttoxizität: the stage after so many months, one stage per period. */
export const toxicityAfter = (stage, months, period = 6) => Math.max(0, stage - (period > 0 ? Math.floor(Math.max(0, months) / period) : 0));

/** Drachenblut: how many rounds a Draken loses after this one - 1 per ten targets, at least 1. */
export const draconicLockRounds = targets => Math.max(1, Math.floor(targets / 10));
