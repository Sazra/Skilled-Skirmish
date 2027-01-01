import { manaPrice } from './deathRules.mjs';
import { getCombatStyleName } from './combatStyles.mjs';
import { fireTriggerActions } from './triggerActions.mjs';
import { techniqueCooldownStart } from './techniqueCooldown.mjs';
import { resolveClickDefender, applyTechniqueEffectBundle } from './damageApplication.mjs';
import { applyD20Malus, isActorsOwnTurn, isCombatActive, applyLifeChange } from './statusEffects.mjs';
import { multiplies, combinePlans } from './techniqueRules.mjs';
import { applyHolyAura } from './holyAura.mjs';
import {
  resolveCheckSuccess, wrapCriticalBlock, wrapCriticalInline,
  chooseGenericRollMode, evaluateD20WithMode,
} from './criticalRolls.mjs';
import { grantHeroPointOnCritical } from './heroPoints.mjs';
import { getActorSkillLevel, getSkillLabel } from './skills.mjs';
import { formatRollCardHeading } from './rollCard.mjs';
import { recommendRollMode, recommendSaveMode, recommendAttackMode } from './rollRecommendation.mjs';
import { grantSkillUsageFp } from './skillFp.mjs';
import { isCalendariaActive } from './calendarIntegration.mjs';
import { rollAndGrantBarrier } from './barrier.mjs';
import { resolveUse, storedUse, runImmediate, buildAttackPlan, effectChangesFor, saveDcOf, isCombinable } from './techniqueActions.mjs';

/**
 * The cooldown to actually start on activation/deactivation/consumption
 * (helpers/techniqueCooldown.mjs#techniqueCooldownStart), waived to 0 (no
 * cooldown at all) entirely outside of Combat (see helpers/statusEffects.mjs#
 * isCombatActive) - "Techniken werden nicht auf Cooldown gesetzt" per the
 * design's own outside-Combat waiver, mirroring payTechniqueCost's own AP/
 * RP waiver above. FP is unaffected either way - see helpers/
 * statusEffects.mjs#handleTechniqueTurnStart, which only ever grants
 * techniqueCooldownRound FP for an ACTUAL cooldown tick, something that can
 * only happen once a real Combat round elapses.
 * @param {Item} item
 * @return {number}
 */
function resolveCooldownStart(item) {
  return isCombatActive() ? techniqueCooldownStart(item) : 0;
}

/**
 * Shift+activating a Technique with no Calendaria running, outside Combat -
 * where nothing can ever tick a cooldown down, and none is started at all
 * (see resolveCooldownStart) - instead grants, right at activation, the
 * "techniqueCooldownRound" FP its cooldown would have earned in Combat: one
 * grant per cooldown round, same count as a real Combat cooldown's own ticks
 * (techniqueCooldownStart, grace round included). No cooldown is set
 * either way. A no-op while Calendaria is active (elapsed time ticks the
 * cooldown for real, see helpers/statusEffects.mjs#advanceTechniquesByRounds),
 * during Combat (the real per-turn ticking grants it), or without Shift held.
 * @param {Actor} actor
 * @param {Item} item
 * @return {Promise<void>}
 */
async function grantSimulatedCooldownFp(actor, item) {
  if (!game.keyboard?.isModifierActive?.('Shift')) return;
  if (isCalendariaActive() || isCombatActive()) return;
  const rounds = techniqueCooldownStart(item);
  for (let round = 0; round < rounds; round++) {
    await grantSkillUsageFp(actor, 'technique', 'techniqueCooldownRound');
  }
}

/**
 * The OTHER Techniques on this actor that currently occupy the shared
 * "next weapon/Martial Arts attack or spell cast" slot - only "attackBonus"
 * and "effect"/"attackTarget" ever do (both are consumed by that next
 * attack/cast, see consumePrimedTechnique below), so only one of THOSE two
 * may be primed at a time (mirrors Concentration's own single-pending-spell
 * rule, see data/actor-base.mjs#pendingSpell), plus any that are combinable
 * (Erlegen). "stand", "effect"/"self" (an
 * unlimited number may be simultaneously active, see toggleSelfEffectTechnique)
 * and "effect"/"direct" (never primed at all, applied immediately, see
 * activateDirectEffectTechnique) never compete for this slot.
 * @param {Actor} actor
 * @param {string} [excludeId]
 * @return {Item[]}
 */
function findPendingAttackSlotTechniques(actor, excludeId = null) {
  return actor.items.filter(i =>
    i.type === 'technique' && i.id !== excludeId && i.system.active
    && (i.system.category === 'attackBonus' || (i.system.category === 'effect' && i.system.effectTarget === 'attackTarget'))
  );
}

/**
 * The combined style-bonus totals every currently-active "stand" Technique
 * of the given Kampfstil grants (see data/technique.mjs's own
 * styleAttackBonus/styleDamageBonus/styleApCostDiscount/
 * styleManaCostDiscount fields) - multiple simultaneously active stands of
 * the same style all stack.
 * @param {Actor} actor
 * @param {string} combatStyle
 * @return {{attackBonus: number, damageBonus: number, apDiscount: number, manaDiscount: number}}
 */
export function getActiveStyleBonuses(actor, combatStyle) {
  const totals = { attackBonus: 0, damageBonus: 0, apDiscount: 0, manaDiscount: 0 };
  if (!combatStyle) return totals;
  for (const other of actor.items) {
    if (other.type !== 'technique' || other.system.category !== 'stand') continue;
    if (!other.system.active || other.system.combatStyle !== combatStyle) continue;
    totals.attackBonus += other.system.styleAttackBonus ?? 0;
    totals.damageBonus += other.system.styleDamageBonus ?? 0;
    totals.apDiscount += other.system.styleApCostDiscount ?? 0;
    totals.manaDiscount += other.system.styleManaCostDiscount ?? 0;
  }
  return totals;
}

