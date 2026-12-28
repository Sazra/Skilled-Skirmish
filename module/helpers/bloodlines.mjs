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
 * - A vampire's rank comes from its species (species.system.vampireRank). The share of its vampire line is only the
 *   Blutreinheit, which should reach the rank's minimum (purityWarning). For a vampire line the rank is the ability
 *   tier, and its rank bonuses count in full; a creature that is no vampire gets the "general" tier and the general
 *   skill bonuses (no attribute bonuses) by the normal share rule.
 *
 * Pure functions only (no Foundry access) so the rules can be tested directly.
 */
import { getShape } from './shapeRules.mjs';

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
 * Vampire ranks, highest first: the minimum Blutreinheit (share of the vampire line) and the ability tier of the rank.
 * "general" is the unranked Vampir.
 */
export const VAMPIRE_RANKS = Object.freeze([
  { rank: 'pure', min: 100, tier: 5 },
  { rank: 'ruler', min: 75, tier: 4 },
  { rank: 'count', min: 50, tier: 3 },
  { rank: 'baron', min: 25, tier: 2 },
  { rank: 'general', min: BLOODLINE_EFFECT_SHARE, tier: 1 },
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
 * Whether the owner has one of these Classes ("classes" of a bonus entry, comma separated names); blank = yes.
 * @param {Array<{type: string, name?: string}>} items   All items of the owner.
 * @param {string} [classes]
 * @return {boolean}
 */
export function ownerHasClass(items, classes) {
  const names = String(classes ?? '').split(',').map(name => name.trim().toLowerCase()).filter(Boolean);
  return !names.length || items.some(item => item.type === 'class' && names.includes(String(item.name ?? '').trim().toLowerCase()));
}

/**
 * Whether the owner has a Species whose name starts with one of these (comma separated; "Dryaden" also "Dryaden (Fey)").
 * @param {Iterable<{type: string, name?: string}>} items
 * @param {string} species
 * @return {boolean}
 */
export function ownerHasSpecies(items, species) {
  const names = String(species ?? '').split(',').map(name => name.trim().toLowerCase()).filter(Boolean);
  return [...items].some(item => item.type === 'species' && names.some(name => String(item.name ?? '').toLowerCase().startsWith(name)));
}

/**
 * How many times the Constitution and Health parts of the maximum Life count through the lines ("lifeFactors").
 * @param {Array<{type: string, name?: string, system: object}>} items   All items of the owner.
 * @param {number} grade   The owner's blood grade.
 * @return {{con: number, health: number}}
 */
export function bloodlineLifeFactors(items, grade) {
  const list = [...items];
  const factors = { con: 1, health: 1 };
  for (const item of list) {
    if (item.type !== 'bloodline' || !hasEffect(item.system.share)) continue;
    for (const entry of item.system.lifeFactors ?? []) {
      if (!(entry.source in factors) || grade < (entry.minGrade ?? 0) || !ownerHasClass(list, entry.classes)) continue;
      factors[entry.source] = Math.max(factors[entry.source], Number(entry.factor) || 1);
    }
  }
  return factors;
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
  const list = [...items];
  const rankType = listName === 'attributeBonuses' ? 'attribute' : listName === 'skillBonuses' ? 'skill' : null;
  const rows = [];
  const add = (item, share, bonus, rank = '') => rows.push({ label: item.name ?? '', share, bonus, fraction: scaledFraction(bonus, share), ...(rank ? { rank } : {}) });
  for (const item of list) {
    if (item.type !== 'bloodline') continue;
    const share = normalizeShare(item.system?.share);
    if (share < BLOODLINE_BONUS_SHARE) continue;
    for (const entry of item.system?.[listName] ?? []) {
      if (entry[keyName] !== key || !entry.bonus || !ownerHasClass(list, entry.classes)) continue;
      add(item, share, entry.bonus);
    }
    if (!rankType) continue;
    for (const entry of lineRankBonuses(item, list)) {
      if (entry.type === rankType && entry.key === key) add(item, entry.share, entry.bonus, entry.rank);
    }
  }
  return rows;
}

/**
 * How the points of a bonus entry fall on its keys. One key: the whole bonus. Several keys ("str,dex"): the owner's
 * pick. With targets 0/1 the whole bonus goes to picks[choice].selected; with more targets the owner's points
 * (picks[choice][key]) count, at most "max" per key, at most "targets" keys and at most the bonus in total.
 * @param {{keys: string, bonus: number, max?: number, targets?: number, choice?: string}} entry
 * @param {object} [picks]   system.picks of the owned line.
 * @return {Array<{key: string, points: number}>}
 */
export function allocateChoice(entry, picks = {}) {
  const keys = splitGroups(entry.keys);
  const bonus = Number(entry.bonus) || 0;
  if (!bonus || !keys.length) return [];
  if (entry.each) return allocateEach(entry, keys, bonus, picks);
  if (keys.length === 1) return [{ key: keys[0], points: bonus }];
  const chosen = picks?.[entry.choice] ?? {};
  if ((entry.targets ?? 0) <= 1) return keys.includes(chosen.selected) ? [{ key: chosen.selected, points: bonus }] : [];
  const perKey = entry.max > 0 ? entry.max : bonus;
  const result = [];
  let left = bonus;
  for (const key of keys) {
    const points = Math.min(Math.max(0, Math.floor(Number(chosen[key]) || 0)), perKey, left);
    if (!points || result.length >= entry.targets) continue;
    result.push({ key, points });
    left -= points;
  }
  return result;
}

/**
 * "each" entries (Göttliche Suche): the owner picks up to `targets` different skills (picks[choice].p1, p2, ...) and
 * each of them gets the whole bonus. Keys "learnable"/"known" allow every skill (the sheet only offers the fitting
 * ones at the time of the choice; a stored pick stays).
 */
function allocateEach(entry, keys, bonus, picks) {
  const chosen = picks?.[entry.choice] ?? {};
  const open = keys.some(key => OPEN_CHOICE_KEYS.includes(key));
  const result = [];
  for (let slot = 1; slot <= Math.max(1, entry.targets ?? 1); slot++) {
    const key = chosen[`p${slot}`];
    if (!key || (!open && !keys.includes(key)) || result.some(row => row.key === key)) continue;
    result.push({ key, points: bonus });
  }
  return result;
}

/** Keys of an "each" entry that stand for a set of skills instead of one. */
export const OPEN_CHOICE_KEYS = Object.freeze(['learnable', 'known']);

/** Bonus types of a rank bonus that add to the Fertigkeitspunkte gain instead of a level. */
export const FP_BONUS_TYPES = Object.freeze(['fpExtra', 'fpPercent']);

/**
 * How far the blood of an actor is strengthened: 0 not at all, 1 Starkes Blut, 2 Geerbte Macht, 3 Meister der
 * Blutlinien ("@bloodGrade" in formulas, minGrade/maxGrade of a rank bonus).
 * @param {number} [extraCharges]   system.bloodlineExtraCharges (Starkes Blut).
 * @param {{chargeFactor?: number}} [boost]   system.bloodlineBoost (Hexer/Hexenmeister).
 * @return {0|1|2|3}
 */
export function bloodGrade(extraCharges = 0, boost = null) {
  const factor = Number(boost?.chargeFactor) || 1;
  if (factor >= 5) return 3;
  if (factor >= 3) return 2;
  return Number(extraCharges) > 0 ? 1 : 0;
}

/**
 * The skills an actor of this level cannot newly learn (table "Alternative Formen für Stats"): from level 1 up to
 * `upTo` the listed skills, and up to level 3 every skill with only 5 levels.
 */
const NOT_LEARNABLE = Object.freeze([
  { upTo: 3, keys: ['space', 'time', 'blood', 'divination', 'dark', 'bardic', 'magicControl', 'summoning', 'sourceBound', 'etherBound', 'healer'], fiveStep: true },
  { upTo: 5, keys: ['space', 'time', 'blood', 'dark', 'divination', 'enchanting', 'sourceBound', 'etherBound', 'ritualism', 'luck'] },
  { upTo: 8, keys: ['space', 'time', 'blood', 'dark', 'divination', 'sourceBound', 'etherBound'] },
  { upTo: 11, keys: ['space', 'time', 'blood', 'sourceBound', 'etherBound'] },
  { upTo: Infinity, keys: ['sourceBound', 'etherBound'] },
]);

/**
 * Whether a creature of this level can newly learn the skill.
 * @param {string} key
 * @param {number} maxLevel   The skill's highest level.
 * @param {number} level      The creature's level.
 * @return {boolean}
 */
export function isLearnableAtLevel(key, maxLevel, level) {
  const row = NOT_LEARNABLE.find(entry => (Number(level) || 0) <= entry.upTo);
  return !row.keys.includes(key) && !(row.fiveStep && maxLevel === 5);
}

/**
 * The rank and variant bonuses (system.rankBonuses) of one line that count for this owner. An entry without a rank
 * counts like the normal bonus lists. An entry of a rank counts from 20% share: for a vampire only the one of its own
 * rank, in full; for anyone else only the "general" skill entries, by the share. An entry with minGrade/maxGrade only
 * counts while the owner's blood grade is in that range; the Fertigkeitspunkte types count in full from 20% share.
 * @param {{type: string, system: object}} item
 * @param {Iterable<{type: string, system: object}>} items   All items of the owner (the species gives the rank).
 * @return {Array<{type: "attribute"|"skill"|"fpExtra"|"fpPercent", key: string, bonus: number, share: number}>}
 */
export function lineRankBonuses(item, items) {
  const share = normalizeShare(item.system?.share);
  const entries = item.system?.rankBonuses ?? [];
  if (share < BLOODLINE_BONUS_SHARE || !entries.length) return [];
  const vampire = !!speciesVampireRank(items);
  const grade = bloodGrade(item.actor?.system?.bloodlineExtraCharges, item.actor?.system?.bloodlineBoost);
  const result = [];
  for (const entry of entries) {
    if (entry.variant && entry.variant !== item.system.variant) continue;
    if (grade < (entry.minGrade ?? 0) || grade > (entry.maxGrade ?? 3)) continue;
    if (FP_BONUS_TYPES.includes(entry.type) && !hasEffect(share)) continue;
    let counted = share;
    let rank = '';
    if (entry.rank) {
      if (!item.system.vampireLine || !hasEffect(share)) continue;
      if (vampire) {
        if (entry.rank !== effectiveRank(item, items)) continue;
        counted = BLOODLINE_CAPACITY;
        rank = entry.rank;
      } else if (entry.rank !== 'general' || entry.type === 'attribute') continue;
    }
    for (const { key, points } of allocateChoice(entry, item.system.picks)) {
      result.push({ type: entry.type, key, bonus: points, share: counted, rank });
    }
  }
  return result;
}

/**
 * The rounded skill-level bonuses of all Blutlinien items, per skill key.
 * @param {Iterable<{type: string, system: object}>} items
 * @return {Object<string, number>}
 */
export function computeBloodlineSkillTotals(items) {
  const list = [...items];
  const keys = new Set();
  for (const item of list) {
    if (item.type !== 'bloodline') continue;
    for (const entry of item.system?.skillBonuses ?? []) if (entry.skill) keys.add(entry.skill);
    for (const row of lineRankBonuses(item, list)) if (row.type === 'skill') keys.add(row.key);
  }
  const totals = {};
  for (const key of keys) {
    const bonus = computeBloodlineBonus(list, 'skillBonuses', 'skill', key);
    if (bonus) totals[key] = bonus;
  }
  for (const [key, bonus] of Object.entries(computeElementBonuses(list))) totals[key] = (totals[key] ?? 0) + bonus;
  return totals;
}

/** The elements a line can stand for: each has a resistance "<element>Resistance". */
export const BLOODLINE_ELEMENTS = Object.freeze([
  'fire', 'water', 'earth', 'air', 'light', 'dark', 'life', 'death', 'nature', 'mental', 'cold', 'heat', 'ice', 'electricity', 'poison', 'acid',
]);

/**
 * The elements of a line, read from its skill bonuses: the magic school of an element or its resistance.
 * @param {{system: {skillBonuses?: Array<{skill: string}>}}} item
 * @return {string[]}
 */
export function lineElements(item) {
  const found = (item.system?.skillBonuses ?? []).map(entry => String(entry.skill ?? '').replace(/Resistance$/, ''))
    .filter(element => BLOODLINE_ELEMENTS.includes(element));
  return [...new Set(found)];
}

/**
 * The resistance levels the abilities with "elementBonus" give against the elements of the owner's lines of an origin.
 * @param {Iterable<{type: string, actor?: object, system: object}>} items
 * @return {Object<string, number>}   Skill key to levels.
 */
export function computeElementBonuses(items) {
  const list = [...items];
  const totals = {};
  for (const item of list) {
    if (item.type !== 'bloodline' || !hasEffect(item.system?.share)) continue;
    const actor = item.actor;
    for (const ability of item.system?.abilities ?? []) {
      const rule = ability.elementBonus;
      if (!rule?.from) continue;
      const tier = lineTier(item, list, actor?.system?.bloodlineBoost?.tier);
      if (!abilityApplies(ability, item, list, tier) || isAbilityRunning(actor, ability.notWhile)) continue;
      const from = rule.from.trim().toLowerCase();
      const elements = new Set(list.filter(other => other.type === 'bloodline' && normalizeShare(other.system?.share) >= BLOODLINE_BONUS_SHARE
        && splitGroups(other.system.origin).some(origin => origin.toLowerCase() === from)).flatMap(lineElements));
      const amount = Number((elements.size === 1 ? rule.single : rule.values)?.[tier - 1]) || 0;
      if (!amount) continue;
      for (const element of elements) totals[`${element}Resistance`] = (totals[`${element}Resistance`] ?? 0) + amount;
    }
  }
  return totals;
}

/**
 * Whether the actor's ability of this name is running: a shape it started or its self effect.
 * @param {Actor|null|undefined} actor
 * @param {string} [name]
 * @return {boolean}
 */
export function isAbilityRunning(actor, name) {
  if (!actor || !name) return false;
  const [itemId, index] = String(getShape(actor)?.abilityKey ?? '').split(':');
  if (itemId && actor.items?.get?.(itemId)?.system?.abilities?.[Number(index)]?.name === name) return true;
  // An ability that is switched on (Rasende Wut).
  if ([...(actor.items ?? [])].some(item => (item.system?.abilities ?? []).some(entry => entry.name === name && entry.type === 'active' && entry.active))) return true;
  return [...(actor.effects ?? [])].some(effect => !effect.disabled && effect.flags?.sksk?.selfEffect?.origin?.endsWith(`#${name}`));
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
 * The rank a vampire line's share would be enough for: "general" (20-24), "baron" (25-49), "count" (50-74),
 * "ruler" (75-99), "pure" (100); null below 20%.
 * @param {number} share
 * @return {"general"|"baron"|"count"|"ruler"|"pure"|null}
 */
export function vampireRank(share) {
  const value = normalizeShare(share);
  return VAMPIRE_RANKS.find(entry => value >= entry.min)?.rank ?? null;
}

/** The ability tier (1-5) of a vampire rank, 0 for none. */
export function rankTier(rank) {
  return VAMPIRE_RANKS.find(entry => entry.rank === rank)?.tier ?? 0;
}

/**
 * The vampire rank the actor's species gives (the highest of them), null for a creature that is no vampire.
 * @param {Iterable<{type: string, system: object}>} items
 * @return {string|null}
 */
export function speciesVampireRank(items) {
  let best = null;
  for (const item of items ?? []) {
    if (item.type === 'species' && rankTier(item.system?.vampireRank) > rankTier(best)) best = item.system.vampireRank;
  }
  return best;
}

/**
 * The rank a line works with: the owner's species rank, at most the line's maxRank (Mischblut: Baron); "general" for
 * a creature that is no vampire.
 * @return {string}
 */
export function effectiveRank(item, items) {
  const own = speciesVampireRank(items);
  if (!own) return 'general';
  const max = item.system?.maxRank;
  return max && rankTier(max) < rankTier(own) ? max : own;
}

/**
 * The ability tier of an owned line: by its share, for a vampire line by the rank. 0 below 20%.
 * @param {{system: {share: number, vampireLine?: boolean, maxRank?: string}}} item
 * @param {Iterable<{type: string, system: object}>} items   All items of the owner.
 * @param {number} [bonus=0]   Tiers on top (Hexenmeister), still within the line's maximum.
 * @return {number}
 */
export function lineTier(item, items = [], bonus = 0) {
  if (!hasEffect(item.system?.share)) return 0;
  if (!item.system.vampireLine) return abilityTier(item.system.share, bonus);
  const cap = rankTier(item.system.maxRank) || BLOODLINE_TIERS;
  return Math.min(cap, rankTier(effectiveRank(item, items)) + Math.max(0, Number(bonus) || 0));
}

/**
 * Whether an ability of a line counts for this owner: its audience (only vampires / only others), its variant and its
 * tier range.
 * @param {{audience?: string, variant?: string, minTier?: number, maxTier?: number}} ability
 * @param {{system: {variant?: string}}} item
 * @param {Iterable<{type: string, system: object}>} items
 * @param {number} [tier=0]   The line's tier; 0 = do not check the tier range.
 * @return {boolean}
 */
export function abilityApplies(ability, item, items, tier = 0) {
  if (ability.audience === 'vampire' && !speciesVampireRank(items)) return false;
  if (ability.audience === 'nonVampire' && speciesVampireRank(items)) return false;
  if (ability.species && !ownerHasSpecies(items, ability.species)) return false;
  if (ability.notSpecies && ownerHasSpecies(items, ability.notSpecies)) return false;
  if (ability.variant && ability.variant !== item.system?.variant) return false;
  if (tier && ((ability.minTier || 1) > tier || (ability.maxTier || BLOODLINE_TIERS) < tier)) return false;
  return true;
}

/**
 * The share of a pooled ability (Schicksal der Zwölf): the shares of all lines that have one of this name, added up.
 * @param {Iterable<{type: string, system: object}>} items
 * @param {string} name
 * @return {number}
 */
export function pooledShare(items, name) {
  let sum = 0;
  for (const item of items) if (pooledIndex(item, name) >= 0) sum += normalizeShare(item.system.share);
  return Math.min(BLOODLINE_CAPACITY, sum);
}

/** The line that carries the effects of a pooled ability (the one with the highest share), so they count only once. */
export function pooledHolder(items, name) {
  let holder = null;
  for (const item of items) {
    if (pooledIndex(item, name) < 0 || !normalizeShare(item.system.share)) continue;
    if (!holder || normalizeShare(item.system.share) > normalizeShare(holder.system.share)) holder = item;
  }
  return holder;
}

function pooledIndex(item, name) {
  if (item.type !== 'bloodline') return -1;
  return (item.system.abilities ?? []).findIndex(ability => ability.pooled && ability.name === name);
}

/**
 * The tier of one ability of a line: the line's tier, or for a pooled ability the tier of the summed shares.
 * @return {number}   0 = the ability has no effect.
 */
export function abilityLineTier(item, ability, items, bonus = 0) {
  return ability?.pooled ? abilityTier(pooledShare(items, ability.name), bonus) : lineTier(item, items, bonus);
}

/**
 * The Blutreinheit of an actor: the highest share over its vampire lines.
 * @param {Iterable<{type: string, system: object}>} items
 * @return {number}
 */
export function vampirePurity(items) {
  let share = 0;
  for (const item of items) {
    if (item.type === 'bloodline' && item.system?.vampireLine) share = Math.max(share, normalizeShare(item.system.share));
  }
  return share;
}

/**
 * A vampire whose Blutreinheit is below the minimum of its species rank (only shown, never enforced).
 * @param {Iterable<{type: string, system: object}>} items
 * @return {{rank: string, min: number, purity: number}|null}
 */
export function purityWarning(items) {
  const list = [...items];
  const rank = speciesVampireRank(list);
  if (!rank) return null;
  const { min } = VAMPIRE_RANKS.find(entry => entry.rank === rank);
  const purity = vampirePurity(list);
  return meetsMinimumPurity(min, purity) ? null : { rank, min, purity };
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
export function currentAbilityTexts(item, tierBonus = 0, items = []) {
  return (item.system?.abilities ?? []).flatMap((ability) => {
    const tier = abilityLineTier(item, ability, items, tierBonus);
    if (!tier || !abilityApplies(ability, item, items, tier)) return [];
    if (!ability.name && !ability.description && !(ability.tiers ?? []).some(Boolean)) return [];
    return [{ name: ability.name ?? '', description: ability.description ?? '', tier, tierText: ability.tiers?.[tier - 1] ?? '' }];
  });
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
  const list = [...items];
  const values = {};
  for (const item of list) {
    if (item.type !== 'bloodline') continue;
    for (const ability of item.system?.abilities ?? []) {
      const tier = abilityLineTier(item, ability, list, tierBonus);
      if (!tier) continue;
      if (ability.key) values[ability.key] = Number(ability.tierValues?.[tier - 1]) || 0;
      // Further numbers of the same ability (extraValues): duration, AP, a second bonus ...
      for (const extra of ability.extraValues ?? []) {
        if (extra.key) values[extra.key] = Number(extra.values?.[tier - 1]) || 0;
      }
    }
  }
  return values;
}

/**
 * Whether a movement entry counts now: one tied to an ability (abilityKey) only while that ability is switched on.
 * @param {{abilityKey?: string}} entry
 * @param {{system: object}} item
 * @return {boolean}
 */
export function movementEntryActive(entry, item) {
  const grade = bloodGrade(item.actor?.system?.bloodlineExtraCharges, item.actor?.system?.bloodlineBoost);
  if (grade < (entry.minGrade ?? 0) || grade > (entry.maxGrade ?? 3)) return false;
  if (!entry.abilityKey) return true;
  const off = entry.abilityKey.startsWith('!');
  const key = off ? entry.abilityKey.slice(1) : entry.abilityKey;
  const on = (item.system?.abilities ?? []).some(ability => ability.key === key && ability.active);
  return off ? !on : on;
}

/**
 * Whether an Active Effect of a line's ability is switched off: the line has less than 20%, or the ability is an
 * active one that is not switched on.
 * @param {{system: {share: number, abilities: Array<{type: string, active: boolean}>}}} item   The Blutlinie that holds the effect.
 * @param {number|null} abilityIndex   The flag sksk.abilityIndex of the effect, if any.
 * @return {boolean}
 */
export function isBloodlineEffectSuppressed(item, abilityIndex, getCategories = null) {
  const ability = Number.isInteger(abilityIndex) ? item.system?.abilities?.[abilityIndex] : null;
  const items = item.actor?.items ?? [];
  if (ability?.pooled) {
    if (!hasEffect(pooledShare(items, ability.name)) || pooledHolder(items, ability.name) !== item) return true;
  } else if (!hasEffect(item.system?.share)) return true;
  if (!Number.isInteger(abilityIndex)) return false;
  if (ability && !abilityApplies(ability, item, items, abilityLineTier(item, ability, items, item.actor?.system?.bloodlineBoost?.tier))) return true;
  if (ability && isAbilityRunning(item.actor, ability.notWhile)) return true;
  if (ability?.whileAbility && !ability.whileAbility.split(',').some(name => isAbilityRunning(item.actor, name.trim()))) return true;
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
  const fullValue = (rule, key) => {
    if (rule.source === 'walking') return walking * (rule.factor ?? 1);
    if (rule.source === 'self') return (speeds[key] ?? 0) * (rule.factor ?? 1);
    if (rule.source === 'other') return (speeds[rule.sourceType] ?? 0) * (rule.factor ?? 1);
    return (rule.bonus ?? 0) + (rule.perSize ?? 0) * sizeSteps;
  };
  // "byShare": the share's part of the value, rounded like the other bonuses of a line.
  const valueOf = (rule, key) => (rule.byShare
    ? sumScaledBonus([{ share: rule.share, bonus: fullValue(rule, key) }])
    : Math.round(fullValue(rule, key)));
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
