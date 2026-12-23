/**
 * The pure rules of package 11 of the advanced classes (no Foundry objects): tests/package11.test.mjs.
 */

/** Statuses a creature immune to magical holding cannot get from magic (Dominante Immunität; Benommenheit is not one). */
export const MAGIC_HOLD_STATUSES = Object.freeze(['restrained', 'petrified']);

const ROUNDS_PER_UNIT = Object.freeze({ rounds: 1, turns: 1, seconds: 1 / 6, minutes: 10, hours: 600, days: 14400 });

/**
 * A duration of at least `minRounds` rounds (Nachhallende Stimme). An effect without a duration stays without one.
 * @param {{value?: number, units?: string}|null|undefined} duration
 * @param {number} minRounds
 * @return {object|null|undefined}
 */
export function applyMinimumDuration(duration, minRounds) {
  const min = Math.max(0, Math.floor(Number(minRounds) || 0));
  const value = Number(duration?.value) || 0;
  const factor = ROUNDS_PER_UNIT[duration?.units ?? 'seconds'];
  if (!min || value <= 0 || !factor || value * factor >= min) return duration;
  return { ...duration, value: min, units: 'rounds' };
}

/**
 * Himmelsmacht for +1 to an attribute: 2 ^ (the modifier that is reached) x 20.
 * @param {number} newValue   The attribute value after the increase.
 * @return {number}
 */
export function cultivationAttributeCost(newValue) {
  return Math.max(1, Math.ceil(20 * 2 ** Math.floor((Number(newValue) - 10) / 2)));
}

/** Himmelsmacht for skill points: 5 per point. */
export const cultivationSkillCost = points => 5 * Math.max(0, Math.floor(Number(points) || 0));

/** Himmelsmacht for +1 maximum Mana / Life. */
export const CULTIVATION_MANA_COST = 500;
export const CULTIVATION_LIFE_COST = 1000;

/**
 * Healing lowered by a percentage, the part taken away rounded up (Silbertalisman).
 * @param {number} amount
 * @param {number} percent
 * @return {number}
 */
export function reducedHealing(amount, percent) {
  const share = Math.max(0, Math.min(100, Number(percent) || 0));
  if (!(amount > 0) || !share) return amount;
  return Math.max(0, amount - Math.ceil(amount * share / 100));
}

/**
 * One line of a talisman list: "spellUuid | skill=level | curse"; "spell" and "summon" stand for themselves.
 * @param {string} text   Lines "Name | what | skill=level | curse"; what is a spell UUID, "spell" (a stored spell) or
 *   "summon" (the summoning talisman).
 * @return {Array<{name: string, kind: "element"|"spell"|"summon", uuid: string, skill: string, level: number, curse: boolean}>}
 */
export function parseTalismanList(text) {
  return String(text ?? '').split('\n').map((line) => {
    const [name, what = '', requirement = '', extra = ''] = line.split('|').map(part => part.trim());
    if (!name || !what) return null;
    const kind = what === 'spell' || what === 'summon' ? what : 'element';
    const [skill = '', level = '0'] = requirement.split('=').map(part => part.trim());
    return { name, kind, uuid: kind === 'element' ? what : '', skill, level: Number(level) || 0, curse: extra === 'curse' };
  }).filter(Boolean);
}

/** A curse of Dark or Death magic (Schwarztalisman). */
export function isTalismanCurse(spell) {
  return ['dark', 'death'].includes(spell?.magicSchool) && /fluch/i.test(spell?.name ?? '');
}

/**
 * A grantItems line "uuid|system.path=value|..." : the item to hand out and the values it gets.
 * @param {string} line
 * @return {{uuid: string, overrides: Object<string, string>}}
 */
export function parseGrantLine(line) {
  const [uuid, ...rest] = String(line ?? '').split('|').map(part => part.trim());
  const overrides = {};
  for (const part of rest) {
    const at = part.indexOf('=');
    if (at > 0) overrides[part.slice(0, at).trim()] = part.slice(at + 1).trim();
  }
  return { uuid, overrides };
}