/**
 * Spend a Technique's own AP/Mana cost (discounted by any active same-style
 * stand's own styleApCostDiscount/styleManaCostDiscount, floored at 0),
 * warning (and returning null, no changes written) if either can't be
 * afforded. The values come from the Technique's automation where it has
 * them (helpers/techniqueActions.mjs#resolveUse), which also asks for a
 * number if the Technique takes one.
 * @param {Actor} actor
 * @param {Item} item
 * @return {Promise<object|null>}   The use that was paid for.
 */
async function payTechniqueCost(actor, item) {
  const use = await resolveUse(actor, item);
  if (!use) return null;
  const discounts = getActiveStyleBonuses(actor, item.system.combatStyle);
  const apCost = Math.max(0, use.apCost - discounts.apDiscount);
  let manaCost = Math.max(0, use.manaCost - discounts.manaDiscount);

  // Outside the actor's own turn, this Technique is paid from RP instead
  // of AP - its own rpCost if explicitly set (0 = "not set"), otherwise
  // mirroring the (already style-discounted) apCost above 1:1. Mana is
  // paid the same way regardless of turn. Outside of Combat entirely (see
  // helpers/statusEffects.mjs#isCombatActive - which also means offTurn is
  // always false, since isActorsOwnTurn treats "no Combat" as "your own
  // turn"), neither AP nor RP is checked or spent at all - only Mana still
  // applies normally.
  const combatActive = isCombatActive();
  const offTurn = !isActorsOwnTurn(actor);
  const rpCost = use.rpCost > 0 ? use.rpCost : apCost;

  if (combatActive) {
    if (offTurn) {
      const rp = actor.system.reactionPoints.value;
      if (rp < rpCost) {
        ui.notifications.warn(game.i18n.localize('SKSK.Action.NotEnoughRP'));
        return null;
      }
    } else {
      const ap = actor.system.actionPoints.value;
      if (ap < apCost) {
        ui.notifications.warn(game.i18n.localize('SKSK.Action.NotEnoughAP'));
        return null;
      }
    }
  }
  const price = manaPrice(actor, manaCost);
  if (price === null) return null;
  manaCost = price;
  const mana = actor.system.mana.value;
  if (mana < manaCost) {
    // Schnelle Meditation: what can't be paid comes off the result.
    if (!use.spec.manaFromResult) {
      ui.notifications.warn(game.i18n.localize('SKSK.Technique.NotEnoughMana'));
      return null;
    }
    use.manaOwed = manaCost;
    manaCost = 0;
  }
  if (use.lifeCost > actor.system.life.value) {
    ui.notifications.warn(game.i18n.localize('SKSK.Technique.NotEnoughLife'));
    return null;
  }
  const costUpdate = !combatActive ? {} : (offTurn
    ? { 'system.reactionPoints.value': actor.system.reactionPoints.value - rpCost }
    : { 'system.actionPoints.value': actor.system.actionPoints.value - apCost });
  await actor.update({ ...costUpdate, 'system.mana.value': mana - manaCost });
  if (manaCost > 0) await fireTriggerActions(actor, 'manaSpent');
  if (use.lifeCost > 0) await applyLifeChange(actor, -use.lifeCost, { cost: true });
  await item.update({ 'flags.sksk.use': storedUse(use), 'flags.sksk.cooldownOverride': use.cooldownRounds, 'flags.sksk.target': null });
  return use;
}

/**
 * Create (if none exists yet) this Technique's own linked ActiveEffect,
 * initially disabled - same bind-then-toggle pattern as apps/totem-
 * dialog.mjs#onBindTotem. Returns the effect's id.
 * @param {Item} item
 * @return {Promise<string>}
 */
async function ensureLinkedEffect(item) {
  if (item.system.effectId && item.actor?.effects.get(item.system.effectId)) return item.system.effectId;
  // The first time it is needed on the actor, start from the template
  // authored on the Technique item itself (if there is one).
  const template = getTechniqueTemplate(item);
  const data = template ? template.toObject() : {};
  delete data._id;
  delete data._stats;
  if (data.flags?.sksk) delete data.flags.sksk.techniqueTemplate;
  const [effect] = await item.actor.createEmbeddedDocuments('ActiveEffect', [{
    ...data,
    name: data.name || item.name,
    img: data.img || item.img || 'icons/svg/aura.svg',
    origin: item.uuid,
    disabled: true,
    transfer: false,
  }]);
  await item.update({ 'system.effectId': effect.id });
  return effect.id;
}

/**
 * The effect template kept on a Technique item itself (never transferred
 * to an owner) - what the Edit Effect button opens while no effect is bound
 * to an actor yet, so it can be authored before the Technique is owned or
 * activated. Copied onto the actor by ensureLinkedEffect above.
 * @param {Item} item
 * @return {ActiveEffect|null}
 */
function getTechniqueTemplate(item) {
  return item.effects.find(effect => effect.getFlag('sksk', 'techniqueTemplate')) ?? null;
}

/**
 * The Technique's template effect, created (disabled, non-transferring) if
 * it doesn't exist yet.
 * @param {Item} item
 * @return {Promise<ActiveEffect>}
 */
