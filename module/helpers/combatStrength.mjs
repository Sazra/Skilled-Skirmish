import { resolveRating, computeRatingPoints, DEFAULT_COMBAT_RATES, COMBAT_RATING_TIERS } from './combatRatings.mjs';
import { getActorSkillLevel, getSkillBonusChoices, findSkillDefinition, isActorSkillUnlocked } from './skills.mjs';
import { getActorRatedDeities } from './religion.mjs';
import { deriveDeityTargets } from './deityRatings.mjs';
import { hasEffect } from './bloodlines.mjs';

/**
 * Kampfstärke (combat strength) of an actor - a points score for simulation:
 * every attribute (by its modifier) and every leveled skill (by its level)
 * is worth "rate of its grade" points per attribute point/skill level, plus
 * a flat penalty per Nachteil stack. The grade of each attribute/skill comes
 * from the combatRatings of the actor's Class items, its Species, its
 * Talents, its Blutlinien (from 20% share) and its chosen Patrons/Paktpartner (see data/combatRatings.mjs); how those marks combine, and the
 * pure points maths, are in helpers/combatRatings.mjs. Nothing here changes
 * any game rule - it only reads.
 */

/**
 * The default exclusions: skills of these categories / these attributes do not count -
 * except the countedSkills (they always count), and the skills of the ratedCategories
 * once an item of the actor rates them (e.g. Redekunst for a Barde, Taktik for a warrior).
 */
export const DEFAULT_COMBAT_EXCLUSIONS = {
  skillCategories: ['production', 'misc'],
  attributes: ['app'],
  countedSkills: ['faith', 'healer', 'survival', 'inspiration', 'totem'],
  ratedCategories: ['misc'],
};

/**
 * Whether a skill takes part in the combat strength: the 5-/10-level skills, and the binary
 * Immunity/Absorption skills (worth 1 level while unlocked).
 * @param {string} category  The skill's category key.
 * @param {{maxLevel?: number}} def
 * @return {boolean}
 */
function isRatableSkill(category, def) {
  if (def?.maxLevel === 5 || def?.maxLevel === 10) return true;
  return def?.maxLevel === 1 && (category === 'immunity' || category === 'absorb');
}

/**
 * The world's points per grade (GM setting, see apps/combat-strength-config.mjs).
 * @return {typeof DEFAULT_COMBAT_RATES}
 */
export function getCombatStrengthRates() {
  return { ...DEFAULT_COMBAT_RATES, ...(game.settings.get('sksk', 'combatStrengthRates') ?? {}) };
}

/**
 * Which skill categories/attributes are left out of the strength (GM setting).
 * @return {{skillCategories: string[], attributes: string[], countedSkills: string[], ratedCategories: string[]}}
 */
export function getCombatStrengthExclusions() {
  const saved = game.settings.get('sksk', 'combatStrengthExclusions') ?? {};
  return Object.fromEntries(Object.entries(DEFAULT_COMBAT_EXCLUSIONS)
    .map(([key, fallback]) => [key, saved[key] ?? fallback]));
}

/**
 * A points value for display: whole numbers as they are, otherwise one decimal.
 * @param {number} points
 * @return {string}
 */
export function formatCombatPoints(points) {
  return Number.isInteger(points) ? String(points) : points.toFixed(1);
}

/**
 * computeCombatStrength's result prepared for the GM tab's template.
 * @param {Actor} actor
 * @return {{total: string, rows: Array<{label: string, value: number, tierLabel: string, stacks: number,
 *   reduced: number, points: string, negative: boolean, sources: string}>}}
 */
export function getCombatStrengthDisplay(actor) {
  const strength = computeCombatStrength(actor);
  return {
    total: formatCombatPoints(strength.total),
    rows: strength.entries.map(entry => ({
      label: entry.label,
      value: entry.value,
      tierLabel: `SKSK.CombatStrength.Tier.${entry.tier}`,
      stacks: entry.stacks,
      reduced: entry.reduced,
      points: formatCombatPoints(entry.points),
      negative: entry.points < 0,
      sources: entry.marks
        .map(mark => `${mark.source}: ${game.i18n.localize(`SKSK.CombatStrength.Tier.${mark.tier}`)}`)
        .join(', '),
    })),
  };
}

/**
 * The attributes and leveled skills a rating can target, as the grouped options of a select
 * (value "attr:<key>"/"skill:<key>").
 * @return {Array<{value: string, label: string, group?: string}>}
 */
export function getCombatRatingTargetChoices() {
  return [
    ...Object.entries(CONFIG.SKSK.attributes).map(([key, label]) => ({
      value: `attr:${key}`, label, group: 'SKSK.CombatStrength.Attributes',
    })),
    ...getSkillBonusChoices()
      .filter(choice => isRatableSkill(skillCategoryOf(choice.value), findSkillDefinition(choice.value)))
      .map(choice => ({ ...choice, value: `skill:${choice.value}` })),
  ];
}

/**
 * The grades of a rating as select options.
 * @return {Object<string, string>}
 */
export function getCombatRatingTierChoices() {
  return Object.fromEntries(COMBAT_RATING_TIERS.map(tier => [tier, `SKSK.CombatStrength.Tier.${tier}`]));
}

