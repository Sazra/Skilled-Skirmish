/**
 * The pure rules of earth magic (helpers/earthSpells.mjs): earth constructs and Manaresonanz, traps, columns, Erbauen,
 * Fleisch zu Stein. No Foundry calls, so they can be tested on their own.
 */

/** The kinds of constructs: how they behave under Manaresonanz (their numbers come from the spell). */
export const CONSTRUCT_KINDS = {
  // Aufspießen, Felsspeer: a spike in the ground.
  spike: {},
  spear: {},
  // Steinerne Faust: only the held creature suffers, and the spell ends.
  fist: { heldOnly: true },
  // Spießfalle, Splittermine: hidden, triggered by who steps on them.
  trap: { trap: true },
  shard: { trap: true, casterSafe: true, onePerField: true },
  // The resonance columns stay standing.
  energy: { column: true, stays: true },
  pulse: { column: true, stays: true },
  // Splittersturm: the storm bursts around its occupied area.
  storm: {},
  // Steinsäulensiegel: implodes once, on everyone inside.
  seal: { implode: true },
  // Dornenpeitsche (Naturmagie): a creature of its own that lashes at enemies.
  vine: { vine: true, stays: true },
};

/** A construct that Manaresonanz destroys (columns stay). */
export const isDestroyed = construct => !CONSTRUCT_KINDS[construct.kind]?.stays;

/**
 * "+1 per destroyed construct" (Pulsresonanzsäule): the bonus on every explosion of one Manaresonanz.
 * @param {Array<{kind: string, bonus?: number}>} constructs   Those within reach.
 * @return {number}
 */
export function resonanceBonus(constructs) {
  const pulses = constructs.filter(construct => construct.kind === 'pulse').length;
  return pulses ? constructs.filter(isDestroyed).length : 0;
}

/** The earth constructs that give an energy column its Mana: every one but itself. */
export function energyCount(column, constructs, metres) {
  return constructs.filter(other => other.id !== column.id && Math.hypot(other.x - column.x, other.y - column.y) <= metres).length;
}

/**
 * Each held creature belongs to the nearest construct of the spell that holds it.
 * @param {Array<{actorUuid: string, itemUuid: string, x: number, y: number}>} held
 * @param {Array<{id: string, itemUuid: string, x: number, y: number}>} constructs
 * @return {Map<string, string[]>}   Construct id -> held actor uuids.
 */
export function assignHeld(held, constructs) {
  const result = new Map();
  for (const creature of held) {
    const own = constructs.filter(construct => construct.itemUuid === creature.itemUuid);
    if (!own.length) continue;
    const distance = construct => Math.hypot(construct.x - creature.x, construct.y - creature.y);
    const nearest = own.reduce((best, construct) => (distance(construct) < distance(best) ? construct : best));
    if (!result.has(nearest.id)) result.set(nearest.id, []);
    result.get(nearest.id).push(creature.actorUuid);
  }
  return result;
}

/**
 * Whether a trap goes off for a creature.
 * @param {"enemies"|"notAllies"|"all"} filter
 * @param {number} own      Disposition of the one who set it (-1 hostile, 0 neutral, 1 friendly, -2 secret).
 * @param {number} other    Disposition of the creature.
 */
export function trapAffects(filter, own, other) {
  if (filter === 'all') return true;
  if (filter === 'notAllies') return other !== own;
  // Enemies: the opposite side; neutral creatures have none.
  return own !== 0 && other === -own;
}

/** The points of a move, close enough together that nothing of the size of "step" is jumped over. */
export function pathPoints(from, to, step) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const count = Math.max(1, Math.ceil(length / Math.max(1, step)));
  return Array.from({ length: count }, (value, i) => ({
    x: from.x + (to.x - from.x) * (i + 1) / count,
    y: from.y + (to.y - from.y) * (i + 1) / count,
  }));
}

/** The six columns of the Steinsäulensiegel around a point, and the walls between them. */
export function hexagon(centre, radius) {
  const points = Array.from({ length: 6 }, (value, i) => {
    const angle = Math.PI / 3 * i;
    return { x: Math.round(centre.x + radius * Math.cos(angle)), y: Math.round(centre.y + radius * Math.sin(angle)) };
  });
  const walls = points.map((point, i) => [point.x, point.y, points[(i + 1) % 6].x, points[(i + 1) % 6].y]);
  return { points, walls };
}

/** Erbauen: Mana per cubic metre by material and by casting it at once or as a ritual. */
export const BUILD_MANA = { earth: { cast: 15, ritual: 25 }, stone: { cast: 30, ritual: 50 } };

/** The smallest volume of a ritual. */
export const BUILD_RITUAL_MINIMUM = 10;

/**
 * @param {number} volume   Cubic metres.
 * @param {"earth"|"stone"} material
 * @param {boolean} ritual   As a ritual the earth or stone is created, not just formed.
 * @return {{volume: number, mana: number, ap: number, minutes: number}}
 */
export function buildCost(volume, material = 'earth', ritual = false) {
  const cubic = Math.max(ritual ? BUILD_RITUAL_MINIMUM : 1, Math.ceil(Number(volume) || 0));
  const rate = BUILD_MANA[material] ?? BUILD_MANA.earth;
  return { volume: cubic, mana: cubic * rate[ritual ? 'ritual' : 'cast'], ap: ritual ? 0 : cubic * 6, minutes: ritual ? cubic : 0 };
}

/**
 * One saving throw of a tally (Fleisch zu Stein: three passed saves free the creature, three failed ones turn it to stone).
 * @param {{need: number, passed?: number, failed?: number}} tally
 * @param {boolean} success
 * @return {{passed: number, failed: number, result: "open"|"freed"|"lost"}}
 */
export function tallySave(tally, success) {
  const passed = (tally.passed ?? 0) + (success ? 1 : 0);
  const failed = (tally.failed ?? 0) + (success ? 0 : 1);
  return { passed, failed, result: passed >= tally.need ? 'freed' : failed >= tally.need ? 'lost' : 'open' };
}

/** "key:value, key:value" (or one per line): what each Überladung adds to the values of an effect. */
export function parseOverchargeChanges(text) {
  return String(text ?? '').split(/[,\n]/).map(part => part.split(':').map(piece => piece.trim()))
    .filter(([key, value]) => key && Number.isFinite(Number(value)))
    .map(([key, value]) => ({ key, value: Number(value) }));
}

/** Which values "double without armour" covers: the protection, never a speed or a percentage. */
export const isProtectionKey = key => /armorClass|MagicResistance/i.test(String(key ?? ''));

/** The changes of an effect with what the Überladungen add and, without armour, doubled protection. */
export function scaleChanges(changes, { overcharge = 0, perOvercharge = [], double = false } = {}) {
  return (changes ?? []).map(change => {
    if (change.value === '' || !Number.isFinite(Number(change.value))) return change;
    let value = Number(change.value);
    for (const step of perOvercharge) if (step.key === change.key) value += step.value * overcharge;
    if (double && change.type === 'add' && isProtectionKey(change.key)) value *= 2;
    return { ...change, value: String(value) };
  });
}

/** "8, 4": the metres each range of a spell grows per Überladung; blank entries keep the common rule. */
export function parseRangeGrowth(text) {
  const parts = String(text ?? '').split(',').map(part => part.trim());
  if (parts.every(part => !part)) return null;
  return parts.map(part => (part === '' || !Number.isFinite(Number(part)) ? undefined : Number(part)));
}
