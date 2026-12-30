/**
 * The reaction "protect" (trigger "allyDamaged", Beschützer): when an ally is about to take damage from an attack or
 * spell, a guardian on the scene can take that damage itself. The ally then gets Barrier as high as the damage taken
 * over (reaction.protectBarrier) for one round, and the guardian a bonus on its next attack against the attacker
 * (reaction.protectHitBonus, a formula).
 *
 * With further fields (data/abilityOnce.mjs) it is Schildwächter: the ally must be within protectRange, the Barrier
 * follows protectBarrierFormula and lasts protectRounds, and while it lasts it is granted again whenever the guardian
 * ends its turn within protectRefresh metres of the ally (a marker effect on the guardian, flags.sksk.shieldGuard).
 *
 * The user who applies the damage is asked, if it owns the guardian - usually the GM
 * (helpers/damageApplication.mjs hands the damage to the GM if a guardian belongs to someone else).
 */
import { getActorToken, measureTokenDistance } from './tokenDistance.mjs';
import { findTriggerAbilities, spendTriggerAbility, describeCost } from './abilityTriggers.mjs';
import { grantBarrier } from './barrier.mjs';
import { evaluateChargeFormula } from './abilityCharges.mjs';
import { computeMovementSpeeds } from './movement.mjs';
import { registerTimedMarker, markerDuration, isTimeUp, KEEP_MARKER } from './timedMarkers.mjs';

const GUARD_FLAG = 'shieldGuard';
registerTimedMarker(GUARD_FLAG);

/** A protect formula of the reaction, "@walking" being the guardian's walking speed; null if blank. */
function guardValue(formula, guardian, ability) {
  const text = String(formula ?? '').trim();
  if (!text) return null;
  const resolved = /@walking\b/.test(text) ? text.replace(/@walking\b/g, String(computeMovementSpeeds(guardian).walking ?? 0)) : text;
  return evaluateChargeFormula(resolved, guardian, ability.name, ability.item);
}

/** Damage entry types that are no damage a guardian can take over. */
const NOT_DAMAGE = Object.freeze(['barrier', 'manaRestore', 'manaLoss', 'kill', 'hitDice', 'negativeLife', 'life']);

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
    for (const ability of findTriggerAbilities(actor, 'allyDamaged', kind)) {
      if (ability.reaction.effect !== 'protect') continue;
      const range = guardValue(ability.reaction.protectRange, actor, ability);
      if (range !== null && measureTokenDistance(token, own) > range) continue;
      found.push({ actor, ability });
    }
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
    const shield = guardValue(ability.reaction.protectBarrierFormula, guardian, ability) ?? amount;
    const rounds = Math.max(1, guardValue(ability.reaction.protectRounds, guardian, ability) ?? 1);
    const barrier = await grantBarrier(defender, {
      amount: shield, stackable: false, duration: { value: rounds, units: 'rounds' }, name: ability.name, origin: ability.item.uuid,
    });
    lines.push(barrier.line);
    const refresh = guardValue(ability.reaction.protectRefresh, guardian, ability) ?? 0;
    if (refresh > 0 && shield > 0) await markGuard(guardian, defender, ability, { amount: shield, range: refresh, rounds });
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

/** The guardian watches over the ally: one marker per ability, a new use replaces it. */
async function markGuard(guardian, ally, ability, { amount, range, rounds }) {
  const originUuid = ability.item.uuid;
  const old = guardian.effects.filter(effect => effect.getFlag('sksk', GUARD_FLAG)?.originUuid === originUuid);
  if (old.length) await guardian.deleteEmbeddedDocuments('ActiveEffect', old.map(effect => effect.id), KEEP_MARKER);
  await guardian.createEmbeddedDocuments('ActiveEffect', [{
    name: `${ability.name}: ${ally.name}`,
    img: ability.item.img || 'icons/svg/shield.svg',
    origin: originUuid,
    duration: markerDuration(rounds),
    flags: { sksk: { [GUARD_FLAG]: { originUuid, allyUuid: ally.uuid, amount, range, name: ability.name } } },
  }]);
}

/** At the end of the guardian's turn: the Barrier again for every ally it still stands close to. */
async function refreshGuards(guardian) {
  for (const effect of guardian.effects.filter(entry => entry.getFlag('sksk', GUARD_FLAG))) {
    if (isTimeUp(effect) || (guardian.system.life?.value ?? 1) <= 0) continue;
    const data = effect.getFlag('sksk', GUARD_FLAG);
    const ally = await fromUuid(data.allyUuid);
    const own = getActorToken(guardian);
    const other = ally ? getActorToken(ally) : null;
    if (!own || !other || measureTokenDistance(own, other) > data.range) continue;
    const rounds = Math.max(1, Math.ceil(Number(effect.duration?.remaining) || 1));
    const barrier = await grantBarrier(ally, {
      amount: data.amount, stackable: false, duration: { value: rounds, units: 'rounds' }, name: data.name, origin: data.originUuid,
    });
    // A Barrier that is still full is left as it is - no chat line for that.
    if (barrier.outcome === 'rejected') continue;
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: guardian }),
      content: `<div class="sksk-chat-card">${barrier.line}</div>`,
    });
  }
}

export function registerGuardHooks() {
  Hooks.on('combatTurnChange', (combat, prior, current) => {
    if (game.user !== game.users.activeGM) return;
    // Only when the combat moves on, not when the GM steps back.
    const forward = current.round > prior.round || (current.round === prior.round && current.turn > prior.turn);
    const actor = forward ? combat.combatants.get(prior.combatantId)?.actor : null;
    if (actor) refreshGuards(actor);
  });
}
