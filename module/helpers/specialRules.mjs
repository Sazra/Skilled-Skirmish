/**
 * Pure rules of helpers/specialAbilities.mjs and the death triggers (testable without Foundry).
 */

/**
 * Add one attribute change to the collected ones.
 * @param {Object<string, number>|undefined} totals   Attribute -> net change so far.
 * @param {string} key
 * @param {number} delta
 * @return {{totals: Object<string, number>, changes: object[]}}   changes: the Active Effect changes (Base bonus).
 */
export function addAttributeShift(totals, key, delta) {
  const next = { ...(totals ?? {}) };
  next[key] = (next[key] ?? 0) + delta;
  const changes = Object.entries(next)
    .filter(([, value]) => value)
    .map(([attribute, value]) => ({ key: `system.attributeBonuses.${attribute}.base`, type: 'add', value: String(value), phase: 'initial', priority: 20 }));
  return { totals: next, changes };
}

/**
 * Whether a creature is dead: no Life and no Negative Life left, or the status "dead".
 * @param {object} system   Actor system data.
 * @param {string[]} [statuses]
 * @return {boolean}
 */
export function isDeadCreature(system, statuses = []) {
  if (statuses.includes('dead')) return true;
  return system?.life?.value === 0 && (system?.negativeLife?.value ?? 0) <= 0;
}

/**
 * The sum of the attribute modifiers of a creature, at least 0.
 * @param {object} attributes   actor.system.attributes
 * @return {number}
 */
export function attributeModifierSum(attributes) {
  return Math.max(0, Object.values(attributes ?? {}).reduce((sum, attribute) => sum + (Number(attribute?.mod) || 0), 0));
}

/**
 * The status list of a "removeStatus" ability: "restrained, prone, crippled:5". A status with rounds is only
 * suppressed for that long, the others are removed (and the creature is immune for a while).
 * @param {string} text
 * @return {{remove: string[], suppress: Array<{id: string, rounds: number}>}}
 */
export function parseStatusList(text) {
  const remove = [];
  const suppress = [];
  for (const raw of String(text ?? '').split(/[,\n]/)) {
    const [id, rounds] = raw.split(':').map(part => part.trim());
    if (!id) continue;
    const count = Math.floor(Number(rounds) || 0);
    if (count > 0) suppress.push({ id, rounds: count });
    else remove.push(id);
  }
  return { remove, suppress };
}

/**
 * Stacks of a status that turns into another one (4 short forms of madness are one long form).
 * @param {number} stacks
 * @param {number} at   Stacks that make one of the other status; 0 or 1 = never.
 * @return {{keep: number, gained: number}}
 */
export function escalateStacks(stacks, at) {
  if (!(at > 1) || stacks < at) return { keep: stacks, gained: 0 };
  return { keep: stacks % at, gained: Math.floor(stacks / at) };
}

/**
 * The wider radii of an aura: "3=12, 5=30" (from Blutlinie charge factor 3 on 12 m, from 5 on 30 m). Only the ones the
 * owner reaches are returned, narrowest first.
 * @param {string} text
 * @param {number} factor   The owner's charge factor (1 without Geerbte Macht).
 * @return {Array<{factor: number, radius: number}>}
 */
export function auraBoosts(text, factor) {
  return String(text ?? '').split(/[,\n]/)
    .map(raw => raw.split('=').map(part => Number(part.trim())))
    .filter(([needed, radius]) => Number.isFinite(needed) && radius > 0 && factor >= needed)
    .map(([needed, radius]) => ({ factor: needed, radius }))
    .sort((a, b) => a.radius - b.radius);
}

/**
 * How many runes a spell storage holds: counted like the charges of a Blutlinie ability.
 * @param {number} base
 * @param {{chargeFactor?: number, extraScale?: number}|null} [boost]
 * @param {number} [extra]   Uses from Starkes Blut.
 * @return {number}
 */
export function runeCapacity(base, boost = null, extra = 0) {
  return Math.max(0, base) * (boost?.chargeFactor ?? 1) + (extra ?? 0) * (boost?.extraScale ?? 1);
}

/**
 * Put a spell into the runes: the same spell replaces its rune, and the oldest ones make room.
 * @param {object[]} entries   Oldest first.
 * @param {{spellId: string}} stored
 * @param {number} capacity   At least 1.
 * @return {{entries: object[], dropped: object[]}}
 */
export function storeRune(entries, stored, capacity) {
  const next = entries.filter(entry => entry.spellId !== stored.spellId);
  const dropped = next.splice(0, Math.max(0, next.length - capacity + 1));
  next.push(stored);
  return { entries: next, dropped };
}
