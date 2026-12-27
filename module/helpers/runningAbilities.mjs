/**
 * The abilities of an actor that count right now and carry a certain field (auras, poison harvest): chosen and unlocked,
 * a Blutlinie's from 20% share, and an "active" one only while it is switched on.
 */
import { holdsAbilityList, isAbilityAvailable } from './abilityChoice.mjs';

/**
 * @param {Actor|null} actor
 * @param {(entry: object) => boolean} test
 * @return {Array<{item: Item, index: number, entry: object}>}
 */
export function runningAbilities(actor, test) {
  const found = [];
  for (const item of actor?.items ?? []) {
    if (!holdsAbilityList(item)) continue;
    (item.system.abilities ?? []).forEach((entry, index) => {
      if (!test(entry) || (entry.type === 'active' && !entry.active) || !isAbilityAvailable(actor, item, index)) return;
      found.push({ item, index, entry });
    });
  }
  return found;
}
