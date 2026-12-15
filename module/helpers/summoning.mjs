/**
 * Beschwörung's (Summoning) own list-slot count: the Willpower modifier,
 * adjusted by the GM tab's summonSlotsBonus (added first) then
 * summonSlotsMultiplier (applied after) - floored, never negative. See
 * data/actor-base.mjs#summonSlotsBonus/summonSlotsMultiplier.
 * @param {Actor} actor
 * @return {number}
 */
export function computeSummonSlots(actor) {
  const wilMod = actor.system.attributes?.wil?.baseMod ?? 0;
  const bonus = actor.system.summonSlotsBonus ?? 0;
  const multiplier = actor.system.summonSlotsMultiplier ?? 1;
  const minimum = actor.system.summonSlotsMinimum ?? 0;
  return Math.max(0, minimum, Math.floor((wilMod + bonus) * multiplier));
}

/**
 * The actor's summons list, resized (padded with empty entries, or
 * truncated) to its current slot count - a pure read, doesn't persist
 * anything itself. apps/summoning-dialog.mjs writes the resized array back
 * on every row action, so index-based updates always stay valid even after
 * the Willpower modifier or its GM-tab adjustments change.
 * @param {Actor} actor
 * @return {Array<{name: string, level: number, summoned: boolean}>}
 */
export function getResizedSummons(actor) {
  const rows = computeSummonRows(actor);
  const current = actor.system.summons ?? [];
  const resized = current.slice(0, rows).map(entry => ({ ...entry }));
  while (resized.length < rows) resized.push({ name: '', level: 1, summoned: false, kind: 'other' });
  return resized;
}

/**
 * How many times the normal amount of creatures of a kind the actor can keep (Nekromant: Untote x2).
 * @param {Actor} actor
 * @param {string} kind   A kind of data/summonKinds.mjs.
 * @return {number}   At least 1.
 */
export function getSummonCapacityMultiplier(actor, kind) {
  return Math.max(1, Number(actor.system.summonCapacityMultiplier?.[kind] ?? 1) || 1);
}

/**
 * The rows of the summons list: every slot, times the largest capacity multiplier of any kind (a row of a kind with the
 * multiplier x fills 1/x of a slot).
 * @param {Actor} actor
 * @return {number}
 */
export function computeSummonRows(actor) {
  const slots = computeSummonSlots(actor);
  const largest = Math.max(1, ...Object.values(actor.system.summonCapacityMultiplier ?? {}).map(value => Number(value) || 1));
  return Math.ceil(slots * largest - 1e-9);
}

/**
 * How much of the slots the summoned creatures fill (each one 1 / the multiplier of its kind).
 * @param {Actor} actor
 * @return {number}
 */
export function computeSummonUsage(actor) {
  return (actor.system.summons ?? []).filter(entry => entry.summoned)
    .reduce((sum, entry) => sum + 1 / getSummonCapacityMultiplier(actor, entry.kind ?? 'other'), 0);
}

/**
 * Whether one more creature of this kind fits into the slots.
 * @param {Actor} actor
 * @param {string} kind
 * @return {boolean}
 */
export function canSummonKind(actor, kind) {
  return computeSummonUsage(actor) + 1 / getSummonCapacityMultiplier(actor, kind) <= computeSummonSlots(actor) + 1e-9;
}

/**
 * How many of the actor's summon slots are currently active (summoned) -
 * used by helpers/rest.mjs#applyRest to scale Summoning's "summonExistenceDay"
 * FP grant on a qualifying Pause, one grant per active slot.
 * @param {Actor} actor
 * @return {number}
 */
export function countActiveSummons(actor) {
  return (actor.system.summons ?? []).filter(entry => entry.summoned).length;
}
