import { getActorSkillLevel } from './skills.mjs';

/**
 * Totem's own list-slot count: the Totem skill's own level, adjusted by the
 * GM tab's totemSlotsBonus (added first) then totemSlotsMultiplier (applied
 * after) - floored, never negative. See data/actor-base.mjs#
 * totemSlotsBonus/totemSlotsMultiplier.
 * @param {Actor} actor
 * @return {number}
 */
export function computeTotemSlots(actor) {
  const level = getActorSkillLevel(actor, 'totem');
  const bonus = actor.system.totemSlotsBonus ?? 0;
  const multiplier = actor.system.totemSlotsMultiplier ?? 1;
  return Math.max(0, Math.floor((level + bonus) * multiplier));
}

/**
 * The actor's totems list, resized (padded with empty entries, or
 * truncated) to its current slot count - a pure read, doesn't persist
 * anything itself. apps/totem-dialog.mjs writes the resized array back on
 * every row action, so index-based updates always stay valid even after
 * the Totem skill's level or its GM-tab adjustments change.
 * @param {Actor} actor
 * @return {Array<{name: string, bound: boolean, active: boolean,
 *   effectId: string, manaCostPerRound: number}>}
 */
export function getResizedTotems(actor) {
  const slots = computeTotemSlots(actor);
  const current = actor.system.totems ?? [];
  const resized = current.slice(0, slots).map(entry => ({ ...entry }));
  while (resized.length < slots) {
    resized.push({ name: '', bound: false, active: false, effectId: '', manaCostPerRound: 0 });
  }
  return resized;
}

/** The attributes a totem can strengthen. */
const TOTEM_ATTRIBUTES = ['str', 'dex', 'con', 'per', 'wil', 'aur', 'cha', 'app'];

/**
 * The attribute choices of a totem row for the dialog's select.
 * @param {string} selected
 * @return {Array<{key: string, label: string, selected: boolean}>}
 */
export function getTotemAttributeChoices(selected = '') {
  return TOTEM_ATTRIBUTES.map(key => ({
    key, selected: key === selected,
    label: game.i18n.localize(`SKSK.Attribute.${key.charAt(0).toUpperCase()}${key.slice(1)}.long`),
  }));
}

/**
 * Keep the totem's linked effect in step with its chosen attribute: the creature's system.totemAttributeBonus on that
 * attribute (Ulfsark, Totemkrieger) as a managed change; any older managed change is replaced.
 * @param {Actor} actor
 * @param {{effectId: string, attribute: string}} entry
 * @return {Promise<void>}
 */
export async function syncTotemAttributeEffect(actor, entry) {
  const effect = entry.effectId ? actor.effects.get(entry.effectId) : null;
  if (!effect) return;
  const oldKey = effect.getFlag('sksk', 'totemAttributeKey') ?? '';
  const bonus = Number(actor.system.totemAttributeBonus) || 0;
  const newKey = entry.attribute && bonus ? `system.attributeBonuses.${entry.attribute}.special` : '';
  if (oldKey === newKey && !newKey) return;
  const changes = (effect.system.changes ?? []).filter(change => !oldKey || change.key !== oldKey).map(change => ({ ...change }));
  if (newKey) changes.push({ key: newKey, type: 'add', value: String(bonus), phase: 'initial', priority: 20 });
  await effect.update({ 'system.changes': changes, 'flags.sksk.totemAttributeKey': newKey });
}

/**
 * The copy of a totem's Talent on the actor while the totem is active (a Talent dropped on the row gives its ability then).
 * @param {Actor} actor
 * @param {number} index
 * @return {Item|undefined}
 */
export function findTotemTalentCopy(actor, index) {
  return actor.items.find(item => item.getFlag('sksk', 'totemSlot') === index);
}

/**
 * Give the actor the row's Talent (a copy, with the charges it had when the totem was last active).
 * @param {Actor} actor
 * @param {object} entry   The totem row.
 * @param {number} index
 * @return {Promise<void>}
 */
export async function addTotemTalent(actor, entry, index) {
  if (!entry.itemUuid || findTotemTalentCopy(actor, index)) return;
  const source = await fromUuid(entry.itemUuid);
  if (!source || source.type !== 'talent') return;
  const data = source.toObject();
  delete data._id;
  foundry.utils.setProperty(data, 'flags.sksk.totemSlot', index);
  foundry.utils.setProperty(data, 'system.abilityChargesUsed', entry.abilityChargesUsed ?? 0);
  await actor.createEmbeddedDocuments('Item', [data]);
}

/**
 * Take the row's Talent away again and remember its charges.
 * @param {Actor} actor
 * @param {number} index
 * @return {Promise<number|null>}   The charges spent at that moment, or null if the actor had no copy.
 */
export async function removeTotemTalent(actor, index) {
  const copy = findTotemTalentCopy(actor, index);
  if (!copy) return null;
  const used = copy.system.abilityChargesUsed ?? 0;
  await copy.delete();
  return used;
}
