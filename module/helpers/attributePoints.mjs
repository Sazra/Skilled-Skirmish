/**
 * Attribute points of a Character (level-up points): the attribute fields of the sheet hold the
 * START values (system.attributes.<key>.rawValue); on top of them come the points a player
 * distributes with the "+" button (system.attributes.<key>.levelPoints). How many points there are
 * to distribute:
 *
 *   available = earned - distributed - talent costs + legacy offset
 *
 * - earned: floor(level / 2), or what an ability replaces that with, plus the free points of
 *   abilities and the effect key system.attributePointsBonus (see data/attributePointRules.mjs).
 * - talent costs: every Talent slot a talent of its type fills costs one point. Slots: one each at
 *   level 6 / 12 / 18 / 24 (talent types level6 ... level24), from level 25 on one Mythisch slot per
 *   level. A slot that is not reached yet costs nothing, so a build can be planned ahead. Blutlinien
 *   and Bonustalente take no slot and cost nothing.
 * - legacy offset: set once for characters that existed before this mechanic, so they start with no
 *   points to distribute (see initializeAttributePoints).
 *
 * Abilities can also give points that may only go into some attributes (pools), fixed bonuses,
 * and a bonus for every distributed point - either to fixed attributes (automatic) or to one
 * attribute of a list (a choice the player makes with the "+" after distributing the point).
 *
 * A point may be put into an attribute up to its distribution cap (helpers/attributes.mjs#
 * computeAttributeDistributionCap) - above the CURRENT maximum it is kept but does not count yet.
 */

import { getReplacedTalentIds } from './talentReplacement.mjs';

/** Talent types that take a slot (and so cost a point), in slot order. */
export const TALENT_SLOT_TYPES = ['level6', 'level12', 'level18', 'level24', 'mythic'];

const SLOT_LEVELS = { level6: 6, level12: 12, level18: 18, level24: 24 };

/** NPC tab: the table lists the points up to this level. */
const MAX_PLAN_LEVEL = 30;

// What this module needs from helpers that import (indirectly) the data models - set by sksk.mjs
// (setAttributePointDeps) so no import cycle is created here.
const deps = { evaluateConditions: () => true, isAbilityAvailable: () => true, abilityTier: () => 1 };

/**
 * @param {{evaluateConditions: function, isAbilityAvailable: function}} functions
 */
export function setAttributePointDeps(functions) {
  Object.assign(deps, functions);
}

/**
 * How many slots of each talent type a character of this level has.
 * @param {number} level
 * @return {Object<string, number>}
 */
export function getTalentSlotCounts(level) {
  const counts = {};
  for (const [type, from] of Object.entries(SLOT_LEVELS)) counts[type] = level >= from ? 1 : 0;
  counts.mythic = Math.max(0, level - 24);
  return counts;
}

/**
 * Per slot type: the slots the level gives, the talents of that type the actor has and how many of
 * those fill a slot (and so cost a point).
 * @param {Actor} actor
 * @return {Array<{type: string, label: string, slots: number, owned: number, filled: number}>}
 */
export function getTalentSlotSummary(actor) {
  return computeTalentSlotRows(actor).map(row => ({ ...row, label: game.i18n.localize(CONFIG.SKSK.talentTypes[row.type]) }));
}

/**
 * getTalentSlotSummary without the labels (usable during data preparation). Replaced talents (helpers/talentReplacement.mjs) take no
 * slot; a Mythisch slot may also hold a normal talent: the talents beyond the slots of their own type fill free Mythisch slots.
 */
function computeTalentSlotRows(actor) {
  const level = actor.system.resources?.level?.value ?? 1;
  const slots = getTalentSlotCounts(level);
  const owned = Object.fromEntries(TALENT_SLOT_TYPES.map(type => [type, 0]));
  const replaced = getReplacedTalentIds(actor);
  for (const item of actor.items) {
    if (item.type === 'talent' && item.system.talentType in owned && !replaced.has(item.id)) owned[item.system.talentType]++;
  }
  const spill = TALENT_SLOT_TYPES.filter(type => type !== 'mythic').reduce((sum, type) => sum + Math.max(0, owned[type] - slots[type]), 0);
  return TALENT_SLOT_TYPES.map(type => {
    const count = type === 'mythic' ? owned[type] + spill : owned[type];
    return { type, slots: slots[type], owned: count, filled: Math.min(count, slots[type]) };
  });
}

const computeTalentCost = (actor) => computeTalentSlotRows(actor).reduce((sum, row) => sum + row.filled, 0);

