/**
 * The pure rules behind the after-effects of spells (helpers/ongoing.mjs), the damage of a saving throw and the map
 * templates (helpers/spellArea.mjs). No Foundry calls, so they can be tested on their own.
 */

/** More ticks than this are never worked out at once (a very long jump of the calendar). */
export const MAX_TICKS = 5000;

/** How long one round lasts in seconds. */
export const ROUND_SECONDS = 6;

/**
 * The share of a damage entry that arrives, by the saving throw's result.
 * @param {"none"|"half"|"full"|"only"} onSave   What a passed save does to it: nothing arrives, half, all of it, or it
 *   only arrives on a passed save.
 * @param {boolean|null} success   null: no saving throw was rolled.
 * @return {0|0.5|1}
 */
export function outcomeShare(onSave, success) {
  if (success === null || success === undefined) return onSave === 'only' ? 0 : 1;
  if (!success) return onSave === 'only' ? 0 : 1;
  if (onSave === 'half') return 0.5;
  return onSave === 'full' || onSave === 'only' ? 1 : 0;
}

/**
 * The already rolled entries that apply after a saving throw; a halved amount is rounded up.
 * @param {Array<{amount: number, onSave?: string}>} entries
 * @param {boolean} success
 * @return {Array<object>}
 */
export function entriesForSave(entries, success) {
  const result = [];
  for (const { onSave = 'none', ...entry } of entries ?? []) {
    const share = outcomeShare(onSave, success);
    if (!share) continue;
    const amount = Math.ceil(entry.amount * share);
    if (amount > 0) result.push({ ...entry, amount });
  }
  return result;
}

/**
 * What a passage of world time means for one after-effect.
 * @param {object} options
 * @param {number} options.seconds   The time that passed now.
 * @param {number} [options.pending=0]   Seconds left over from before.
 * @param {number} [options.outsideMinutes=0]   Outside Combat it only ticks every so many minutes (0: every round).
 * @param {number|null} [options.remaining=null]   Rounds it still lasts (null: until removed).
 * @return {{ticks: number, remaining: number|null, pending: number, expired: boolean}}
 */
export function planElapsed({ seconds, pending = 0, outsideMinutes = 0, remaining = null }) {
  const total = Math.max(0, pending) + Math.max(0, seconds);
  if (!(outsideMinutes > 0)) {
    const rounds = Math.floor(total / ROUND_SECONDS);
    const ticks = Math.min(rounds, remaining ?? rounds, MAX_TICKS);
    const left = remaining === null ? null : remaining - ticks;
    return { ticks, remaining: left, pending: total - rounds * ROUND_SECONDS, expired: left === 0 };
  }
  const interval = outsideMinutes * 60;
  const life = remaining === null ? Infinity : remaining * ROUND_SECONDS;
  const ticks = Math.min(Math.floor(Math.min(total, life) / interval), MAX_TICKS);
  if (total >= life) return { ticks, remaining: 0, pending: 0, expired: true };
  const used = ticks * interval;
  const left = remaining === null ? null : remaining - Math.floor(used / ROUND_SECONDS);
  return { ticks, remaining: left, pending: total - used, expired: false };
}

/** A share in percent of the damage that arrived, rounded up. */
export function shareOf(amount, percent) {
  return amount > 0 && percent > 0 ? Math.ceil(amount * percent / 100) : 0;
}

/** Metres per unit of a Scene's grid. */
export function metresPerUnit(units) {
  const unit = String(units ?? '').trim().toLowerCase();
  if (unit === 'km') return 1000;
  if (unit === 'ft' || unit === 'feet') return 0.3048;
  return 1;
}

/** The range indicators that cover an area on the map. */
export const AREA_INDICATORS = ['radius', 'sphere', 'cone', 'line', 'square', 'cuboid', 'ring'];

/** Opening angle of a cone and width of a line. */
export const CONE_ANGLE = 60;
export const LINE_WIDTH_METRES = 1;

/**
 * The Region shape of a spell's range. A Quader's distance is its volume, so it gets the cube root as side.
 * @param {string} indicator
 * @param {number} distance   Metres (m³ for a Quader).
 * @param {number} pixelsPerMetre
 * @param {number|null} [width]   Metres, of a line that is broader than usual.
 * @return {object|null}
 */
export function areaShape(indicator, distance, pixelsPerMetre, width = null) {
  if (!(distance > 0) || !(pixelsPerMetre > 0)) return null;
  const size = Math.max(1, Math.round(distance * pixelsPerMetre));
  if (indicator === 'radius' || indicator === 'sphere') return { type: 'circle', x: 0, y: 0, radius: size };
  if (indicator === 'cone') return { type: 'cone', x: 0, y: 0, radius: size, angle: CONE_ANGLE, rotation: 0 };
  if (indicator === 'line') {
    return { type: 'line', x: 0, y: 0, length: size, width: Math.max(1, Math.round((width > 0 ? width : LINE_WIDTH_METRES) * pixelsPerMetre)), rotation: 0 };
  }
  // A ring wall: the radius is its middle line, the width its thickness.
  if (indicator === 'ring') {
    const half = Math.max(1, Math.round((width > 0 ? width : LINE_WIDTH_METRES) * pixelsPerMetre / 2));
    return { type: 'ring', x: 0, y: 0, radius: size, innerWidth: half, outerWidth: half };
  }
  if (indicator === 'square' || indicator === 'cuboid') {
    const side = indicator === 'cuboid' ? Math.max(1, Math.round(Math.cbrt(distance) * pixelsPerMetre)) : size;
    return { type: 'rectangle', x: 0, y: 0, width: side, height: side, anchorX: 0.5, anchorY: 0.5, rotation: 0 };
  }
  return null;
}
