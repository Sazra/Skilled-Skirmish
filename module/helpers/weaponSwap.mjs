import { isCombatActive, isActorsOwnTurn } from './statusEffects.mjs';
import { weaponSwapStep } from './weaponSwapRules.mjs';
import { isWeaponLocked } from './weaponEnchant.mjs';

/**
 * Drawing and sheathing weapons (toggling "equipped" of a weapon) in a combat costs 1 AP on the creature's own turn and 1 RP outside
 * it for every step (helpers/weaponSwapRules.mjs); Inventarmeister (system.weaponSwapFree) pays nothing, Zweiwaffenkämpfer
 * (system.weaponSwapPair) draws or sheathes two weapons for the price of one. Outside a combat nothing is paid. A step the creature
 * cannot pay is refused.
 */

const FLAG = 'weaponSwapPending';

/**
 * Whether this update is a weapon being drawn or sheathed by a creature in the running combat.
 * @param {Item} item
 * @param {object} changes
 * @return {"equip"|"unequip"|null}
 */
function swapDirection(item, changes) {
  if (item.type !== 'weapon' || !(item.parent instanceof Actor)) return null;
  const to = foundry.utils.getProperty(changes, 'system.equipped');
  if (to === undefined || to === item.system.equipped) return null;
  if (!isCombatActive()) return null;
  const actor = item.parent;
  if (!game.combat.combatants.some(combatant => combatant.actorId === actor.id)) return null;
  return to ? 'equip' : 'unequip';
}

/** Register the hooks that charge the steps. */
export function registerWeaponSwapHooks() {
  Hooks.on('preUpdateItem', (item, changes, options, userId) => {
    if (game.user.id !== userId) return;
    // Profane Waffe: the cursed weapon cannot be put away or changed while the spell lasts, in or out of Combat.
    if (foundry.utils.getProperty(changes, 'system.equipped') === false && item.system.equipped && isWeaponLocked(item)) {
      ui.notifications.warn(game.i18n.format('SKSK.WeaponEnchant.Locked', { weapon: item.name }));
      return false;
    }
    const direction = swapDirection(item, changes);
    if (!direction) return;
    const actor = item.parent;
    const combat = game.combat;
    const step = weaponSwapStep({
      free: (actor.system.weaponSwapFree ?? 0) > 0, pairs: (actor.system.weaponSwapPair ?? 0) > 0, direction,
      pending: actor.getFlag('sksk', FLAG) ?? null, round: combat.round, turn: combat.turn,
    });
    const ownTurn = isActorsOwnTurn(actor);
    if (step.cost > 0) {
      const have = ownTurn ? actor.system.actionPoints?.value ?? 0 : actor.system.reactionPoints?.value ?? 0;
      if (have < step.cost) {
        ui.notifications.warn(game.i18n.localize(ownTurn ? 'SKSK.Action.NotEnoughAP' : 'SKSK.Action.NotEnoughRP'));
        return false;
      }
    }
    options.skskWeaponSwap = { ...step, ownTurn };
  });
  Hooks.on('updateItem', async (item, changes, options, userId) => {
    if (game.user.id !== userId || !options.skskWeaponSwap) return;
    const actor = item.parent;
    const { cost, pending, ownTurn } = options.skskWeaponSwap;
    const update = {};
    if (cost > 0) update[ownTurn ? 'system.actionPoints.value' : 'system.reactionPoints.value'] = Math.max(0, (ownTurn ? actor.system.actionPoints.value : actor.system.reactionPoints.value) - cost);
    if (Object.keys(update).length) await actor.update(update);
    if (pending) await actor.setFlag('sksk', FLAG, pending);
    else if (actor.getFlag('sksk', FLAG)) await actor.unsetFlag('sksk', FLAG);
    if (cost > 0) ui.notifications.info(game.i18n.format(ownTurn ? 'SKSK.WeaponSwap.PaidAp' : 'SKSK.WeaponSwap.PaidRp', { name: item.name, cost }));
  });
}
