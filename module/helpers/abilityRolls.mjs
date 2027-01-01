import { gainedMana, manaPrice } from './deathRules.mjs';
import { useGroupRallyAbility } from './groupRally.mjs';
import { useAreaStatusAbility } from './areaStatus.mjs';
import { usePrimeAttackAbility } from './primedAttack.mjs';
import { useZoneAbility, findRunningZone } from './zones.mjs';
import { useChargeLossAbility } from './deathAbilities.mjs';
import { useStealAbility } from './steal.mjs';
import { useDiveAttackAbility } from './diveAttack.mjs';
import { useDistanceStrikeAbility } from './distanceStrike.mjs';
import { useEscapeMarkAbility } from './escapeMark.mjs';
import { useMarkPoisonAbility } from './soulPoison.mjs';
import { useToggleAbility } from './toggleAbility.mjs';
import { checkChannel, withPrepaidAp, getPrepaidAp, consumePrepaidAp } from './channel.mjs';
import { promptSprint } from './sprintAttack.mjs';
import { isAbilityChosen, isAbilityAvailable, holdsAbilityList } from './abilityChoice.mjs';
import { getMartialArtsAttacks, getShape } from './shapeRules.mjs';
import { mergeSelfEffectVariants } from './naturalWeapons.mjs';
import { useShapeshiftAbility, requestEndShapeshift } from './shapeshift.mjs';
import { postActionChatCard, rollWeaponItem, rollMartialArtsAttack } from './actions.mjs';
import { postWeaponCard } from './weaponSeries.mjs';
import { isAttackForbidden, isCombatActive, isActorsOwnTurn, applyLifeChange, increaseStatusStacks, isStatusImmune } from './statusEffects.mjs';
import { rollAttributeCheck } from './reactions.mjs';
import { findSelfEffect, affordableAltCosts, promptSelfEffectPayment, placeSelfEffect, selfEffectMinutes, isSelfEffectEndless, promptSelfEffectVariant, promptSelfEffectPick, promptSelfEffectAmount, promptSelfEffectAttribute, expandSelfEffectVariant, grantSelfEffectBarrier, refillSelfEffectBarriers } from './selfEffect.mjs';
import { getActorSkillLevel } from './skills.mjs';
import { getManaAlternativeResources, computeManaAlternativeCoverage, payWithManaAlternative } from './customResources.mjs';
import {
  readAbility, updateAbility, getChargeState, changeCharges, startChargeClocks, recoverChargesOnTurnStart,
} from './abilityCharges.mjs';
import { ensureAbilitySpell, isAbilitySpellCopy } from './abilitySpell.mjs';
import { abilityLockedOrWarn } from './abilityLock.mjs';
import { fireTriggerActions } from './triggerActions.mjs';
import { recoverResources, evaluateResourceFormula } from './resourceDefinitions.mjs';
import { conditionsMetOrWarn, evaluateConditions } from './conditions.mjs';
import { findResource, changeResource, parseCures, evaluateRate, rateHasDice, rollRate, simplifyRate, promptResourceSpend, promptManaToResource, promptFreeSpell } from './resourceUse.mjs';
import { renderApplyDamageButton } from './damageApplication.mjs';
import { collectAttackWeapons, promptAttackWeapons, promptMartialArtsAttack, hasAbilityNamed } from './weaponAttack.mjs';
import { evaluateChargeFormula } from './abilityCharges.mjs';
import { getEntryElements, expandElementText, pickAbilityElement } from './abilityElements.mjs';
import { computeBoostMax, computeBoostStep, promptBoostMana, placeBoostEffect, findReplacingBoost, computePerMana, computeStackCount, patronElements } from './manaBoost.mjs';
import { getInspirationDieSize, giveDiceToAllies } from './inspiration.mjs';
import { useSwapPlacesAbility, useMarkSubordinatesAbility } from './subordinates.mjs';
import { useDrawTalismanAbility } from './talismans.mjs';
import { useCultivateAbility } from '../apps/cultivation.mjs';
import { chooseInfusion, setWeaponInfusion } from './bladeInfusion.mjs';
import { refillBarrierAtTurnStart } from './livingBarrier.mjs';
import { grantSkillUsageFp, formatSkillFpGrantLine, grantFlatSkillFp } from './skillFp.mjs';
import { rollBarrierEntry } from './barrier.mjs';
import { MANA_BOOST_TARGETS } from '../data/manaBoost.mjs';
import { EXTRA_DAMAGE_USE_EVENT } from './extraDamage.mjs';
import { hasEffect as hasBloodlineEffect } from './bloodlines.mjs';
import {
  useBiteAbility, useDrainWoundsAbility, useSaveEffectAbility, useResourceBoostAbility, useAbsorbEnergyAbility,
  useDoubleSkillAbility, useDrinkBloodAbility,
} from './bloodAbilities.mjs';
import { computePassiveManaRegenPerSegment } from './rest.mjs';
import { useHeroismAbility, useRallyAbility, useNextSpellAbility, useLegendaryResistanceAbility } from './talentAbilities.mjs';
import { usePlagueManaAbility, usePlagueDrainAbility } from './pestilence.mjs';
import { useMarkStatusAbility } from './holdDamage.mjs';
import { useHuntCallAbility, useDragAbility, useMarkTargetAbility, useShareSightAbility } from './beastAbilities.mjs';
import { useFateBattleAbility } from './fateBattle.mjs';
import { useGiveLuckAbility } from './fateRolls.mjs';
import { placeDodgeEffect } from './dodge.mjs';
import { useGainRestoreAbility, useComboAbility } from './voidAvatar.mjs';
import { useForgeBloodlineAbility } from '../apps/bloodline-forge.mjs';
import { useBreakEffectAbility, useControlSpellAbility, useConsumeAllAbility, useHealFromUndeadAbility, useCommandUndeadAbility, useAttributeRollAbility, useBonusDieAbility, useRegenerateAbility, useCreateBloodlineAbility, useSacrificeManaAbility, useMeditationDiceAbility, useDispelAbility } from './magicAbilities.mjs';
import { findAlternativePayment } from './patronEnemies.mjs';
import { useSaleAbility, useTargetStatusAbility } from './rogueAbilities.mjs';
import { useScaledAreaAbility, useBindAbility, useFullRestoreAbility } from './alchemyAbilities.mjs';
import { useSelfStatusAbility, useShiftAttributeAbility, useReviveAbility, useSpellStorageAbility, useRemoveStatusAbility } from './specialAbilities.mjs';
import { useTurnAuraAbility } from './turnAura.mjs';

/**
 * A Class/Species/Talent "Fähigkeit"'s own AP-/RP-/Mana-costed activation -
 * mirrors helpers/soulPathRolls.mjs#togglePathAbility and helpers/
 * technique-rolls.mjs#payTechniqueCost, unlike either of which this also
 * honors data/actor-base.mjs#customResources.manaAlternativeForAbilities
 * (see helpers/customResources.mjs) - every eligible custom resource is
 * spent, in order, before falling back to real Mana for whatever remains,
 * same as a spell's own cast-time Mana-Alternative payment (helpers/
 * spell-rolls.mjs#rollSpellItem) just without a dialog to pick just one:
 * a single-click toggle (like Technique/Path Ability) has no such dialog
 * to hang a resource-choice control off of, so every eligible resource
 * contributes automatically instead.
 *
 * Checks affordability FIRST (AP/RP, then how much Mana would remain after
 * every eligible alternative resource's own contribution) and aborts
 * without spending anything at all if that remainder can't be covered by
 * real Mana - only once everything is confirmed affordable does it actually
 * deduct AP/RP, Mana, and each contributing resource's own points.
 * @param {Actor} actor
 * @param {number} apCost
 * @param {number} rpCost   0 = "not set", mirrors apCost 1:1 instead.
 * @param {number} manaCost
 * @param {{resource: string, amount: string}|null} [resourceCost]   A custom resource that is a price too
 *   (data/resourceUse.mjs): checked with the rest, paid together with it.
 * @return {Promise<string[]|null>} Extra chat lines (one per alternative
 *   resource that contributed) on success, null if unaffordable (a warning
 *   was already shown, nothing was spent).
 */
export async function payAbilityCost(actor, apCost, rpCost, manaCost, resourceCost = null) {
  const combatActive = isCombatActive();
  const offTurn = !isActorsOwnTurn(actor);
  // A channelled ability (helpers/channel.mjs) has paid its AP over the last turns already.
  const credit = getPrepaidAp(actor);
  const resolvedRpCost = Math.max(0, (rpCost > 0 ? rpCost : apCost) - credit);
  apCost = Math.max(0, apCost - credit);

  if (combatActive) {
    if (offTurn) {
      if (actor.system.reactionPoints.value < resolvedRpCost) {
        ui.notifications.warn(game.i18n.localize('SKSK.Action.NotEnoughRP'));
        return null;
      }
    } else if (actor.system.actionPoints.value < apCost) {
      ui.notifications.warn(game.i18n.localize('SKSK.Action.NotEnoughAP'));
      return null;
    }
  }

  const price = manaPrice(actor, manaCost);
  if (price === null) return null;
  let remainingManaCost = price;
  const spends = [];
  for (const { index, resource } of getManaAlternativeResources(actor, 'abilities')) {
    if (remainingManaCost <= 0) break;
    const { resourcePointsSpent, manaCovered } = computeManaAlternativeCoverage(resource, remainingManaCost);
    if (resourcePointsSpent <= 0) continue;
    spends.push({ index, resourcePointsSpent, manaCovered, name: resource.name || resource.abbreviation });
    remainingManaCost -= manaCovered;
  }

  if (actor.system.mana.value < remainingManaCost) {
    ui.notifications.warn(game.i18n.localize('SKSK.Ability.NotEnoughMana'));
    return null;
  }

  // A custom resource as a price: affordable too before anything is spent.
  let resourcePrice = null;
  if (resourceCost?.resource) {
    const amount = Math.max(0, evaluateResourceFormula(resourceCost.amount, actor));
    if (amount > 0) {
      const have = findResource(actor, resourceCost.resource);
      if (!have || have.value < amount) {
        ui.notifications.warn(game.i18n.format('SKSK.ResourceUse.NotEnough', { resource: have?.name ?? resourceCost.resource, amount, value: have?.value ?? 0 }));
        return null;
      }
      resourcePrice = { key: resourceCost.resource, amount };
    }
  }

  const costUpdate = !combatActive ? {} : (offTurn
    ? { 'system.reactionPoints.value': actor.system.reactionPoints.value - resolvedRpCost }
    : { 'system.actionPoints.value': actor.system.actionPoints.value - apCost });
  await actor.update({ ...costUpdate, 'system.mana.value': actor.system.mana.value - remainingManaCost });

  const lines = await consumePrepaidAp(actor);
  for (const spend of spends) {
    await payWithManaAlternative(actor, spend.index, spend.resourcePointsSpent);
    lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.AltResourcePaid', {
      name: spend.name, spent: spend.resourcePointsSpent, covered: spend.manaCovered,
    })}</div>`);
  }
  if (resourcePrice) {
    const change = await changeResource(actor, resourcePrice.key, -resourcePrice.amount);
    if (change) {
      lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.ResourceUse.CostPaid', {
        resource: foundry.utils.escapeHTML(change.name), amount: resourcePrice.amount, from: change.from, to: change.to,
      })}</div>`);
    }
  }
  // Auslöser-Aktionen "manaSpent" (Arkane Quelle).
  if (manaCost > 0) lines.push(...await fireTriggerActions(actor, 'manaSpent'));
  return lines;
}

/**
 * Create (if none exists yet) and return one Class/Species ability entry's
 * own linked ActiveEffect id - Totem/Path-Ability-style bind: created
 * disabled on the item's own actor, id recorded back onto that exact
 * array index.
 * @param {Item} item
 * @param {number} index
 * @return {Promise<string>}
 */
async function ensureClassSpeciesAbilityEffect(item, index) {
  const actor = item.actor;
  const abilities = item.system.abilities ?? [];
  const existingId = abilities[index]?.effectId;
  if (existingId && actor.effects.get(existingId)) return existingId;

  const entry = abilities[index];
  const [effect] = await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: entry?.name || item.name,
    img: item.img || 'icons/svg/aura.svg',
    origin: item.uuid,
    disabled: true,
  }]);

  const updated = foundry.utils.deepClone(abilities);
  updated[index] = { ...updated[index], effectId: effect.id };
  await item.update({ 'system.abilities': updated });
  return effect.id;
}

/**
 * A Class/Species item's own ability-array entry status label - only
 * meaningful for "active" ones, mirrors helpers/soulPathRolls.mjs#
 * getPathAbilityStatusLabel.
 * @param {{type: string, active: boolean, roundsRemaining: number}} entry
 * @return {string}
 */
export function getAbilityStatusLabel(entry) {
  // A "once" ability only has a cooldown (its charges are shown separately).
  if (entry.type === 'once') {
    return entry.roundsRemaining > 0
      ? game.i18n.format('SKSK.Ability.StatusCooldown', { rounds: entry.roundsRemaining })
      : game.i18n.localize('SKSK.Ability.StatusReady');
  }
  if (entry.type !== 'active') return '';
  if (entry.active) {
    // Active with no rounds left to count: until it is ended (or its charges run out).
    return !(entry.roundsRemaining > 0) && (entry.durationFormula || entry.perRoundFormula)
      ? game.i18n.localize('SKSK.Ability.StatusActiveOpen')
      : game.i18n.format('SKSK.Ability.StatusActive', { rounds: entry.roundsRemaining });
  }
  return entry.roundsRemaining > 0
    ? game.i18n.format('SKSK.Ability.StatusCooldown', { rounds: entry.roundsRemaining })
    : game.i18n.localize('SKSK.Ability.StatusReady');
}

