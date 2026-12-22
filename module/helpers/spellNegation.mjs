/**
 * Magiebann (Anathema, system.spellSaveNegates): a spell whose saving throw the creature passed does nothing to it. The
 * passed save is remembered on the creature per spell card and saving throw; "Schaden anwenden" of that save's damage then
 * does nothing for it (a failed save against the same card takes the entry back - the last roll counts).
 */

const FLAG = 'negatedSaves';
/** Only the newest entries are kept. */
const KEEP = 30;

/**
 * @param {Actor|null} actor
 * @return {boolean}
 */
function negatesSpells(actor) {
  return (Number(actor?.system?.spellSaveNegates) || 0) > 0;
}

/**
 * The remembered list after one saving throw.
 * @param {string[]} list
 * @param {string} messageId
 * @param {number} saveIndex
 * @param {boolean} success
 * @return {string[]}
 */
export function updateNegatedList(list, messageId, saveIndex, success) {
  const key = `${messageId}:${saveIndex}`;
  const rest = (list ?? []).filter(entry => entry !== key);
  return (success ? [...rest, key] : rest).slice(-KEEP);
}

/**
 * Remember the outcome of a saving throw against a spell card.
 * @param {Actor} actor   The one who rolled.
 * @param {string|undefined} messageId   The spell card.
 * @param {number} saveIndex
 * @param {boolean} success
 * @return {Promise<boolean>}   Whether the spell now does nothing to the actor.
 */
export async function recordSpellSave(actor, messageId, saveIndex, success) {
  if (!messageId || !negatesSpells(actor)) return false;
  await actor.setFlag('sksk', FLAG, updateNegatedList(actor.getFlag('sksk', FLAG), messageId, saveIndex, success));
  return !!success;
}

/**
 * @param {Actor} actor
 * @param {string|undefined} messageId
 * @param {number} saveIndex
 * @return {boolean}   The actor passed this save of this spell card and negates such spells.
 */
export function isSpellNegated(actor, messageId, saveIndex) {
  return !!messageId && negatesSpells(actor) && (actor.getFlag('sksk', FLAG) ?? []).includes(`${messageId}:${saveIndex}`);
}