/**
 * Evaluate a formula of an attribute point rule at a level ("L" = the level; may be negative).
 * @param {string} formula
 * @param {number} level
 * @return {number}   Whole number, 0 for a blank/invalid formula.
 */
function evaluateRuleFormula(formula, level) {
  const text = String(formula ?? '').trim();
  if (!text) return 0;
  try {
    const expression = text.replace(/\bL\b/g, '@lvl').replace(/\^/g, '**');
    const total = new Roll(expression, { lvl: level }).evaluateSync({ strict: false }).total;
    return Number.isFinite(total) ? Math.trunc(total) : 0;
  } catch (error) {
    return 0;
  }
}

/**
 * @typedef {object} PointRule
 * @property {string} id   Unique per rule (item, ability, rule index).
 * @property {string} name   The ability's name.
 * @property {"earned"|"perPoint"} kind
 * @property {"add"|"replace"} mode
 * @property {string} formula
 * @property {string[]} attributes   The checked attribute keys.
 * @property {boolean} choose
 */

/**
 * The attribute point rules of every ability that counts right now (chosen option, unlocked, its
 * conditions met). Conditions that look at derived attribute values may lag a preparation behind.
 * @param {Actor} actor
 * @return {PointRule[]}
 */
export function collectAttributePointRules(actor) {
  const rules = [];
  const attributeKeys = Object.keys(CONFIG.SKSK.attributes);
  const speciesAttributes = () => new Set([...actor.items].filter(item => item.type === 'species')
    .flatMap(item => (item.system.attributeBonuses ?? []).filter(bonus => bonus.bonus > 0).map(bonus => bonus.attribute)));
  const add = (item, label, name, list, tier = null) => {
    list.forEach((entry, n) => {
      const own = entry.speciesOnly ? speciesAttributes() : null;
      // No attribute in the list would mean "any attribute": without a Species there is nothing to raise.
      if (own && !own.size) return;
      rules.push({
        id: `${item.id}-${label}-${n}`, name, kind: entry.kind, mode: entry.mode,
        formula: tier === null ? entry.formula : String(entry.formula ?? '').replaceAll('@tier', String(tier)),
        attributes: attributeKeys.filter(key => (own ? own.has(key) : entry.attributes?.[key])), choose: !!entry.choose,
      });
    });
  };
  for (const item of actor.items) {
    if (item.type === 'class' || item.type === 'species') {
      (item.system.abilities ?? []).forEach((ability, index) => {
        if (!ability.attributePoints?.length) return;
        if (!deps.isAbilityAvailable(actor, item, index)) return;
        if (!deps.evaluateConditions(actor, ability.conditions)) return;
        add(item, index, ability.name || item.name, ability.attributePoints);
      });
    } else if (item.type === 'bloodline') {
      (item.system.abilities ?? []).forEach((ability, index) => {
        if (!ability.attributePoints?.length || !deps.isAbilityAvailable(actor, item, index)) return;
        add(item, index, ability.name || item.name, ability.attributePoints, deps.abilityTier(actor, item, ability));
      });
    } else if (item.type === 'talent') {
      const list = item.system.abilityAttributePoints;
      if (list?.length && deps.evaluateConditions(actor, item.system.abilityConditions)) add(item, 't', item.name, list);
    }
  }
  return rules;
}

const isPool = (rule) => rule.kind === 'earned' && rule.mode === 'add' && rule.attributes.length >= 2;
const isFixed = (rule) => rule.kind === 'earned' && rule.mode === 'add' && rule.attributes.length === 1;
const isFree = (rule) => rule.kind === 'earned' && rule.mode === 'add' && rule.attributes.length === 0;

/**
 * The free points earned at a level: floor(level / 2) or the highest "replace" formula, plus the
 * free extra points and the effect bonus. Points that may only go into certain attributes are
 * not included (see computeRestrictedAmounts).
 * @param {PointRule[]} rules
 * @param {number} level
 * @param {number} [effectBonus]
 * @return {number}
 */
export function computeEarnedAt(rules, level, effectBonus = 0) {
  const replaced = rules.filter(rule => rule.kind === 'earned' && rule.mode === 'replace')
    .map(rule => Math.max(0, evaluateRuleFormula(rule.formula, level)));
  let earned = replaced.length ? Math.max(...replaced) : Math.floor(level / 2);
  for (const rule of rules.filter(isFree)) earned += Math.max(0, evaluateRuleFormula(rule.formula, level));
  return Math.max(0, Math.floor(earned + (Number(effectBonus) || 0)));
}