/**
 * The localization key for an ability's own Activate/Deactivate button.
 * @param {{active: boolean}} entry
 * @return {string}
 */
export function getAbilityActionLabel(entry) {
  if (entry.type === 'once') return 'SKSK.Ability.Use';
  return entry.active ? 'SKSK.Ability.Deactivate' : 'SKSK.Ability.Activate';
}

/**
 * The cost lines of a "once" ability activation, for its chat card.
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @param {boolean} offTurn
 * @return {string[]}
 */
export function onceAbilityCostLines(ability, offTurn) {
  const result = [];
  if (offTurn && (ability.rpCost > 0 || ability.apCost > 0)) {
    const rp = ability.rpCost > 0 ? ability.rpCost : ability.apCost;
    result.push(`<div class="sksk-roll-rp-cost"><strong>${game.i18n.localize('SKSK.Spell.RPCost')}:</strong> ${rp}</div>`);
  } else if (ability.apCost > 0) {
    result.push(`<div class="sksk-roll-ap-cost"><strong>${game.i18n.localize('SKSK.Spell.APCost')}:</strong> ${ability.apCost}</div>`);
  }
  if (ability.manaCost > 0) {
    result.push(`<div class="sksk-roll-mana-cost"><strong>${game.i18n.localize('SKSK.Spell.ManaCost')}:</strong> ${ability.manaCost}</div>`);
  }
  return result;
}

/**
 * Activate a Class/Species/Talent ability of the type "once" ("Aktiv,
 * einmaliger Effekt"): a one-off activation similar to casting a spell.
 * Checks the cooldown and the charges, pays the ability's own AP/RP/Mana
 * (Mana-Alternative-aware, see payAbilityCost), spends one charge and starts
 * the cooldown (in Combat only), then rolls the effect of the linked Spell
 * (data/abilityOnce.mjs#effectSpellUuid) through the normal spell logic - or,
 * without a linked spell, just posts the ability's description.
 * @param {Actor} actor
 * @param {Item} item   The Class/Species/Talent holding the ability.
 * @param {number|null} [index=null]   Index into item.system.abilities
 *   (Class/Species); null for a Talent's single ability.
 * @return {Promise<ChatMessage|void>}
 */
export async function useOnceAbility(actor, item, index = null) {
  const ability = readAbility(item, index);
  if (!ability || ability.type !== 'once') return;
  if (index !== null && !isAbilityChosen(item.system.abilities?.[index])) {
    return ui.notifications.warn(game.i18n.format('SKSK.Ability.Choice.NotChosen', { name: ability.name }));
  }
  const name = ability.name;
  if (abilityLockedOrWarn(actor, item, name)) return;
  // A Blutlinie's abilities only work from 20% share.
  if (item.type === 'bloodline' && !isAbilityAvailable(actor, item, index)) {
    return ui.notifications.warn(game.i18n.format(hasBloodlineEffect(item.system.share) ? 'SKSK.Bloodline.NotForYou' : 'SKSK.Bloodline.TooLow', { name }));
  }
  if (!conditionsMetOrWarn(actor, name, ability.conditions)) return;
  // Perfekte Wiedergeburt acts by itself when its owner dies.
  if (item.system.abilities?.[index]?.onDeath?.mode === 'perfect') return ui.notifications.info(game.i18n.format('SKSK.Death.Automatic', { name }));
  // Gestaltwandel: the ability of the running shape ends it again (no charge is needed for that).
  if (ability.resourceUse?.kind === 'shapeshift' && getShape(actor)?.abilityKey === `${item.id}:${index ?? ''}`) return requestEndShapeshift(actor);
  // The spell comes from the Patron (Paladin) - without a Patron weapon spell there is nothing to cast.
  if (index !== null && item.system.abilities?.[index]?.effectSpellFromPatron && !ability.effectSpellUuid) {
    return ui.notifications.warn(game.i18n.format('SKSK.Ability.NoPatronSpell', { name }));
  }

  if (ability.roundsRemaining > 0) {
    return ui.notifications.warn(game.i18n.format('SKSK.Technique.OnCooldown', { name, rounds: ability.roundsRemaining }));
  }
  // More AP than left: cast over several turns (helpers/channel.mjs). Not when the use only ends a running effect.
  const charges = getChargeState(actor, ability);
  const endsEffect = ability.selfEffect?.enabled && !(!String(ability.selfEffect.pick ?? '').trim() && ability.selfEffect.variants?.length) && !!findSelfEffect(actor, item, name)
    || ability.resourceUse?.kind === 'zone' && !!findRunningZone(actor, item, index);
  const payable = !charges.has || charges.current > 0 || (item.type === 'bloodline' && actor.system.bloodlineBoost?.chargeCost > 0);
  const channel = await checkChannel(actor, item, index, ability, payable && !endsEffect);
  if (channel.handled) return;
  return withPrepaidAp(actor, channel.credit, () => runOnceAbility(actor, item, index, ability, charges, endsEffect));
}

/** The use of a "once" ability once its checks are done (see useOnceAbility). */
async function runOnceAbility(actor, item, index, ability, charges, endsEffect) {
  const name = ability.name;
  // Ending a running effect or zone needs no charge.
  if (charges.has && !endsEffect && !(await chooseChargeSource(actor, ability, charges))) return;

  // An ability that spends Inspiration charges (the Bard's schools): see useInspirationAbility.
  const inspiration = index !== null ? item.system.abilities?.[index]?.inspirationUse : null;
  if (inspiration?.enabled && inspiration.kind !== 'pay' && !ability.effectSpellUuid) return useInspirationAbility(actor, item, ability, inspiration);

  // A weapon attack ability (Barrage, Durchschuss, Herzschuss): normal weapon attacks with special rules.
  if (ability.weaponAttack?.enabled && !ability.effectSpellUuid) return useWeaponAttackAbility(actor, item, ability);

  // A resource ability (Heilkraft): heal with the resource, or turn Mana into it.
  if (ability.resourceUse?.kind && ability.resourceUse.kind !== 'none' && !ability.effectSpellUuid) return useResourceAbility(actor, item, ability);

  // A Mana-Verstärkung: choose how much Mana to spend, the next attack deals extra damage.
  if (ability.manaBoost?.enabled && !ability.effectSpellUuid) return useManaBoostAbility(actor, item, ability);

  // A self effect (Blutritus): a timed effect with extra damage, paid with Life or a resource.
  if (ability.selfEffect?.enabled && !ability.effectSpellUuid) return useSelfEffectAbility(actor, item, ability);

  const combatActive = isCombatActive();
  const offTurn = !isActorsOwnTurn(actor);

  // Settled by the spell logic (or below) at the moment the activation is
  // certain - after any prompt (e.g. the element choice) was answered.
  // "pay": the ability only costs Inspiration charges besides its own price (its spell or text does the rest).
  const payCharges = inspiration?.enabled ? Math.max(0, inspiration.charges) : 0;
  const pay = async () => {
    if (payCharges > 0 && !hasInspirationCharges(actor, payCharges)) return null;
    const paidLines = await payAbilityCost(actor, ability.apCost, ability.rpCost, ability.manaCost, ability.resourceCost);
    if (paidLines === null) return null;
    const chargeLines = payCharges > 0 ? await spendInspirationCharges(actor, payCharges) : [];
    return [...onceAbilityCostLines(ability, combatActive && offTurn), ...paidLines, ...chargeLines, ...substituteLines(ability)];
  };
  const onPaid = async () => {
    if (charges.has) {
      await changeCharges(actor, ability, -1);
      // The "time" recoveries only run while charges are missing.
      if (charges.used === 0) await startChargeClocks(ability);
    }
    if (combatActive && ability.cooldownRounds > 0) {
      await updateAbility(ability, { roundsRemaining: ability.cooldownRounds });
    }
  };

  const descriptionHTML = ability.description
    ? `<div class="sksk-roll-description">${await foundry.applications.ux.TextEditor.implementation.enrichHTML(ability.description, { relativeTo: item })}</div>`
    : '';

  if (ability.effectSpellUuid) {
    const spell = await ensureAbilitySpell(actor, ability.effectSpellUuid);
    if (!spell) {
      return ui.notifications.warn(game.i18n.format('SKSK.Ability.EffectSpellMissing', { name }));
    }
    const { rollSpellItem } = await import('./spell-rolls.mjs');
    return rollSpellItem(spell, 0, 0, -1, [], null, 1, { name, descriptionHTML, pay, onPaid });
  }

  const costLines = await pay();
  if (costLines === null) return;
  await onPaid();
  const after = getChargeState(actor, readAbility(item, index));
  const chargeLine = after.has
    ? `<div class="sksk-roll-line">${game.i18n.format('SKSK.Ability.Charges.Remaining', { current: after.current, max: after.max })}</div>`
    : '';
  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + chargeLine + descriptionHTML);
}

/**
 * Where a use of an ability with charges comes from. A Blutlinie ability may be paid with a resource instead
 * (Hexenmeister, system.bloodlineBoost): the choice is kept as ability.substitute, which changeCharges then pays.
 * @param {Actor} actor
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @param {{current: number, max: number}} charges
 * @return {Promise<boolean>}   false = no use possible or cancelled (warns itself).
 */
async function chooseChargeSource(actor, ability, charges) {
  const name = ability.name;
  const boost = ability.item?.type === 'bloodline' ? actor.system.bloodlineBoost : null;
  const found = boost?.chargeCost > 0 ? findResource(actor, boost.chargeResource) : null;
  if (!found || found.value < boost.chargeCost) {
    if (charges.current > 0) return true;
    ui.notifications.warn(game.i18n.format('SKSK.Ability.Charges.None', { name }));
    return false;
  }
  const buttons = [{ action: 'resource', label: game.i18n.format('SKSK.Bloodline.PayResource', { cost: boost.chargeCost, resource: boost.chargeResource }) }];
  if (charges.current > 0) buttons.unshift({ action: 'charge', label: game.i18n.format('SKSK.Bloodline.PayCharge', { current: charges.current, max: charges.max }), default: true });
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content: `<p>${game.i18n.localize('SKSK.Bloodline.PayPrompt')}</p>`,
    buttons,
    rejectClose: false,
  });
  if (!choice) return false;
  if (choice === 'resource') ability.substitute = { resource: boost.chargeResource, cost: boost.chargeCost };
  return true;
}

/** The chat line of a use paid with a resource instead of a charge (else none). */
function substituteLines(ability) {
  if (!ability.substitute) return [];
  return [`<div class="sksk-roll-line">${game.i18n.format('SKSK.Bloodline.PaidResource', { cost: ability.substitute.cost, resource: ability.substitute.resource })}</div>`];
}

/**
 * Whether the actor holds that many Inspiration charges (warns if not).
 * @param {Actor} actor
 * @param {number} amount
 * @return {boolean}
 */
function hasInspirationCharges(actor, amount) {
  if ((actor.system.inspirationCharges?.value ?? 0) >= amount) return true;
  ui.notifications.warn(game.i18n.localize('SKSK.Inspiration.NotEnoughCharges'));
  return false;
}

/**
 * Spend Inspiration charges and credit the Inspiration skill with its usage FP.
 * @param {Actor} actor
 * @param {number} amount
 * @return {Promise<string[]>}   The chat lines.
 */
async function spendInspirationCharges(actor, amount) {
  const charges = actor.system.inspirationCharges;
  await actor.update({ 'system.inspirationCharges.value': Math.max(0, charges.value - amount) });
  const grant = await grantSkillUsageFp(actor, 'inspiration', 'inspirationUsed', amount);
  return [
    `<div class="sksk-roll-line">${game.i18n.format('SKSK.InspirationUse.Paid', { amount, left: Math.max(0, charges.value - amount), max: charges.max })}</div>`,
    formatSkillFpGrantLine(grant),
  ].filter(Boolean);
}

/** The "bonus" targets of an ability of the kind "bonus": the keys they set and how long they last. */
const INSPIRATION_BONUS_TARGETS = Object.freeze({
  weaponDamage: { keys: ['system.damageBonusAll'], untilUsed: true },
  spellDamage: { keys: ['system.spellDamageBonusAll'], untilUsed: true },
  spellAttack: { keys: ['system.spellAttackBonusAll'], untilUsed: true },
  armorClass: { keys: ['system.customArmorClassBonus'], untilUsed: false },
});

/**
 * Ask a whole number between 1 and max (the dice of an Inspiration ability).
 * @param {string} name
 * @param {number} max
 * @return {Promise<number|null>}
 */
async function promptInspirationDice(name, max) {
  return foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content: `<p>${game.i18n.format('SKSK.InspirationUse.PromptDice', { max })}</p>
      <div class="form-group"><input type="number" name="dice" value="${max}" min="1" max="${max}" step="1" autofocus /></div>`,
    buttons: [{
      action: 'ok', label: game.i18n.localize('SKSK.ManaBoost.Confirm'), default: true,
      callback: (event, button) => Math.max(1, Math.min(max, Math.floor(Number(button.form.elements.dice.value)) || 1)),
    }],
    rejectClose: false,
  });
}