export async function ensureTechniqueTemplate(item) {
  const existing = getTechniqueTemplate(item);
  if (existing) return existing;
  const [effect] = await item.createEmbeddedDocuments('ActiveEffect', [{
    name: item.name,
    img: item.img || 'icons/svg/aura.svg',
    origin: item.uuid,
    disabled: true,
    transfer: false,
    flags: { sksk: { techniqueTemplate: true } },
  }]);
  return effect;
}

/**
 * The effect the Edit Effect button should open when one is already bound to
 * the owning actor (null otherwise - see ensureTechniqueTemplate).
 * @param {Item} item
 * @return {ActiveEffect|null}
 */
export function openableTechniqueEffect(item) {
  return item.system.effectId ? (item.actor?.effects.get(item.system.effectId) ?? null) : null;
}

/**
 * Build and post a Technique's own action chat card (prime/cancel/activate/
 * deactivate/direct-apply) - shared by every activation path below so they
 * all render identically: the Kampfstil's own name (12px) above the
 * heading, whenever one is set; the heading showing only the Technique's
 * own name (see helpers/rollCard.mjs#formatRollCardHeading, unlike every
 * other card type this doesn't fold a whole sentence into the heading);
 * a status line (12px, e.g. "Vorbereitet"/"Aktiviert") plus the resolved
 * target's own name, but only when that's someone OTHER than the acting
 * actor (stand/self-effect/priming never pass a defender - there's no
 * target other than the actor itself, or none resolved yet); the
 * Technique's own description, if any; then whatever roll/button/
 * application HTML the caller supplies.
 * @param {Actor} actor
 * @param {Item} item
 * @param {string} statusText   Already-localized (e.g. "Vorbereitet").
 * @param {Actor|null} [defender]
 * @param {string} [extraHTML]
 * @return {Promise<ChatMessage>}
 */
async function postTechniqueActionCard(actor, item, statusText, defender = null, extraHTML = '') {
  const styleName = getCombatStyleName(item.system.combatStyle);
  const parts = [];
  if (styleName) parts.push(`<div class="sksk-technique-style-line">${styleName}</div>`);
  parts.push(formatRollCardHeading(item.name));

  const targetSuffix = defender && defender !== actor
    ? ` – ${game.i18n.format('SKSK.Technique.TargetLabel', { target: defender.name })}`
    : '';
  parts.push(`<div class="sksk-technique-status-line">${statusText}${targetSuffix}</div>`);

  if (item.system.description) {
    const descriptionHTML = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
      item.system.description ?? '', { relativeTo: item, secrets: item.isOwner }
    );
    parts.push(`<div class="sksk-roll-description">${descriptionHTML}</div>`);
  }

  if (extraHTML) parts.push(extraHTML);

  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: item.name,
    content: `<div class="sksk-chat-card sksk-action-card">${parts.join('')}</div>`,
  };
  ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
  return ChatMessage.create(messageData);
}

/**
 * The Technique item sheet's/Items-list's own "Activate"/"Deactivate"
 * button - dispatches by category. See toggleStandTechnique (stand) and
 * primeConsumableTechnique (attackBonus, or effect of either target) below.
 * @param {Actor} actor
 * @param {Item} item
 * @return {Promise<ChatMessage|void>}
 */
export async function activateTechnique(actor, item) {
  if (!actor) return;
  if (item.system.category === 'stand') return toggleStandTechnique(actor, item);
  if (item.system.category === 'effect' && item.system.effectTarget === 'self') return toggleSelfEffectTechnique(actor, item);
  if (item.system.category === 'effect' && item.system.effectTarget === 'direct') {
    return activateDirectEffectTechnique(actor, item);
  }
  return primeConsumableTechnique(actor, item);
}

/**
 * Shared toggle body for any duration-ticking Technique (stand, or
 * effect-self - see techniqueHasDuration) - activates (pays cost, starts
 * durationRounds, enables its own linked ActiveEffect) or deactivates
 * (disables that effect, starts cooldownRounds) it. Ticked down every this
 * actor's own Combat turn start - see helpers/statusEffects.mjs#
 * handleTechniqueTurnStart.
 * @param {Actor} actor
 * @param {Item} item
 * @return {Promise<ChatMessage>}
 */
async function toggleDurationTechnique(actor, item) {
  if (item.system.active) {
    const effect = item.system.effectId ? actor.effects.get(item.system.effectId) : null;
    if (effect) await effect.update({ disabled: true });
    await item.update({ 'system.active': false, 'system.roundsRemaining': resolveCooldownStart(item) });
    return postTechniqueActionCard(actor, item, game.i18n.localize('SKSK.Technique.StatusLine.Deactivated'));
  }

  if (item.system.roundsRemaining > 0) {
    return ui.notifications.warn(game.i18n.format('SKSK.Technique.OnCooldown', { name: item.name, rounds: item.system.roundsRemaining }));
  }

  const use = await payTechniqueCost(actor, item);
  if (!use) return;

  // An "effect" on oneself without a duration works at once: nothing stays active, the cooldown starts right away.
  if (item.system.category === 'effect' && !use.durationRounds) {
    await item.update({ 'system.roundsRemaining': resolveCooldownStart(item) });
    await grantSimulatedCooldownFp(actor, item);
    const instantBarrier = await rollAndGrantBarrier(actor, actor, item.system.barrierGrant, { name: item.name, origin: item.uuid });
    const done = await runImmediate(actor, item, use);
    return postTechniqueActionCard(actor, item, game.i18n.localize('SKSK.Technique.StatusLine.Activated'), null, instantBarrier + done);
  }

  const effectId = await ensureLinkedEffect(item);
  const effect = actor.effects.get(effectId);
  if (effect) {
    // What the automation sets for this use, else what is written on the Technique.
    const changes = effectChangesFor(actor, use) ?? foundry.utils.deepClone(getTechniqueTemplate(item)?.changes);
    await effect.update({ disabled: false, ...(changes ? { changes } : {}) });
  }
  await item.update({ 'system.active': true, 'system.roundsRemaining': use.durationRounds });
  await grantSimulatedCooldownFp(actor, item);

  // Barrier the Technique grants its own wielder (data/technique.mjs#barrierGrant).
  const barrierHTML = await rollAndGrantBarrier(actor, actor, item.system.barrierGrant, { name: item.name, origin: item.uuid });
  const done = await runImmediate(actor, item, use);
  return postTechniqueActionCard(actor, item, game.i18n.localize('SKSK.Technique.StatusLine.Activated'), null, barrierHTML + done);
}

