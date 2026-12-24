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
