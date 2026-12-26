/**
 * Triggered abilities: a "once" ability (data/abilityOnce.mjs) with a
 * `reaction` setting offers its effect at a fixed moment of combat:
 *
 * - trigger "afterAttack": a button on the card of the owner's own attack -
 *   effect "followUp" (more attacks of the same kind, e.g. Schlaghagel);
 * - trigger "afterMiss": a button on the card of a missed weapon attack -
 *   effect "forceHit" (the attack hits after all, e.g. Zielsicher);
 * - trigger "afterEvaded": a button on the card of a missed melee attack against the owner - effect "counterAttack" (the owner
 *   attacks back, Konter);
 * - trigger "afterResisted": a button on the card of a spell attack that failed against the owner's Magieresistenz - effect "reflect"
 *   (the resisted damage goes back to the caster, Reflektieren);
 * - trigger "whenHit": asked before the damage of an attack that hit the owner
 *   is applied - effect "mitigate" (helpers/damageMitigation.mjs);
 * - trigger "allyDamaged": asked before an ally takes damage - effect "protect" (helpers/guardAlly.mjs).
 *
 * The ability's own cost (AP/RP/Mana), charges and cooldown apply as for any
 * "once" ability. A button's click is handled by
 * helpers/attackRolls.mjs#handleAbilityTriggerFromChat.
 */

import { listOnceAbilities, getChargeState, changeCharges, startChargeClocks, updateAbility } from './abilityCharges.mjs';
import { payAbilityCost } from './abilityRolls.mjs';
import { isCombatActive } from './statusEffects.mjs';
import { evaluateConditions, classifyAttack } from './conditions.mjs';
import { manaFromArmorClass } from './weaponStyleRules.mjs';

export { classifyAttack };

/** The kinds of attack a trigger can be limited to (data/abilityOnce.mjs#reaction.kinds). */
export const ATTACK_KINDS = ['martialArts', 'meleeWeapon', 'rangedWeapon', 'spell'];

/** The effects each trigger offers as a button. */
const BUTTON_EFFECTS = { afterAttack: ['followUp', 'castSpell'], afterMiss: ['forceHit'], afterCrit: ['followUp'], afterEvaded: ['counterAttack'], afterResisted: ['reflect'] };

/**
 * Whether an ability's trigger applies to this kind of attack (none of the
 * kinds checked = every kind).
 * @param {{kinds?: Object<string, boolean>}} reaction
 * @param {string} kind
 * @return {boolean}
 */
export function reactionMatchesKind(reaction, kind) {
  const checked = ATTACK_KINDS.filter(key => reaction.kinds?.[key]);
  return !checked.length || checked.includes(kind);
}

/**
 * The abilities of the actor with the given trigger that fit the attack kind
 * and are ready (off cooldown, a charge left if they have charges).
 * @param {Actor|null} actor
 * @param {"afterAttack"|"afterMiss"|"afterCrit"|"whenHit"|"afterEvaded"|"afterResisted"|"allyDamaged"} trigger
 * @param {string} kind   One of ATTACK_KINDS.
 * @param {object|null} [attackContext]   What the attack checks of the abilities'
 *   conditions look at (helpers/conditions.mjs#buildAttackContext).
 * @return {import('./abilityCharges.mjs').AbilityDescriptor[]}
 */
export function findTriggerAbilities(actor, trigger, kind, attackContext = null) {
  if (!actor) return [];
  return listOnceAbilities(actor).filter((ability) => {
    const reaction = ability.reaction;
    if (reaction?.trigger !== trigger || !reaction.effect || reaction.effect === 'none') return false;
    if (!reactionMatchesKind(reaction, kind)) return false;
    if (ability.roundsRemaining > 0) return false;
    if (!evaluateConditions(actor, ability.conditions, { attack: attackContext })) return false;
    const charges = getChargeState(actor, ability);
    return !charges.has || charges.current > 0;
  });
}

/**
 * The Mana a triggered ability costs for this target when its price is the armor class of the target (Adlerauge, reaction.manaFromTargetAc).
 * @param {{reaction?: {manaFromTargetAc?: boolean}}} ability
 * @param {Actor|null} defender
 * @return {number|null}   null = the ability's own price counts.
 */
export function triggerManaCost(ability, defender) {
  return ability?.reaction?.manaFromTargetAc ? manaFromArmorClass(defender?.system?.armorClass) : null;
}

/**
 * The cost and charges of an ability as a short text ("5 Mana, 2/4").
 * @param {Actor} actor
 * @param {import('./abilityCharges.mjs').AbilityDescriptor} ability
 * @param {{mana?: number|null}} [options]   mana: the Mana price instead of the ability's own (triggerManaCost).
 * @return {string}
 */