/**
 * A "stand" (Haltung) Technique's own toggle - see toggleDurationTechnique
 * above for the shared activation/deactivation body. Only one Stand may be
 * active at a time (across the whole actor, regardless of Kampfstil) -
 * activating a second one is blocked until the first is manually
 * deactivated, mirroring findPendingAttackSlotTechniques's own warn-and-abort
 * convention rather than silently swapping them.
 * @param {Actor} actor
 * @param {Item} item
 * @return {Promise<ChatMessage|void>}
 */
export async function toggleStandTechnique(actor, item) {
  if (!item.system.active) {
    const other = actor.items.find(i =>
      i.type === 'technique' && i.id !== item.id && i.system.category === 'stand' && i.system.active
    );
    if (other) {
      return ui.notifications.warn(game.i18n.format('SKSK.Technique.OtherStandActive', { name: other.name }));
    }
  }
  return toggleDurationTechnique(actor, item);
}

/**
 * An "effect" Technique's own effectTarget "self" toggle - a self buff with
 * duration, applied unconditionally, no saving throw (see data/
 * technique.mjs). Unlike Stand, an unlimited number of different Self-
 * Effect Techniques may be simultaneously active - see toggleDurationTechnique
 * above for the shared activation/deactivation body.
 * @param {Actor} actor
 * @param {Item} item
 * @return {Promise<ChatMessage|void>}
 */
export async function toggleSelfEffectTechnique(actor, item) {
  return toggleDurationTechnique(actor, item);
}

/**
 * An "attackBonus" or "effect"/"attackTarget" Technique's own priming
 * toggle - primes (pays cost, no duration - consumed by this actor's own
 * next weapon/Martial Arts attack or spell cast, see helpers/actions.mjs/
 * helpers/spell-rolls.mjs) or cancels priming early (no refund, no cooldown
 * started - nothing was actually used). Only one of these two ever shares
 * the "next attack" slot at a time - see findPendingAttackSlotTechniques.
 * @param {Actor} actor
 * @param {Item} item
 * @return {Promise<ChatMessage|void>}
 */
export async function primeConsumableTechnique(actor, item) {
  if (item.system.active) {
    await item.update({ 'system.active': false, 'system.roundsRemaining': 0 });
    return postTechniqueActionCard(actor, item, game.i18n.localize('SKSK.Technique.StatusLine.Cancelled'));
  }

  if (item.system.roundsRemaining > 0) {
    return ui.notifications.warn(game.i18n.format('SKSK.Technique.OnCooldown', { name: item.name, rounds: item.system.roundsRemaining }));
  }

  const conflicting = isCombinable(actor, item)
    ? null : findPendingAttackSlotTechniques(actor, item.id).find(other => !isCombinable(actor, other));
  if (conflicting) {
    return ui.notifications.warn(game.i18n.format('SKSK.Technique.AlreadyPrimed', { name: conflicting.name }));
  }

  const use = await payTechniqueCost(actor, item);
  if (!use) return;

  if (item.system.category === 'effect' && item.system.effectTarget === 'attackTarget') {
    await ensureLinkedEffect(item);
  }

  await item.update({ 'system.active': true, 'system.roundsRemaining': 0 });
  await grantSimulatedCooldownFp(actor, item);
  const done = await runImmediate(actor, item, use);
  return postTechniqueActionCard(actor, item, game.i18n.localize('SKSK.Technique.StatusLine.Primed'), null, done);
}

/**
 * An "effect" Technique's own effectTarget "direct" activation - unlike
 * "attackTarget" (primed, consumed by the next attack/cast), this applies
 * right away: pays cost, resolves a defender the same way Evaluate Hit/Apply
 * Damage do (helpers/damageApplication.mjs#resolveClickDefender, shown in
 * this card's own status line), then either renders its saving-throw button
 * (see renderTechniqueSavingThrowHTML below - clicking it later rolls
 * against whoever resolveClickDefender resolves to AT THAT TIME, same as
 * "attackTarget", and only applies the effect(s) on a failed save) or
 * applies its effect(s) unconditionally right here (see helpers/
 * damageApplication.mjs#applyTechniqueEffectBundle) - never primes
 * (system.active stays false), only starts its own cooldownRounds. Aborts
 * (no cost paid) if no defender can be resolved.
 * @param {Actor} actor
 * @param {Item} item
 * @return {Promise<ChatMessage|void>}
 */
