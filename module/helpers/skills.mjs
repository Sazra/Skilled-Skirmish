import { getClassPactSkillBonuses } from './religion.mjs';
import { computeBloodlineSkillTotals } from './bloodlines.mjs';
import { getReplacedTalentIds } from './talentReplacement.mjs';
import { getShape, isShapeItem } from './shapeRules.mjs';
import { computeTrainingLimit, RESISTANCE_TRAINING_STEPS } from './trainingRules.mjs';

/**
 * Skill points required to REACH a given level of a skill - cumulative,
 * i.e. it always includes every earlier level's own cost too.
 * 10-level skills: each new level's own cost rises linearly (level i costs
 * base*i), so reaching level l costs base*(1+2+...+l) = base*l*(l+1)/2 -
 * e.g. base 200 costs 200/600/1200 to reach level 1/2/3.
 * 5-level skills: each new level's own cost doubles the previous one
 * (level i costs base*2^(i-1)), so reaching level l costs
 * base*(2^l - 1) - e.g. base 400 costs 400/1200/2800 to reach level 1/2/3.
 * @param {number} level     The level being checked (1-based).
 * @param {number} maxLevel  The skill's maximum level (5 or 10).
 * @return {number|null}     Points required, or null for binary (maxLevel 1) skills.
 */
export function getSkillPointThreshold(level, maxLevel) {
  if (maxLevel === 5) {
    const base = game.settings.get('sksk', 'skillPointsLevel5');
    return base * (Math.pow(2, level) - 1);
  }
  if (maxLevel === 10) {
    const base = game.settings.get('sksk', 'skillPointsLevel10');
    return base * level * (level + 1) / 2;
  }
  return null;
}

/**
 * The skill points a multi-level skill needs in total (the same number its
 * own "points" field holds) to reach its NEXT level, given the same inputs
 * as getSkillLevel - i.e. the next threshold, discounted by the starting-
 * bonus baseline exactly like getSkillLevel does. Null once the skill is
 * already at its max level (or isn't a multi-level skill).
 * @param {number} points
 * @param {number} maxLevel
 * @param {number} [startLevel=0]
 * @param {number} [limit=maxLevel]  The highest level FP can reach (getSkillTrainingLimit).
 * @return {number|null}
 */
export function getNextLevelPoints(points, maxLevel, startLevel = 0, limit = maxLevel) {
  if (maxLevel <= 1) return null;
  const level = getSkillLevel(points, maxLevel, startLevel);
  if (level >= Math.min(maxLevel, limit)) return null;
  const start = Math.max(0, Math.min(startLevel, maxLevel));
  const baseline = start > 0 ? getSkillPointThreshold(start, maxLevel) : 0;
  return getSkillPointThreshold(level + 1, maxLevel) - baseline;
}

/**
 * Derive the current level of a multi-level skill from accumulated points,
 * on top of a starting-bonus level (e.g. a Class granting Axe at level 1).
 * The bonus level is the BASELINE, not an afterthought added on top of the
 * points-derived level: points are spent climbing from that baseline, so
 * the threshold for each further level is discounted by the points the
 * baseline level would have cost - e.g. with a level-1 bonus, reaching
 * level 2 only needs (threshold(2) - threshold(1)) points, not the full
 * threshold(2), and reaching level 3 needs (threshold(3) - threshold(1)).
 * @param {number} points
 * @param {number} maxLevel
 * @param {number} [startLevel=0]  Starting bonus level, used as the baseline.
 * @return {number} The current level (at least startLevel, capped at maxLevel).
 */
export function getSkillLevel(points, maxLevel, startLevel = 0) {
  if (maxLevel <= 1) return 0;
  let level = Math.max(0, Math.min(startLevel, maxLevel));
  const baseline = level > 0 ? getSkillPointThreshold(level, maxLevel) : 0;
  for (let l = level + 1; l <= maxLevel; l++) {
    if (points >= getSkillPointThreshold(l, maxLevel) - baseline) level = l;
    else break;
  }
  return level;
}

