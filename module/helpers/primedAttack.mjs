/**
 * The resource use kind "primeAttack" (Adlerauge): the ability marks the NEXT attack of the user - the kinds of
 * `cures` ("ranged, spell"; also "melee") - with the traits of `bonus`: "autoHit" (no attack roll, it hits) and
 * "maximize" (every damage die shows its highest face). The mark stays until such an attack uses it up.
 */
import { payPlainAbility } from './abilityRolls.mjs';
import { postActionChatCard } from './actions.mjs';

const FLAG = 'primedAttack';
const line = text => `<div class="sksk-roll-line">${text}</div>`;
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
const words = (text, fallback) => (String(text ?? '').trim() || fallback).split(',').map(word => word.trim()).filter(Boolean);

/** The mark of the actor for this kind of attack ("ranged", "spell", "melee"), or null. */
export function findPrimedAttack(actor, kind) {
  return [...(actor?.effects ?? [])].find(effect => !effect.disabled && effect.getFlag('sksk', FLAG)?.kinds?.includes(kind)) ?? null;
}

/**
 * Use up the mark for an attack that is made now.
 * @param {Actor|null} actor
 * @param {string} kind
 * @return {Promise<{autoHit: boolean, maximize: boolean, line: string}|null>}
 */
export async function consumePrimedAttack(actor, kind) {
  const effect = findPrimedAttack(actor, kind);
  if (!effect) return null;
  const { autoHit, maximize } = effect.getFlag('sksk', FLAG);
  const name = effect.name;
  await effect.delete();
  const traits = [autoHit && 'SKSK.PrimedAttack.AutoHit', maximize && 'SKSK.PrimedAttack.Maximize']
    .filter(Boolean).map(key => game.i18n.localize(key)).join(', ');
  return { autoHit: !!autoHit, maximize: !!maximize, line: line(`<strong>${esc(name)}: ${traits}</strong>`) };
}

/**
 * @param {Actor} actor
 * @param {Item} item
 * @param {import('./abilityCharges.mjs').AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function usePrimeAttackAbility(actor, item, ability) {
  const use = ability.resourceUse;
  const name = ability.name;
  if (actor.effects.some(effect => effect.getFlag('sksk', FLAG)?.originUuid === item.uuid)) {
    return ui.notifications.warn(game.i18n.format('SKSK.PrimedAttack.Already', { name }));
  }
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;

  const traits = words(use.bonus, 'autoHit, maximize');
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name,
    img: item.img || 'icons/svg/target.svg',
    origin: item.uuid,
    flags: { sksk: { [FLAG]: { originUuid: item.uuid, kinds: words(use.cures, 'ranged, spell'), autoHit: traits.includes('autoHit'), maximize: traits.includes('maximize') } } },
  }]);
  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0,
    costLines.join('') + line(game.i18n.localize('SKSK.PrimedAttack.Ready')));
}
