/**
 * The resource use kind "primeAttack" (Adlerauge): the ability marks the NEXT attack of the user - the kinds of
 * `cures` ("ranged, spell"; also "melee", "unarmed") - with `rate` as further damage (a formula, "@ac" = the own Armor
 * Class; weapon and unarmed attacks) and with the traits of `bonus`: "autoHit" (no attack roll, it hits),
 * "maximize" (every damage die shows its highest face) and "free" (a free action, noted on the card; the mark lasts
 * one round). With "light" only a weapon with the property Leicht counts. The mark stays until such an attack uses it up.
 * A mark put on by a spell may also "double" the damage of the attack (Herkuläische Stärke).
 */
import { payPlainAbility } from './abilityRolls.mjs';
import { postActionChatCard } from './actions.mjs';
import { evaluateChargeFormula } from './abilityCharges.mjs';

const FLAG = 'primedAttack';
const line = text => `<div class="sksk-roll-line">${text}</div>`;
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
const words = (text, fallback) => (String(text ?? '').trim() || fallback).split(',').map(word => word.trim()).filter(Boolean);

/** The mark of the actor for this kind of attack ("ranged", "spell", "melee", "unarmed"), or null. */
export function findPrimedAttack(actor, kind) {
  return [...(actor?.effects ?? [])].find(effect => !effect.disabled && effect.getFlag('sksk', FLAG)?.kinds?.includes(kind)) ?? null;
}

/**
 * Use up the mark for an attack that is made now.
 * @param {Actor|null} actor
 * @param {string} kind
 * @param {boolean} [light]   The weapon used has the property Leicht.
 * @return {Promise<{autoHit: boolean, maximize: boolean, damageBonus: number, line: string}|null>}
 */
export async function consumePrimedAttack(actor, kind, light = false) {
  const effect = findPrimedAttack(actor, kind);
  if (!effect) return null;
  const { autoHit, maximize, free, lightOnly, damage, double } = effect.getFlag('sksk', FLAG);
  if (lightOnly && !light) return null;
  const name = effect.name;
  await effect.delete();
  const traits = [free && 'SKSK.PrimedAttack.Free', autoHit && 'SKSK.PrimedAttack.AutoHit', maximize && 'SKSK.PrimedAttack.Maximize', double && 'SKSK.PrimedAttack.Double']
    .filter(Boolean).map(key => game.i18n.localize(key)).join(', ');
  const formula = String(damage ?? '').replaceAll('@ac', String(actor.system.armorClass ?? 0));
  const damageBonus = formula ? Math.floor(evaluateChargeFormula(formula, actor)) : 0;
  const bonusText = damageBonus ? game.i18n.format('SKSK.PrimedAttack.Damage', { amount: damageBonus }) : '';
  return { autoHit: !!autoHit, maximize: !!maximize, double: !!double, damageBonus, line: line(`<strong>${esc(name)}: ${[traits, bonusText].filter(Boolean).join(', ')}</strong>`) };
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
    // A free attack belongs to the turn of the ability.
    ...(traits.includes('free') ? { duration: { value: 1, units: 'rounds' } } : {}),
    flags: {
      sksk: {
        [FLAG]: {
          originUuid: item.uuid, kinds: words(use.cures, 'ranged, spell'), autoHit: traits.includes('autoHit'),
          maximize: traits.includes('maximize'), free: traits.includes('free'), lightOnly: traits.includes('light'),
          damage: String(use.rate ?? '').trim(),
        },
      },
    },
  }]);
  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0,
    costLines.join('') + line(game.i18n.localize('SKSK.PrimedAttack.Ready')));
}