/**
 * Evaluate a simple arithmetic expression (+, -, *, /, ^, parentheses).
 * A small hand-written recursive-descent parser rather than Foundry's Roll
 * class, since Roll's grammar has no exponentiation operator, and rather
 * than Function/eval, to avoid executing arbitrary GM-entered text.
 * @param {string} expression
 * @return {number}
 */
function evaluateArithmetic(expression) {
  const tokens = expression.match(/\d+\.?\d*|[+\-*/^()]/g) ?? [];
  if (tokens.join('') !== expression.replace(/\s+/g, '')) {
    throw new Error(`Invalid characters in expression: ${expression}`);
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  // Precedence, low to high: +/- , * / , ^ (right-associative), unary +/-.
  function parseExpression() {
    let value = parseTerm();
    while (peek() === '+' || peek() === '-') {
      value = next() === '+' ? value + parseTerm() : value - parseTerm();
    }
    return value;
  }

  function parseTerm() {
    let value = parseExponent();
    while (peek() === '*' || peek() === '/') {
      value = next() === '*' ? value * parseExponent() : value / parseExponent();
    }
    return value;
  }

  function parseExponent() {
    const base = parseUnary();
    if (peek() === '^') {
      next();
      return Math.pow(base, parseExponent());
    }
    return base;
  }

  function parseUnary() {
    if (peek() === '-') { next(); return -parseUnary(); }
    if (peek() === '+') { next(); return parseUnary(); }
    return parsePrimary();
  }

  function parsePrimary() {
    if (peek() === '(') {
      next();
      const value = parseExpression();
      if (next() !== ')') throw new Error('Expected ")"');
      return value;
    }
    const token = next();
    const num = Number(token);
    if (token === undefined || Number.isNaN(num)) throw new Error(`Unexpected token: ${token}`);
    return num;
  }

  const result = parseExpression();
  if (pos !== tokens.length) throw new Error('Unexpected trailing characters');
  return result;
}

/**
 * Flat, UI-friendly list of skill choices for the skill-bonus pickers on
 * Species and Class items. Restricted to multi-level (5 or 10) skills, plus
 * the binary (maxLevel 1) Immunity/Absorption skills specifically (a bonus
 * of (at least) 1 on one of those unlocks it outright - see
 * isActorSkillUnlocked below); other binary skills like Chantless don't
 * take a bonus grant this way, and stackable skills like Weaknesses aren't
 * leveled skills at all. Each entry carries a `group` (its category) so a
 * single `<select>` can render them as `<optgroup>`s instead of one long
 * flat list.
 * @return {Array<{value: string, label: string, group: string}>}
 */
export function getSkillBonusChoices() {
  const choices = [];
  for (const [category, categorySkills] of Object.entries(CONFIG.SKSK.skills)) {
    const isBinaryDefenseCategory = category === 'immunity' || category === 'absorb';
    for (const [key, def] of Object.entries(categorySkills)) {
      const isLeveled = def.maxLevel === 5 || def.maxLevel === 10;
      const isBinaryDefense = def.maxLevel === 1 && isBinaryDefenseCategory;
      if (!isLeveled && !isBinaryDefense) continue;
      choices.push({ value: key, label: def.label, group: CONFIG.SKSK.skillCategories[category] });
    }
  }
  return choices;
}

/**
 * Sum starting skill LEVEL bonuses granted to an actor by its equipped
 * Species, Talent and (first-only) Class items. Each entry's "bonus" is a
 * number of whole skill levels (e.g. an Axe bonus of 1 grants Axe at level
 * 1), not skill points - it's added on top of the level derived from
 * entered points/formula, not blended into the point total. Species and
 * Talent always grant their bonuses; Class items only grant theirs when
 * classType is "first" - second, third and advanced classes instead treat
 * the same list as prerequisites.
 * @param {Actor} actor
 * @return {Object<string, number>} Summed level bonus per skill key.
 */
function computeItemSkillBonusTotals(actor) {
  const totals = {};
  const replaced = getReplacedTalentIds(actor);
  for (const item of actor.items) {
    // The items that came with a shape bring no skill levels (the form's skills are in its snapshot).
    if (replaced.has(item.id) || isShapeItem(item)) continue;
    const grants = item.type === 'species' || item.type === 'talent'
      || (item.type === 'class' && item.system.classType === 'first');
    if (!grants) continue;
    const entries = [...(item.system.skillBonuses ?? [])];
    // A Paktgebundene Klasse starts with the skills of its Paktpartner.
    if (item.type === 'class') entries.push(...getClassPactSkillBonuses(actor, item));
    for (const entry of entries) {
      if (!entry.skill) continue;
      totals[entry.skill] = (totals[entry.skill] ?? 0) + (entry.bonus ?? 0);
    }
  }
  // The Blutlinien give their skill bonuses scaled by their share (helpers/bloodlines.mjs).
  for (const [skill, bonus] of Object.entries(computeBloodlineSkillTotals(actor.items))) {
    totals[skill] = (totals[skill] ?? 0) + bonus;
  }
  return totals;
}

/**
 * Every "skill" mode entry of CONFIG.SKSK.skills[...].attributeBonusThresholds
 * (a skill reaching a level also grants another skill - see
 * helpers/attributeBonuses.mjs), as { source, level, skill } - collected
 * once, since the skill config never changes after init.
 */
let skillGrantThresholds = null;
function getSkillGrantThresholds() {
  if (!skillGrantThresholds) {
    skillGrantThresholds = [];
    for (const category of Object.values(CONFIG.SKSK.skills)) {
      for (const [source, def] of Object.entries(category)) {
        for (const threshold of def.attributeBonusThresholds ?? []) {
          if (threshold.mode === 'skill') {
            skillGrantThresholds.push({ source, level: threshold.level, skill: threshold.skill });
          }
        }
      }
    }
  }
  return skillGrantThresholds;
}

/**
 * Total permanent skill LEVELS of an actor: computeItemSkillBonusTotals's
 * Species/Talent/Class grants, the permanent effect levels (system.skillLevelPermanent) plus - NPC only - one level of the granted
 * skill for every "skill" mode threshold (e.g. Ausdauer 5 -> Adrenalin 1)
 * whose source skill has reached its level. A Character instead receives
 * those as a one-time FP grant (helpers/attributeBonuses.mjs). The source
 * skill's level is deliberately derived from the item bonuses alone (never
 * from this function), so chained grants can't recurse.
 * @param {Actor} actor
 * @return {Object<string, number>} Summed level bonus per skill key.
 */
export function computeSkillBonusTotals(actor) {
  const totals = computeItemSkillBonusTotals(actor);
  // Permanent levels from effects (a passive ability): training counts from them, like from an item's skillBonuses.
  for (const [skill, value] of Object.entries(actor.system.skillLevelPermanent ?? {})) {
    if (value) totals[skill] = (totals[skill] ?? 0) + value;
  }
  if (actor.type !== 'npc') return totals;

  const grants = getSkillGrantThresholds();
  if (!grants.length) return totals;
  // Deliberately NOT actor.getRollData() - that itself calls back into
  // computeSkillBonusTotals (data/actor-base.mjs#getRollData), i.e. infinite
  // recursion. A formula only ever needs "L", the actor's level.
  const rollData = { lvl: actor.system.resources?.level?.value ?? 0 };
  const granted = {};
  for (const { source, level, skill } of grants) {
    const def = findSkillDefinition(source);
    if (!def || (def.maxLevel !== 5 && def.maxLevel !== 10)) continue;
    const points = evaluateSkillFormula(actor.system.skills?.[source]?.formula ?? '', rollData);
    if (getSkillLevel(points, def.maxLevel, totals[source] ?? 0) >= level) {
      granted[skill] = (granted[skill] ?? 0) + 1;
    }
  }
  for (const [skill, bonus] of Object.entries(granted)) totals[skill] = (totals[skill] ?? 0) + bonus;
  return totals;
}

/**
 * Safely evaluate a NPC skill formula supporting +, -, *, /, ^ and
 * parentheses. The letter "L" stands in for the actor's level (substituted
 * before evaluation), so GMs can write non-linear formulas as well, e.g.
 * "2^L * 40" or "L * L", not just a flat "L * 10".
 * @param {string} formula
 * @param {object} rollData   Must include `lvl`, the actor's current level.
 * @return {number} The numeric result, or 0 if the formula is empty/invalid.
 */
export function evaluateSkillFormula(formula, rollData) {
  if (!formula) return 0;
  try {
    const level = rollData?.lvl ?? 0;
    const withLevel = formula.replace(/\bL\b/g, String(level));
    return evaluateArithmetic(withLevel);
  } catch (e) {
    return 0;
  }
}

/**
 * Evaluate a bonus-scaling formula where "@value" stands for the
 * underlying number being scaled (an attribute's value/modifier, or a
 * skill's current level) - e.g. "@value / 2" for half that number.
 * @param {string} formula
 * @param {number} value
 * @return {number} The numeric result, or 0 if the formula is empty/invalid.
 */
export function evaluateBonusFormula(formula, value, actor = null) {
  if (!formula) return 0;
  try {
    // "@choice.<ability>" (the number of an option the actor has chosen, e.g. the Dämon's Rang) is allowed too.
    const choice = actor?.getRollData?.().choice ?? {};
    const text = formula.replace(/@choice\.(\w+)/g, (match, key) => String(choice[key] ?? 0));
    return evaluateArithmetic(text.replace(/@value/g, String(value)));
  } catch (e) {
    return 0;
  }
}

/**
 * Look up a skill's definition (label/maxLevel/stackable) by key across
 * every category in CONFIG.SKSK.skills.
 * @param {string} skillKey
 * @return {object|null}
 */
export function findSkillDefinition(skillKey) {
  for (const category of Object.values(CONFIG.SKSK.skills)) {
    if (category[skillKey]) return category[skillKey];
  }
  return null;
}

/**
 * A skill's localization key by its key, e.g. for display in chat cards.
 * @param {string} skillKey
 * @return {string}
 */
export function getSkillLabel(skillKey) {
  return findSkillDefinition(skillKey)?.label ?? skillKey;
}

/**
 * The highest level FP can raise a skill to: a character's Resistance 3 levels above its permanent level, anything else
 * up to its maximum. Active Effects: system.skillTrainingMax gives a skill a limit of its own, skillTrainingRaise raises
 * the limit and skillTrainingUnlimited removes it. A level bought with Himmelsmacht (system.cultivation.skillLevel) counts
 * even beyond the limit.
 * @param {Actor} actor
 * @param {string} skillKey
 * @param {number} [permanent]  The permanent levels, if already known.
 * @return {number}
 */
export function getSkillTrainingLimit(actor, skillKey, permanent = computeSkillBonusTotals(actor)[skillKey] ?? 0) {
  const resistance = skillKey in (CONFIG.SKSK.skills.resistances ?? {});
  return computeTrainingLimit({
    maxLevel: findSkillDefinition(skillKey)?.maxLevel ?? 0,
    permanent,
    ownLimit: actor.system.skillTrainingMax?.[skillKey] ?? 0,
    raise: actor.system.skillTrainingRaise?.[skillKey] ?? 0,
    unlimited: (actor.system.skillTrainingUnlimited?.[skillKey] ?? 0) > 0,
    reached: actor.system.cultivation?.skillLevel?.[skillKey] ?? 0,
    steps: resistance && actor.type === 'character' ? RESISTANCE_TRAINING_STEPS : null,
  });
}

/**
 * The level the permanent levels and the FP give, without temporary effects.
 * @param {Actor} actor
 * @param {string} skillKey   A 5- or 10-level skill.
 * @param {number} points
 * @param {number} permanent
 * @return {number}
 */
export function getTrainedSkillLevel(actor, skillKey, points, permanent) {
  const level = getSkillLevel(points, findSkillDefinition(skillKey).maxLevel, permanent);
  return Math.min(level, getSkillTrainingLimit(actor, skillKey, permanent));
}

/**
 * Current level of a single multi-level skill on an actor, including
 * starting bonuses from equipped Species/Class items - the same
 * derivation the actor sheet's Skills tab uses per row. Only meaningful
 * for 5- or 10-level skills; binary or stackable skills have no "level"
 * and always return 0.
 * @param {Actor} actor
 * @param {string} skillKey
 * @return {number}
 */
export function getActorSkillLevel(actor, skillKey, { own = false } = {}) {
  const def = findSkillDefinition(skillKey);
  if (!def || (def.maxLevel !== 5 && def.maxLevel !== 10)) return 0;

  // A shape that takes over the form's skills (helpers/shapeshift.mjs): its level, temporary effects still on top.
  // "own": the actor's own level regardless (Life, which stays the actor's own).
  const shape = own ? null : getShape(actor);
  if (shape?.options.skills === 'form') {
    return Math.max(0, Math.min(def.maxLevel, (shape.values.skills?.[skillKey] ?? 0) + (actor.system.skillLevelBonus?.[skillKey] ?? 0)));
  }

  const data = actor.system.skills?.[skillKey] ?? {};
  const bonus = computeSkillBonusTotals(actor)[skillKey] ?? 0;
  const points = actor.type === 'npc'
    ? evaluateSkillFormula(data.formula ?? '', actor.getRollData())
    : (data.points ?? 0);

  // The Active-Effect-only skillLevelBonus (data/actor-base.mjs) is added
  // on top of the FINAL level, never folded into "bonus" above, so a
  // temporary effect doesn't shift the points progression.
  const effectBonus = actor.system.skillLevelBonus?.[skillKey] ?? 0;
  const level = Math.max(0, Math.min(def.maxLevel, getTrainedSkillLevel(actor, skillKey, points, bonus) + effectBonus));
  // The skillLevelMin target: the skill counts at least at that level (class abilities "gains the skill at level N").
  // weaponSkillLevelMin (Waffenmeister): the same for every weapon skill.
  const weaponMin = skillKey in (CONFIG.SKSK.skills.weapons ?? {}) ? (actor.system.weaponSkillLevelMin ?? 0) : 0;
  return Math.max(level, Math.min(def.maxLevel, Math.max(actor.system.skillLevelMin?.[skillKey] ?? 0, weaponMin)));
}

/**
 * The skill a skill-bonus entry (see data/class.mjs#combinedSchoolOverrides) reads, with its level: the
 * entry's fixed skill, or - if it names a skillGroup - the skillRank-th highest leveled skill of that
 * category (ties keep the category's own order). No such skill gives {skill: null, level: 0}.
 * @param {{skill: string, skillGroup?: string, skillRank?: number}} entry
 * @param {Actor} actor
 * @return {{skill: string|null, level: number}}
 */
export function resolveBonusSkill(entry, actor) {
  if (!entry.skillGroup) return { skill: entry.skill, level: getActorSkillLevel(actor, entry.skill) };
  const ranked = Object.entries(CONFIG.SKSK.skills[entry.skillGroup] ?? {})
    .filter(([, def]) => def.maxLevel === 5 || def.maxLevel === 10)
    .map(([key], order) => ({ skill: key, level: getActorSkillLevel(actor, key), order }))
    .sort((a, b) => b.level - a.level || a.order - b.order);
  return ranked[Math.max(1, entry.skillRank || 1) - 1] ?? { skill: null, level: 0 };
}

/**
 * Whether a binary (maxLevel 1) skill is currently active for an actor - a
 * Species/Talent/first-Class item's own skillBonuses grant of (at least) 1
 * on it (see computeSkillBonusTotals - e.g. Species' own default Lebens-
 * Absorption grant, data/species.mjs#skillBonuses), OR: character - its own
 * toggle; NPC - whether its formula currently evaluates to 1. Not
 * meaningful for anything but a binary skill - always false otherwise.
 * @param {Actor} actor
 * @param {string} skillKey
 * @return {boolean}
 */
export function isActorSkillUnlocked(actor, skillKey) {
  const def = findSkillDefinition(skillKey);
  if (!def || def.maxLevel !== 1) return false;

  const shape = getShape(actor);
  if (shape?.options.skills === 'form') return !!shape.values.unlocked?.[skillKey] || (actor.system.skillLevelBonus?.[skillKey] ?? 0) >= 1;

  if ((computeSkillBonusTotals(actor)[skillKey] ?? 0) >= 1) return true;
  if ((actor.system.skillLevelBonus?.[skillKey] ?? 0) >= 1) return true;
  if ((actor.system.skillLevelMin?.[skillKey] ?? 0) >= 1) return true;

  const data = actor.system.skills?.[skillKey] ?? {};
  if (actor.type === 'npc') {
    return evaluateSkillFormula(data.formula ?? '', actor.getRollData()) === 1;
  }
  return !!data.toggle;
}

/**
 * A stackable pseudo-skill's current stack count (e.g. a Weakness) -
 * character: its own points field, entered directly; NPC: its formula
 * result. Weaknesses aren't leveled skills at all - the raw value IS the
 * stack count (see helpers/defense.mjs#applyElementalDefense, which nets
 * this against the matching Resistance's level). 0 for anything but a
 * stackable skill.
 * @param {Actor} actor
 * @param {string} skillKey
 * @return {number}
 */
export function getSkillStacks(actor, skillKey) {
  const def = findSkillDefinition(skillKey);
  if (!def?.stackable) return 0;

  const data = actor.system.skills?.[skillKey] ?? {};
  const effectBonus = actor.system.skillLevelBonus?.[skillKey] ?? 0;
  const shape = getShape(actor);
  if (shape?.options.skills === 'form') return Math.max(0, (shape.values.stacks?.[skillKey] ?? 0) + effectBonus);
  const raw = actor.type === 'npc' ? evaluateSkillFormula(data.formula ?? '', actor.getRollData()) : (data.points ?? 0);
  return Math.max(0, raw + effectBonus + (actor.system.skillLevelPermanent?.[skillKey] ?? 0));
}

/**
 * A skill's "level" for comparing against an attributeBonusThresholds
 * entry's own level - getActorSkillLevel for a 5-/10-level skill, or 1/0
 * for a binary skill depending on whether it's currently unlocked (its
 * thresholds are always written as "level 1", matching the design sheet's
 * "Auf Stufe 1" for e.g. Umlimitiert/Spruchlose Magie). Stackable skills
 * have no bonus thresholds in practice, but would resolve to 0 here too.
 * @param {Actor} actor
 * @param {string} skillKey
 * @return {number}
 */
export function getSkillThresholdLevel(actor, skillKey) {
  const def = findSkillDefinition(skillKey);
  if (def?.maxLevel === 1) return isActorSkillUnlocked(actor, skillKey) ? 1 : 0;
  return getActorSkillLevel(actor, skillKey);
}

/** Immunity or absorption of an element: what protects from a spell that cannot touch such creatures (Fleisch zu Stein). */
export const isElementImmune = (actor, element) => ['Immunity', 'Absorption'].some(kind => isActorSkillUnlocked(actor, `${element}${kind}`));
