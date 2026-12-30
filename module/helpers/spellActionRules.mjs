/**
 * The pure rules behind what a spell grants beyond its cast (helpers/spellActions.mjs, weaponEnchant.mjs): action costs,
 * size limits, the reach a weapon spell adds, target counts and halved Mana. No Foundry calls, so they can be tested.
 */

/** The size categories from smallest to largest (CONFIG.SKSK.sizeCategories). */
export const SIZE_ORDER = ['tiny', 'small', 'medium', 'large', 'huge', 'gigantic', 'titanic'];

const sizeRank = size => {
  const at = SIZE_ORDER.indexOf(size);
  return at < 0 ? SIZE_ORDER.indexOf('medium') : at;
};

/**
 * Whether a creature is too big for an entry.
 * @param {string} size   The creature's size category.
 * @param {string} maxSize   A category, "caster" or blank (no limit).
 * @param {string} [casterSize]
 * @return {boolean}
 */
export function exceedsSize(size, maxSize, casterSize = 'medium') {
  if (!maxSize) return false;
  return sizeRank(size) > sizeRank(maxSize === 'caster' ? casterSize : maxSize);
}

/** What an action costs a creature with this level in its "fast" skill. */
export function actionApCost(action, skillLevel = 0) {
  return action.fastSkill && skillLevel >= action.fastLevel ? action.fastApCost : action.apCost;
}

/**
 * The metres a weapon spell adds to a weapon: a percentage of its own range (rounded up), at least a minimum.
 * @param {number} base   Metres.
 * @param {number} percent
 * @param {number} minimum   Metres.
 * @return {number}
 */
export function enchantRangeBonus(base, percent, minimum) {
  if (!(percent > 0) && !(minimum > 0)) return 0;
  return Math.max(minimum || 0, Math.ceil((Number(base) || 0) * (percent || 0) / 100 - 1e-9));
}

/** "id=Label; id=Label" of a mode action. */
export function parseModes(text) {
  return String(text ?? '').split(';').map(part => part.split('=')).filter(([id, label]) => id?.trim() && label?.trim())
    .map(([id, label]) => ({ id: id.trim(), label: label.trim() }));
}

/** How many creatures a cast may affect (0 = the spell does not say). */
export function targetCount(limit, perOvercharge, overcharge) {
  if (!(limit > 0) && !(perOvercharge > 0)) return 0;
  return Math.max(1, limit || 0) + (perOvercharge || 0) * Math.max(0, overcharge || 0);
}

/** A share in percent of an amount, rounded up (a weapon spell on the body deals half). */
export function percentOf(amount, percent) {
  return Math.ceil(Math.max(0, amount) * Math.max(0, percent) / 100 - 1e-9);
}

/** The factor on the Mana cost from the halvings that apply (each one halves once). */
export function halvingFactor(...applies) {
  return applies.reduce((factor, on) => (on ? factor / 2 : factor), 1);
}
