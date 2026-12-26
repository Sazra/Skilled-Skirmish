/**
 * The reaction "protect" (trigger "allyDamaged", Beschützer): when an ally is about to take damage from an attack or
 * spell, a guardian on the scene can take that damage itself. The ally then gets Barrier as high as the damage taken
 * over (reaction.protectBarrier) for one round, and the guardian a bonus on its next attack against the attacker
 * (reaction.protectHitBonus, a formula).
 *
 * The user who applies the damage is asked, if it owns the guardian - usually the GM
 * (helpers/damageApplication.mjs hands the damage to the GM if a guardian belongs to someone else).
 */
import { getActorToken } from './tokenDistance.mjs';
import { findTriggerAbilities, spendTriggerAbility, describeCost } from './abilityTriggers.mjs';
import { grantBarrier } from './barrier.mjs';
import { evaluateChargeFormula } from './abilityCharges.mjs';

/** Damage entry types that are no damage a guardian can take over. */
const NOT_DAMAGE = Object.freeze(['barrier', 'manaRestore', 'kill', 'hitDice', 'negativeLife', 'life']);

/**
 * Split the entries of a hit into the damage a guardian takes over and the rest.
 * @param {Array<{damageType: string, amount: number}>} entries
 * @return {{damage: object[], rest: object[], amount: number}}
 */
export function splitGuardable(entries) {
  const damage = entries.filter(entry => !NOT_DAMAGE.includes(entry.damageType) && entry.amount > 0);
  const rest = entries.filter(entry => !damage.includes(entry));
  return { damage, rest, amount: damage.reduce((sum, entry) => sum + entry.amount, 0) };
}

/**
 * The allies of the defender that could step in: on the scene, on its side, alive, with a ready "protect" ability.
 * @param {Actor} defender
 * @param {Actor|null} attacker
 * @param {string} kind   The attack kind (helpers/abilityTriggers.mjs#ATTACK_KINDS).
 * @return {Array<{actor: Actor, ability: import('./abilityCharges.mjs').AbilityDescriptor}>}
 */
export function findGuardians(defender, attacker, kind) {
  const own = getActorToken(defender);
  if (!own) return [];
  const found = [];
  const seen = new Set([defender, attacker]);
  for (const token of canvas.tokens?.placeables ?? []) {
    const actor = token.actor;
    if (!actor || seen.has(actor) || token.document.disposition !== own.document.disposition) continue;
    seen.add(actor);
    if ((actor.system.life?.value ?? 1) <= 0) continue;
    const ability = findTriggerAbilities(actor, 'allyDamaged', kind).find(entry => entry.reaction.effect === 'protect');
    if (ability) found.push({ actor, ability });
  }
  return found;
}

/** Whether a guardian that the current user cannot act for could take over damage of these entries. */
export function hasForeignGuardian(defender, attacker, kind, entries) {
  return splitGuardable(entries).amount > 0 && findGuardians(defender, attacker, kind).some(guardian => !guardian.actor.isOwner);
}

/**
 * Ask whether a guardian takes over the damage, and pay its ability.
 * @param {{defender: Actor, attacker: Actor|null, entries: object[], kind: string}} hit
 * @return {Promise<{guardian: Actor, ability: object, damage: object[], rest: object[], amount: number, paid: string[]}|null>}
 */
export async function offerProtection({ defender, attacker, entries, kind }) {
  const { damage, rest, amount } = splitGuardable(entries);
  if (!amount) return null;
  for (const { actor, ability } of findGuardians(defender, attacker, kind)) {
    if (!actor.isOwner) continue;
    const cost = describeCost(actor, ability);
    const accepted = await foundry.applications.api.DialogV2.confirm({
      window: { title: ability.name },
      content: `<p>${game.i18n.format('SKSK.Protect.Question', {
        guardian: foundry.utils.escapeHTML(actor.name), name: foundry.utils.escapeHTML(ability.name),
        cost: cost ? ` (${foundry.utils.escapeHTML(cost)})` : '', amount, ally: foundry.utils.escapeHTML(defender.name),
      })}</p>`,
      rejectClose: false,
    });
    if (!accepted) continue;
    const paid = await spendTriggerAbility(actor, ability);
    if (paid === null) continue;
    return { guardian: actor, ability, damage, rest, amount, paid };
  }
  return null;
}

/**
 * What the protection gives after the guardian took the damage: Barrier for the ally, a hit bonus for the guardian.
 * @return {Promise<string[]>}   Chat lines.
 */
export async function rewardProtection({ guardian, ability, amount }, defender, attacker) {
  const lines = [];
  if (ability.reaction.protectBarrier) {
    const barrier = await grantBarrier(defender, {
      amount, stackable: false, duration: { value: 1, units: 'rounds' }, name: ability.name, origin: ability.item.uuid,
    });
    lines.push(barrier.line);
  }
  const bonus = attacker ? evaluateChargeFormula(ability.reaction.protectHitBonus, guardian, ability.name, ability.item) : 0;
  if (bonus > 0) {
    await guardian.createEmbeddedDocuments('ActiveEffect', [{
      name: game.i18n.format('SKSK.Protect.HitBonusName', { name: ability.name, target: attacker.name, bonus }),
      img: ability.item.img || 'icons/svg/target.svg',
      origin: ability.item.uuid,
      flags: { sksk: { targetHitBonus: { targetUuid: attacker.uuid, amount: bonus } } },
    }]);
    lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Protect.HitBonus', {
      guardian: foundry.utils.escapeHTML(guardian.name), bonus, target: foundry.utils.escapeHTML(attacker.name),
    })}</div>`);
  }
  return lines;
}