/** The points of all restricted pools at a level (for the NPC table, where they are free). */
function computeRestrictedAmounts(rules, level) {
  return rules.filter(isPool).reduce((sum, rule) => sum + Math.max(0, evaluateRuleFormula(rule.formula, level)), 0);
}

const sumValues = (object) => Object.values(object ?? {}).reduce((sum, value) => sum + (Number(value) || 0), 0);

/**
 * Everything the rules of the abilities give right now: the pools of restricted points (with what
 * is spent), the fixed attribute bonuses (also the ones for every distributed point), and the
 * pending choices.
 * @param {Actor} actor
 * @param {PointRule[]} rules
 * @param {Object<string, number>} levelPoints   The distributed points per attribute.
 * @param {boolean} [withChoices]   false for an NPC (no choices to make).
 * @return {{level: number, earned: number, pools: object[], bonus: Object<string, number>, choices: object[], distributed: number, poolSpent: number}}
 */
function evaluateRules(actor, rules, levelPoints, withChoices = true) {
  const system = actor.system;
  const level = system.resources?.level?.value ?? 1;
  const earned = computeEarnedAt(rules, level, system.attributePointsBonus);
  const distributed = sumValues(levelPoints);
  const bonus = {};
  const addBonus = (key, amount) => { bonus[key] = (bonus[key] ?? 0) + amount; };

  const pools = [];
  for (const rule of rules) {
    if (isFixed(rule)) addBonus(rule.attributes[0], Math.max(0, evaluateRuleFormula(rule.formula, level)));
    else if (isPool(rule)) {
      const amount = Math.max(0, evaluateRuleFormula(rule.formula, level));
      const spentBy = system.attributePoints?.poolSpent?.[rule.id] ?? {};
      const spent = Math.min(amount, sumValues(spentBy));
      pools.push({ id: rule.id, name: rule.name, attributes: rule.attributes, amount, spent, remaining: amount - spent, spentBy });
    }
  }

  const choices = [];
  for (const rule of rules) {
    if (rule.kind !== 'perPoint' || !rule.attributes.length) continue;
    const amount = evaluateRuleFormula(rule.formula, level);
    if (!rule.choose) {
      for (const key of rule.attributes) addBonus(key, amount * distributed);
      continue;
    }
    const counts = system.attributePoints?.choices?.[rule.id] ?? {};
    for (const key of rule.attributes) addBonus(key, amount * (Number(counts[key]) || 0));
    if (!withChoices) continue;
    const made = sumValues(counts);
    choices.push({ id: rule.id, name: rule.name, attributes: rule.attributes, amount, counts, made, pending: Math.max(0, distributed - made) });
  }

  return { level, earned, pools, bonus, choices, distributed, poolSpent: pools.reduce((sum, pool) => sum + pool.spent, 0) };
}

/**
 * The attribute point pool of a Character.
 * @param {Actor} actor
 * @return {{earned: number, spent: number, talentCost: number, available: number, generalAvailable: number, generalRaw: number, state: object}}
 *   earned/available count the restricted pools too; generalAvailable is what may go anywhere; state is
 *   evaluateRules' result (plus generalAvailable).
 */
export function computeAttributePool(actor) {
  const system = actor.system;
  const levelPoints = Object.fromEntries(Object.keys(CONFIG.SKSK.attributes).map(key => [key, system.attributes?.[key]?.levelPoints ?? 0]));
  const rules = collectAttributePointRules(actor);
  const state = evaluateRules(actor, rules, levelPoints);
  const talentCost = computeTalentCost(actor);
  const offset = system.attributePoints?.legacyOffset ?? 0;
  const generalWithOffset = state.earned - (state.distributed - state.poolSpent) - talentCost + offset;
  // Until the legacy offset is set (a GM client does it once, see initializeAttributePoints) nothing is on offer.
  const initialized = !!system.attributePoints?.initialized;
  const generalAvailable = initialized ? generalWithOffset : 0;
  const poolsRemaining = initialized ? state.pools.reduce((sum, pool) => sum + pool.remaining, 0) : 0;
  state.generalAvailable = generalAvailable;
  return {
    earned: state.earned + state.pools.reduce((sum, pool) => sum + pool.amount, 0),
    spent: state.distributed,
    talentCost,
    available: generalAvailable + poolsRemaining,
    generalAvailable,
    generalRaw: state.earned - (state.distributed - state.poolSpent) - talentCost,
    state,
  };
}

/**
 * The points earned by level in total (free and restricted), at the actor's own level or a given one.
 * @param {Actor} actor
 * @param {number} [level]
 * @param {PointRule[]} [rules]
 * @return {number}
 */