export async function activateDirectEffectTechnique(actor, item) {
  if (item.system.roundsRemaining > 0) {
    return ui.notifications.warn(game.i18n.format('SKSK.Technique.OnCooldown', { name: item.name, rounds: item.system.roundsRemaining }));
  }

  const defender = resolveClickDefender();
  if (!defender) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoDefender'));

  const use = await payTechniqueCost(actor, item);
  if (!use) return;

  await ensureLinkedEffect(item);
  await storeTargetPlan(item, buildAttackPlan(actor, item));
  await item.update({ 'system.roundsRemaining': resolveCooldownStart(item) });
  await grantSimulatedCooldownFp(actor, item);

  const statusText = game.i18n.localize('SKSK.Technique.StatusLine.Activated');
  const done = await runImmediate(actor, item, use);
  if (item.system.effectSavingThrowEnabled) {
    const buttonHTML = renderTechniqueSavingThrowHTML({ item, effectTarget: 'direct', effectSavingThrowEnabled: true });
    return postTechniqueActionCard(actor, item, statusText, defender, done + buttonHTML);
  }

  const appliedHTML = await applyTechniqueEffectBundle(item.uuid, defender);
  return postTechniqueActionCard(actor, item, statusText, defender, done + appliedHTML);
}

/** What the next hit with the Technique does to its target (helpers/techniqueActions.mjs#applyTargetPlan). */
async function storeTargetPlan(item, plan) {
  await item.update({ 'flags.sksk.target': plan.target ? JSON.stringify(plan.target) : null });
}

/**
 * The Technique this actor has prepared for an attack of this kind, without using it up.
 * @param {Actor} actor
 * @param {"weapon"|"martialArts"|"spell"} contextType
 * @param {Item|null} [weapon]
 * @return {Item|null}
 */
export function peekPrimedTechnique(actor, contextType, weapon = null) {
  const applicable = findPendingAttackSlotTechniques(actor).filter(item => isTechniqueApplicableToContext(item, contextType, weapon));
  // A combinable one only leads if it is on its own.
  return applicable.find(item => !isCombinable(actor, item)) ?? applicable[0] ?? null;
}

/**
 * Whether a Technique's own "active" flag represents a genuine duration-
 * ticking buff (stand, or an "effect" targeting its own wielder) rather
 * than a "primed, awaiting the next attack" marker - see data/technique.mjs
 * and helpers/statusEffects.mjs#techniqueHasDuration (kept in sync).
 * @param {Item} item
 * @return {boolean}
 */
export function techniqueHasDuration(item) {
  return item.system.category === 'stand' || (item.system.category === 'effect' && item.system.effectTarget === 'self');
}

/**
 * A short localized status label for a Technique item - "Active (N rounds
 * left)"/"Primed"/"Cooldown (N rounds left)"/"Ready" - shared by the Item
 * sheet's own status line and the actor sheet's Actions-tab Techniques list.
 * @param {Item} item
 * @return {string}
 */
export function getTechniqueStatusLabel(item) {
  if (item.system.active) {
    return techniqueHasDuration(item)
      ? game.i18n.format('SKSK.Technique.StatusActive', { rounds: item.system.roundsRemaining })
      : game.i18n.localize('SKSK.Technique.StatusPrimed');
  }
  return item.system.roundsRemaining > 0
    ? game.i18n.format('SKSK.Technique.StatusCooldown', { rounds: item.system.roundsRemaining })
    : game.i18n.localize('SKSK.Technique.StatusReady');
}

/**
 * The localization key for a Technique item's own Activate/Deactivate/
 * Prime/Cancel button label - shared by the Item sheet's own button and
 * apps/technique-dialog.mjs's list row.
 * @param {Item} item
 * @return {string}
 */
export function getTechniqueActionLabel(item) {
  if (item.system.active) {
    return techniqueHasDuration(item) ? 'SKSK.Technique.Deactivate' : 'SKSK.Technique.CancelPrime';
  }
  if (item.system.category === 'attackBonus') return 'SKSK.Technique.Prime';
  if (item.system.category === 'effect' && item.system.effectTarget === 'attackTarget') return 'SKSK.Technique.Prime';
  return 'SKSK.Technique.Activate';
}

/**
 * Whether a Technique item currently has (or could have) a linked
 * ActiveEffect worth an "Edit Effect" button - stand, effect-self (both
 * duration-based), effect-attackTarget (primed, but still carries its own
 * linked effect - see ensureLinkedEffect), and effect-direct (applied
 * immediately, but still carries its own linked effect the same way) all
 * qualify; attackBonus never does.
 * @param {Item} item
 * @return {boolean}
 */
export function techniqueShowsEffectButton(item) {
  return techniqueHasDuration(item)
    || (item.system.category === 'effect' && (item.system.effectTarget === 'attackTarget' || item.system.effectTarget === 'direct'));
}

/**
 * Whether an "attackBonus" Technique is applicable to the given attack
 * context - see data/technique.mjs#applicableToWeapon (with its weapon type
 * selection and "only Infusion weapons") and applicableToSpell. Always true
 * for any other category (only "attackBonus" is ever restricted this way) or
 * when no contextType was given. A Martial Arts attack counts as the weapon
 * type "martialArts" and always as an Infusion weapon.
 * @param {Item} item
 * @param {"weapon"|"martialArts"|"spell"|null} contextType
 * @param {Item|null} [weapon]   The weapon item of a "weapon" attack.
 * @return {boolean}
 */
