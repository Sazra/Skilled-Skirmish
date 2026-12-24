/**
 * Blutlinien (item type "bloodline"): an actor has 100% Blutlinienkapazität, shared between its Blutlinien. Each owned
 * Blutlinie carries its own share (system.share, 0-100, whole percent); whatever is left stays free and does nothing.
 *
 * - The attribute and skill bonuses of a line are given for 100% and count proportionally from 5% on. All fractions
 *   of one target are summed over every line and only then rounded: up (away from zero) as soon as one contributing
 *   line has at least 20%, otherwise down (the fraction is cut off).
 * - The abilities (and the Kampfstärke ratings) of a line only work from 20% on, in five tiers:
 *   20-39 = 1, 40-59 = 2, 60-79 = 3, 80-99 = 4, exactly 100 = 5.
 * - "@bloodlines" in formulas = the number of lines with at least 20%.
 * - A vampire's rank follows from the share of its vampire line (see vampireRank).
 *
 * Pure functions only (no Foundry access) so the rules can be tested directly.
 */

/** The whole capacity of an actor, in percent. */
export const BLOODLINE_CAPACITY = 100;
/** From this share on a line's abilities, ratings and "@bloodlines" count and its bonuses are rounded up. */
export const BLOODLINE_EFFECT_SHARE = 20;
/** From this share on a line's attribute/skill bonuses count (proportionally). */
export const BLOODLINE_BONUS_SHARE = 5;
/** The width of an ability tier, in percent. */
export const BLOODLINE_TIER_STEP = 20;
/** The number of ability tiers. */
export const BLOODLINE_TIERS = 5;

/**
 * Vampire ranks by the share of the vampire line, highest first. "general" is the unranked Vampir (from 20%).
 */
export const VAMPIRE_RANKS = Object.freeze([
  { rank: 'pure', min: 100 },
  { rank: 'ruler', min: 75 },
  { rank: 'count', min: 50 },
  { rank: 'baron', min: 25 },
  { rank: 'general', min: BLOODLINE_EFFECT_SHARE },
]);

/**
 * A share as a whole number between 0 and 100.
 * @param {number} value
 * @return {number}
 */
export function normalizeShare(value) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return 0;
  return Math.min(BLOODLINE_CAPACITY, Math.max(0, number));
}

/**
 * The tier (1-5) of a line's ability for a share, 0 below 20% (no effect).
 * @param {number} share
 * @param {number} [bonus=0]   Tiers on top for a line that has an effect (Hexenmeister), still at most 5.
 * @return {number}
 */
export function abilityTier(share, bonus = 0) {
  const value = normalizeShare(share);
  if (value < BLOODLINE_EFFECT_SHARE) return 0;
  return Math.min(BLOODLINE_TIERS, Math.floor(value / BLOODLINE_TIER_STEP) + Math.max(0, Number(bonus) || 0));
}

/**
 * Whether a line's abilities/ratings take effect.
 * @param {number} share
 * @return {boolean}
 */
export function hasEffect(share) {
  return normalizeShare(share) >= BLOODLINE_EFFECT_SHARE;
}

/**
 * The part of a line's maximum bonus a share gives, before rounding (0 below 5%).
 * @param {number} maxBonus   The bonus at 100%.
 * @param {number} share
 * @return {number}
 */
export function scaledFraction(maxBonus, share) {
  const value = normalizeShare(share);
  if (value < BLOODLINE_BONUS_SHARE) return 0;
  return (Number(maxBonus) || 0) * value / BLOODLINE_CAPACITY;
}

/**
 * The summed bonus for one target: the fractions of all lines added up and then rounded - away from zero if at least
 * one contributing line has 20% or more, otherwise toward zero.
 * @param {Array<{share: number, bonus: number}>} contributions   One per line and entry that names the target.
 * @return {number}
 */
