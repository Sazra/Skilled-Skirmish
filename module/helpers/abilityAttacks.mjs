/**
 * Unarmed attacks that abilities give their owner (ability field "naturalAttack", Giftbiss) and what further abilities add
 * to them ("attackRider", Lähmendes Gift). They join the actor's own attacks (helpers/shapeRules.mjs#getMartialArtsAttacks),
 * so they are rolled, evaluated and applied like every unarmed attack.
 */
import { buildNaturalAttacks } from './abilityAttackRules.mjs';
import { setAttackProvider } from './shapeRules.mjs';
import { runningAbilities } from './runningAbilities.mjs';

/**
 * @param {Actor} actor
 * @param {object[]} own   The attacks the actor has without them.
 * @return {object[]}
 */
function withAbilityAttacks(actor, own) {
  const naturals = runningAbilities(actor, entry => !!entry.naturalAttack?.name).map(found => found.entry.naturalAttack);
  if (!naturals.length) return own;
  const riders = runningAbilities(actor, entry => !!entry.attackRider?.attack).map(found => found.entry.attackRider);
  return [...own, ...buildNaturalAttacks(own[0], naturals, riders, actor.system.resources?.level?.value ?? 1)];
}

export function registerAbilityAttacks() {
  setAttackProvider(withAbilityAttacks);
}