/**
 * Use an ability that spends Inspiration charges (data/abilityResources.mjs#inspirationUse): the Bard's schools.
 * The ability's own cost, charges and cooldown work as usual; on top of them the charges are paid and the
 * kind of the ability does its effect - roll the die, gain RP or Mana, add the rolled value to the next
 * attack/damage (or the armor class for a round), put extra damage on the next weapon attack, post a barrier
 * to apply, or cast a spell without Mana. The die is the Inspiration die of the user's Inspiration skill level.
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @param {{kind: string, charges: number, amount: string, targets: string, spell: string}} use
 * @return {Promise<ChatMessage|void>}
 */
async function useInspirationAbility(actor, item, ability, use) {
  const name = ability.name;
  const line = text => `<div class="sksk-roll-line">${text}</div>`;
  const needsDie = ['roll', 'mana', 'bonus', 'extraDamage', 'allies'].includes(use.kind);
  const dieSize = getInspirationDieSize(actor);
  if (needsDie && !dieSize) return ui.notifications.warn(game.i18n.localize('SKSK.Inspiration.NoLevel'));

  // The prompts first: nothing is paid before the user has decided.
  let dice = Math.max(0, use.charges);
  if (use.kind === 'mana') {
    const available = Math.floor(actor.system.inspirationCharges?.value ?? 0);
    if (available < 1) return ui.notifications.warn(game.i18n.localize('SKSK.Inspiration.NotEnoughCharges'));
    dice = await promptInspirationDice(name, Math.max(1, Math.min(available, use.charges > 0 ? use.charges : available)));
    if (!dice) return;
  }
  let bonusTarget = null;
  if (use.kind === 'bonus') {
    const targets = String(use.targets).split(',').map(entry => entry.trim()).filter(entry => INSPIRATION_BONUS_TARGETS[entry]);
    if (!targets.length) return ui.notifications.warn(game.i18n.format('SKSK.InspirationUse.NoTarget', { name }));
    bonusTarget = targets.length === 1 ? targets[0] : await foundry.applications.api.DialogV2.wait({
      window: { title: foundry.utils.escapeHTML(name) },
      content: `<p>${game.i18n.localize('SKSK.InspirationUse.PromptTarget')}</p>`,
      buttons: targets.map((target, position) => ({
        action: target, label: game.i18n.localize(`SKSK.InspirationUse.Target.${target}`), default: position === 0, callback: () => target,
      })),
      rejectClose: false,
    });
    if (!bonusTarget) return;
  }
  let spell = null;
  if (use.kind === 'spell') {
    spell = actor.items.find(entry => entry.type === 'spell' && !isAbilitySpellCopy(entry) && entry.name === use.spell.trim());
    if (!spell) return ui.notifications.warn(game.i18n.format('SKSK.InspirationUse.NoSpell', { name, spell: use.spell }));
  }
  if (dice > 0 && !hasInspirationCharges(actor, dice)) return;

  const combatActive = isCombatActive();
  const offTurn = !isActorsOwnTurn(actor);
  const charges = getChargeState(actor, ability);
  const settle = async () => {
    if (charges.has) {
      await changeCharges(actor, ability, -1);
      if (charges.used === 0) await startChargeClocks(ability);
    }
    if (combatActive && ability.cooldownRounds > 0) await updateAbility(ability, { roundsRemaining: ability.cooldownRounds });
  };
  const descriptionHTML = ability.description
    ? `<div class="sksk-roll-description">${await foundry.applications.ux.TextEditor.implementation.enrichHTML(ability.description, { relativeTo: item })}</div>`
    : '';

  // A spell cast without Mana: the cast pays (its own AP cost and prompts), the dice and the ability follow with it.
  if (spell) {
    const { rollSpellItem } = await import('./spell-rolls.mjs');
    const lines = [];
    return rollSpellItem(spell, 0, 0, -1, [], null, 1, null, {
      resource: '', amount: 0, ability: name,
      onPaid: async () => {
        lines.push(...await spendInspirationCharges(actor, dice));
        await settle();
      },
      get line() { return lines.join(''); },
    });
  }

  const paidLines = await payAbilityCost(actor, ability.apCost, ability.rpCost, ability.manaCost, ability.resourceCost);
  if (paidLines === null) return;
  const chargeLines = dice > 0 ? await spendInspirationCharges(actor, dice) : [];
  await settle();

  let roll = null;
  let resultHTML = '';
  if (use.kind === 'roll') {
    roll = await new Roll(`${Math.max(1, dice)}d${dieSize}`, actor.getRollData()).evaluate();
    resultHTML = line(game.i18n.format('SKSK.InspirationUse.Rolled', { total: roll.total }));
  } else if (use.kind === 'rp') {
    const gain = Math.max(0, evaluateChargeFormula(use.amount, actor));
    const rp = actor.system.reactionPoints;
    await actor.update({ 'system.reactionPoints.value': rp.value + gain });
    resultHTML = line(game.i18n.format('SKSK.InspirationUse.RpGained', { amount: gain }));
  } else if (use.kind === 'mana') {
    roll = await new Roll(`${dice}d${dieSize}`, actor.getRollData()).evaluate();
    const regen = Math.max(0, computePassiveManaRegenPerSegment(actor));
    const total = gainedMana(actor, roll.total + dice * regen);
    const mana = actor.system.mana;
    const restored = Math.max(0, Math.min(mana.max, mana.value + total) - mana.value);
    if (restored > 0) await actor.update({ 'system.mana.value': mana.value + restored });
    resultHTML = line(game.i18n.format('SKSK.InspirationUse.ManaGained', { rolled: roll.total, regen: dice * regen, amount: restored }));
  } else if (use.kind === 'bonus') {
    roll = await new Roll(`1d${dieSize}`, actor.getRollData()).evaluate();
    const value = roll.total;
    const target = INSPIRATION_BONUS_TARGETS[bonusTarget];
    const targetLabel = game.i18n.localize(`SKSK.InspirationUse.Target.${bonusTarget}`);
    await placeInspirationEffect(actor, item, name, `${name}: +${value} (${targetLabel})`, target.keys.map(key => ({ key, mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: String(value) })), target.untilUsed
      ? { value: 1, units: 'minutes', expiry: EXTRA_DAMAGE_USE_EVENT }
      : { value: 1, units: 'rounds', expiry: 'turnStart' }, value);
    resultHTML = line(game.i18n.format(target.untilUsed ? 'SKSK.InspirationUse.BonusUntilUsed' : 'SKSK.InspirationUse.BonusRound', { value, target: targetLabel }));
  } else if (use.kind === 'extraDamage') {
    const keys = MANA_BOOST_TARGETS[use.targets.trim()] ?? MANA_BOOST_TARGETS.weapons;
    const formula = String(use.amount).replace(/@insp\b/g, String(dieSize));
    await placeInspirationEffect(actor, item, name, `${name}: +${formula}`, keys.map(key => ({ key, mode: CONST.ACTIVE_EFFECT_MODES.OVERRIDE, value: formula })), { value: 1, units: 'minutes', expiry: EXTRA_DAMAGE_USE_EVENT }, 0);
    resultHTML = line(game.i18n.format('SKSK.InspirationUse.ExtraDamage', { formula }));
  } else if (use.kind === 'allies') {
    const range = Math.max(0, evaluateChargeFormula(use.amount, actor)) || 30;
    resultHTML = await giveDiceToAllies(actor, dieSize, range) || line(game.i18n.format('SKSK.Inspiration.NoAllies', { range }));
  } else if (use.kind === 'barrier') {
    const barrier = await rollBarrierEntry(actor, { formula: use.amount }, { name, origin: item.uuid });
    if (barrier) resultHTML = barrier.html + renderApplyDamageButton(actor, [barrier.entry]);
  }

  const costLines = [...onceAbilityCostLines(ability, combatActive && offTurn), ...paidLines, ...chargeLines];
  const after = getChargeState(actor, readAbility(item, ability.index));
  const chargeLine = after.has
    ? line(game.i18n.format('SKSK.Ability.Charges.Remaining', { current: after.current, max: after.max }))
    : '';
  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), roll, 0, costLines.join('') + resultHTML + chargeLine + descriptionHTML);
}

/**
 * Put the effect of an Inspiration ability on the actor (replacing an earlier one of the same ability). It carries the
 * Mana-Verstärkung flag, so combat end, a rest and its expiry remove it like one.
 * @param {Actor} actor
 * @param {Item} item
 * @param {string} name   The ability's name.
 * @param {string} label   The effect's name.
 * @param {Array<{key: string, mode: number, value: string}>} changes
 * @param {object} duration
 * @param {number} amount
 * @return {Promise<void>}
 */
async function placeInspirationEffect(actor, item, name, label, changes, duration, amount) {
  const origin = `${item.uuid}#${name}`;
  const old = actor.effects.filter(effect => effect.getFlag('sksk', 'manaBoost')?.origin === origin);
  if (old.length) await actor.deleteEmbeddedDocuments('ActiveEffect', old.map(effect => effect.id));
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: label,
    img: item.img || 'icons/svg/aura.svg',
    origin: item.uuid,
    disabled: false,
    transfer: false,
    changes,
    duration,
    flags: { sksk: { manaBoost: { origin, amount, mana: 0, gainResource: '' } } },
  }]);
}