/**
 * The category key a skill belongs to.
 * @param {string} skillKey
 * @return {string|null}
 */
function skillCategoryOf(skillKey) {
  for (const [category, skills] of Object.entries(CONFIG.SKSK.skills)) {
    if (skills[skillKey]) return category;
  }
  return null;
}

const CLASS_ORDER = ['first', 'second', 'third', 'advanced'];

/**
 * Every rating mark the actor's items give, per target ("attr:dex"/"skill:sword").
 * Class items come first (first class to advanced), then the Species, then
 * the Talents, then the chosen deities (derived Vorteil, see helpers/deityRatings.mjs, plus the manual combatRatings of a Patron /
 * pactCombatRatings of a Paktpartner; a deity counts once per role) - the order is only for display, it never changes the result.
 * @param {Actor} actor
 * @return {Map<string, Array<{tier: string, source: string, sourceType: string}>>}
 */
export function collectCombatRatingMarks(actor) {
  const items = [...actor.items];
  const classes = items.filter(item => item.type === 'class')
    .sort((a, b) => CLASS_ORDER.indexOf(a.system.classType) - CLASS_ORDER.indexOf(b.system.classType));
  // A Blutlinie only rates from 20% share on (then its abilities work); the rating is not scaled by the share.
  const bloodlines = items.filter(item => item.type === 'bloodline' && hasEffect(item.system.share));
  const ordered = [...classes, ...items.filter(item => item.type === 'species'), ...items.filter(item => item.type === 'talent'), ...bloodlines];

  const marks = new Map();
  for (const item of ordered) {
    for (const rating of item.system.combatRatings ?? []) {
      if (!marks.has(rating.target)) marks.set(rating.target, []);
      marks.get(rating.target).push({ tier: rating.tier, source: item.name, sourceType: item.type });
    }
  }
  // A Patron/Paktpartner gives Vorteil on its own skills and attributes only to an actor whose class depends on it
  // (Glaubensklasse / Paktgebundene Klasse); otherwise only on Gunst and the weapons/school of its elements (see
  // helpers/deityRatings.mjs). The deity's own rating lists are manual additions on top.
  const hasRoleClass = {
    patron: classes.some(item => item.system.isFaithClass),
    pactPartner: classes.some(item => item.system.pactPartnerClass),
  };
  const weaponSkills = Object.keys(CONFIG.SKSK.skills.weapons ?? {});
  for (const { role, kind, deity } of getActorRatedDeities(actor)) {
    const derived = deriveDeityTargets({ role, kind, deity, hasRoleClass: hasRoleClass[role], weaponSkills })
      .map(target => ({ target, tier: 'advantage' }));
    for (const rating of [...derived, ...((role === 'patron' ? deity.combatRatings : deity.pactCombatRatings) ?? [])]) {
      if (!marks.has(rating.target)) marks.set(rating.target, []);
      marks.get(rating.target).push({ tier: rating.tier, source: deity.name, sourceType: role });
    }
  }
  return marks;
}

/**
 * The actor's combat strength with its full breakdown.
 * @param {Actor} actor
 * @return {{total: number, rates: object, entries: Array<{target: string, label: string, kind: "attribute"|"skill",
 *   value: number, tier: string, stacks: number, reduced: number, points: number,
 *   marks: Array<{tier: string, source: string, sourceType: string}>}>}}
 *   entries: every counted attribute/skill that has a value or a rating, best first.
 */
export function computeCombatStrength(actor) {
  const rates = getCombatStrengthRates();
  const exclusions = getCombatStrengthExclusions();
  const allMarks = collectCombatRatingMarks(actor);
  const entries = [];

  const addEntry = (target, label, kind, value) => {
    const marks = allMarks.get(target) ?? [];
    const rating = resolveRating(marks.map(mark => mark.tier));
    if (!value && !marks.length) return;
    entries.push({
      target, label, kind, value, ...rating, marks,
      points: computeRatingPoints(rating, value, rates),
    });
  };

  for (const key of Object.keys(CONFIG.SKSK.attributes)) {
    if (exclusions.attributes.includes(key)) continue;
    addEntry(`attr:${key}`, game.i18n.localize(CONFIG.SKSK.attributes[key]), 'attribute', actor.system.attributes?.[key]?.mod ?? 0);
  }

  const seen = new Set();
  for (const [category, skills] of Object.entries(CONFIG.SKSK.skills)) {
    const excluded = exclusions.skillCategories.includes(category);
    for (const [key, def] of Object.entries(skills)) {
      if (excluded && !exclusions.countedSkills.includes(key)
        && !(exclusions.ratedCategories.includes(category) && allMarks.has(`skill:${key}`))) continue;
      if (seen.has(key) || !isRatableSkill(category, def)) continue;
      seen.add(key);
      const value = def.maxLevel === 1 ? (isActorSkillUnlocked(actor, key) ? 1 : 0) : getActorSkillLevel(actor, key);
      addEntry(`skill:${key}`, game.i18n.localize(def.label), 'skill', value);
    }
  }

  entries.sort((a, b) => b.points - a.points);
  return { total: entries.reduce((sum, entry) => sum + entry.points, 0), rates, entries };
}
