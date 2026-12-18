import { registerGmRelayAction, requestGmAction } from './gmRelay.mjs';

/**
 * The Ausweichen action (helpers/actions.mjs#useDodge) as a state: an effect on the dodging actor that recommends Nachteil on
 * attacks against it - as many attacks as the action's card says - and ends at the actor's next turn. Every attack that is
 * evaluated against the actor (the hit evaluation, from the chat card or automatic) uses up one of the attacks; the last one
 * removes the effect. While it lasts the actor also gets system.dodgeArmorClassBonus on its AC (Gelernt im Ausweichen).
 */

/** Marks the effect. */
export const DODGE_FLAG = 'dodge';

/**
 * The actor's running dodge effect.
 * @param {Actor|null} actor
 * @return {ActiveEffect|null}
 */
export function getDodgeEffect(actor) {
  return actor?.effects?.find(effect => !effect.disabled && effect.getFlag('sksk', DODGE_FLAG)) ?? null;
}

/**
 * Put the dodge effect on an actor (replacing an earlier one).
 * @param {Actor} actor
 * @param {number} count   How many attacks get the Nachteil.
 * @param {{label?: string, acBonus?: boolean}} [options]   label: the name of the effect (default "Ausweichen (n)"); acBonus
 *   false: no system.dodgeArmorClassBonus while it lasts (Heldenhaftigkeit).
 * @return {Promise<void>}
 */
export async function placeDodgeEffect(actor, count, { label = '', acBonus = true } = {}) {
  const old = actor.effects.filter(effect => effect.getFlag('sksk', DODGE_FLAG)).map(effect => effect.id);
  if (old.length) await actor.deleteEmbeddedDocuments('ActiveEffect', old);
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: label ? `${label} (${count})` : game.i18n.format('SKSK.Action.DodgeEffect', { count }),
    img: 'icons/svg/shield.svg',
    disabled: false,
    transfer: false,
    changes: [{ key: 'system.attackedAdvantageAll', type: 'add', value: '-1', phase: 'initial', priority: 20 }],
    duration: { value: 1, units: 'rounds', expiry: 'turnStart' },
    flags: { sksk: { [DODGE_FLAG]: { remaining: count, acBonus, label } } },
  }]);
}

async function useUpDodge(actor) {
  const effect = getDodgeEffect(actor);
  if (!effect) return;
  const remaining = (effect.getFlag('sksk', DODGE_FLAG)?.remaining ?? 1) - 1;
  if (remaining <= 0) await effect.delete();
  else {
    const label = effect.getFlag('sksk', DODGE_FLAG)?.label;
    await effect.update({ name: label ? `${label} (${remaining})` : game.i18n.format('SKSK.Action.DodgeEffect', { count: remaining }), [`flags.sksk.${DODGE_FLAG}.remaining`]: remaining });
  }
}

registerGmRelayAction('useUpDodge', async (data) => {
  const actor = await fromUuid(data.actorUuid);
  if (actor) await useUpDodge(actor);
});

/**
 * An attack was evaluated against the defender: one of the attacks its dodge covers is used up.
 * @param {Actor|null} defender
 * @param {boolean} [direct=false]   The caller already runs where it can write.
 * @return {Promise<string>}   The chat line ("" if there is no dodge).
 */
export async function consumeDodgeCharge(defender, direct = false) {
  const effect = getDodgeEffect(defender);
  if (!effect) return '';
  const remaining = (effect.getFlag('sksk', DODGE_FLAG)?.remaining ?? 1) - 1;
  if (direct || defender.isOwner) await useUpDodge(defender);
  else if (!requestGmAction('useUpDodge', { actorUuid: defender.uuid })) return '';
  return `<div class="sksk-roll-line sksk-roll-effect-consumed">${game.i18n.format('SKSK.Action.DodgeUsedUp', { remaining: Math.max(0, remaining) })}</div>`;
}