/**
 * Use an ability that is a weapon attack (data/weaponAttack.mjs): choose the weapon(s), pay the cost and the
 * charge once, then roll the attacks - each a normal weapon attack (helpers/actions.mjs#rollWeaponItem) with
 * the rules of the ability (always hits, damage lower per target, saving throw, free reload with Revolverheld).
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
async function useWeaponAttackAbility(actor, item, ability) {
  const wa = ability.weaponAttack;
  const name = ability.name;
  // Melodie des Friedens: no attack, and nothing is paid for it.
  if (isAttackForbidden(actor)) return;
  // "martialArts" (Leerenschläger Mutation): the actor's own unarmed attacks instead of weapons.
  const martialArts = wa.weaponKind === 'martialArts';
  let martialIndex = 0;
  let chosen = [];
  if (martialArts) {
    const attacks = getMartialArtsAttacks(actor);
    if (!attacks.length) return ui.notifications.warn(game.i18n.format('SKSK.WeaponAttack.NoMartialArts', { name }));
    martialIndex = await promptMartialArtsAttack(name, attacks);
    if (martialIndex === null || martialIndex === undefined) return;
    chosen = [attacks[martialIndex]];
  } else {
    const weapons = collectAttackWeapons(actor, wa);
    if (!weapons.length) return ui.notifications.warn(game.i18n.format('SKSK.WeaponAttack.NoWeapon', { name }));
    chosen = await promptAttackWeapons(name, weapons);
    if (!chosen?.length) return;
  }
  // perTarget: one attack per targeted creature, each aimed at its own target (Wirbelwindangriff, Salve).
  const originalTargets = Array.from(game.user.targets ?? []);
  if (wa.perTarget && !originalTargets.length) return ui.notifications.warn(game.i18n.format('SKSK.WeaponAttack.NoTargets', { name }));
  const attacks = wa.perTarget ? originalTargets.length : Math.max(1, evaluateChargeFormula(wa.attacksFormula, actor));
  // Kratz-Fu: +hitBonusStep on the following attacks after every hit - the hits are only known against a target.
  const hitBonusStep = martialArts ? Math.max(0, Number(wa.hitBonusStep) || 0) : 0;
  if (hitBonusStep && originalTargets.filter(token => token.actor !== actor).length !== 1) {
    return ui.notifications.warn(game.i18n.localize('SKSK.SpecialAbility.OneTarget'));
  }

  // Sturmangriff (Breche die Linie): how far the user moved, asked before anything is paid.
  let sprint = null;
  if (wa.sprint?.enabled) {
    sprint = await promptSprint(actor, wa.sprint, name);
    if (!sprint) return;
  }

  const combatActive = isCombatActive();
  const offTurn = !isActorsOwnTurn(actor);
  const charges = getChargeState(actor, ability);
  // payWeaponAp (Durchschuss): the AP of the weapon(s) used, once per attack, on top of the ability's AP.
  const weaponAp = wa.payWeaponAp && !martialArts
    ? Array.from({ length: attacks }, (unused, index) => chosen[index % chosen.length].system.useApCost ?? 0).reduce((sum, ap) => sum + ap, 0)
    : 0;
  const paidLines = await payAbilityCost(actor, ability.apCost + weaponAp, ability.rpCost, ability.manaCost, ability.resourceCost);
  if (paidLines === null) return;
  if (charges.has) {
    await changeCharges(actor, ability, -1);
    if (charges.used === 0) await startChargeClocks(ability);
  }
  if (combatActive && ability.cooldownRounds > 0) {
    await updateAbility(ability, { roundsRemaining: ability.cooldownRounds });
  }

  const after = getChargeState(actor, readAbility(item, ability.index));
  const chargeLine = after.has
    ? `<div class="sksk-roll-line">${game.i18n.format('SKSK.Ability.Charges.Remaining', { current: after.current, max: after.max })}</div>`
    : '';
  const attackLine = `<div class="sksk-roll-line">${game.i18n.format('SKSK.WeaponAttack.Attacks', { count: attacks })}</div>`;
  const costLines = [...onceAbilityCostLines({ ...ability, apCost: ability.apCost + weaponAp }, combatActive && offTurn), ...paidLines];
  const descriptionHTML = ability.description
    ? `<div class="sksk-roll-description">${await foundry.applications.ux.TextEditor.implementation.enrichHTML(ability.description, { relativeTo: item })}</div>`
    : '';
  const sprintLine = sprint
    ? `<div class="sksk-roll-line">${game.i18n.format('SKSK.WeaponAttack.SprintLine', { distance: sprint.distance, bonus: sprint.damageBonus })}</div>`
    : '';
  await postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + attackLine + sprintLine + chargeLine + descriptionHTML);

  const options = {
    damageBonus: sprint?.damageBonus ?? 0,
    targetSave: sprint?.save ?? null,
    followUp: name,
    autoHit: wa.autoHit,
    damageStep: wa.damageStep,
    freeReload: hasAbilityNamed(actor, 'Revolverheld'),
    savePlan: wa.save?.enabled ? { ...wa.save, name } : null,
    noCrit: !!wa.noCrit,
    // Pfeil des Windsängers: skill points once for the whole use.
    fpGroup: wa.fpOnce ? foundry.utils.randomID() : null,
  };
  let hitBonus = 0;
  const onOutcome = hitBonusStep ? (defender, hit) => { if (hit) hitBonus += hitBonusStep; } : null;
  // All attacks on one card, Vorteil/Nachteil asked once per target.
  const card = [];
  const modeMemory = new Map();
  try {
    for (let index = 0; index < attacks; index++) {
      if (wa.perTarget) originalTargets[index].setTarget(true, { releaseOthers: true });
      // Unarmed attacks are paid by the ability (free: no AP of their own).
      if (martialArts) await rollMartialArtsAttack(actor, martialIndex, { followUp: name, free: true, noCrit: !!wa.noCrit, hitBonus, onOutcome, card, modeMemory });
      else await rollWeaponItem(chosen[index % chosen.length], { ...options, skipUseFp: !!wa.fpOnce && index > 0, card, modeMemory });
    }
  } finally {
    if (wa.perTarget) {
      for (const token of originalTargets) token.setTarget(true, { releaseOthers: false });
    }
  }
  if (card.length) await postWeaponCard(actor, name, card);
}

/**
 * Use an ability of the kind "freeSpell" (data/resourceUse.mjs): choose one of the spells the actor knows whose
 * level the resource covers, and cast it without Mana. The spell is cast like any other (its own AP cost, its
 * prompts, its card); once the cast is paid, as many resource points as the spell's level are spent
 * (helpers/spell-rolls.mjs#rollSpellItem, freeCast). The ability's own charges and cooldown count too.
 * @param {Actor} actor
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
async function useFreeSpellAbility(actor, ability) {
  const use = ability.resourceUse;
  const name = ability.name;
  const found = findResource(actor, use.resource);
  if (!found) return ui.notifications.warn(game.i18n.format('SKSK.ResourceUse.NoResource', { name, resource: use.resource }));
  const spells = actor.items
    .filter(spell => spell.type === 'spell' && !isAbilitySpellCopy(spell))
    .filter(spell => (spell.system.spellLevel ?? 0) >= 1 && spell.system.spellLevel <= found.value)
    .sort((a, b) => a.system.spellLevel - b.system.spellLevel || a.name.localeCompare(b.name));
  if (!spells.length) {
    return ui.notifications.warn(game.i18n.format('SKSK.ResourceUse.NoFreeSpell', { name, resource: found.name, value: found.value }));
  }
  const spellId = await promptFreeSpell(name, {
    resource: found.name, value: found.value,
    spells: spells.map(spell => ({ id: spell.id, name: spell.name, level: spell.system.spellLevel })),
  });
  const spell = spellId ? actor.items.get(spellId) : null;
  if (!spell) return;

  const combatActive = isCombatActive();
  const charges = getChargeState(actor, ability);
  const onPaid = async () => {
    if (charges.has) {
      await changeCharges(actor, ability, -1);
      if (charges.used === 0) await startChargeClocks(ability);
    }
    if (combatActive && ability.cooldownRounds > 0) {
      await updateAbility(ability, { roundsRemaining: ability.cooldownRounds });
    }
  };
  const { rollSpellItem } = await import('./spell-rolls.mjs');
  return rollSpellItem(spell, 0, 0, -1, [], null, 1, null, {
    resource: use.resource, amount: spell.system.spellLevel, ability: name, onPaid,
  });
}

/**
 * The elements of the simple magic schools the actor has at least on level 1 (resourceUse damageType "known").
 * @param {Actor} actor
 * @return {string[]}
 */
function knownSchoolElements(actor) {
  return Object.keys(CONFIG.SKSK.simpleMagicSchools)
    .filter(key => CONFIG.SKSK.damageTypes[key] && getActorSkillLevel(actor, key) >= 1);
}

/**
 * A dice formula with the actor's values filled in and every bracket next to a "d" worked out, so the chat shows "3d8"
 * instead of "(1 + min(floor(12 / 6), 4))d(4 + 2 * ...)".
 * @param {string} formula   "L" = the level.
 * @param {Actor} actor
 * @return {string}
 */
function resolveDiceFormula(formula, actor) {
  const filled = Roll.replaceFormulaData(String(formula).replace(/\bL\b/g, '@lvl'), actor.getRollData(), { missing: '0' });
  let out = '';
  for (let i = 0; i < filled.length; i++) {
    if (filled[i] === '(') {
      let depth = 0;
      let end = i;
      for (; end < filled.length; end++) {
        if (filled[end] === '(') depth++;
        else if (filled[end] === ')' && --depth === 0) break;
      }
      const next = filled[end + 1];
      if (end < filled.length && (next === 'd' || out.trimEnd().endsWith('d'))) {
        const value = evaluateAbilityFormula(filled.slice(i + 1, end), actor);
        out += String(Math.max(0, Math.floor(value)));
        i = end;
        continue;
      }
    }
    out += filled[i];
  }
  return out;
}

/**
 * Evaluate a formula of an ability ("L" = the level) with the actor's roll data plus extra variables.
 * @param {string} formula
 * @param {Actor} actor
 * @param {object} [extra]
 * @return {number}   0 for an invalid formula.
 */
export function evaluateAbilityFormula(formula, actor, extra = {}) {
  try {
    const total = new Roll(String(formula).replace(/\bL\b/g, '@lvl'), { ...actor.getRollData(), ...extra }).evaluateSync({ strict: false }).total;
    return Number.isFinite(total) ? total : 0;
  } catch (error) {
    return 0;
  }
}