export function getEarnedAttributePoints(actor, level = actor.system.resources?.level?.value ?? 1, rules = collectAttributePointRules(actor)) {
  return computeEarnedAt(rules, level, actor.system.attributePointsBonus) + computeRestrictedAmounts(rules, level);
}

/**
 * An NPC's attribute points: it earns them by level like a Character (the restricted points of
 * abilities count as free ones), Talent slots that its level has reached take points away (the
 * last ones), and the GM has planned where each point goes (system.attributePlan, one attribute
 * key per point, in order). The points below the level (and not taken by talents) are what the NPC
 * has - so a template scales with its level.
 * @param {Actor} actor
 * @return {{earned: number, talentCost: number, available: number, assigned: number, points: Object<string, number>, state: object}}
 */
export function computeNpcAttributePlan(actor) {
  const rules = collectAttributePointRules(actor);
  const earned = getEarnedAttributePoints(actor, undefined, rules);
  const talentCost = computeTalentCost(actor);
  const available = Math.max(0, earned - talentCost);
  const plan = actor.system.attributePlan ?? [];
  const points = {};
  let assigned = 0;
  for (let i = 0; i < available; i++) {
    const key = plan[i];
    if (!key || !(key in CONFIG.SKSK.attributes)) continue;
    points[key] = (points[key] ?? 0) + 1;
    assigned++;
  }
  const state = evaluateRules(actor, rules, points, false);
  return { earned, talentCost, available, assigned, points, state };
}

/**
 * The rows of the NPC tab: every point, the level it is unlocked at, where the GM put it and
 * whether it counts now (active), is taken by a Talent slot (talent) or its level is not reached (locked).
 * @param {Actor} actor
 * @return {Array<{n: number, index: number, level: number, attribute: string, status: string}>}
 */
export function getNpcPlanRows(actor) {
  const plan = actor.system.attributePlan ?? [];
  const rules = collectAttributePointRules(actor);
  const { earned, available } = computeNpcAttributePlan(actor);
  const total = getEarnedAttributePoints(actor, MAX_PLAN_LEVEL, rules);
  const rows = [];
  for (let n = 1; n <= total; n++) {
    let level = 1;
    while (level < MAX_PLAN_LEVEL && getEarnedAttributePoints(actor, level, rules) < n) level++;
    rows.push({
      n, index: n - 1, level, attribute: plan[n - 1] ?? '',
      status: n <= available ? 'active' : n <= earned ? 'talent' : 'locked',
    });
  }
  return rows;
}

/**
 * NPC tab: choose the attribute of one point.
 * @param {Actor} actor
 * @param {number} index
 * @param {string} attributeKey   '' = not assigned
 * @return {Promise<void>}
 */
export async function setAttributePlanEntry(actor, index, attributeKey) {
  const plan = [...(actor.system.attributePlan ?? [])];
  while (plan.length <= index) plan.push('');
  plan[index] = attributeKey;
  await actor.update({ 'system.attributePlan': plan });
}

const signed = (amount) => (amount > 0 ? `+${amount}` : String(amount));

/**
 * What the "+" next to each attribute looks like: shown while points are available, red while the
 * point would not count yet (the attribute is at its current maximum), greyed out at the distribution
 * cap. While a bonus for a distributed point is still to be put somewhere (choice), only the attributes
 * of that choice show a "+" (choice).
 * @param {Actor} actor
 * @return {Object<string, {show: boolean, enabled: boolean, over: boolean, choice: boolean, tooltip: string}>}
 */
export function getAttributePointButtons(actor) {
  const buttons = {};
  if (actor.type !== 'character' || !actor.isOwner) return buttons;
  const state = actor.system.attributeRuleState;
  if (!state) return buttons;

  const pending = state.choices.find(choice => choice.pending > 0 && choice.attributes.length);
  if (pending) {
    for (const key of pending.attributes) {
      buttons[key] = {
        show: true, enabled: true, over: false, choice: true,
        tooltip: game.i18n.format('SKSK.AttributePoints.Choose', {
          name: pending.name, amount: signed(pending.amount), attribute: game.i18n.localize(CONFIG.SKSK.attributes[key]),
        }),
      };
    }
    return buttons;
  }

  const general = state.generalAvailable;
  for (const key of Object.keys(CONFIG.SKSK.attributes)) {
    const pool = state.pools.find(entry => entry.remaining > 0 && entry.attributes.includes(key));
    if (general <= 0 && !pool) continue;
    const attribute = actor.system.attributes[key];
    const enabled = attribute.totalUnclamped < attribute.distributionCap;
    const over = attribute.totalUnclamped >= attribute.max;
    let tooltip = pool
      ? game.i18n.format('SKSK.AttributePoints.AddPool', { name: pool.name, remaining: pool.remaining })
      : game.i18n.format('SKSK.AttributePoints.Add', { available: general });
    if (!enabled) tooltip = game.i18n.format('SKSK.AttributePoints.CapReached', { cap: attribute.distributionCap });
    else if (over) tooltip += ` - ${game.i18n.format('SKSK.AttributePoints.OverMax', { max: attribute.max })}`;
    buttons[key] = { show: true, enabled, over, choice: false, tooltip };
  }
  return buttons;
}