export function sumScaledBonus(contributions) {
  let total = 0;
  let reached = false;
  for (const { share, bonus } of contributions) {
    const fraction = scaledFraction(bonus, share);
    if (!fraction) continue;
    total += fraction;
    if (hasEffect(share)) reached = true;
  }
  // Cut float noise (3 x 20% of 5 = 3.0000000000000004) before rounding.
  total = Math.round(total * 1e6) / 1e6;
  if (!total) return 0;
  if (!reached) return Math.trunc(total);
  return total > 0 ? Math.ceil(total) : Math.floor(total);
}

/**
 * The rounded bonus of a target over a set of Blutlinien items.
 * @param {Iterable<{type: string, name?: string, system: object}>} items   Any items; only type "bloodline" counts.
 * @param {"attributeBonuses"|"skillBonuses"} listName
 * @param {"attribute"|"skill"} keyName   The field of an entry that names the target.
 * @param {string} key   The attribute/skill key.
 * @return {number}
 */
export function computeBloodlineBonus(items, listName, keyName, key) {
  return sumScaledBonus(bloodlineContributions(items, listName, keyName, key));
}

/**
 * Every line's contribution to a target, for the sum and for tooltips.
 * @param {Iterable<{type: string, name?: string, system: object}>} items
 * @param {"attributeBonuses"|"skillBonuses"} listName
 * @param {"attribute"|"skill"} keyName
 * @param {string} key
 * @return {Array<{label: string, share: number, bonus: number, fraction: number}>}
 */
export function bloodlineContributions(items, listName, keyName, key) {
  const rows = [];
  for (const item of items) {
    if (item.type !== 'bloodline') continue;
    const share = normalizeShare(item.system?.share);
    if (share < BLOODLINE_BONUS_SHARE) continue;
    for (const entry of item.system?.[listName] ?? []) {
      if (entry[keyName] !== key || !entry.bonus) continue;
      rows.push({ label: item.name ?? '', share, bonus: entry.bonus, fraction: scaledFraction(entry.bonus, share) });
    }
  }
  return rows;
}

/**
 * The rounded skill-level bonuses of all Blutlinien items, per skill key.
 * @param {Iterable<{type: string, system: object}>} items
 * @return {Object<string, number>}
 */
export function computeBloodlineSkillTotals(items) {
  const keys = new Set();
  for (const item of items) {
    if (item.type !== 'bloodline') continue;
    for (const entry of item.system?.skillBonuses ?? []) if (entry.skill) keys.add(entry.skill);
  }
  const totals = {};
  for (const key of keys) {
    const bonus = computeBloodlineBonus(items, 'skillBonuses', 'skill', key);
    if (bonus) totals[key] = bonus;
  }
  return totals;
}

/**
 * The number of lines with an effect ("@bloodlines" in formulas).
 * @param {Iterable<{type: string, system: object}>} items
 * @return {number}
 */
export function countActiveBloodlines(items) {
  let count = 0;
  for (const item of items) if (item.type === 'bloodline' && hasEffect(item.system?.share)) count++;
  return count;
}

/**
 * The sum of all shares of an actor's Blutlinien.
 * @param {Iterable<{type: string, id?: string, system: object}>} items
 * @param {string} [exceptId]   Leave this item out (the one being changed).
 * @return {number}
 */
export function usedCapacity(items, exceptId = null) {
  let sum = 0;
  for (const item of items) {
    if (item.type !== 'bloodline' || (exceptId && item.id === exceptId)) continue;
    sum += normalizeShare(item.system?.share);
  }
  return sum;
}

/**
 * The highest share a line may get given the other lines of the actor.
 * @param {Iterable<{type: string, id?: string, system: object}>} items
 * @param {string} itemId
 * @return {number}
 */
export function maxShareFor(items, itemId) {
  return Math.max(0, BLOODLINE_CAPACITY - usedCapacity(items, itemId));
}

/**
 * A wanted share cut down to what still fits.
 * @param {number} wanted
 * @param {Iterable<{type: string, id?: string, system: object}>} items
 * @param {string} itemId
 * @return {number}
 */
export function clampShareToCapacity(wanted, items, itemId) {
  return Math.min(normalizeShare(wanted), maxShareFor(items, itemId));
}