/**
 * Use an ability that spends or gains a custom resource (data/resourceUse.mjs): "heal"/"damage"/"barrier"
 * ask how many points to spend (or which cure), pay them and post an apply button for points x rate;
 * "manaToResource" asks how much Mana to give up for Mana x rate points, "manaToLife" the same for Life,
 * "resourceToMana" spends points for Mana, "healHitDice" posts a heal of hit dice (rolled for whoever is
 * healed). A rate with dice rolls them per point. The ability's own cost, charges and cooldown work as usual.
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
async function useResourceAbility(actor, item, ability) {
  const use = ability.resourceUse;
  const name = ability.name;
  if (use.kind === 'freeSpell') return useFreeSpellAbility(actor, ability);
  if (use.kind === 'absorbLife') return useAbsorbLifeAbility(actor, item, ability);
  if (use.kind === 'fullHeal') return useFullHealAbility(actor, item, ability);
  if (use.kind === 'infuseWeapon') return useInfuseWeaponAbility(actor, item, ability);
  if (use.kind === 'damageRoll') return useDamageRollAbility(actor, item, ability);
  if (use.kind === 'dodge') return useDodgeAbility(actor, item, ability);
  if (use.kind === 'breakEffect') return useBreakEffectAbility(actor, item, ability);
  if (use.kind === 'controlSpell') return useControlSpellAbility(actor, item, ability);
  if (use.kind === 'consumeAll') return useConsumeAllAbility(actor, item, ability);
  if (use.kind === 'healFromUndead') return useHealFromUndeadAbility(actor, item, ability);
  if (use.kind === 'commandUndead') return useCommandUndeadAbility(actor, item, ability);
  if (use.kind === 'attributeRoll') return useAttributeRollAbility(actor, item, ability);
  if (use.kind === 'bonusDie') return useBonusDieAbility(actor, item, ability);
  if (use.kind === 'dispel') return useDispelAbility(actor, item, ability);
  if (use.kind === 'sale') return useSaleAbility(actor, item, ability);
  if (use.kind === 'targetStatus') return useTargetStatusAbility(actor, item, ability);
  if (use.kind === 'scaledArea') return useScaledAreaAbility(actor, item, ability);
  if (use.kind === 'bind') return useBindAbility(actor, item, ability);
  if (use.kind === 'fullRestore') return useFullRestoreAbility(actor, item, ability);
  if (use.kind === 'gainRestore') return useGainRestoreAbility(actor, item, ability);
  if (use.kind === 'combo') return useComboAbility(actor, item, ability, { weaponAttack: useWeaponAttackAbility, resource: useResourceAbility });
  if (use.kind === 'forgeBloodline') return useForgeBloodlineAbility(actor, item, ability);
  if (use.kind === 'swapPlaces') return useSwapPlacesAbility(actor, item, ability);
  if (use.kind === 'markSubordinates') return useMarkSubordinatesAbility(actor, item, ability);
  if (use.kind === 'cultivate') return useCultivateAbility(actor, item, ability);
  if (use.kind === 'chooseSpell') return useChooseSpellAbility(actor, item, ability);
  if (use.kind === 'drawTalisman') return useDrawTalismanAbility(actor, item, ability);
  if (use.kind === 'selfStatus') return useSelfStatusAbility(actor, item, ability);
  if (use.kind === 'removeStatus') return useRemoveStatusAbility(actor, item, ability);
  if (use.kind === 'groupRally') return useGroupRallyAbility(actor, item, ability);
  if (use.kind === 'areaStatus') return useAreaStatusAbility(actor, item, ability);
  if (use.kind === 'primeAttack') return usePrimeAttackAbility(actor, item, ability);
  if (use.kind === 'zone') return useZoneAbility(actor, item, ability);
  if (use.kind === 'chargeLoss') return useChargeLossAbility(actor, item, ability);
  if (use.kind === 'steal') return useStealAbility(actor, item, ability);
  if (use.kind === 'diveAttack') return useDiveAttackAbility(actor, item, ability);
  if (use.kind === 'distanceStrike') return useDistanceStrikeAbility(actor, item, ability);
  if (use.kind === 'escapeMark') return useEscapeMarkAbility(actor, item, ability);
  if (use.kind === 'markPoison') return useMarkPoisonAbility(actor, item, ability);
  if (use.kind === 'toggleAbility') return useToggleAbility(actor, item, ability);
  if (use.kind === 'turnAura') return useTurnAuraAbility(actor, item, ability);
  if (use.kind === 'bite') return useBiteAbility(actor, item, ability);
  if (use.kind === 'huntCall') return useHuntCallAbility(actor, item, ability);
  if (use.kind === 'markStatus') return useMarkStatusAbility(actor, item, ability);
  if (use.kind === 'plagueMana') return usePlagueManaAbility(actor, item, ability);
  if (use.kind === 'plagueDrain') return usePlagueDrainAbility(actor, item, ability);
  if (use.kind === 'drag') return useDragAbility(actor, item, ability);
  if (use.kind === 'markTarget') return useMarkTargetAbility(actor, item, ability);
  if (use.kind === 'shareSight') return useShareSightAbility(actor, item, ability);
  if (use.kind === 'drainWounds') return useDrainWoundsAbility(actor, item, ability);
  if (use.kind === 'saveEffect') return useSaveEffectAbility(actor, item, ability);
  if (use.kind === 'resourceBoost') return useResourceBoostAbility(actor, item, ability);
  if (use.kind === 'absorbEnergy') return useAbsorbEnergyAbility(actor, item, ability);
  if (use.kind === 'drinkBlood') return useDrinkBloodAbility(actor, item, ability);
  if (use.kind === 'doubleSkill') return useDoubleSkillAbility(actor, item, ability);
  if (use.kind === 'shapeshift') return useShapeshiftAbility(actor, item, ability);
  if (use.kind === 'shiftAttribute') return useShiftAttributeAbility(actor, item, ability);
  if (use.kind === 'revive') return useReviveAbility(actor, item, ability);
  if (use.kind === 'spellStorage') return useSpellStorageAbility(actor, item, ability);
  if (use.kind === 'regenerate') return useRegenerateAbility(actor, item, ability);
  if (use.kind === 'createBloodline') return useCreateBloodlineAbility(actor, item, ability);
  if (use.kind === 'sacrificeMana') return useSacrificeManaAbility(actor, item, ability);
  if (use.kind === 'meditationDice') return useMeditationDiceAbility(actor, item, ability);
  if (use.kind === 'heroism') return useHeroismAbility(actor, item, ability);
  if (use.kind === 'rally') return useRallyAbility(actor, item, ability);
  if (use.kind === 'fateBattle') return useFateBattleAbility(actor, item, ability);
  if (use.kind === 'giveLuck') return useGiveLuckAbility(actor, item, ability);
  if (use.kind === 'nextSpell') return useNextSpellAbility(actor, item, ability);
  if (use.kind === 'legendaryResistance') return useLegendaryResistanceAbility(actor, item, ability);
  // "manaToLife" has no resource of its own.
  const noResource = use.kind === 'manaToLife';
  const found = noResource ? null : findResource(actor, use.resource);
  if (!noResource && !found) return ui.notifications.warn(game.i18n.format('SKSK.ResourceUse.NoResource', { name, resource: use.resource }));
  const diceRate = rateHasDice(use.rate);
  const rate = diceRate ? 1 : evaluateRate(use.rate, actor);
  if (!diceRate && rate <= 0 && use.kind !== 'cure') return ui.notifications.warn(game.i18n.format('SKSK.ResourceUse.NoRate', { name }));
  const rateLabel = diceRate ? simplifyRate(use.rate, actor) : rate;

  let spent = 0;
  let manaGiven = 0;
  let gained = 0;
  let choice = null;
  let damageType = null;
  if (use.kind === 'gain') {
    // No dialog: the ability gives `rate` points for its own cost (Essenz erschaffen).
    if (found.max > 0 && found.value >= found.max) return ui.notifications.warn(game.i18n.localize('SKSK.ResourceUse.ResourceFull'));
    gained = Math.floor(rate);
  } else if (use.kind === 'manaToResource' || use.kind === 'manaToLife') {
    const room = found && found.max > 0 ? found.max - found.value : Infinity;
    const useful = Number.isFinite(room) ? Math.ceil(room / rate) : Infinity;
    const max = Math.max(0, Math.min(Math.floor(actor.system.mana?.value ?? 0) - ability.manaCost, useful));
    if (max <= 0) {
      return ui.notifications.warn(game.i18n.localize(room <= 0 ? 'SKSK.ResourceUse.ResourceFull' : 'SKSK.Ability.NotEnoughMana'));
    }
    const targetName = found ? found.name : game.i18n.localize('SKSK.ResourceUse.LifeName');
    manaGiven = (await promptManaToResource(name, { resource: targetName, max, rate })) ?? 0;
    if (manaGiven <= 0) return;
    gained = Math.floor(manaGiven * rate);
  } else {
    if (found.value <= 0) return ui.notifications.warn(game.i18n.format('SKSK.ResourceUse.NoPoints', { name, resource: found.name }));
    let elements = [];
    if (use.kind === 'damage') {
      elements = use.damageType === 'known' ? knownSchoolElements(actor) : (use.damageType ? [use.damageType] : patronElements(actor));
      if (!elements.length) return ui.notifications.warn(game.i18n.format('SKSK.ResourceUse.NoElement', { name }));
    }
    const effect = { healHitDice: 'heal', resourceToMana: 'mana', cure: 'heal', restoreRegen: 'regen', healNegativeLife: 'negativeLife' }[use.kind] ?? use.kind;
    const cures = use.kind === 'heal' || use.kind === 'cure' ? parseCures(use.cures) : [];
    if (use.kind === 'cure' && !cures.some(cure => cure.cost <= found.value)) {
      return ui.notifications.warn(game.i18n.format('SKSK.ResourceUse.NoPoints', { name, resource: found.name }));
    }
    choice = await promptResourceSpend(name, {
      resource: found.name, value: found.value, rate: rateLabel, effect, cures, elements, cureOnly: use.kind === 'cure',
    });
    spent = choice?.cost ?? 0;
    if (spent <= 0) return;
    damageType = choice.element;
  }

  const combatActive = isCombatActive();
  const offTurn = !isActorsOwnTurn(actor);
  const charges = getChargeState(actor, ability);
  const paidLines = await payAbilityCost(actor, ability.apCost, ability.rpCost, ability.manaCost + manaGiven, ability.resourceCost);
  if (paidLines === null) return;
  if (charges.has) {
    await changeCharges(actor, ability, -1);
    if (charges.used === 0) await startChargeClocks(ability);
  }
  if (combatActive && ability.cooldownRounds > 0) {
    await updateAbility(ability, { roundsRemaining: ability.cooldownRounds });
  }

  const change = found ? await changeResource(actor, use.resource, (use.kind === 'manaToResource' || use.kind === 'gain') ? gained : -spent) : null;
  // A gain that takes the place of the last bite's gain (Geraubte Ewigkeit below Graf): that gain is given back.
  const replaced = use.kind === 'gain' && use.cures ? actor.getFlag('sksk', 'lastBiteGain') : null;
  if (replaced?.resource && replaced.resource === use.cures) {
    await changeResource(actor, replaced.resource, -replaced.amount);
    await actor.unsetFlag('sksk', 'lastBiteGain');
  }
  const line = text => `<div class="sksk-roll-line">${text}</div>`;
  const values = { resource: foundry.utils.escapeHTML(found?.name ?? ''), from: change?.from ?? 0, to: change?.to ?? 0 };
  let resultHTML;
  if (use.kind === 'gain') {
    resultHTML = line(game.i18n.format('SKSK.ResourceUse.Gained', { ...values, amount: (change?.to ?? 0) - (change?.from ?? 0) })) + renderAbilityNote(use.note, actor);
    // An extra-damage boost for the next attack (Leerenschläger: the amplified unarmed attack).
    if (use.boostTarget && String(use.bonus ?? '').trim()) {
      const dice = resolveDiceFormula(use.bonus, actor);
      await placeBoostEffect(actor, item, name, { target: use.boostTarget, stacking: false, gainResource: '' }, dice, 0, dice);
      resultHTML += line(game.i18n.format('SKSK.ResourceUse.BoostPlaced', { amount: dice }));
    }
  } else if (use.kind === 'manaToResource') {
    resultHTML = line(game.i18n.format('SKSK.ResourceUse.ManaConverted', { ...values, mana: manaGiven }));
  } else if (use.kind === 'manaToLife') {
    resultHTML = line(game.i18n.format('SKSK.ResourceUse.ManaToLife', { mana: manaGiven, amount: gained }))
      + renderApplyDamageButton(actor, [{ damageType: 'life', amount: gained }]);
  } else if (choice.kind === 'cure') {
    resultHTML = line(game.i18n.format('SKSK.ResourceUse.Cured', { ...values, label: foundry.utils.escapeHTML(choice.label), cost: spent }));
  } else if (use.kind === 'restoreRegen') {
    const regen = actor.system.regenerationCharges;
    const restored = Math.max(0, Math.min(regen.max, regen.value + Math.floor(spent * rate)) - regen.value);
    if (restored > 0) await actor.update({ 'system.regenerationCharges.value': regen.value + restored });
    resultHTML = line(game.i18n.format('SKSK.ResourceUse.RegenRestored', { ...values, spent, amount: restored }));
  } else {
    // The effect: points x rate, or - with dice - the dice of every point rolled.
    let amount;
    let rollHTML = '';
    if (diceRate && use.kind !== 'healHitDice') {
      const rolled = await rollRate(use.rate, spent, actor);
      amount = rolled.total;
      rollHTML = await rolled.roll.render();
    } else {
      amount = Math.floor(spent * rate);
    }
    if (use.kind === 'resourceToMana') {
      const mana = actor.system.mana;
      const restored = Math.max(0, Math.min(mana.max, mana.value + gainedMana(actor, amount)) - mana.value);
      if (restored > 0) await actor.update({ 'system.mana.value': mana.value + restored });
      resultHTML = rollHTML + line(game.i18n.format('SKSK.ResourceUse.ResourceToMana', { ...values, spent, amount: restored }));
    } else {
      // A flat bonus (damage) and a saving throw line (the targets roll it themselves).
      let extraHTML = '';
      if (use.kind === 'damage') {
        const schoolLevel = getActorSkillLevel(actor, damageType) || 0;
        const bonus = String(use.bonus ?? '').trim() ? Math.floor(evaluateAbilityFormula(use.bonus, actor, { school: schoolLevel })) : 0;
        if (bonus) {
          amount += bonus;
          extraHTML += line(game.i18n.format('SKSK.ResourceUse.BonusLine', { bonus }));
        }
        if (String(use.saveDc ?? '').trim()) {
          const dc = Math.floor(evaluateAbilityFormula(use.saveDc, actor, { school: schoolLevel }));
          const attribute = use.saveAttribute ? game.i18n.localize(CONFIG.SKSK.attributes[use.saveAttribute] ?? use.saveAttribute) : '';
          extraHTML += line(game.i18n.format('SKSK.ResourceUse.SaveLine', { dc, attribute }));
        }
      }
      const entryType = use.kind === 'heal' ? 'life' : (use.kind === 'barrier' ? 'barrier' : (use.kind === 'healHitDice' ? 'hitDice' : (use.kind === 'healNegativeLife' ? 'negativeLife' : damageType)));
      const typeLabel = use.kind === 'damage' ? ` (${game.i18n.localize(CONFIG.SKSK.damageTypes[damageType] ?? damageType)})` : '';
      resultHTML = rollHTML + extraHTML + line(game.i18n.format(`SKSK.ResourceUse.Result.${use.kind}`, { ...values, amount, spent, type: typeLabel }))
        + renderApplyDamageButton(actor, [{ damageType: entryType, amount,
          ...(use.kind === 'damage' && use.enemyDouble ? { enemyDouble: true } : {}),
          ...(use.kind === 'damage' && use.noEnemyGain ? { noEnemyGain: true } : {}) }]);
    }
  }
  const costLines = [...onceAbilityCostLines({ ...ability, manaCost: ability.manaCost + manaGiven }, combatActive && offTurn), ...paidLines];
  const descriptionHTML = ability.description
    ? `<div class="sksk-roll-description">${await foundry.applications.ux.TextEditor.implementation.enrichHTML(ability.description, { relativeTo: item })}</div>`
    : '';
  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + resultHTML + descriptionHTML);
}

/**
 * "absorbLife" (Beschwörer Lebensbindung): the user takes the current Life of the targeted creature (one of
 * its own summons): the target drops to 0 Life, the user heals by that amount. The target has to be owned
 * by whoever uses the ability (a summon is a party member). The ability's own cost and charges work as usual.
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
async function useAbsorbLifeAbility(actor, item, ability) {
  const name = ability.name;
  const target = [...(game.user.targets ?? [])].map(token => token.actor).find(other => other && other !== actor);
  if (!target) return ui.notifications.warn(game.i18n.format('SKSK.ResourceUse.AbsorbNoTarget', { name }));
  if (!target.isOwner) return ui.notifications.warn(game.i18n.format('SKSK.ResourceUse.AbsorbNotOwner', { name, target: target.name }));
  const amount = Math.max(0, Math.floor(target.system.life?.value ?? 0));
  if (amount <= 0) return ui.notifications.warn(game.i18n.format('SKSK.ResourceUse.AbsorbNoLife', { name, target: target.name }));

  const combatActive = isCombatActive();
  const offTurn = !isActorsOwnTurn(actor);
  const charges = getChargeState(actor, ability);
  const paidLines = await payAbilityCost(actor, ability.apCost, ability.rpCost, ability.manaCost, ability.resourceCost);
  if (paidLines === null) return;
  if (charges.has) {
    await changeCharges(actor, ability, -1);
    if (charges.used === 0) await startChargeClocks(ability);
  }
  if (combatActive && ability.cooldownRounds > 0) {
    await updateAbility(ability, { roundsRemaining: ability.cooldownRounds });
  }

  await applyLifeChange(target, -amount);
  const { lifeDelta } = await applyLifeChange(actor, amount);
  const costLines = [...onceAbilityCostLines(ability, combatActive && offTurn), ...paidLines];
  const resultHTML = `<div class="sksk-roll-line">${game.i18n.format('SKSK.ResourceUse.Absorbed', { target: foundry.utils.escapeHTML(target.name), amount, gained: lifeDelta })}</div>`;
  const descriptionHTML = ability.description
    ? `<div class="sksk-roll-description">${await foundry.applications.ux.TextEditor.implementation.enrichHTML(ability.description, { relativeTo: item })}</div>`
    : '';
  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + resultHTML + descriptionHTML);
}

/**
 * "infuseWeapon" (Klingentänzer Infusion): pick a dagger/sword and an element; the weapon carries it until the
 * next rest (helpers/bladeInfusion.mjs). Costs what the ability says (10 Mana).
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
async function useInfuseWeaponAbility(actor, item, ability) {
  const name = ability.name;
  const choice = await chooseInfusion(actor, name);
  if (!choice) return;
  const combatActive = isCombatActive();
  const offTurn = !isActorsOwnTurn(actor);
  const charges = getChargeState(actor, ability);
  const paidLines = await payAbilityCost(actor, ability.apCost, ability.rpCost, ability.manaCost, ability.resourceCost);
  if (paidLines === null) return;
  if (charges.has) {
    await changeCharges(actor, ability, -1);
    if (charges.used === 0) await startChargeClocks(ability);
  }
  if (combatActive && ability.cooldownRounds > 0) {
    await updateAbility(ability, { roundsRemaining: ability.cooldownRounds });
  }
  await setWeaponInfusion(choice.weapon, choice.element);
  const costLines = [...onceAbilityCostLines(ability, combatActive && offTurn), ...paidLines];
  const element = game.i18n.localize(`SKSK.BladeInfusion.Element.${choice.element}`);
  const resultHTML = `<div class="sksk-roll-line">${game.i18n.format('SKSK.BladeInfusion.Infused', { weapon: foundry.utils.escapeHTML(choice.weapon.name), element })}</div>`;
  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + resultHTML);
}

/**
 * "fullHeal" (Krieger Zweiter Wind): the user's Life is set to its maximum and the status effects that are not
 * permanent end (the Negative Life, Wunden and the effects of items stay). The ability's own cost and charges
 * work as usual.
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
async function useFullHealAbility(actor, item, ability) {
  const name = ability.name;
  const combatActive = isCombatActive();
  const offTurn = !isActorsOwnTurn(actor);
  const charges = getChargeState(actor, ability);
  const paidLines = await payAbilityCost(actor, ability.apCost, ability.rpCost, ability.manaCost, ability.resourceCost);
  if (paidLines === null) return;
  if (charges.has) {
    await changeCharges(actor, ability, -1);
    if (charges.used === 0) await startChargeClocks(ability);
  }
  if (combatActive && ability.cooldownRounds > 0) {
    await updateAbility(ability, { roundsRemaining: ability.cooldownRounds });
  }

  const life = actor.system.life;
  const healed = Math.max(0, life.max - life.value);
  if (healed > 0) await actor.update({ 'system.life.value': life.max });
  const ended = actor.effects.filter(effect => effect.statuses.size && !effect.transfer && !effect.statuses.has('wound'));
  const endedNames = ended.map(effect => effect.name);
  if (ended.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ended.map(effect => effect.id));
  const costLines = [...onceAbilityCostLines(ability, combatActive && offTurn), ...paidLines];
  const resultHTML = `<div class="sksk-roll-line">${game.i18n.format('SKSK.ResourceUse.FullHealed', { amount: healed, life: life.max })}</div>`
    + (endedNames.length ? `<div class="sksk-roll-line">${game.i18n.format('SKSK.ResourceUse.StatusesEnded', { names: foundry.utils.escapeHTML(endedNames.join(', ')) })}</div>` : '');
  const descriptionHTML = ability.description
    ? `<div class="sksk-roll-description">${await foundry.applications.ux.TextEditor.implementation.enrichHTML(ability.description, { relativeTo: item })}</div>`
    : '';
  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + resultHTML + descriptionHTML);
}

/**
 * "chooseSpell" (Dominator: Dominiere das Schlachtfeld): one of several spells, cast for the ability's own price.
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
async function useChooseSpellAbility(actor, item, ability) {
  const name = ability.name;
  const uuids = String(ability.resourceUse.cures ?? '').split('\n').map(entry => entry.trim()).filter(Boolean);
  const sources = (await Promise.all(uuids.map(uuid => fromUuid(uuid)))).map((source, i) => (source ? { uuid: uuids[i], name: source.name } : null)).filter(Boolean);
  if (!sources.length) return ui.notifications.warn(game.i18n.format('SKSK.Ability.EffectSpellMissing', { name }));
  const uuid = await foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content: `<p>${game.i18n.localize('SKSK.ResourceUse.ChooseSpell')}</p>`,
    buttons: sources.map((source, position) => ({ action: `spell${position}`, label: source.name, default: position === 0, callback: () => source.uuid })),
    rejectClose: false,
  });
  if (!uuid) return;
  const spell = await ensureAbilitySpell(actor, uuid);
  if (!spell) return ui.notifications.warn(game.i18n.format('SKSK.Ability.EffectSpellMissing', { name }));
  const descriptionHTML = ability.description
    ? `<div class="sksk-roll-description">${await foundry.applications.ux.TextEditor.implementation.enrichHTML(ability.description, { relativeTo: item })}</div>`
    : '';
  const { rollSpellItem } = await import('./spell-rolls.mjs');
  return rollSpellItem(spell, 0, 0, -1, [], null, 1, {
    name: `${name}: ${spell.name}`, descriptionHTML,
    pay: () => payPlainAbility(actor, ability),
  });
}

/**
 * Replace every "{formula}" of an ability note by the evaluated formula ("Reichweite: {10 + 4 * @leere} m").
 * @param {string} template
 * @param {Actor} actor
 * @return {string}   Empty without a note.
 */