export function describeCost(actor, ability, { mana = null } = {}) {
  const parts = [];
  const manaCost = mana ?? ability.manaCost;
  if (ability.apCost > 0) parts.push(game.i18n.format('SKSK.AttackRoll.Trigger.CostAp', { n: ability.apCost }));
  if (ability.rpCost > 0) parts.push(game.i18n.format('SKSK.AttackRoll.Trigger.CostRp', { n: ability.rpCost }));
  if (manaCost > 0) parts.push(game.i18n.format('SKSK.AttackRoll.Trigger.CostMana', { n: manaCost }));
  const charges = getChargeState(actor, ability);
  if (charges.has) parts.push(game.i18n.format('SKSK.AttackRoll.Trigger.Charges', { current: charges.current, max: charges.max }));
  return parts.join(', ');
}

/**
 * The buttons of the abilities triggered on an attack card ('' if there is no
 * such ability).
 * @param {Actor|null} actor
 * @param {"afterAttack"|"afterMiss"} trigger
 * @param {string} kind   The attack's kind (classifyAttack).
 * @param {object} context   What the effect needs to run: for "followUp"
 *   {attack: "martialArts", index} or {attack: "weapon", itemUuid}; for
 *   "forceHit" {mode: "auto"|"manual", defenderUuid, args?} (see
 *   attackRolls.mjs#renderMissForceHit).
 * @param {object|null} [attackContext]   See findTriggerAbilities.
 * @param {string[]|null} [only]   Only the buttons of these effects (after a Technique or a follow-up attack).
 * @return {string}
 */
export function renderTriggerButtons(actor, trigger, kind, context, attackContext = null, only = null) {
  if (!actor) return '';
  const effects = (BUTTON_EFFECTS[trigger] ?? []).filter(effect => !only || only.includes(effect));
  return findTriggerAbilities(actor, trigger, kind, attackContext)
    .filter(ability => effects.includes(ability.reaction.effect))
    .map((ability) => {
      const effect = ability.reaction.effect;
      let priceTarget = null;
      try { priceTarget = context?.defenderUuid ? fromUuidSync(context.defenderUuid) : null; } catch (error) { priceTarget = null; }
      const cost = describeCost(actor, ability, { mana: triggerManaCost(ability, priceTarget) });
      const label = game.i18n.format('SKSK.AttackRoll.Trigger.Button', { name: ability.name, cost: cost ? ` (${cost})` : '' });
      const payload = { attackerUuid: actor.uuid, effect, context };
      return `<div class="sksk-roll-line"><button type="button" class="sksk-roll-hit-eval sksk-ability-trigger" data-action="abilityTrigger"
        data-ability-item="${ability.item.uuid}" data-ability-index="${ability.index ?? ''}"
        data-payload="${encodeURIComponent(JSON.stringify(payload))}">${foundry.utils.escapeHTML(label)}</button></div>`;
    })
    .join('');
}

/**
 * Use an ability for its trigger: cooldown and charge check, payment of its
 * AP/RP/Mana, one charge, the cooldown in Combat. Nothing is spent if one
 * check fails (a warning was shown).
 * @param {Actor} actor
 * @param {import('./abilityCharges.mjs').AbilityDescriptor} ability
 * @param {{mana?: number|null}} [options]   mana: the Mana price instead of the ability's own (triggerManaCost).
 * @return {Promise<string[]|null>}   Extra chat lines of the payment, null if nothing was spent.
 */
export async function spendTriggerAbility(actor, ability, { mana = null } = {}) {
  if (ability.roundsRemaining > 0) {
    ui.notifications.warn(game.i18n.format('SKSK.Technique.OnCooldown', { name: ability.name, rounds: ability.roundsRemaining }));
    return null;
  }
  const charges = getChargeState(actor, ability);
  if (charges.has && charges.current <= 0) {
    ui.notifications.warn(game.i18n.format('SKSK.Ability.Charges.None', { name: ability.name }));
    return null;
  }
  const lines = await payAbilityCost(actor, ability.apCost, ability.rpCost, mana ?? ability.manaCost, ability.resourceCost);
  if (lines === null) return null;
  if (charges.has) {
    await changeCharges(actor, ability, -1);
    if (charges.used === 0) await startChargeClocks(ability);
  }
  if (isCombatActive() && ability.cooldownRounds > 0) await updateAbility(ability, { roundsRemaining: ability.cooldownRounds });
  return lines;
}