/**
 * The rank a vampire line's share gives: "general" (20-24), "baron" (25-49), "count" (50-74), "ruler" (75-99),
 * "pure" (100); null below 20%.
 * @param {number} share
 * @return {"general"|"baron"|"count"|"ruler"|"pure"|null}
 */
export function vampireRank(share) {
  const value = normalizeShare(share);
  return VAMPIRE_RANKS.find(entry => value >= entry.min)?.rank ?? null;
}

/**
 * The rank of an actor's vampire line: the highest share over its Blutlinien flagged as vampire line, or null.
 * Only meant for an actor whose species is a Vampir (the caller checks that).
 * @param {Iterable<{type: string, system: object}>} items
 * @return {{rank: string|null, share: number}}
 */
export function actorVampireRank(items) {
  let share = 0;
  for (const item of items) {
    if (item.type === 'bloodline' && item.system?.vampireLine) share = Math.max(share, normalizeShare(item.system.share));
  }
  return { rank: vampireRank(share), share };
}

/**
 * Whether the vampire line's share reaches the minimum purity of the vampire species (Baron 25, Graf 50,
 * Herrscher 75, Reinblütig 100). A species without a minimum (0) always passes. Only checked, never enforced.
 * @param {number} minPurity   The species' minimum purity in percent (0 = not a rank-bound vampire).
 * @param {number} share       The share of the actor's vampire line.
 * @return {boolean}
 */
export function meetsMinimumPurity(minPurity, share) {
  return !(Number(minPurity) > 0) || normalizeShare(share) >= Number(minPurity);
}

/**
 * The text of a line's abilities for its current tier: the general text plus the text of the tier the share reaches.
 * Nothing below 20% (no effect).
 * @param {{system: {share: number, abilities: Array<{name: string, description: string, tiers: string[]}>}}} item
 * @return {Array<{name: string, description: string, tierText: string, tier: number}>}
 */
export function currentAbilityTexts(item, tierBonus = 0) {
  const tier = abilityTier(item.system?.share, tierBonus);
  if (!tier) return [];
  return (item.system?.abilities ?? [])
    .filter(ability => ability.name || ability.description || (ability.tiers ?? []).some(Boolean))
    .map(ability => ({
      name: ability.name ?? '', description: ability.description ?? '', tier, tierText: ability.tiers?.[tier - 1] ?? '',
    }));
}

/**
 * The groups of a comma-separated list, without blanks.
 * @param {string} value
 * @return {string[]}
 */
export function splitGroups(value) {
  return String(value ?? '').split(',').map(group => group.trim()).filter(Boolean);
}

/** Whether the first line excludes the group of the second one. */
function excludes(a, b) {
  const group = String(b.system.exclusiveGroup ?? '').trim();
  return !!group && splitGroups(a.system.incompatibleGroups).includes(group);
}

/**
 * The pairs of lines that cannot be combined: both have a share and either the same non-empty exclusive group (drakonisch/dämonisch)
 * or one of them lists the group of the other in incompatibleGroups.
 * @param {Iterable<{type: string, name?: string, system: object}>} items
 * @return {Array<[string, string]>}   The names of each conflicting pair.
 */
export function findExclusiveConflicts(items) {
  const lines = [...items].filter(item => item.type === 'bloodline' && normalizeShare(item.system?.share) > 0);
  const pairs = [];
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const [a, b] = [lines[i], lines[j]];
      const same = !!a.system.exclusiveGroup && a.system.exclusiveGroup === b.system.exclusiveGroup;
      if (same || excludes(a, b) || excludes(b, a)) pairs.push([a.name ?? '', b.name ?? '']);
    }
  }
  return pairs;
}

/**
 * The value of every keyed ability for the tier its line currently has: { felsschuppen: 13 } for a line at 60-79%
 * whose ability has key "felsschuppen" and tierValues 7,10,13,16,20. Lines below 20% give nothing. This is
 * "@bloodlineValues" in the formulas of the Active Effects (data/actor-base.mjs#getRollData).
 * @param {Iterable<{type: string, system: object}>} items
 * @return {Object<string, number>}
 */