export function renderAbilityNote(template, actor) {
  const text = String(template ?? '').trim();
  if (!text) return '';
  const filled = text.replace(/\{([^}]+)\}/g, (match, formula) => String(Math.floor(evaluateAbilityFormula(formula, actor))));
  return `<div class="sksk-roll-line">${foundry.utils.escapeHTML(filled)}</div>`;
}

/**
 * Ask which damage type an ability uses (only if there are several).
 * @param {string} name
 * @param {string[]} elements
 * @return {Promise<string|null>}
 */
async function promptDamageElement(name, elements) {
  if (elements.length === 1) return elements[0];
  const options = elements.map(key => `<option value="${key}">${foundry.utils.escapeHTML(game.i18n.localize(CONFIG.SKSK.damageTypes[key] ?? key))}</option>`).join('');
  return foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content: `<div class="form-group"><label>${game.i18n.localize('SKSK.ManaBoost.DamageType')}</label><select name="element">${options}</select></div>`,
    buttons: [{ action: 'ok', label: game.i18n.localize('SKSK.ManaBoost.Confirm'), default: true, callback: (event, button) => button.form.elements.element.value }],
    rejectClose: false,
  });
}

/**
 * Pay the cost of an ability that has no dialog of its own: AP/RP/Mana/resource price, the charge and the cooldown.
 * @param {Actor} actor
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<string[]|null>}   The cost lines for the chat card, null if it could not be paid.
 */
export async function payPlainAbility(actor, ability, extraMana = 0) {
  const combatActive = isCombatActive();
  const offTurn = !isActorsOwnTurn(actor);
  const charges = getChargeState(actor, ability);
  const paidLines = await payAbilityCost(actor, ability.apCost, ability.rpCost, ability.manaCost + extraMana, ability.resourceCost);
  if (paidLines === null) return null;
  if (charges.has) {
    await changeCharges(actor, ability, -1);
    if (charges.used === 0) await startChargeClocks(ability);
  }
  if (combatActive && ability.cooldownRounds > 0) {
    await updateAbility(ability, { roundsRemaining: ability.cooldownRounds });
  }
  return [...onceAbilityCostLines(ability, combatActive && offTurn), ...paidLines];
}

/**
 * "damageRoll" (Leerenmaid Mutation, Leerenplünderer Flügelschlag): `count` separate damage rolls without any attack
 * roll or save, each with its own Apply Damage button (data/resourceUse.mjs).
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
async function useDamageRollAbility(actor, item, ability) {
  const use = ability.resourceUse;
  const name = ability.name;
  const elements = use.damageType === 'known' ? knownSchoolElements(actor) : (use.damageType ? [use.damageType] : patronElements(actor));
  if (!elements.length) return ui.notifications.warn(game.i18n.format('SKSK.ResourceUse.NoElement', { name }));
  const element = await promptDamageElement(name, elements);
  if (!element) return;
  const count = Math.max(1, Math.floor(evaluateAbilityFormula(use.count || '1', actor)));
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;

  const typeLabel = game.i18n.localize(CONFIG.SKSK.damageTypes[element] ?? element);
  const rollData = actor.getRollData();
  let html = '';
  for (let index = 1; index <= count; index++) {
    let total = 0;
    let rollHTML = '';
    try {
      const roll = await new Roll(resolveDiceFormula(use.rate || '0', actor), rollData).evaluate();
      total = Math.max(0, roll.total);
      rollHTML = await roll.render();
    } catch (error) {
      console.warn('sksk | damage roll failed', error);
    }
    html += rollHTML + `<div class="sksk-roll-line">${game.i18n.format(count > 1 ? 'SKSK.ResourceUse.RayLine' : 'SKSK.ResourceUse.DamageLine', { number: index, count, amount: total, type: typeLabel })}</div>`
      + renderApplyDamageButton(actor, [{ damageType: element, amount: total }]);
  }
  const descriptionHTML = ability.description
    ? `<div class="sksk-roll-description">${await foundry.applications.ux.TextEditor.implementation.enrichHTML(ability.description, { relativeTo: item })}</div>`
    : '';
  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + renderAbilityNote(use.note, actor) + html + descriptionHTML);
}

/**
 * "dodge" (Leerenplünderer Ausweichen): the chat card names how many attacks get Disadvantage (formula `rate`) and the
 * user gets the Reflexe usage points like with the Dodge action. The ability's own cost works as usual.
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
async function useDodgeAbility(actor, item, ability) {
  const use = ability.resourceUse;
  const name = ability.name;
  const count = Math.max(0, Math.floor(evaluateAbilityFormula(use.rate || '1', actor)));
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  if (count > 0) await placeDodgeEffect(actor, count, { label: name });
  const fpGrant = await grantSkillUsageFp(actor, 'reflexes', 'dodgeUsed');
  const resultHTML = `<div class="sksk-roll-line">${game.i18n.format('SKSK.Action.DodgeCount', { count })}</div>` + formatSkillFpGrantLine(fpGrant);
  const descriptionHTML = ability.description
    ? `<div class="sksk-roll-description">${await foundry.applications.ux.TextEditor.implementation.enrichHTML(ability.description, { relativeTo: item })}</div>`
    : '';
  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + resultHTML + renderAbilityNote(use.note, actor) + descriptionHTML);
}

/**
 * The abilities with "onCombatStart" of a combatant (Ritter Erregt Aufmerksamkeit): used by themselves when a combat begins,
 * which puts their card (with the linked spell's effect for the GM to take over) into the chat.
 * @param {Actor} actor
 * @return {Promise<void>}
 */
export async function useCombatStartAbilities(actor) {
  for (const item of actor.items) {
    if (!holdsAbilityList(item)) continue;
    for (const [index, entry] of (item.system.abilities ?? []).entries()) {
      if (!entry.onCombatStart || entry.type !== 'once') continue;
      if (!isAbilityAvailable(actor, item, index) || !evaluateConditions(actor, entry.conditions)) continue;
      await useOnceAbility(actor, item, index);
    }
  }
}

/**
 * The free Dodge of the abilities of the kind "dodge" at the start of the owner's turn (Leerenplünderer Schutz): the
 * attacks that get Disadvantage this round (formula `count`, "@leere") and the Reflexe usage point - only while the
 * count is above 0.
 * @param {Actor} actor
 * @return {Promise<string[]>}   Lines for the turn-start card.
 */
async function dodgeTurnStartLines(actor) {
  const lines = [];
  for (const item of actor.items) {
    if (!holdsAbilityList(item)) continue;
    for (const [index, entry] of (item.system.abilities ?? []).entries()) {
      if (entry.resourceUse?.kind !== 'dodge' || !String(entry.resourceUse.count ?? '').trim()) continue;
      if (!isAbilityAvailable(actor, item, index) || !evaluateConditions(actor, entry.conditions)) continue;
      const count = Math.max(0, Math.floor(evaluateAbilityFormula(entry.resourceUse.count, actor)));
      if (count <= 0) continue;
      lines.push(game.i18n.format('SKSK.ResourceUse.DodgeTurnStart', { name: entry.name || item.name, count }));
      const fpGrant = await grantSkillUsageFp(actor, 'reflexes', 'dodgeUsed');
      const fpLine = formatSkillFpGrantLine(fpGrant);
      if (fpLine) lines.push(fpLine.replace(/<[^>]+>/g, ''));
    }
  }
  return lines;
}