/**
 * The "+" next to an attribute: first a pending choice (a bonus for a distributed point) is
 * resolved, otherwise one available point is put into the attribute (a pool of restricted points
 * that includes it is used up before the free points).
 * @param {Actor} actor
 * @param {string} attributeKey
 * @return {Promise<void>}
 */
export async function addAttributePoint(actor, attributeKey) {
  if (actor.type !== 'character' || !actor.isOwner) return;
  const attribute = actor.system.attributes?.[attributeKey];
  const state = actor.system.attributeRuleState;
  if (!attribute || !state) return;

  const pending = state.choices.find(choice => choice.pending > 0 && choice.attributes.length);
  if (pending) {
    if (!pending.attributes.includes(attributeKey)) return;
    await actor.update({ [`system.attributePoints.choices.${pending.id}.${attributeKey}`]: (Number(pending.counts[attributeKey]) || 0) + 1 });
    return;
  }

  const pool = state.pools.find(entry => entry.remaining > 0 && entry.attributes.includes(attributeKey));
  if (!pool && state.generalAvailable <= 0) return;
  if (attribute.totalUnclamped >= attribute.distributionCap) {
    ui.notifications.warn(game.i18n.format('SKSK.AttributePoints.CapReached', { cap: attribute.distributionCap }));
    return;
  }
  const update = { [`system.attributes.${attributeKey}.levelPoints`]: attribute.levelPoints + 1 };
  if (pool) update[`system.attributePoints.poolSpent.${pool.id}.${attributeKey}`] = (Number(pool.spentBy[attributeKey]) || 0) + 1;
  await actor.update(update);
}

/**
 * GM tab: take back the distributed points - of one attribute, or of all (with the choices and
 * pool points that went with them).
 * @param {Actor} actor
 * @param {string|null} [attributeKey]
 * @return {Promise<void>}
 */
export async function resetAttributePoints(actor, attributeKey = null) {
  const keys = attributeKey ? [attributeKey] : Object.keys(CONFIG.SKSK.attributes);
  const update = {};
  for (const key of keys) {
    if ((actor.system.attributes?.[key]?.levelPoints ?? 0) !== 0) update[`system.attributes.${key}.levelPoints`] = 0;
  }
  if (attributeKey) {
    for (const field of ['poolSpent', 'choices']) {
      for (const [id, counts] of Object.entries(actor.system.attributePoints?.[field] ?? {})) {
        if (attributeKey in counts) update[`system.attributePoints.${field}.${id}.-=${attributeKey}`] = null;
      }
    }
  } else {
    update['system.attributePoints.==poolSpent'] = {};
    update['system.attributePoints.==choices'] = {};
  }
  if (Object.keys(update).length) await actor.update(update);
}

/**
 * Sets up the points of a Character that does not have them yet: the offset makes the pool exactly
 * 0 right now, so an existing character keeps its attributes as they are and only earns points
 * from here on. For a new character (level 1) the offset is 0.
 * @param {Actor} actor
 * @return {Promise<void>}
 */
export async function initializeAttributePoints(actor) {
  if (actor.type !== 'character' || actor.system.attributePoints?.initialized) return;
  const { generalRaw } = computeAttributePool(actor);
  await actor.update({
    'system.attributePoints.initialized': true,
    'system.attributePoints.legacyOffset': -generalRaw,
  });
}

/** One-time setup of every Character that has no points set up yet (GM client, on ready). */
export async function initializeAllAttributePoints() {
  if (!game.user.isGM) return;
  for (const actor of game.actors) await initializeAttributePoints(actor);
}

/**
 * The start value cannot be above the current maximum (Character sheet input).
 * @param {Actor} actor
 * @param {string} attributeKey
 * @param {number} value
 * @return {number}
 */
export function clampStartValue(actor, attributeKey, value) {
  const max = actor.system.attributes?.[attributeKey]?.max ?? Infinity;
  return Math.max(0, Math.min(value, max));
}