function isTechniqueApplicableToContext(item, contextType, weapon = null) {
  if (item.system.category !== 'attackBonus' || !contextType) return true;
  const system = item.system;
  if (contextType === 'spell') return system.applicableToSpell;
  if (contextType === 'weapon' || contextType === 'martialArts') {
    if (!system.applicableToWeapon) return false;
    const weaponType = contextType === 'martialArts' ? 'martialArts' : (weapon?.system?.weaponType ?? null);
    if (!system.applicableToAllWeaponTypes && !(weaponType && system.applicableWeaponTypes?.[weaponType])) return false;
    const isInfusion = weaponType === 'martialArts'
      || (weapon?.system?.effectiveProperties ?? []).some(entry => entry.property === 'infusion');
    return !system.applicableInfusionOnly || isInfusion;
  }
  return true;
}

/**
 * Consume whichever "attackBonus"/"effect" Technique this actor currently
 * has primed (if any), together with the combinable ones that fit (their
 * results are in "combined", the plan covers them all) - called from a weapon/Martial Arts attack roll (see
 * helpers/actions.mjs#rollWeaponItem/rollMartialArtsAttack) or a spell's own
 * effect resolution (see helpers/spell-rolls.mjs#renderSpellEffectParts, for
 * both an immediate cast and a later AP-debt/ritual-minutes payoff). Clears
 * the primed state and starts its own cooldownRounds either way. Returns
 * null if nothing was primed, or if an "attackBonus" Technique is primed but
 * not applicable to contextType (see isTechniqueApplicableToContext above) -
 * in that case it's left untouched, still primed, awaiting a matching attack.
 * @param {Actor} actor
 * @param {"weapon"|"martialArts"|"spell"|null} [contextType]   Which kind of
 *   attack/cast is consuming it - only ever gates "attackBonus" Techniques
 *   (see data/technique.mjs#applicableToWeapon et al.); "effect" Techniques
 *   remain applicable to any attack/cast type regardless.
 * @param {Item|null} [weapon]   The weapon item of a "weapon" attack (its type
 *   and Infusion property are checked).
 * @return {Promise<{item: Item, styleAttackBonus: number, hitBonusAmount: number, bonusDamageMode: string|null, bonusDamageAmount: number, bonusDamageFormula: string, diceIncreaseMode: string|null, diceIncreaseAmount: number, styleDamageBonus: number, effectTarget: string|null, effectId: string|null, effectHasStatusEffects: boolean, effectSavingThrowEnabled: boolean}|null>}
 */
export async function consumePrimedTechnique(actor, contextType = null, weapon = null) {
  const item = peekPrimedTechnique(actor, contextType, weapon);
  if (!item) return null;
  const others = findPendingAttackSlotTechniques(actor, item.id)
    .filter(other => isCombinable(actor, other) && isTechniqueApplicableToContext(other, contextType, weapon));

  const technique = await consumeTechnique(actor, item, weapon);
  if (!others.length) return technique;
  const combined = [];
  for (const other of others) {
    // The stand bonuses count once, for the leading Technique.
    combined.push({ ...await consumeTechnique(actor, other, weapon), styleAttackBonus: 0, styleDamageBonus: 0 });
  }
  return {
    ...technique,
    // Further attacks of the leading Technique (Trinität) go without the combined ones.
    alone: technique,
    combined,
    plan: combinePlans(technique.plan, combined.map(entry => entry.plan)),
    hitBonusAmount: combined.reduce((sum, entry) => sum + entry.hitBonusAmount, technique.hitBonusAmount),
  };
}

/** Use up one primed Technique and say what it brings. */
async function consumeTechnique(actor, item, weapon) {
  const bonuses = getActiveStyleBonuses(actor, item.system.combatStyle);
  const isAttackBonus = item.system.category === 'attackBonus';
  const isEffect = item.system.category === 'effect';
  const plan = buildAttackPlan(actor, item, weapon);
  if (plan.needsTarget) ui.notifications.warn(game.i18n.format('SKSK.Technique.NeedsTarget', { name: item.name }));
  await storeTargetPlan(item, plan);
  await item.update({ 'system.active': false, 'system.roundsRemaining': resolveCooldownStart(item) });

  return {
    item,
    plan,
    styleAttackBonus: bonuses.attackBonus,
    hitBonusAmount: isAttackBonus ? (plan.hitBonusAmount ?? item.system.hitBonusAmount ?? 0) : 0,
    bonusDamageMode: isAttackBonus ? item.system.bonusDamageMode : null,
    bonusDamageAmount: isAttackBonus ? (plan.bonusDamageAmount ?? item.system.bonusDamageAmount) : 0,
    bonusDamageFormula: isAttackBonus ? item.system.bonusDamageFormula : '',
    diceIncreaseMode: isAttackBonus ? item.system.diceIncreaseMode : null,
    diceIncreaseAmount: isAttackBonus ? item.system.diceIncreaseAmount : 0,
    styleDamageBonus: bonuses.damageBonus,
    effectTarget: isEffect ? item.system.effectTarget : null,
    effectId: isEffect ? item.system.effectId : null,
    effectHasStatusEffects: isEffect && (item.system.effectStatusEffects?.length ?? 0) > 0,
    effectHasBarrier: isEffect && !!item.system.barrierGrant?.formula,
    effectSavingThrowEnabled: isEffect && item.system.effectSavingThrowEnabled,
  };
}

/**
 * Transform a base damage formula's own FIRST die term by a consumed
 * "attackBonus" Technique's own Schadenswürfelerhöhung (dice increase) -
 * "additive" rolls diceIncreaseAmount more dice of that same size,
 * "multiplicative" multiplies that term's own die count by diceIncreaseAmount
 * (rounded, floored at 0). Must run BEFORE the formula is evaluated - unlike
 * applyTechniqueBonusDamage below, which adjusts an already-rolled total. A
 * no-op (returns formula unchanged) if nothing was consumed, it wasn't an
 * "attackBonus" one, diceIncreaseMode is "none", or the formula has no dice
 * term to scale (e.g. a flat number).
 * @param {string} formula
 * @param {{item: Item, diceIncreaseMode: string|null, diceIncreaseAmount: number}|null} technique
 * @return {string}
 */
