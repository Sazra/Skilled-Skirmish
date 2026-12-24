/**
 * Rules of the Hexenmeister (advanced class of the Hexe/-r) - pure functions only, so they can be tested directly:
 * - what abilities change about the owner's Blutlinien (data/abilityResources.mjs#bloodlineBoost),
 * - spells that cost only half when paid with a resource (system.manaAlternativeHalfPrice),
 * - "Erschaffung einer Blutlinie": chosen lines merge into one new line (apps/bloodline-forge.mjs).
 */

import { normalizeShare, abilityTier, splitGroups, BLOODLINE_CAPACITY } from './bloodlines.mjs';

/** A forged line: how many skills it names at most, their bonus at 100% and the level a skill of its own needs. */
export const FORGE_MAX_SKILLS = 8;
export const FORGE_SKILL_BONUS = 8;
export const FORGE_SKILL_LEVEL = 10;

/**
 * The combined effect of every bloodlineBoost that counts: the best value of each, they do not add up.
 * @param {Iterable<object>} boosts
 * @return {{tier: number, chargeFactor: number, extraScale: number, chargeResource: string, chargeCost: number, resourceFactor: number}}
 */
export function combineBloodlineBoosts(boosts) {
  const result = { tier: 0, chargeFactor: 1, extraScale: 1, chargeResource: '', chargeCost: 0, resourceFactor: 1 };
  for (const boost of boosts) {
    if (!boost) continue;
    result.tier = Math.max(result.tier, Number(boost.tier) || 0);
    result.chargeFactor = Math.max(result.chargeFactor, Number(boost.chargeFactor) || 1);
    result.extraScale = Math.max(result.extraScale, Number(boost.extraScale) || 1);
    result.resourceFactor = Math.max(result.resourceFactor, Number(boost.resourceFactor) || 1);
    const resource = String(boost.chargeResource ?? '').trim();
    const cost = Number(boost.chargeCost) || 0;
    if (resource && cost > 0 && (!result.chargeCost || cost < result.chargeCost)) {
      result.chargeResource = resource;
      result.chargeCost = cost;
    }
  }
  return result;
}

/**
 * Whether spells of a school cost only half when paid with a resource.
 * @param {string} setting   system.manaAlternativeHalfPrice: "BP:blood,witchery", more entries separated by ";".
 * @param {string[]} names   The names the resource goes by (abbreviation, name).
 * @param {string} school
 * @return {boolean}
 */
export function isHalfPriceAlternative(setting, names, school) {
  const wanted = names.map(name => String(name ?? '').trim().toLowerCase()).filter(Boolean);
  return String(setting ?? '').split(';').some((entry) => {
    const [resource, schools] = entry.split(':');
    if (!wanted.includes(String(resource ?? '').trim().toLowerCase())) return false;
    return String(schools ?? '').split(',').map(key => key.trim()).filter(Boolean).includes(school);
  });
}

/**
 * The share of the new line: the shares of the merged ones added up.
 * @param {Array<{system: {share: number}}>} lines
 * @return {number}
 */
export function forgeShare(lines) {
  return Math.min(BLOODLINE_CAPACITY, lines.reduce((sum, line) => sum + normalizeShare(line.system?.share), 0));
}

/**
 * The skills the new line may name: those of the merged lines and every skill the actor has at level 10.
 * @param {Array<{name: string, system: {skillBonuses: Array<{skill: string}>}}>} lines   The chosen lines.
 * @param {Object<string, number>} skillLevels   Skill key -> level of the actor.
 * @return {Array<{skill: string, lines: string[], maxed: boolean}>}
 */
export function forgeCandidates(lines, skillLevels) {
  const result = new Map();
  const entry = (skill) => {
    if (!result.has(skill)) result.set(skill, { skill, lines: [], maxed: false });
    return result.get(skill);
  };
  for (const line of lines) {
    for (const bonus of line.system?.skillBonuses ?? []) {
      if (!bonus.skill) continue;
      const candidate = entry(bonus.skill);
      if (!candidate.lines.includes(line.name)) candidate.lines.push(line.name);
    }
  }
  if (lines.length) {
    for (const [skill, level] of Object.entries(skillLevels ?? {})) {
      if (level >= FORGE_SKILL_LEVEL) entry(skill).maxed = true;
    }
  }
  return [...result.values()];
}

/**
 * A value of an Active Effect with "@bloodlineValues.<key>" replaced by the number of the given tier.
 * @param {string} value
 * @param {Array<{key: string, tierValues: number[]}>} abilities   The abilities of the line the effect came from.
 * @param {number} tier   1-5.
 * @return {string}
 */
