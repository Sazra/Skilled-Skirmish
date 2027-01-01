/**
 * Locks on the USE of abilities (Blutritus: no Blutlinien abilities while it runs). Four switches on the actor,
 * data/actor-base.mjs#abilityLock, set by Active Effects (or a self effect's "changes" line):
 *   system.abilityLock.class     - the abilities of the actor's Classes
 *   system.abilityLock.species   - the abilities of its Species
 *   system.abilityLock.talent    - the abilities of every Talent (Blutlinien included)
 *   system.abilityLock.bloodline - only the abilities of Blutlinien (item type "bloodline"; old Blutlinien-Talente, talentType "bloodline", too)
 * Only the use of an active or once ability is blocked (helpers/abilityRolls.mjs); passive abilities and ending
 * an active ability keep working.
 */

export const ABILITY_LOCK_CATEGORIES = Object.freeze(['class', 'species', 'talent', 'bloodline']);

/**
 * The lock categories an item's abilities belong to.
 * @param {{type: string, system?: {talentType?: string}}} item
 * @return {string[]}
 */
export function abilityLockCategories(item) {
  if (item?.type === 'class') return ['class'];
  if (item?.type === 'species') return ['species'];
  if (item?.type === 'bloodline') return ['talent', 'bloodline'];
  if (item?.type === 'talent') return item.system?.talentType === 'bloodline' ? ['talent', 'bloodline'] : ['talent'];
  return [];
}

/**
 * The first lock of the actor that covers this item's abilities, or null.
 * @param {{system?: {abilityLock?: object}}|null} actor
 * @param {{type: string, system?: object}} item
 * @return {string|null}
 */
export function findAbilityLock(actor, item) {
  const lock = actor?.system?.abilityLock;
  if (!lock) return null;
  return abilityLockCategories(item).find(category => lock[category]) ?? null;
}

/**
 * Warn and return true if the use of the item's ability is locked.
 * @param {Actor} actor
 * @param {Item} item
 * @param {string} name   The ability's name for the warning.
 * @return {boolean}
 */
export function abilityLockedOrWarn(actor, item, name) {
  // Drachenblut: the draconic Blutlinien rest (helpers/bloodSpells.mjs).
  if (Number(actor?.system?.draconicLock) > 0 && item?.type === 'bloodline' && item.system.exclusiveGroup === 'drakonisch') {
    ui.notifications.warn(game.i18n.format('SKSK.Blood.LockedSpell', { name }));
    return true;
  }
  const category = findAbilityLock(actor, item);
  if (!category) return false;
  ui.notifications.warn(game.i18n.format('SKSK.AbilityLock.Blocked', {
    name, category: game.i18n.localize(`SKSK.AbilityLock.Category.${category}`),
  }));
  return true;
}