export function applyTechniqueDiceIncrease(formula, technique) {
  return [technique, ...(technique?.combined ?? [])].reduce(increaseDice, formula);
}

function increaseDice(formula, technique) {
  if (!technique || technique.item.system.category !== 'attackBonus') return formula;
  if (!technique.diceIncreaseMode || technique.diceIncreaseMode === 'none' || !formula) return formula;

  let roll;
  try {
    roll = new Roll(String(formula));
  } catch {
    return formula;
  }
  const dieTerm = roll.terms.find(term => term instanceof foundry.dice.terms.Die);
  if (!dieTerm) return formula;

  const newCount = technique.diceIncreaseMode === 'multiplicative'
    ? Math.round(dieTerm.number * technique.diceIncreaseAmount)
    : dieTerm.number + technique.diceIncreaseAmount;
  const pattern = new RegExp(`${dieTerm.number}d${dieTerm.faces}`, 'i');
  return formula.replace(pattern, `${Math.max(0, newCount)}d${dieTerm.faces}`);
}

/**
 * Apply a consumed "attackBonus" Technique's own Bonusschaden (see
 * consumePrimedTechnique above) to an already-rolled damage total - "flat"
 * mode adds bonusDamageAmount, "multiply" mode multiplies by it (rounded),
 * "formula" mode rolls bonusDamageFormula fresh and adds its own total; any
 * active same-Kampfstil stand's own styleDamageBonus is always added flat on
 * top regardless of mode (including "none"). Returns the unmodified total
 * and no chat line if nothing was consumed (technique is null) or it wasn't
 * an "attackBonus" one - "effect" Techniques are handled separately (see
 * getTechniqueEffectPayload/renderTechniqueSavingThrowHTML below), never
 * through this function.
 * @param {number} total
 * @param {{item: Item, bonusDamageMode: string|null, bonusDamageAmount: number, bonusDamageFormula: string, styleDamageBonus: number}|null} technique
 * @param {object} [rollData]   For evaluating a "formula" mode's own roll.
 * @return {Promise<{total: number, line: string}>}
 */
export async function applyTechniqueBonusDamage(total, technique, rollData = {}, options = {}) {
  let result = await addBonusDamage(total, technique, rollData, options);
  for (const other of technique?.combined ?? []) {
    const next = await addBonusDamage(result.total, other, rollData, options);
    result = { total: next.total, line: result.line + next.line };
  }
  return result;
}

async function addBonusDamage(total, technique, rollData, { maximize = false, damageType = '' } = {}) {
  if (!technique || technique.item.system.category !== 'attackBonus') return { total, line: '' };

  let adjusted = total;
  // A multiplier for magic damage alone leaves a physical main damage as it is (Hieb des Magiers).
  if (technique.bonusDamageMode === 'multiply' && multiplies(technique.plan?.multiplyScope ?? '', damageType, true)) {
    adjusted = Math.round(adjusted * technique.bonusDamageAmount);
  } else if (technique.bonusDamageMode === 'flat') {
    adjusted += technique.bonusDamageAmount;
  } else if (technique.bonusDamageMode === 'formula' && technique.bonusDamageFormula) {
    const bonusRoll = await new Roll(technique.bonusDamageFormula, rollData).evaluate({ maximize });
    adjusted += bonusRoll.total;
  }
  adjusted += technique.styleDamageBonus ?? 0;

  const line = `<div class="sksk-roll-line">${game.i18n.format('SKSK.Technique.Consumed', { name: technique.item.name })}</div>`;
  return { total: adjusted, line };
}

/**
 * The {itemUuid} payload renderApplyDamageButton (see helpers/
 * damageApplication.mjs) needs to also apply a consumed "effect"/
 * "attackTarget" Technique's own effect(s) (linked ActiveEffect and/or
 * predefined status effects - see helpers/damageApplication.mjs#
 * applyTechniqueEffectBundle) to whoever that button ends up resolving as
 * the defender - null whenever there's nothing to apply, or that Technique's
 * own saving throw is enabled instead (handled by
 * renderTechniqueSavingThrowHTML below, its own dedicated button, rendered
 * separately - the two are mutually exclusive per consumption). Also null
 * for anything else consumed (attackBonus, effect/self - the latter is
 * applied to the caster/attacker itself at prime time instead, via
 * toggleStandTechnique's own duration-based sibling path, not here).
 * @param {{item: Item, effectTarget: string|null, effectId: string|null, effectHasStatusEffects: boolean, effectSavingThrowEnabled: boolean}|null} technique
 * @return {{itemUuid: string}|null}
 */
export function getTechniqueEffectPayload(technique) {
  const uuids = [technique, ...(technique?.combined ?? [])].filter(hasHitEffect).map(entry => entry.item.uuid);
  return uuids.length ? { itemUuid: uuids.join(',') } : null;
}

/** Whether a hit applies something of this consumed Technique to the defender without a saving throw. */
function hasHitEffect(technique) {
  if (!technique || technique.effectSavingThrowEnabled) return false;
  // With "combined", the plan is the leading one's - its target part is still its own.
  if (technique.plan?.target) return true;
  if (technique.effectTarget !== 'attackTarget') return false;
  return !!(technique.effectId || technique.effectHasStatusEffects || technique.effectHasBarrier);
}