/**
 * Use an ability that is a self effect (data/selfEffect.mjs, Blutritus): a second use ends the running
 * effect; otherwise the user pays Life (paid like damage, the maximum Life drops by it for the
 * duration - refused if that would set it to 0) or, if the ability allows it and the user has enough,
 * a resource instead, and the timed effect with its extra damage is placed on the user.
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
async function useSelfEffectAbility(actor, item, ability) {
  const effect = ability.selfEffect;
  const name = ability.name;
  const line = text => `<div class="sksk-roll-line">${text}</div>`;
  const running = findSelfEffect(actor, item, name);
  // "pick": several variants at once (Kampfwandlung) - a second use ends it, like an ability without variants.
  const pickFormula = String(effect.pick ?? '').trim();
  const hasVariants = !pickFormula && (effect.variants ?? []).length > 0;
  // With variants a second use picks again (the new effect replaces the running one).
  if (running && !hasVariants) {
    let endLines = [];
    if (effect.endApCost > 0) {
      const paid = await payAbilityCost(actor, effect.endApCost, 0, 0);
      if (paid === null) return;
      endLines = [...onceAbilityCostLines({ apCost: effect.endApCost, rpCost: 0, manaCost: 0 }, isCombatActive() && !isActorsOwnTurn(actor)), ...paid];
    }
    await running.delete();
    return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0, endLines.join('') + line(game.i18n.format('SKSK.SelfEffect.Ended', { name })));
  }

  // A self effect that depends on an element (Elementarmagier: Affinität): the user picks one of the chosen schools.
  let placedEffect = effect;
  if (pickFormula) {
    const max = Math.floor(evaluateChargeFormula(pickFormula, actor));
    if (max < 1) return ui.notifications.warn(game.i18n.format('SKSK.SelfEffect.NothingToPick', { name }));
    const picked = await promptSelfEffectPick(name, effect.variants, max);
    if (!picked) return;
    placedEffect = mergeSelfEffectVariants(effect, picked.map(index => effect.variants[index]));
  }
  // Wilder Angreifer: the user picks one of several effects (and a number or an attribute they ask for).
  if (hasVariants) {
    const picked = await promptSelfEffectVariant(name, effect.variants);
    if (picked === null) return;
    const variant = effect.variants[picked];
    let amount = 0;
    if (String(variant.askAmount ?? '').trim()) {
      amount = await promptSelfEffectAmount(name, variant.label, evaluateChargeFormula(variant.askAmount, actor));
      if (amount === null) return;
    }
    let attribute = '';
    if (variant.askAttribute) {
      attribute = await promptSelfEffectAttribute(name);
      if (!attribute) return;
    }
    placedEffect = expandSelfEffectVariant(effect, variant, amount, attribute);
  }
  if (/\{(element|school)\}/.test(placedEffect.changes ?? '')) {
    const element = await pickAbilityElement(name, ability.index === null ? [] : getEntryElements(item, ability.index));
    if (element === false) return;
    placedEffect = { ...placedEffect, changes: expandElementText(placedEffect.changes, element) };
  }

  const lifeCost = String(effect.lifeCost ?? '').trim() ? Math.max(0, Math.floor(evaluateChargeFormula(effect.lifeCost, actor))) : 0;
  const alternatives = affordableAltCosts(actor, effect.altCosts);
  const hasPrice = lifeCost > 0 || !!String(effect.altCosts ?? '').trim();
  const options = [];
  // The maximum Life may not drop to 0 or below.
  const lifeAllowed = lifeCost > 0 && actor.system.life.max - lifeCost > 0;
  if (lifeAllowed) options.push({ key: 'life', label: game.i18n.format('SKSK.SelfEffect.PayLife', { cost: lifeCost }) });
  alternatives.forEach((alt, index) => options.push({ key: `alt:${index}`, label: game.i18n.format('SKSK.SelfEffect.PayResource', { cost: alt.cost, resource: alt.name }) }));
  if (hasPrice && !options.length) {
    return ui.notifications.warn(game.i18n.format(lifeCost > 0 && !lifeAllowed ? 'SKSK.SelfEffect.MaxLifeTooLow' : 'SKSK.SelfEffect.NothingToPay', { name }));
  }
  let paidWith = options[0]?.key ?? null;
  if (options.length > 1) {
    paidWith = await promptSelfEffectPayment(name, options);
    if (!paidWith) return;
  }

  const combatActive = isCombatActive();
  const offTurn = !isActorsOwnTurn(actor);
  const charges = getChargeState(actor, ability);
  const paidLines = await payAbilityCost(actor, ability.apCost, ability.rpCost, ability.manaCost, ability.resourceCost);
  if (paidLines === null) return;
  if (charges.has) {
    await changeCharges(actor, ability, -1);
    if (charges.used === 0) await startChargeClocks(ability);
  }
  if (combatActive && ability.cooldownRounds > 0) {
    await updateAbility(ability, { roundsRemaining: ability.cooldownRounds });
  }

  const resultLines = [];
  let lifeReduction = 0;
  if (paidWith === 'life') {
    // Paid like damage: what Life cannot pay comes off the Negative Life.
    await applyLifeChange(actor, -lifeCost, { cost: true });
    lifeReduction = lifeCost;
    resultLines.push(line(game.i18n.format('SKSK.SelfEffect.LifePaid', { amount: lifeCost })));
  } else if (paidWith?.startsWith('alt:')) {
    const alt = alternatives[Number(paidWith.slice(4))];
    const change = await changeResource(actor, alt.label, -alt.cost);
    resultLines.push(line(game.i18n.format('SKSK.ResourceUse.CostPaid', { amount: alt.cost, resource: foundry.utils.escapeHTML(alt.name), from: change?.from ?? 0, to: change?.to ?? 0 })));
  }
  const damage = await placeSelfEffect(actor, item, name, placedEffect, lifeReduction);
  // A saving throw of the user's own (Das schwarze Buch): a failure adds the status, the effect counts all the same.
  const save = effect.save;
  if (save?.attribute && save.status) {
    const check = await rollAttributeCheck(actor, save.attribute, Math.floor(evaluateAbilityFormula(save.dc || '10', actor)));
    resultLines.push(check.html);
    if (!check.success && !isStatusImmune(actor, save.status)) await increaseStatusStacks(actor, save.status, 1);
  }
  const barrierLine = await grantSelfEffectBarrier(actor, item, name, placedEffect);
  if (barrierLine) resultLines.push(barrierLine);
  const appliedKey = placedEffect.persistent ? 'SKSK.SelfEffect.AppliedPersistent'
    : isSelfEffectEndless(actor, placedEffect) ? 'SKSK.SelfEffect.AppliedEndless'
    : placedEffect.untilTurn ? 'SKSK.SelfEffect.AppliedTurn'
    : placedEffect.untilUsed ? 'SKSK.SelfEffect.AppliedUsed'
    : placedEffect.rounds > 0 ? 'SKSK.SelfEffect.AppliedRounds' : 'SKSK.SelfEffect.Applied';
  resultLines.push(line(game.i18n.format(appliedKey, { name: placedEffect.nameSuffix ? `${name} (${placedEffect.nameSuffix})` : name, minutes: selfEffectMinutes(actor, placedEffect), rounds: placedEffect.rounds, damage: damage || '-', damageText: damage ? game.i18n.format('SKSK.SelfEffect.DamagePart', { damage }) : '' })));
  // Opportunist: skill points for using the ability.
  const fpMatch = String(effect.grantFp ?? '').trim().match(/^(\w+)\s*=\s*(\d+)$/);
  if (fpMatch) {
    const grant = await grantFlatSkillFp(actor, fpMatch[1], Number(fpMatch[2]));
    if (grant) resultLines.push(formatSkillFpGrantLine(grant));
  }
  const costLines = [...onceAbilityCostLines(ability, combatActive && offTurn), ...paidLines];
  const descriptionHTML = ability.description
    ? `<div class="sksk-roll-description">${await foundry.applications.ux.TextEditor.implementation.enrichHTML(ability.description, { relativeTo: item })}</div>`
    : '';
  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + resultLines.join('') + descriptionHTML);
}

/**
 * Energiekultivierung (system.meditationPayment): offer to pay an ability that spends a resource (a Mana-Verstärkung) with
 * Meditation dice instead - the dice are rolled like a Meditation roll and their sum (x5 if it replaces Mana) replaces the
 * amount of the resource, up to the ability's natural maximum.
 * @param {Actor} actor
 * @param {string} name
 * @param {{costResource?: string, maxFormula?: string}} boost
 * @param {number} stack
 * @return {Promise<{count: number, total: number, value: number}|null|false>}   null = pay normally, false = cancelled.
 */
async function offerMeditationPayment(actor, name, boost, stack) {
  const charges = actor.system.meditationCharges?.value ?? 0;
  if (!(actor.system.meditationPayment > 0) || charges < 1) return null;
  const L = game.i18n.localize.bind(game.i18n);
  const count = await foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content: `<p>${game.i18n.format('SKSK.MeditationPayment.Prompt', { max: charges })}</p>
      <div class="form-group"><label>${L('SKSK.MeditationPayment.Dice')}</label>
      <input type="number" name="dice" value="1" min="1" max="${charges}" step="1" /></div>`,
    buttons: [
      { action: 'dice', label: L('SKSK.MeditationPayment.Use'), default: true, callback: (event, button) => Math.max(1, Math.min(charges, Math.floor(Number(button.form.elements.dice.value)) || 1)) },
      { action: 'normal', label: L('SKSK.MeditationPayment.Normal'), callback: () => 0 },
    ],
    rejectClose: false,
  });
  if (count === null || count === undefined) return false;
  if (!count) return null;
  const aura = actor.system.attributes?.aur?.value ?? 0;
  const bonus = getActorSkillLevel(actor, 'manaRegeneration') + getActorSkillLevel(actor, 'sourceBound');
  const formula = aura > 0 ? `1d${aura} + ${bonus}` : String(bonus);
  let total = 0;
  for (let i = 0; i < count; i++) total += (await new Roll(formula, actor.getRollData()).evaluate()).total;
  const naturalMax = String(boost.maxFormula ?? '').trim() ? evaluateChargeFormula(boost.maxFormula, actor) * stack : Infinity;
  const value = Math.min(boost.costResource ? total : total * 5, naturalMax);
  return { count, total, value };
}

/**
 * Use an ability that is a Mana-Verstärkung (data/manaBoost.mjs): ask how much Mana to spend, pay it
 * with the ability's own cost, and put the "Bis Nutzung" effect with the extra damage on the actor
 * (helpers/manaBoost.mjs). Charges and cooldown work as for every "once" ability.
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
async function useManaBoostAbility(actor, item, ability) {
  let boost = ability.manaBoost;
  const name = ability.name;
  const replacedBy = findReplacingBoost(actor, name);
  if (replacedBy) return ui.notifications.warn(game.i18n.format('SKSK.ManaBoost.Replaced', { name, by: replacedBy }));
  const perMana = computePerMana(actor, boost);
  if (perMana <= 0) return ui.notifications.warn(game.i18n.format('SKSK.ManaBoost.NoDamage', { name }));
  const stack = computeStackCount(actor, name, boost);
  // Kardinal: the boost may be paid with a resource instead of Mana (system.boostAlternativePayment).
  let minimum = 0;
  const alternative = boost.dieFaces > 0 && !boost.costResource ? findAlternativePayment(actor, name) : null;
  if (alternative) {
    const resource = findResource(actor, alternative.resource);
    const use = resource ? await promptBoostPayment(name, resource) : false;
    if (use === null) return;
    if (use) {
      // The same most dice, counted in points of the resource.
      const steps = String(boost.maxFormula ?? '').trim() ? Math.floor(evaluateAbilityFormula(boost.maxFormula, actor) / computeBoostStep(boost)) : 0;
      boost = { ...boost, costResource: alternative.resource, manaPerDie: alternative.perStep, maxFormula: steps ? String(steps * alternative.perStep) : '' };
      minimum = alternative.minimum;
    }
  }
  const diceMode = boost.dieFaces > 0;
  const step = computeBoostStep(boost);
  const reachMode = boost.target === 'weaponReach';
  const meditation = await offerMeditationPayment(actor, name, boost, stack);
  if (meditation === false) return;
  const max = computeBoostMax(actor, boost, ability.manaCost, stack);
  if (!meditation && max <= 0) return ui.notifications.warn(game.i18n.localize('SKSK.Ability.NotEnoughMana'));
  const elements = boost.patronElement ? patronElements(actor) : [];
  const costResource = boost.costResource ? findResource(actor, boost.costResource) : null;
  const unit = boost.costResource ? (costResource?.name ?? boost.costResource) : '';
  let choice;
  if (meditation) {
    // The Meditation dice replace the resource: no prompt, the rolled value is the amount (whole steps for dice).
    choice = { mana: Math.floor(meditation.value / step) * step, element: elements[0] ?? null };
    if (elements.length > 1) choice = { ...choice, element: (await promptBoostMana(name, { max: choice.mana, perMana, elements, unit, dice: diceMode ? { faces: boost.dieFaces, dice: perMana * stack, step } : null }))?.element ?? elements[0] };
  } else {
    choice = await promptBoostMana(name, {
      max, perMana, elements, unit, flatStep: step, reach: reachMode,
      dice: diceMode ? { faces: boost.dieFaces, dice: perMana * stack, step } : null,
    });
  }
  const mana = choice?.mana ?? 0;
  if (!mana) return;
  if (mana < minimum) return ui.notifications.warn(game.i18n.format('SKSK.ManaBoost.Minimum', { name, minimum, unit }));

  const combatActive = isCombatActive();
  const offTurn = !isActorsOwnTurn(actor);
  const charges = getChargeState(actor, ability);
  const paidLines = meditation
    ? await payAbilityCost(actor, ability.apCost, ability.rpCost, ability.manaCost, boost.costResource ? null : ability.resourceCost)
    : boost.costResource
      ? await payAbilityCost(actor, ability.apCost, ability.rpCost, ability.manaCost, { resource: boost.costResource, amount: String(mana) })
      : await payAbilityCost(actor, ability.apCost, ability.rpCost, ability.manaCost + mana, ability.resourceCost);
  if (paidLines === null) return;
  let meditationLine = '';
  if (meditation) {
    await actor.update({ 'system.meditationCharges.value': Math.max(0, (actor.system.meditationCharges?.value ?? 0) - meditation.count) });
    const soulforce = (game.combat && actor.system.soulforceMeditationCombatFpEnabled)
      ? await grantSkillUsageFp(actor, 'soulforce', 'meditationUsedInCombat', meditation.count)
      : null;
    meditationLine = `<div class="sksk-roll-line">${game.i18n.format('SKSK.MeditationPayment.Paid', { count: meditation.count, total: meditation.total, amount: meditation.value, unit: unit || game.i18n.localize('SKSK.ManaBoost.Mana') })}</div>` + formatSkillFpGrantLine(soulforce);
  }
  if (charges.has) {
    await changeCharges(actor, ability, -1);
    if (charges.used === 0) await startChargeClocks(ability);
  }
  if (combatActive && ability.cooldownRounds > 0) {
    await updateAbility(ability, { roundsRemaining: ability.cooldownRounds });
  }

  // Flat: Mana x perMana. Dice: perMana (x copies) dice of dieFaces faces per manaPerDie Mana, rolled with
  // the attack, typed like the Patron's element if there is one.
  const diceCount = diceMode ? Math.floor(mana / step) * perMana * stack : 0;
  const amount = diceMode ? `${diceCount}d${boost.dieFaces}${choice.element ? `[${choice.element}]` : ''}` : Math.floor(mana / step) * perMana;
  const amountLabel = diceMode ? `${diceCount}d${boost.dieFaces}` : String(amount);
  // Paid with Meditation dice no resource is generated (Leerenmaid: no Leere).
  await placeBoostEffect(actor, item, name, meditation ? { ...boost, gainResource: '' } : boost, amount, mana, amountLabel);
  const costLines = [...onceAbilityCostLines({ ...ability, manaCost: ability.manaCost + (boost.costResource || meditation ? 0 : mana) }, combatActive && offTurn), ...paidLines];
  const typeKey = choice.element ?? null;
  const typeLabel = typeKey ? game.i18n.localize(CONFIG.SKSK.damageTypes[typeKey]) : game.i18n.localize('SKSK.ManaBoost.TypeOfAttack');
  const boostLine = `<div class="sksk-roll-line">${game.i18n.format(reachMode ? 'SKSK.ManaBoost.AppliedReach' : 'SKSK.ManaBoost.Applied', { amount: amountLabel, mana, type: typeLabel, unit: unit || game.i18n.localize('SKSK.ManaBoost.Mana') })}</div>`;
  const descriptionHTML = ability.description
    ? `<div class="sksk-roll-description">${await foundry.applications.ux.TextEditor.implementation.enrichHTML(ability.description, { relativeTo: item })}</div>`
    : '';
  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + meditationLine + boostLine + descriptionHTML);
}

/**
 * Ask whether a boost is paid with Mana or with the resource.
 * @param {string} name
 * @param {{name: string, value: number}} resource
 * @return {Promise<boolean|null>}   true = the resource; null if closed.
 */
