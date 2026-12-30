/**
 * Pure rules of the water magic (walls, pulls, the Tsunami's casting time). No Foundry calls, so they can be tested.
 */

/** Seconds of a Combat round and rounds of a minute. */
export const ROUNDS_PER_MINUTE = 10;

/**
 * Whether the straight line between two points passes through a zone: samples are tested every "step" pixels.
 * @param {(point: {x: number, y: number}) => boolean} inside
 * @param {{x: number, y: number}} from
 * @param {{x: number, y: number}} to
 * @param {number} step
 * @return {boolean}
 */
export function lineCrosses(inside, from, to, step) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const count = Math.max(1, Math.ceil(length / Math.max(1, step)));
  for (let i = 0; i <= count; i++) {
    const share = i / count;
    if (inside({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share })) return true;
  }
  return false;
}

/**
 * Where a creature ends up that is pulled towards a point, never beyond it.
 * @param {{x: number, y: number}} from   The creature's centre.
 * @param {{x: number, y: number}} to
 * @param {number} pixels   How far it is pulled.
 * @return {{dx: number, dy: number}}
 */
export function pullOffset(from, to, pixels) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (!(length > 0) || !(pixels > 0)) return { dx: 0, dy: 0 };
  const share = Math.min(1, pixels / length);
  return { dx: (to.x - from.x) * share, dy: (to.y - from.y) * share };
}

/** "10, 8" -> [10, 8]: the water magic levels of the helpers in a circle. */
export function parseHelperLevels(text) {
  return String(text ?? '').split(/[,;\s]+/).map(part => Math.floor(Number(part)))
    .filter(level => Number.isFinite(level) && level > 0);
}

/**
 * The rounds a casting of some minutes takes once every taking part mage shortens it by twice their level; never less
 * than a minute.
 * @param {number} minutes
 * @param {number[]} levels   The caster's and the helpers'.
 * @return {{rounds: number, saved: number}}
 */
export function circleCastRounds(minutes, levels) {
  const full = Math.max(1, Math.floor(Number(minutes) || 0)) * ROUNDS_PER_MINUTE;
  const saved = levels.reduce((sum, level) => sum + 2 * Math.max(0, level), 0);
  const rounds = Math.max(ROUNDS_PER_MINUTE, full - saved);
  return { rounds, saved: full - rounds };
}

/**
 * Further values on the changes of an effect (rules.effectChanges): added to the change with the same key, else a
 * change of its own.
 * @param {Array<{key: string, type?: string, value: (string|number)}>} changes
 * @param {Array<{key: string, value: number}>} extra
 */
export function addEffectChanges(changes, extra) {
  const result = (changes ?? []).map(change => ({ ...change }));
  for (const { key, value } of extra) {
    const found = result.find(change => change.key === key && (change.type ?? 'add') === 'add' && Number.isFinite(Number(change.value)));
    if (found) found.value = String(Number(found.value) + value);
    else result.push({ key, type: 'add', value: String(value), phase: 'initial', priority: 20 });
  }
  return result;
}
