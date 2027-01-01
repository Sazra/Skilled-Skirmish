/**
 * Zeitmagie: the pure rules (no Foundry), see helpers/timeSpells.mjs and tests/time-rules.test.mjs.
 */

/** "haste1,slow1" -> ['haste1', 'slow1']. */
export const parseIds = text => String(text ?? '').split(',').map(part => part.trim()).filter(Boolean);

/**
 * What a new speed effect does to those already on a creature. An effect is named by an id ("haste2") and lists the ids
 * it ends ("cancels") and those that keep it out ("immune"). The same one again takes its place, so nothing stacks.
 * @param {{id: string}[]} running   The effects already there (each may carry more, e.g. its document).
 * @param {{id: string, cancels?: string, immune?: string}} incoming
 * @return {{blocked: object|null, remove: object[]}}
 */
export function resolveTimeEffect(running, incoming) {
  const immune = parseIds(incoming.immune);
  const blocked = running.find(entry => immune.includes(entry.id)) ?? null;
  if (blocked) return { blocked, remove: [] };
  const ends = [...parseIds(incoming.cancels), incoming.id];
  return { blocked: null, remove: running.filter(entry => ends.includes(entry.id)) };
}

/** The maximum Action Points under a slow: "loss" less, but not below "floor" (and never raised by it). */
export function apAfterLoss(max, loss, floor = 0) {
  if (!(loss > 0)) return max;
  return Math.max(Math.min(max, floor), max - loss);
}

/** A speed with a flat change for the ways of movement a creature has; a slow leaves at least "min" metres. */
export function speedWithBonus(speed, bonus, min = 2) {
  if (!(speed > 0) || !bonus) return speed;
  return bonus > 0 ? speed + bonus : Math.max(Math.min(speed, min), speed + bonus);
}

/** Über-Beschleunigung: the aether damage of a movement, a quarter of the metres and at least 1. */
export const movementDamage = metres => (metres > 0 ? Math.max(1, Math.floor(metres / 4)) : 0);

/** Zeitige Rast: the hours it ages, doubled with every further use before an Anpassungspause (1, 2, 4 ...). */
export const restAgeing = uses => 2 ** Math.max(0, uses);

/** The Exhaustion of a Zeitige Rast: one for every further full day since the last long rest. */
export const newFullDays = (before, after) => Math.max(0, Math.floor(after / 24) - Math.floor(before / 24));

/** Momentstop: the extra turns, 1d4 plus half the level (rounded down) and 2 more per Überladung. */
export const frozenTurns = (roll, level, overcharge = 0) => roll + Math.floor(level / 2) + 2 * overcharge;

/** "width:3, depth:1, distance:2" of a Zeitschild: where it stands, in front of the caster and across the view. */
export function shieldShape(origin, toward, spec, pixelsPerMetre) {
  const angle = Math.atan2(toward.y - origin.y, toward.x - origin.x);
  const distance = (spec.distance || 0) * pixelsPerMetre;
  return {
    type: 'rectangle',
    // The rectangle lies across: its own width is the depth along the view, its height the width beside it.
    anchorX: 0.5,
    anchorY: 0.5,
    x: origin.x + Math.cos(angle) * distance,
    y: origin.y + Math.sin(angle) * distance,
    width: (spec.depth || 1) * pixelsPerMetre,
    height: (spec.width || 1) * pixelsPerMetre,
    rotation: angle * 180 / Math.PI,
  };
}