async function promptBoostPayment(name, resource) {
  return foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content: `<p>${game.i18n.format('SKSK.ManaBoost.PaymentPrompt', { resource: foundry.utils.escapeHTML(resource.name), value: resource.value })}</p>`,
    buttons: [
      { action: 'mana', label: game.i18n.localize('SKSK.ManaBoost.Mana'), default: true, callback: () => false },
      { action: 'resource', label: foundry.utils.escapeHTML(resource.name), callback: () => true },
    ],
    rejectClose: false,
  });
}

/**
 * A Class/Species ability's own toggle - mirrors helpers/soulPathRolls.mjs#
 * togglePathAbility (bind-then-toggle, duration then cooldown), operating
 * on an "abilities" array entry instead of "pathAbilities", and paying its
 * cost via payAbilityCost above (Mana-Alternative-aware) instead of a
 * plain Mana check.
 * @param {Actor} actor
 * @param {Item} item
 * @param {number} index
 * @return {Promise<ChatMessage|void>}
 */
export async function toggleClassSpeciesAbility(actor, item, index) {
  const abilities = item.system.abilities ?? [];
  const entry = abilities[index];
  if (entry?.type === 'once') return useOnceAbility(actor, item, index);
  if (!entry || entry.type !== 'active') return;
  if (!isAbilityChosen(entry)) {
    return ui.notifications.warn(game.i18n.format('SKSK.Ability.Choice.NotChosen', { name: entry.name || item.name }));
  }

  const combatActive = isCombatActive();
  const name = entry.name || item.name;

  if (entry.active) {
    // Some cost AP to end, some cannot be ended at all (only the GM).
    const offCost = String(entry.offApFormula ?? '').trim() ? Math.floor(evaluateAbilityFormula(entry.offApFormula, actor)) : 0;
    let offLines = [];
    if (offCost < 0 && !game.user.isGM) return ui.notifications.warn(game.i18n.format('SKSK.Ability.CannotEnd', { name }));
    if (offCost > 0) {
      offLines = await payAbilityCost(actor, offCost, 0, 0);
      if (offLines === null) return;
    }
    const effect = entry.effectId ? actor.effects.get(entry.effectId) : null;
    if (effect) await effect.update({ disabled: true });
    const updated = foundry.utils.deepClone(abilities);
    updated[index] = { ...updated[index], active: false, roundsRemaining: combatActive ? entry.cooldownRounds : 0 };
    await item.update({ 'system.abilities': updated });
    return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Deactivated', { name }), null, 0, offLines.join(''));
  }

  if (abilityLockedOrWarn(actor, item, name)) return;
  // A Blutlinie's abilities only work from 20% share.
  if (item.type === 'bloodline' && !isAbilityAvailable(actor, item, index)) {
    return ui.notifications.warn(game.i18n.format(hasBloodlineEffect(item.system.share) ? 'SKSK.Bloodline.NotForYou' : 'SKSK.Bloodline.TooLow', { name }));
  }
  if (entry.roundsRemaining > 0) {
    return ui.notifications.warn(game.i18n.format('SKSK.Technique.OnCooldown', { name, rounds: entry.roundsRemaining }));
  }

  if (!conditionsMetOrWarn(actor, name, entry.conditions)) return;
  // An ability of a Blutlinie can have charges (each activation spends one).
  const chargeAbility = item.type === 'bloodline' ? readAbility(item, index) : null;
  const charges = chargeAbility ? getChargeState(actor, chargeAbility) : { has: false };
  if (charges.has && !(await chooseChargeSource(actor, chargeAbility, charges))) return;
  const lines = await payAbilityCost(actor, chargeAbility ? chargeAbility.apCost : entry.apCost, entry.rpCost, entry.manaCost);
  if (lines === null) return;
  if (charges.has) {
    await changeCharges(actor, chargeAbility, -1);
    if (charges.used === 0) await startChargeClocks(chargeAbility);
    lines.push(...substituteLines(chargeAbility));
    const left = getChargeState(actor, readAbility(item, index));
    lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Ability.Charges.Remaining', { current: left.current, max: left.max })}</div>`);
  }

  // A Blutlinie's effects sit on the item itself and are switched by the "active" flag (see sksk.mjs); every other
  // item gets a marker effect on the actor.
  if (item.type !== 'bloodline') {
    const effectId = await ensureClassSpeciesAbilityEffect(item, index);
    const effect = actor.effects.get(effectId);
    if (effect) await effect.update({ disabled: false });
  }

  const updated = foundry.utils.deepClone(item.system.abilities);
  // A duration formula replaces the fixed rounds; an ability paid per round runs until it is ended.
  const duration = String(entry.perRoundFormula ?? '').trim() ? 0
    : String(entry.durationFormula ?? '').trim() ? evaluateChargeFormula(entry.durationFormula, actor, name, item)
    : entry.durationRounds;
  updated[index] = { ...updated[index], active: true, roundsRemaining: duration };
  await item.update({ 'system.abilities': updated });

  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Activated', { name }), null, 0, lines.join(''));
}

/**
 * A Talent's own single ability toggle - same shape as
 * toggleClassSpeciesAbility above, just operating on the Talent item's own
 * root "ability*"-prefixed fields instead of an array entry (a Talent
 * grants exactly one ability - see data/talent.mjs).
 * @param {Actor} actor
 * @param {Item} item
 * @return {Promise<ChatMessage|void>}
 */
export async function toggleTalentAbility(actor, item) {
  const system = item.system;
  if (system.abilityType === 'once') return useOnceAbility(actor, item);
  if (system.abilityType !== 'active') return;

  const combatActive = isCombatActive();

  if (system.abilityActive) {
    const effect = system.abilityEffectId ? actor.effects.get(system.abilityEffectId) : null;
    if (effect) await effect.update({ disabled: true });
    await item.update({
      'system.abilityActive': false,
      'system.abilityRoundsRemaining': combatActive ? system.abilityCooldownRounds : 0,
    });
    return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Deactivated', { name: item.name }), null, 0);
  }

  if (abilityLockedOrWarn(actor, item, item.name)) return;
  if (system.abilityRoundsRemaining > 0) {
    return ui.notifications.warn(game.i18n.format('SKSK.Technique.OnCooldown', { name: item.name, rounds: system.abilityRoundsRemaining }));
  }

  if (!conditionsMetOrWarn(actor, item.name, system.abilityConditions)) return;
  const lines = await payAbilityCost(actor, system.abilityApCost, system.abilityRpCost, system.abilityManaCost);
  if (lines === null) return;

  let effectId = system.abilityEffectId;
  if (!effectId || !actor.effects.get(effectId)) {
    const [effect] = await actor.createEmbeddedDocuments('ActiveEffect', [{
      name: item.name, img: item.img || 'icons/svg/aura.svg', origin: item.uuid, disabled: true,
    }]);
    effectId = effect.id;
    await item.update({ 'system.abilityEffectId': effectId });
  }
  const effect = actor.effects.get(effectId);
  if (effect) await effect.update({ disabled: false });

  await item.update({ 'system.abilityActive': true, 'system.abilityRoundsRemaining': system.abilityDurationRounds });

  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Activated', { name: item.name }), null, 0, lines.join(''));
}

/**
 * Every active Class/Species ability's, and every active Talent ability's,
 * own per-round ticking, at this actor's own Combat turn start - mirrors
 * helpers/statusEffects.mjs#handleTechniqueTurnStart exactly (duration
 * counts down, auto-deactivating at 0 and starting its own cooldown;
 * cooldown counts down separately), just across every owned Class/Species/
 * Talent item instead of Technique items. Called from, and folded into the
 * combined turn-start card by, helpers/statusEffects.mjs#
 * handleCombatTurnStart - returns description lines rather than posting
 * its own card.
 * @param {Actor} actor
 * @return {Promise<string[]>} descriptionLines
 */
export async function handleAbilityTurnStart(actor) {
  const lines = [];

  for (const item of actor.items.filter(i => i.type === 'class' || i.type === 'species' || i.type === 'bloodline')) {
    const abilities = foundry.utils.deepClone(item.system.abilities ?? []);
    let changed = false;
    const perRound = [];
    for (const [index, entry] of abilities.entries()) {
      if (entry.type === 'once') {
        if ((entry.roundsRemaining ?? 0) > 0) {
          entry.roundsRemaining -= 1;
          changed = true;
        }
        continue;
      }
      if (entry.type !== 'active') continue;

      if (entry.active) {
        if (String(entry.perRoundFormula ?? '').trim()) {
          perRound.push(index);
          continue;
        }
        // Until ended.
        if (!(entry.roundsRemaining > 0) && String(entry.durationFormula ?? '').trim()) continue;
        const remaining = (entry.roundsRemaining ?? 0) - 1;
        if (remaining > 0) {
          entry.roundsRemaining = remaining;
          changed = true;
        } else {
          const effect = entry.effectId ? actor.effects.get(entry.effectId) : null;
          if (effect) await effect.update({ disabled: true });
          entry.active = false;
          entry.roundsRemaining = entry.cooldownRounds;
          changed = true;
          lines.push(game.i18n.format('SKSK.Ability.Expired', { name: entry.name || item.name }));
        }
      } else if ((entry.roundsRemaining ?? 0) > 0) {
        entry.roundsRemaining -= 1;
        changed = true;
      }
    }
    if (changed) await item.update({ 'system.abilities': abilities });
    // Every further round of such an ability costs charges; without enough it ends.
    for (const index of perRound) {
      const ability = readAbility(item, index);
      if (!ability) continue;
      const cost = evaluateChargeFormula(item.system.abilities[index].perRoundFormula, actor, ability.name, item);
      const state = getChargeState(actor, ability);
      if (cost > 0 && state.has && state.current >= cost) {
        await changeCharges(actor, ability, -cost);
        const left = getChargeState(actor, readAbility(item, index));
        lines.push(game.i18n.format('SKSK.Ability.PerRound', { name: ability.name, current: left.current, max: left.max }));
      } else if (cost > 0) {
        await updateAbility(ability, { active: false, roundsRemaining: 0 });
        lines.push(game.i18n.format('SKSK.Ability.Expired', { name: ability.name }));
      }
    }
  }

  for (const item of actor.items.filter(i => i.type === 'talent')) {
    const system = item.system;
    if (system.abilityType === 'once') {
      if ((system.abilityRoundsRemaining ?? 0) > 0) {
        await item.update({ 'system.abilityRoundsRemaining': system.abilityRoundsRemaining - 1 });
      }
      continue;
    }
    if (system.abilityType !== 'active') continue;

    if (system.abilityActive) {
      const remaining = (system.abilityRoundsRemaining ?? 0) - 1;
      if (remaining > 0) {
        await item.update({ 'system.abilityRoundsRemaining': remaining });
      } else {
        const effect = system.abilityEffectId ? actor.effects.get(system.abilityEffectId) : null;
        if (effect) await effect.update({ disabled: true });
        await item.update({ 'system.abilityActive': false, 'system.abilityRoundsRemaining': system.abilityCooldownRounds });
        lines.push(game.i18n.format('SKSK.Ability.Expired', { name: item.name }));
      }
    } else if ((system.abilityRoundsRemaining ?? 0) > 0) {
      await item.update({ 'system.abilityRoundsRemaining': system.abilityRoundsRemaining - 1 });
    }
  }

  // Charges of "once" abilities that come back at the start of the turn.
  lines.push(...await recoverChargesOnTurnStart(actor));

  // Resources (Ressourcen-Definitionen) with a "turn start" recovery rule.
  lines.push(...await recoverResources(actor, { mode: 'turnStart' }));

  // The free Dodge of the abilities of the kind "dodge" (Leerenplünderer Schutz).
  lines.push(...await dodgeTurnStartLines(actor));
  // Lebende Rüstung: the Barrier comes back at the start of the turn after it was used up.
  lines.push(...await refillBarrierAtTurnStart(actor));
  lines.push(...await refillSelfEffectBarriers(actor));

  return lines;
}