/**
 * Render a consumed "effect"/"attackTarget" (or just-activated "effect"/
 * "direct") Technique's own saving-throw gate - a single centered button
 * (mirrors helpers/attackRolls.mjs#renderAttackPairHTML's own "Evaluate"
 * button styling) that both rolls the resolved defender's saving throw AND
 * (on a failed save) immediately applies the technique's effect(s) to them,
 * all in one click - see rollTechniqueEffectSaveFromChat below, which
 * re-resolves the defender itself at click time (helpers/
 * damageApplication.mjs#resolveClickDefender), independent of whoever it
 * resolved to earlier. Empty string whenever this Technique's own saving
 * throw isn't enabled (see getTechniqueEffectPayload above for the
 * unconditional-apply sibling path in that case) or nothing relevant was
 * consumed/activated.
 * @param {{item: Item, effectTarget: string|null, effectSavingThrowEnabled: boolean}|null} technique
 * @return {string}
 */
export function renderTechniqueSavingThrowHTML(technique) {
  return [technique, ...(technique?.combined ?? [])].map(savingThrowButton).join('');
}

function savingThrowButton(technique) {
  if (!technique || (technique.effectTarget !== 'attackTarget' && technique.effectTarget !== 'direct')) return '';
  if (!technique.effectSavingThrowEnabled) return '';
  const dc = saveDcOf(technique.item);
  return `<button type="button" class="sksk-roll-hit-eval" data-action="rollTechniqueEffectSave"
    data-item-uuid="${technique.item.uuid}">
    ${game.i18n.format('SKSK.Technique.RollSavingThrow', { dc })}
  </button>`;
}

/**
 * Handle a click on an "effect" Technique's own saving-throw button (see
 * renderTechniqueSavingThrowHTML above): resolves a defender the same way
 * Evaluate Hit/Apply Damage do (helpers/damageApplication.mjs#
 * resolveClickDefender), rolls 1d20 plus their own best applicable
 * attribute modifier or skill level (per the Technique's own
 * effectSavingThrowTestAttributes/effectSavingThrowTestSkills - same "best
 * of everything tested" rule as helpers/spell-rolls.mjs#
 * rollSavingThrowFromChat) against effectSavingThrowBaseValue, and - unlike
 * Spell's own saving throws, which never auto-gate anything - immediately
 * applies the Technique's own effect(s) (see helpers/damageApplication.mjs#
 * applyTechniqueEffectBundle) to that defender if, and only if, the save was
 * FAILED (a successful save resists the effect entirely).
 * @param {string} itemUuid
 * @return {Promise<ChatMessage|void>}
 */
export async function rollTechniqueEffectSaveFromChat(itemUuid) {
  const item = await fromUuid(itemUuid);
  if (!item) return;

  const defender = resolveClickDefender();
  if (!defender) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoDefender'));

  const mode = await chooseGenericRollMode(recommendSaveMode(defender, {
    testAttributes: item.system.effectSavingThrowTestAttributes, testSkills: item.system.effectSavingThrowTestSkills,
    getSkillLevel: key => getActorSkillLevel(defender, key),
  }), { allowFail: true });
  if (!mode) return;

  const system = item.system;
  let best = null;
  for (const [attributeKey, enabled] of Object.entries(system.effectSavingThrowTestAttributes ?? {})) {
    if (!enabled) continue;
    const mod = defender.system.attributes?.[attributeKey]?.mod ?? 0;
    if (!best || mod > best.value) {
      best = { label: game.i18n.localize(CONFIG.SKSK.attributeAbbreviations[attributeKey]).toUpperCase(), value: mod, attributeKey };
    }
  }
  for (const skillKey of system.effectSavingThrowTestSkills ?? []) {
    const level = getActorSkillLevel(defender, skillKey);
    if (!best || level > best.value) {
      best = { label: game.i18n.localize(getSkillLabel(skillKey)), value: level, attributeKey: null };
    }
  }
  best ??= { label: '', value: 0, attributeKey: null };

  const dc = saveDcOf(item);
  const formula = applyHolyAura(applyD20Malus(`1d20 + ${best.value}`, defender, best.attributeKey), defender);
  const result = await evaluateD20WithMode(formula, defender.getRollData(), mode);
  const { roll, criticalType } = result;
  const success = resolveCheckSuccess(roll.total, dc, criticalType);
  if (criticalType === 'success') await grantHeroPointOnCritical(defender);

  const appliedHTML = success ? '' : await applyTechniqueEffectBundle(itemUuid, defender);

  const outcomeKey = criticalType === 'success' ? 'SKSK.Spell.Roll.CriticalSuccess'
    : criticalType === 'failure' ? 'SKSK.Spell.Roll.CriticalFailure'
    : success ? 'SKSK.Spell.Roll.Success' : 'SKSK.Spell.Roll.Failure';
  const outcome = wrapCriticalInline(game.i18n.localize(outcomeKey), criticalType);
  const line = `<div class="sksk-roll-line">${game.i18n.format('SKSK.Technique.SavingThrowLine', {
    defender: defender.name, label: best.label, dc, outcome,
  })}</div>`;

  const content = `<div class="sksk-chat-card sksk-action-card">${formatRollCardHeading(item.name)}`
    + line + wrapCriticalBlock(await roll.render(), criticalType) + appliedHTML
    + `</div>`;
  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor: defender }),
    flavor: item.name,
    content,
    rolls: [roll],
  };
  ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
  return ChatMessage.create(messageData);
}
