/**
 * Attribute points of a Character (level-up points): the attribute fields of the sheet hold the
 * START values (system.attributes.<key>.rawValue); on top of them come the points a player
 * distributes with the "+" button (system.attributes.<key>.levelPoints). How many points there are
 * to distribute:
 *
 *   available = earned - distributed - talent costs + legacy offset
 *
 * - earned: floor(level / 2) (plus bonuses, see getEarnedAttributePoints).
 * - talent costs: every Talent slot a talent of its type fills costs one point. Slots: one each at
 *   level 6 / 12 / 18 / 24 (talent types level6 ... level24), from level 25 on one Mythisch slot per
 *   level. A slot that is not reached yet costs nothing, so a build can be planned ahead. Blutlinien
 *   and Bonustalente take no slot and cost nothing.
 * - legacy offset: set once for characters that existed before this mechanic, so they start with no
 *   points to distribute (see initializeAttributePoints).
 *
 * A point may be put into an attribute up to its distribution cap (helpers/attributes.mjs#
 * computeAttributeDistributionCap) - above the CURRENT maximum it is kept but does not count yet.
 */

/** Talent types that take a slot (and so cost a point), in slot order. */
export const TALENT_SLOT_TYPES = ['level6', 'level12', 'level18', 'level24', 'mythic'];

const SLOT_LEVELS = { level6: 6, level12: 12, level18: 18, level24: 24 };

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

/** getTalentSlotSummary without the labels (usable during data preparation). */
function computeTalentSlotRows(actor) {
  const level = actor.system.resources?.level?.value ?? 1;
  const slots = getTalentSlotCounts(level);
  const owned = Object.fromEntries(TALENT_SLOT_TYPES.map(type => [type, 0]));
  for (const item of actor.items) {
    if (item.type === 'talent' && item.system.talentType in owned) owned[item.system.talentType]++;
  }
  return TALENT_SLOT_TYPES.map(type => ({
    type, slots: slots[type], owned: owned[type], filled: Math.min(owned[type], slots[type]),
  }));
}

/**
 * The points earned by level (before anything is spent) - at the actor's own level, or at a given one.
 * @param {Actor} actor
 * @param {number} [level]
 * @return {number}
 */
export function getEarnedAttributePoints(actor, level = actor.system.resources?.level?.value ?? 1) {
  const bonus = Number(actor.system.attributePointsBonus) || 0;
  return Math.max(0, Math.floor(Math.floor(level / 2) + bonus));
}

/**
 * The attribute point pool of a Character.
 * @param {Actor} actor
 * @return {{earned: number, spent: number, talentCost: number, available: number}}
 */
export function computeAttributePool(actor) {
  const system = actor.system;
  const earned = getEarnedAttributePoints(actor);
  let spent = 0;
  for (const key of Object.keys(CONFIG.SKSK.attributes)) spent += system.attributes?.[key]?.levelPoints ?? 0;
  const talentCost = computeTalentSlotRows(actor).reduce((sum, row) => sum + row.filled, 0);
  const offset = system.attributePoints?.legacyOffset ?? 0;
  // Until the legacy offset is set (a GM client does it once, see initializeAttributePoints) nothing is on offer.
  const available = system.attributePoints?.initialized ? earned - spent - talentCost + offset : 0;
  return { earned, spent, talentCost, available };
}

/** NPC tab: the table lists the points up to this level. */
const MAX_PLAN_LEVEL = 30;

/**
 * An NPC's attribute points: it earns them by level like a Character, Talent slots that its level
 * has reached take points away (the last ones), and the GM has planned where each point goes
 * (system.attributePlan, one attribute key per point, in order). The points below the level (and
 * not taken by talents) are what the NPC has - so a template scales with its level.
 * @param {Actor} actor
 * @return {{earned: number, talentCost: number, available: number, assigned: number, points: Object<string, number>}}
 */
export function computeNpcAttributePlan(actor) {
  const earned = getEarnedAttributePoints(actor);
  const talentCost = computeTalentSlotRows(actor).reduce((sum, row) => sum + row.filled, 0);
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
  return { earned, talentCost, available, assigned, points };
}

/**
 * The rows of the NPC tab: every point, the level it is unlocked at, where the GM put it and
 * whether it counts now (active), is taken by a Talent slot (talent) or its level is not reached (locked).
 * @param {Actor} actor
 * @return {Array<{n: number, index: number, level: number, attribute: string, status: string}>}
 */
export function getNpcPlanRows(actor) {
  const plan = actor.system.attributePlan ?? [];
  const { earned, available } = computeNpcAttributePlan(actor);
  const total = getEarnedAttributePoints(actor, MAX_PLAN_LEVEL);
  const rows = [];
  for (let n = 1; n <= total; n++) {
    let level = 1;
    while (level < MAX_PLAN_LEVEL && getEarnedAttributePoints(actor, level) < n) level++;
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

/**
 * What the "+" next to each attribute looks like: shown while points are available, red while the
 * point would not count yet (the attribute is at its current maximum), greyed out at the distribution cap.
 * @param {Actor} actor
 * @return {Object<string, {show: boolean, enabled: boolean, over: boolean, tooltip: string}>}
 */
export function getAttributePointButtons(actor) {
  const buttons = {};
  if (actor.type !== 'character' || !actor.isOwner) return buttons;
  const available = actor.system.attributePoints?.available ?? 0;
  if (available <= 0) return buttons;
  for (const key of Object.keys(CONFIG.SKSK.attributes)) {
    const attribute = actor.system.attributes[key];
    const enabled = attribute.totalUnclamped < attribute.distributionCap;
    const over = attribute.totalUnclamped >= attribute.max;
    let tooltip = game.i18n.format('SKSK.AttributePoints.Add', { available });
    if (!enabled) tooltip = game.i18n.format('SKSK.AttributePoints.CapReached', { cap: attribute.distributionCap });
    else if (over) tooltip += ` - ${game.i18n.format('SKSK.AttributePoints.OverMax', { max: attribute.max })}`;
    buttons[key] = { show: true, enabled, over, tooltip };
  }
  return buttons;
}

/**
 * Put one available point into an attribute ("+" button).
 * @param {Actor} actor
 * @param {string} attributeKey
 * @return {Promise<void>}
 */
export async function addAttributePoint(actor, attributeKey) {
  if (actor.type !== 'character' || !actor.isOwner) return;
  const attribute = actor.system.attributes?.[attributeKey];
  if (!attribute) return;
  if ((actor.system.attributePoints?.available ?? 0) <= 0) return;
  if (attribute.totalUnclamped >= attribute.distributionCap) {
    ui.notifications.warn(game.i18n.format('SKSK.AttributePoints.CapReached', { cap: attribute.distributionCap }));
    return;
  }
  await actor.update({ [`system.attributes.${attributeKey}.levelPoints`]: attribute.levelPoints + 1 });
}

/**
 * GM tab: take back the distributed points - of one attribute, or of all.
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
  const { earned, spent, talentCost } = computeAttributePool(actor);
  await actor.update({
    'system.attributePoints.initialized': true,
    'system.attributePoints.legacyOffset': -(earned - spent - talentCost),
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