export function fixBloodlineValues(value, abilities, tier) {
  return String(value ?? '').replace(/@bloodlineValues\.(\w+)/g, (match, key) => {
    const ability = (abilities ?? []).find(entry => entry.key === key);
    return ability && tier > 0 ? String(Number(ability.tierValues?.[tier - 1]) || 0) : match;
  });
}

/**
 * The data of the Item of a forged line. The ability is a template the GM completes: its text collects the abilities
 * of the merged lines, their Active Effects come along switched off.
 * @param {object} params
 * @param {object[]} params.lines    Source data (toObject) of the merged lines.
 * @param {string[]} params.skills   The chosen skill keys.
 * @param {string} params.name       The provisional name of the line.
 * @param {string} params.abilityName
 * @param {string[]} params.textHead  Lines at the start of the ability text (bound spell, hint).
 * @param {string} params.note       The GM note.
 * @param {number} [params.tierBonus=0]
 * @return {object}
 */
export function buildForgedLine({ lines, skills, name, abilityName, textHead = [], note = '', tierBonus = 0 }) {
  const share = forgeShare(lines);
  const tier = abilityTier(share, tierBonus);
  const texts = [...textHead.filter(Boolean)];
  const effects = [];
  for (const line of lines) {
    texts.push('', `== ${line.name} (${normalizeShare(line.system?.share)} %) ==`);
    for (const ability of line.system?.abilities ?? []) {
      texts.push(`${ability.name}: ${ability.description ?? ''}`.trim());
      (ability.tiers ?? []).forEach((text, index) => { if (text) texts.push(`  [${index + 1}] ${text}`); });
      if (ability.key) texts.push(`  ${ability.key}: ${(ability.tierValues ?? []).join(' / ')}`);
    }
    for (const effect of line.effects ?? []) {
      const copy = JSON.parse(JSON.stringify(effect));
      delete copy._id;
      copy.name = `${line.name}: ${copy.name}`;
      copy.disabled = true;
      copy.flags = { ...copy.flags, sksk: { ...copy.flags?.sksk, abilityIndex: 0 } };
      for (const change of copy.system?.changes ?? []) change.value = fixBloodlineValues(change.value, line.system?.abilities, tier);
      effects.push(copy);
    }
  }
  return {
    name,
    type: 'bloodline',
    img: lines[0]?.img,
    system: {
      share,
      vampireLine: lines.some(line => line.system?.vampireLine),
      exclusiveGroup: lines.find(line => line.system?.exclusiveGroup)?.system.exclusiveGroup ?? '',
      incompatibleGroups: [...new Set(lines.flatMap(line => splitGroups(line.system?.incompatibleGroups)))].join(', '),
      origin: [...new Set(lines.map(line => line.system?.origin).filter(Boolean))].join(', '),
      gmNotes: note,
      skillBonuses: skills.slice(0, FORGE_MAX_SKILLS).map(skill => ({ skill, bonus: FORGE_SKILL_BONUS })),
      abilities: [{ name: abilityName, description: texts.join('\n').trim(), type: 'passive' }],
    },
    effects,
    flags: { sksk: { forgedFrom: lines } },
  };
}

/**
 * The points of the star of the forge: one long spike per chosen line (at least four directions, short ones fill up).
 * @param {number} count   Chosen lines.
 * @param {{cx: number, cy: number, outer: number, inner: number, short: number}} size
 * @return {{points: Array<[number, number]>, tips: Array<{x: number, y: number, angle: number}>}}
 */
export function forgeStar(count, { cx, cy, outer, inner, short }) {
  // One or two lines: a star of four directions with the long spikes opposite each other.
  const spikes = count >= 3 ? count : 4;
  const long = count >= 3 ? [...Array(count).keys()] : count === 2 ? [0, 2] : count === 1 ? [0] : [];
  const at = (angle, radius) => [
    Math.round((cx + radius * Math.sin(angle)) * 10) / 10,
    Math.round((cy - radius * Math.cos(angle)) * 10) / 10,
  ];
  const points = [];
  const tips = [];
  for (let i = 0; i < spikes; i++) {
    const angle = (2 * Math.PI * i) / spikes;
    const isLong = long.includes(i);
    const tip = at(angle, isLong ? outer : short);
    points.push(tip, at(angle + Math.PI / spikes, inner));
    if (isLong) tips.push({ x: tip[0], y: tip[1], angle });
  }
  return { points, tips };
}