export function bloodlineAbilityValues(items, tierBonus = 0) {
  const values = {};
  for (const item of items) {
    if (item.type !== 'bloodline') continue;
    const tier = abilityTier(item.system?.share, tierBonus);
    if (!tier) continue;
    for (const ability of item.system?.abilities ?? []) {
      if (!ability.key) continue;
      values[ability.key] = Number(ability.tierValues?.[tier - 1]) || 0;
    }
  }
  return values;
}

/**
 * Whether an Active Effect of a line's ability is switched off: the line has less than 20%, or the ability is an
 * active one that is not switched on.
 * @param {{system: {share: number, abilities: Array<{type: string, active: boolean}>}}} item   The Blutlinie that holds the effect.
 * @param {number|null} abilityIndex   The flag sksk.abilityIndex of the effect, if any.
 * @return {boolean}
 */
export function isBloodlineEffectSuppressed(item, abilityIndex, getCategories = null) {
  if (!hasEffect(item.system?.share)) return true;
  if (!Number.isInteger(abilityIndex)) return false;
  const ability = item.system?.abilities?.[abilityIndex];
  if (ability && (ability.category || ability.notCategory) && getCategories && !bloodlineMovementCategoryMatches(ability, getCategories())) return true;
  return ability?.type === 'active' && !ability.active;
}

/**
 * The movement bonus of a speed type over the Blutlinien (fixed values scaled by the share, rounded like the other
 * bonuses).
 * @param {Iterable<{type: string, name?: string, system: object}>} items
 * @param {string} movementType   A speed type or "all".
 * @return {number}
 */
export function computeBloodlineMovementBonus(items, movementType) {
  return computeBloodlineBonus(items, 'movementBonuses', 'movementType', movementType);
}

/**
 * Whether a movement entry of a Blutlinie holds for a creature with these creature categories (its category filter).
 * @param {{category?: string, notCategory?: string}} entry
 * @param {Set<string>} categories
 * @return {boolean}
 */
export function bloodlineMovementCategoryMatches(entry, categories) {
  if (entry.category && !categories.has(entry.category)) return false;
  if (entry.notCategory && categories.has(entry.notCategory)) return false;
  return true;
}

/**
 * Apply the movement rules that are not a plain addition (a speed equal to the walking speed times a factor, a value of its own,
 * a value per size category above Mittel): "atLeast" raises the speed to the value, "add" adds the value, "set" sets it (after all
 * the others). Changes the speeds in place.
 * @param {Object<string, number>} speeds
 * @param {Array<{movementType: string, bonus?: number, perSize?: number, source?: string, factor?: number, mode?: string}>} rules
 * @param {number} sizeSteps   Size categories above Mittel.
 */
export function applyBloodlineMovementRules(speeds, rules, sizeSteps = 0) {
  const walking = speeds.walking ?? 0;
  const valueOf = (rule, key) => {
    if (rule.source === 'walking') return Math.round(walking * (rule.factor ?? 1));
    if (rule.source === 'self') return Math.round((speeds[key] ?? 0) * (rule.factor ?? 1));
    if (rule.source === 'other') return Math.round((speeds[rule.sourceType] ?? 0) * (rule.factor ?? 1));
    return (rule.bonus ?? 0) + (rule.perSize ?? 0) * sizeSteps;
  };
  const apply = (rule) => {
    const keys = rule.movementType === 'all' ? Object.keys(speeds) : [rule.movementType];
    for (const key of keys) {
      if (!(key in speeds)) continue;
      const value = valueOf(rule, key);
      if (rule.mode === 'set') speeds[key] = value;
      else if (rule.mode === 'atLeast') speeds[key] = Math.max(speeds[key], value);
      else speeds[key] += value;
    }
  };
  for (const rule of rules) if (rule.mode !== 'set') apply(rule);
  for (const rule of rules) if (rule.mode === 'set') apply(rule);
}
