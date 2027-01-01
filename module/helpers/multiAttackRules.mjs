/**
 * Multiangriff and ammunition: several attacks with one weapon in one use, and the shots that are left for them.
 * Pure numbers (tests/multiattack-rules.test.mjs); helpers/weaponSeries.mjs does the Foundry side.
 */

/** The kinds of attack a weapon can make: one, always X, 1 to X chosen per use, or switched between 1 and X. */
export const MULTI_ATTACK_MODES = Object.freeze(['single', 'fixed', 'choice', 'toggle']);

/**
 * The setting that counts: the weapon's own, or - with "inherit" - its Weapon Model's.
 * @param {{mode?: string, count?: string, hitBonus?: number}} [own]   system.multiAttack of the weapon.
 * @param {object|null} [model]   The Weapon Model (multiAttackMode/multiAttackCount/multiAttackHitBonus).
 * @return {{mode: string, formula: string, hitBonus: number, inherited: boolean}}
 */
export function multiAttackSetting(own = {}, model = null) {
  const inherited = !own?.mode || own.mode === 'inherit';
  const source = inherited
    ? { mode: model?.multiAttackMode, count: model?.multiAttackCount, hitBonus: model?.multiAttackHitBonus }
    : own;
  const mode = MULTI_ATTACK_MODES.includes(source.mode) ? source.mode : 'single';
  return { mode, formula: String(source.count ?? '').trim(), hitBonus: Number(source.hitBonus) || 0, inherited };
}

/**
 * How many attacks a use makes, before magazine and ammunition limit it.
 * @param {object} use
 * @param {string} use.mode
 * @param {number} [use.max]       The evaluated X.
 * @param {boolean} [use.active]   "toggle": switched to the multi attack.
 * @param {number|null} [use.chosen]   "choice": the answer of the dialog.
 * @return {number}
 */
export function attackCount({ mode, max = 1, active = false, chosen = null }) {
  const most = Math.max(1, Math.floor(Number(max) || 1));
  if (mode === 'fixed') return most;
  if (mode === 'toggle') return active ? most : 1;
  if (mode === 'choice') return Math.min(most, Math.max(1, Math.floor(Number(chosen) || 1)));
  return 1;
}

/**
 * The attacks that can really be made with what is loaded and what is in the quiver.
 * @param {number} count
 * @param {{magazine?: number|null, stock?: number|null}} [limits]   null: no such limit.
 * @return {number}
 */
export function shotsPossible(count, { magazine = null, stock = null } = {}) {
  return Math.max(0, Math.min(count, magazine ?? count, stock ?? count));
}

/** count attacks over so many targets, as evenly as possible, the first targets take the rest. */
export function spreadEvenly(count, targets) {
  if (!(targets > 0)) return [];
  return Array.from({ length: targets }, (unused, index) => Math.floor(count / targets) + (index < count % targets ? 1 : 0));
}

/**
 * The target of every attack, from the number of attacks per target - all attacks on one target follow each other.
 * @param {number[]} perTarget
 * @param {number} [most]   No more attacks than this.
 * @return {number[]}   Indexes of the targets.
 */
export function attackTargets(perTarget, most = Infinity) {
  return perTarget.flatMap((number, index) => Array.from({ length: Math.max(0, Math.floor(Number(number) || 0)) }, () => index))
    .slice(0, most);
}
