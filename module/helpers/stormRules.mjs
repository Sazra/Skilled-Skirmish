/**
 * Pure rules of the storm magic (Sturmmagie) and of what it shares with later combined schools: how skills scale the
 * damage, what metal armour and good grounding do, heated armour, jumps from target to target. No Foundry imports.
 */

/** "factor:2, daze:2, heat:5x1d6" -> {factor: '2', daze: '2', heat: '5x1d6'}. A key without a value counts as '1'. */
export function parseSpec(text) {
  const spec = {};
  for (const part of String(text ?? '').split(/[,;]/)) {
    const [key, ...rest] = part.split(':');
    const name = key.trim();
    if (name) spec[name] = rest.join(':').trim() || '1';
  }
  return spec;
}

/**
 * What the skills a combined spell asks for add to its damage: all of them equally high in the caster -> their sum,
 * otherwise only the highest.
 * @param {number[]} levels   The caster's level in each required skill.
 */
export function combinedScaling(levels) {
  const list = (levels ?? []).map(level => Number(level) || 0);
  if (!list.length) return 0;
  if (list.every(level => level === list[0])) return list[0] * list.length;
  return Math.max(...list);
}

/** "2x12d6+cauter|5x1d6" -> [{rounds: 2, formula: '12d6', cauter: true}, {rounds: 5, formula: '1d6', cauter: false}]. */
export function parseHeat(text) {
  return String(text ?? '').split('|').map(part => {
    const match = /^\s*(\d+)\s*x\s*([^+]+?)\s*(\+\s*cauter)?\s*$/i.exec(part);
    return match ? { rounds: Number(match[1]), formula: match[2], cauter: !!match[3] } : null;
  }).filter(Boolean);
}

/** The dice of the n-th target of a chain ("1=10d6|2=5d6|5=3d6": from the second target 5d6, from the fifth 3d6). */
export function chainDice(text, number) {
  let dice = '';
  for (const part of String(text ?? '').split('|')) {
    const [from, formula] = part.split('=');
    if (number >= Number(from) && formula) dice = formula.trim();
  }
  return dice;
}

/**
 * Who a jump goes to: the nearest creature within what is left of the range; of two equally far ones the one in metal.
 * @param {Array<{id: string, distance: number, metal?: boolean}>} candidates   Never the caster or the current target.
 */
export function nextJump(candidates, remaining, { metalOnly = false } = {}) {
  const reach = (candidates ?? []).filter(entry => entry.distance <= remaining + 1e-9 && (!metalOnly || entry.metal));
  // Equally far on a map: within half a metre.
  const band = entry => Math.round(entry.distance * 2);
  reach.sort((a, b) => (band(a) - band(b)) || (Number(!!b.metal) - Number(!!a.metal)) || (a.distance - b.distance));
  return reach[0] ?? null;
}

/**
 * How far a point is from the segment a-b, and how far along the segment its nearest point lies.
 * @return {{distance: number, along: number}}   along: in the unit of the points, from a.
 */
export function segmentDistance(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (!length) return { distance: Math.hypot(point.x - a.x, point.y - a.y), along: 0 };
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (length * length)));
  return { distance: Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t)), along: t * length };
}

/**
 * Longinuus: what a creature that is immune to some of the damage types takes instead. One immunity: each other type
 * deals "one"; two: the remaining type deals "two". A type the creature absorbs never heals it (it is left out).
 * @param {Array<{damageType: string}>} entries   One entry per type.
 * @param {(type: string) => boolean} isImmune   Immune or absorbing.
 * @return {{entries: object[], swapped: string}}   swapped: the formula that replaces the rolls, '' for none.
 */
export function immuneReplacement(entries, isImmune, { one = '18d12', two = '35d20' } = {}) {
  const left = entries.filter(entry => !isImmune(entry.damageType));
  const missing = entries.length - left.length;
  if (!missing) return { entries: left, swapped: '' };
  return { entries: left, swapped: missing === 1 ? one : two };
}

/** The schools whose harmful spells the Sturmschild swallows. */
export const STORM_SHIELD_SCHOOLS = Object.freeze(['fire', 'air', 'stormancy']);

/** Whether casting a spell is an attack on someone: an attack roll, a saving throw or damage. */
export function isHarmfulSpell(system) {
  return !!system?.attackRoll?.enabled || !!system?.savingThrows?.length
    || (system?.damages ?? []).some(damage => !damage.heal && !['life', 'barrier', 'manaRestore', 'manaLoss'].includes(damage.damageType));
}

/** What the shield does at a level: what it deals in melee and the save against Benommenheit. */
export function stormShieldValues(level = 0, die = 8) {
  return { formula: `(${2 + level})d${die}`, dc: 10 + level };
}
