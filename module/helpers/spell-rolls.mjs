import { chooseDivinationOptions, divinationCastParts, noteAnalysisFailed } from './divinationSpells.mjs';
import { missingRequirements } from './divinationRules.mjs';
import { meetsSpellRequirements, chooseSpellEffects, chooseStrike, performStrike, renderMartialLines, promptMetres } from './martialSpells.mjs';
import { needsSpacePlan, planSpaceCast, resolveSpaceCast, inAntimagic, antimagicAllows, forcedTeleport } from './spaceSpells.mjs';
import { timeCastParts } from './timeSpells.mjs';
import { gainedMana, isManaBlocked, manaPrice } from './deathRules.mjs';
import { fireTriggerActions } from './triggerActions.mjs';
import { buildDefenseProfile } from './barrierProfile.mjs';
import { judgementEntries } from './lightRules.mjs';
import { startDetection, lifeDiceOfTarget, assignTargets, renderChainButton, bindMana } from './lightSpells.mjs';
import { renderJourneyButton, renderLiftButton } from './lightWindows.mjs';
import { isChannelRunning } from './channel.mjs';
import {
  computeDamageBonus, computeSavingThrowValue, computeSavingThrowBonusSum, computeSpellManaCost, computeSpellApCost,
  computeRitualHours, computeMaxOverchargeCount, getCastOverchargeSettings, computeOverchargedRanges, computeExtraManaCostSum,
  getOverchargeSettings, formatOverchargeDuration, resolveSpellStatusStacks, isSpellFoundryEffectActive,
  computeMaxExtraCostTier, normalizeExtraCostCounts, computeCombinedSpellFpTargets,
  computeExtraCostEffects, computeExtraUpkeep, isSavingThrowActive, computeEffectiveRanges, formatRangeLabel,
  getSpellElementOptions, resolveSpellDamages, getSpellSchool, getSpellSchoolKeys, getChantlessOption, getQuickCastOption, SPELL_BARRIER, SPELL_MANA_RESTORE, SPELL_MANA_LOSS, getSpellDurationMultiplier, computeManaGainOnCast, computeCastRegeneration,
  canCastAsRitual,
} from './spells.mjs';
import { renderSpellResourceActionButtons } from './spellResourceActions.mjs';
import { rollExtraDamage, consumeUsedEffects } from './extraDamage.mjs';
import { isAbilitySpellCopy } from './abilitySpell.mjs';
import { consumePrimedAttack } from './primedAttack.mjs';
import { rescueFailedSave } from './saveRescue.mjs';
import { changeResource } from './resourceUse.mjs';
import { findFreeOvercharge, freeOverchargeChoices, payFreeOvercharge } from './freeOvercharge.mjs';
import { promptMetamagicChoice, placeMetamagicMarker, scaleDurationText, encodeMetamagic } from './metamagic.mjs';
import { doubleDice, summonPlan } from './natureRules.mjs';
import { vortexAt, contestVortex } from './natureSpells.mjs';
import { recommendRollMode, recommendSaveMode, recommendAttackMode } from './rollRecommendation.mjs';
import {
  detectSpellVariants, createVariantItem, renderVariantLines, consumeVariantMarkers, variantAttribute, resolveEnhancement, isEnhancementCode,
  getChoiceVariants, promptVariantChoice,
} from './spellVariants.mjs';
import { getActorSkillLevel, getSkillLabel, getSkillStacks } from './skills.mjs';
import { circleCastRounds, parseHelperLevels } from './waterRules.mjs';
import {
  applyD20Malus, canCastMovementSpell, getStatusStacks, setStatusStacks, payManaCost, applyLifeChange, negativeLifeOverflowHTML, isAttackForbidden,
  isActorsOwnTurn, isCombatActive, isCycleInverted,
} from './statusEffects.mjs';
import { applyHolyAura } from './holyAura.mjs';
import { applyFaithStrike, queueSpellFaithStrike, clearSpellFaithStrike, takeSpellFaithStrike, rollFaithStrikeDamage } from './faithStrike.mjs';
import {
  computeSpellAttackBonus, rollAttackPair, renderAttackPairHTML, getDamageDieSizes,
  autoResolveAttackForTargets, greyOutManualEvalButtons, stripRerollButton, getOtherTargetedActors,
} from './attackRolls.mjs';
import { sortActorsByDistance } from './tokenDistance.mjs';
import { renderOnHitSaveHTML } from './weaponAttack.mjs';
import {
  resolveCheckSuccess, wrapCriticalBlock, wrapCriticalInline, chooseGenericRollMode, evaluateD20WithMode,
} from './criticalRolls.mjs';
import { grantSkillUsageFp, formatSkillFpGrantLine, grantFlatSkillFp, checkReflexActionTrigger, getSkillFpRate } from './skillFp.mjs';
import { registerElementalCharge } from './elementalCharges.mjs';
import { registerRune } from './runes.mjs';
import { getElementalAirRangeBonus } from './elementalChargeEffects.mjs';
import { getManaAlternativeResources, computeManaAlternativeCoverage, payWithManaAlternative, effectiveManaAlternative } from './customResources.mjs';
import { renderChargeReturnButtons } from './chargeReturn.mjs';
import { renderApplyDamageButton, resolveClickDefender, resolveClickRoller, applySpellEffectGroup, actorDistance, getRecordedHitEvaluation } from './damageApplication.mjs';
import { addSpellImmunity, noteBreak } from './spellLinks.mjs';
import { getMirror, noteMemory, renderConjureButton, renderSimulacrumButtons, renderNapButton, renderSplashButton } from './spellSpecials.mjs';
import { extraTargets, lineCount, COMBINED_SCHOOL_RULES } from './spellLinkRules.mjs';
import { demonWarnings, planSoulCost, chooseDomainRank, startInsight, startExtraTurn, renderDemonButtons } from './demonSpells.mjs';
import { sendSpellEvent } from './spellEvents.mjs';
import { tierFormula } from './spellRules.mjs';
import {
  chooseCastTier, rollElementCheck, rollRayCount, wildMagicLine, checkInterference, renderCageButton, chooseSummon, chooseImitation,
} from './chaosSpells.mjs';
import { bestDualPair } from './chaosRules.mjs';
import { parseSizeFactors, failedBy } from './darkRules.mjs';
import { noteRepeatCast } from './darkSpells.mjs';
import { isAreaSpell as hasAreaShape } from './reactions.mjs';
import { buildOngoingPayloads, ongoingAttribute, applyOngoingGroup } from './ongoing.mjs';
import { entriesForSave, AREA_INDICATORS } from './ongoingRules.mjs';
import { evaluateResourceFormula } from './resourceDefinitions.mjs';
import { castSong, renderAudienceButton, spellNeedsConcentration } from './songs.mjs';
import { castStormShield, markStormCast, stormSaveKey } from './stormShield.mjs';
import { castTags } from './targetTraits.mjs';
import { castBall, renderBlinkButtons, renderStrikeButton, runChain, siegeAfterAttack } from './stormSpells.mjs';
import { chainDice } from './stormRules.mjs';
import { askBloodCast, runBloodCast, marginWounds, siphonMana, chainRecoil, payByChain, payByTarget, isDraconicLocked, woundValue } from './bloodSpells.mjs';
import { noteConcentrationCast, releaseConcentration } from './concentration.mjs';
import { renderAreaButton, placeSpellAreaFromChat, placeSelfAura } from './spellArea.mjs';
import { renderEarthButtons, promptBuild, earthInvestiture } from './earthSpells.mjs';
import { CONSTRUCT_KINDS } from './earthRules.mjs';
import {
  heatVariantsReached, temperatureLine, templateHeat, placeCastHeat, cauterWounds, cauterize, isFireSpell, prepareHarvest,
  doHarvest, promptClimate, doClimate, markHeatDraw, useHeatDraw, livingFlameAfterCast, castFireShield,
  renderCruelHandButton, vapourCast,
} from './fireSpells.mjs';
import { harvestPlan, vapourSteps } from './fireRules.mjs';
import { temperatureOf } from './temperature.mjs';
import { renderCardActions, renderCheckButton } from './spellActions.mjs';
import { renderEnchantButton, putEnchant } from './weaponEnchant.mjs';
import { targetCount } from './spellActionRules.mjs';
import { rangedBlocked } from './rangedBlock.mjs';
import { renderTransferButton } from './spellLinks.mjs';
import { renderDeathButtons, revengeTarget, renderRevengeButton, pickCurse } from './deathSpells.mjs';
import {
  computeFormulaMana, promptHealAmount, treatmentCap, renderTreatmentButton, renderCreateButton, checkDailyUses, recordDailyUse,
} from './spellTreatment.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { recordSpellSave } from './spellNegation.mjs';
import {
  consumePrimedTechnique, applyTechniqueBonusDamage, applyTechniqueDiceIncrease,
  getTechniqueEffectPayload, renderTechniqueSavingThrowHTML,
} from './technique-rolls.mjs';
import { markAttackDice, finishEntries, rollPlanDamage } from './techniqueActions.mjs';
import { formatRollCardHeading } from './rollCard.mjs';
import { computePassiveManaRegenPerSegment } from './rest.mjs';
import { triggerResources } from './resourceTriggers.mjs';
import { wrapRerollIcons } from './luck.mjs';
import { getDamageFactor, applyExtraDamageDice, addDamageDice } from './damagePercent.mjs';
import { zoneBonusDice } from './zones.mjs';
import { hasEffectiveProperty } from './weaponProperties.mjs';
import { buildAttackContext } from './conditions.mjs';
import { computeConditionalHitBonus, consumeTargetHitBonus } from './attackBonus.mjs';
import { isAreaSpell, hasLineOrProjectile } from './reactions.mjs';
import { getAttributeRollFloor, raiseRollToFloor, floorNoteHTML } from './attributeFloor.mjs';
import {
  hasRollTwiceSpell, rollPossiblyDoubledDamage, renderDamageRerollOnesIcon, wrapDamageBlock, applyAutoRerollToBlock,
} from './damageReroll.mjs';

// A Combat round is 6 seconds (see helpers/criticalRolls.mjs and the
// Combat turn-start hooks in statusEffects.mjs), so a "minutes"-unit
// spell's own value converts to this many Combat rounds per minute - see
// rollSpellItem/handlePendingSpellTurnStart.
const ROUNDS_PER_MINUTE = 10;

// The most times one Shift+Click cast may repeat a spell (outside Combat).
const MAX_MULTI_CAST = 20;

/**
 * The template ActiveEffect behind one of a Spell's foundryEffects entries
 * (its effectId): normally hosted on the spell item itself, or - for a
 * spell set up before templates moved onto the item - on the caster's
 * actor.
 * @param {Item} item
 * @param {string} effectId
 * @return {ActiveEffect|null}
 */
export function getSpellEffectTemplate(item, effectId) {
  if (!effectId) return null;
  return item.effects.get(effectId) ?? item.actor?.effects.get(effectId) ?? null;
}

/**
 * Create (if none exists yet) one of a Spell's own foundryEffects entries'
 * linked ActiveEffect, initially disabled - lives as a template on the
 * spell item itself, copied onto whoever it lands on at apply time (see
 * helpers/damageApplication.mjs#applySpellEffectGroup), same bind-then-
 * toggle pattern as helpers/technique-rolls.mjs#ensureLinkedEffect. A no-op
 * (returns "") if the spell isn't owned by an actor - nothing to host the
 * template effect.
 * @param {Item} item
 * @param {number} index   Index into item.system.foundryEffects.
 * @return {Promise<string>}
 */
export async function ensureLinkedSpellEffect(item, index) {
  const entry = item.system.foundryEffects[index];
  if (!entry) return '';
  if (entry.effectId && getSpellEffectTemplate(item, entry.effectId)) return entry.effectId;

  // The template lives on the SPELL ITEM itself (never transferred to its
  // owner - it only ever serves as a copy source), so it can be edited
  // before the spell is owned by anyone. Templates an older version bound
  // on the caster's actor keep working, see getSpellEffectTemplate.
  const [effect] = await item.createEmbeddedDocuments('ActiveEffect', [{
    name: entry.name || item.name,
    img: item.img || 'icons/svg/aura.svg',
    origin: item.uuid,
    disabled: true,
    transfer: false,
  }]);
  const foundryEffects = foundry.utils.deepClone(item.system.foundryEffects);
  foundryEffects[index].effectId = effect.id;
  await item.update({ 'system.foundryEffects': foundryEffects });
  return effect.id;
}

/**
 * The localized label for a spell's own magic school/category, whichever
 * is meaningful for its spellType - Simple/Advanced's own magicSchool,
 * Combined's own combinedSchool, or Systemless's own systemlessCategory.
 * @param {object} system
 * @return {string}
 */
function resolveSpellSchoolLabel(system) {
  if (system.spellType === 'simple') return game.i18n.localize(CONFIG.SKSK.simpleMagicSchools[system.magicSchool] ?? system.magicSchool);
  if (system.spellType === 'advanced') return game.i18n.localize(CONFIG.SKSK.advancedMagicSchools[system.magicSchool] ?? system.magicSchool);
  if (system.spellType === 'combined') return game.i18n.localize(CONFIG.SKSK.combinedMagicSchools[system.combinedSchool] ?? system.combinedSchool);
  if (system.spellType === 'systemless') return game.i18n.localize(CONFIG.SKSK.systemlessMagicCategories[system.systemlessCategory] ?? system.systemlessCategory);
  return '';
}

/**
 * A single joined line of this spell's own active castingMethods (see
 * data/spell.mjs#castingMethods) - Sacrifice/Medium each append their own
 * freeform description in parentheses, when set.
 * @param {object} system
 * @return {string}   '' if no casting method is active at all.
 */
function formatCastingMethodsLine(system) {
  const labels = [];
  for (const [key, enabled] of Object.entries(system.castingMethods ?? {})) {
    if (!enabled) continue;
    let label = game.i18n.localize(CONFIG.SKSK.castingMethods[key] ?? key);
    if (key === 'sacrifice' && system.sacrificeDescription) label += ` (${system.sacrificeDescription})`;
    if (key === 'medium' && system.mediumDescription) label += ` (${system.mediumDescription})`;
    labels.push(label);
  }
  return labels.join(', ');
}

/**
 * Prompt for a spell cast's optional modifiers - Überladen (Overcharge)
 * count, an "Es kann mehr Mana gezahlt werden" extra-cost tier, and/or a
 * custom resource to spend instead of Mana - all in one Shift+Click dialog,
 * matching helpers/attackRolls.mjs#chooseAttackMode's own one-click
 * DialogV2.wait pattern (a button's own callback resolves the promise
 * directly; rejectClose:false so closing without choosing aborts the cast
 * entirely, same as closing that mode dialog aborts an Evaluate click).
 *
 * One button per Überladen count from 1 to computeMaxOverchargeCount(actor),
 * plus a leading "cast without Überladen" button (overchargeCount 0) - so
 * the dialog's other choices (extra-cost tier, alternative resource) can be
 * used without also overcharging.
 *
 * If the spell defines any extra-cost tiers (data/spell.mjs#extraManaCosts),
 * the dialog also offers a <select> for which cumulative tier to pay (0 =
 * none) - each option shows the running total extra Mana cost (see
 * computeExtraManaCostSum). If the actor has any custom resource flagged
 * usable instead of Mana for spells (data/actor-base.mjs#customResources.
 * isManaAlternative, see helpers/customResources.mjs#
 * getManaAlternativeResources), the dialog also offers a <select> for which
 * one to spend - each option previews how many of its own points would be
 * spent to cover this spell's BASE Mana cost (no Überladen/extra-cost tier
 * factored in - a representative preview, not a live recalculation; the
 * actual amount spent at cast time is always computed against the final
 * cost, see rollSpellItem). Whichever button is clicked, its callback reads
 * every <select>'s CURRENT value off the button's own owning form (DialogV2
 * wraps its content+footer in one <form>, so button.form reaches it) - one
 * click commits every choice together, there being only the one row of
 * buttons.
 * @param {Actor} actor
 * @param {Item} item   The spell item, for the dialog's own title.
 * @return {Promise<{overchargeCount: number, extraCostTier: number, altResourceIndex: number}|null>}
 *   altResourceIndex is -1 for "none". null/undefined if the dialog was
 *   closed without picking an option - the caller should abort.
 */
export async function chooseSpellCastOptions(actor, item) {
  const max = computeMaxOverchargeCount(actor);
  // Dislokationswelle asks its reinforcements itself, together with the direction (helpers/spaceSpells.mjs).
  const extraTiers = item.system.rules?.forcedTeleport ? [] : item.system.extraManaCosts ?? [];
  const hasExtraTiers = extraTiers.length > 0;
  const altResources = getManaAlternativeResources(actor, 'spells', item);
  const hasAltResources = altResources.length > 0;
  // Leerenmaid / Blutnacht: Überladen the spell without extra Mana, AP or duration (helpers/freeOvercharge.mjs).
  const freeOption = findFreeOvercharge(actor, item.system);
  // Variants for a condition of the surroundings ("Hitze"): ticked here.
  const situations = (item.system.variants ?? [])
    .map((variant, index) => ({ variant, index }))
    .filter(({ variant }) => variant.situational && variant.scope !== 'next');
  const reached = new Set(heatVariantsReached(item));
  const heated = situations.some(({ variant }) => variant.heatMin) || (item.system.heat?.length ?? 0) > 0;
  const situationFieldHTML = (heated ? `<p>${temperatureLine(actor)}</p>` : '')
    + situations.map(({ variant, index }) => `<div class="form-group"><label>${foundry.utils.escapeHTML(variant.label || game.i18n.format('SKSK.Spell.Variant.Numbered', { number: index + 1 }))}</label><input type="checkbox" name="situation${index}" ${reached.has(index) ? 'checked' : ''} /></div>`).join('');
  // Ritualmagier / Ursprüngliche Magie: cast a spell as a Ritual (see helpers/spells.mjs#canCastAsRitual). With
  // Ritualmagier it is overcharged at least once.
  const ritualAllowed = canCastAsRitual(item.system, actor);
  const ritualForcesOvercharge = (actor.system.ritualCasting ?? 0) > 0;
  const ritualFieldHTML = ritualAllowed
    ? `<div class="form-group"><label title="${game.i18n.localize('SKSK.Spell.Roll.RitualCastHint')}">${game.i18n.localize('SKSK.Spell.Roll.RitualCastLabel')}</label><input type="checkbox" name="ritualCast" /></div>`
    : '';
  const freeFieldHTML = freeOption
    ? `<div class="form-group"><label>${foundry.utils.escapeHTML(freeOption.name)}</label><select name="freeOvercharge"><option value="0">${game.i18n.localize('SKSK.FreeOvercharge.None')}</option>${freeOverchargeChoices(freeOption, max).map(choice => `<option value="${choice.value}">${foundry.utils.escapeHTML(choice.label)}</option>`).join('')}</select></div>`
    : '';
  // The skill Spruchlose Magie (helpers/chantlessRules.mjs).
  const chantlessOption = getChantlessOption(item.system, actor, { offTurn: !isActorsOwnTurn(actor) });
  let chantlessFieldHTML = '';
  if (chantlessOption) {
    const key = !chantlessOption.savedAp ? 'NoSaving' : (chantlessOption.free ? 'Free' : 'Surcharge');
    chantlessFieldHTML = `<div class="form-group"><label title="${game.i18n.localize('SKSK.Spell.Roll.ChantlessHint')}">${game.i18n.format(`SKSK.Spell.Roll.Chantless${key}`, { percent: chantlessOption.percent })}</label><input type="checkbox" name="chantless" /></div><p class="sksk-chantless-preview" style="display:none"></p>`;
  }
  const chantlessSystem = chantlessOption?.percent
    ? { ...item.system.toObject(), manaSurchargePercent: chantlessOption.percent, spellName: item.name }
    : null;
  // Seher: an ability casts some spells quickly (fixed AP, shorter duration).
  const quickOption = getQuickCastOption(actor, item.name);
  const quickFieldHTML = quickOption
    ? `<div class="form-group"><label>${game.i18n.format(quickOption.rounds ? 'SKSK.Spell.Roll.QuickRounds' : 'SKSK.Spell.Roll.Quick', { ap: quickOption.apCost, rounds: quickOption.rounds })}</label><input type="checkbox" name="quickCast" /></div>`
    : '';

  let extraCostFieldHTML = '';
  if (hasExtraTiers) {
    const options = [`<option value="0">${game.i18n.localize('SKSK.Spell.Roll.ExtraCostNone')}</option>`];
    extraTiers.forEach((tierEntry, index) => {
      const tier = index + 1;
      const sum = computeExtraManaCostSum(item.system, tier);
      const label = tierEntry.label || game.i18n.format('SKSK.Spell.ExtraManaCost.Numbered', { number: tier });
      options.push(`<option value="${tier}">${label} (+${sum})</option>`);
    });
    extraCostFieldHTML = `<div class="form-group">
      <label>${game.i18n.localize('SKSK.Spell.Roll.ExtraCostLabel')}</label>
      <select name="extraCostTier">${options.join('')}</select>
    </div>`;
    // One count input per repeatable step ("kann mehrfach gewählt werden"),
    // shown only while the chosen tier reaches that step (see the render
    // hook below).
    extraTiers.forEach((tierEntry, index) => {
      if (!tierEntry.repeatable) return;
      const stepLabel = tierEntry.label || game.i18n.format('SKSK.Spell.ExtraManaCost.Numbered', { number: index + 1 });
      const maxRepeats = Math.max(1, tierEntry.maxRepeats ?? 1);
      extraCostFieldHTML += `<div class="form-group" data-extra-step="${index + 1}" style="display:none">
        <label>${game.i18n.format('SKSK.Spell.Roll.ExtraCostRepeatLabel', { label: stepLabel, max: maxRepeats })}</label>
        <input type="number" name="extraCostCount${index}" value="1" min="1" max="${maxRepeats}" step="1" />
      </div>`;
    });
  }

  // A "?" Mana cost: ask for the base amount right here too (otherwise
  // rollSpellItem asks on its own).
  const isVariable = !!item.system.manaCostVariable && !item.system.manaFormula
    && !item.system.rules?.revenge && !item.system.rules?.cursedCast && !item.system.rules?.targetTiers && !needsSpacePlan(item.system.rules);
  const variableDefault = Math.max(1, item.system.variableManaPaid || 1);
  const variableFieldHTML = isVariable
    ? `<div class="form-group">
      <label>${game.i18n.localize('SKSK.Spell.Roll.VariableManaLabel')}</label>
      <input type="number" name="variableMana" value="${variableDefault}" min="0" step="1" autofocus />
    </div>`
    : '';

  // Outside Combat a spell may be cast several times in one go (one compact
  // chat card, see rollSpellItem) - every cast pays its own costs, the
  // Überladen/extra-cost/variable-Mana choices below apply to all of them.
  const canMulti = canCastSpellMultiple(item);
  const castCountFieldHTML = canMulti
    ? `<div class="form-group">
      <label title="${game.i18n.localize('SKSK.Spell.Roll.MultiCastHint')}">${game.i18n.localize('SKSK.Spell.Roll.MultiCastLabel')}</label>
      <input type="number" name="castCount" value="1" min="1" max="${MAX_MULTI_CAST}" step="1" />
    </div>`
    : '';
  const readCastCount = (form) => (canMulti
    ? Math.max(1, Math.min(MAX_MULTI_CAST, Math.floor(Number(form?.elements?.castCount?.value ?? 1)) || 1))
    : 1);

  let altResourceFieldHTML = '';
  if (hasAltResources) {
    const baseManaCost = computeSpellManaCost(item.system, actor, 0, 0, [], isVariable ? variableDefault : null).cost;
    const options = [`<option value="-1">${game.i18n.localize('SKSK.Spell.Roll.AltResourceNone')}</option>`];
    for (const { index, resource } of altResources) {
      const { resourcePointsSpent, manaCovered } = computeManaAlternativeCoverage(resource, baseManaCost, item.system.spellLevel);
      const name = resource.name || resource.abbreviation;
      const preview = game.i18n.format('SKSK.Spell.Roll.AltResourcePreview', { spent: resourcePointsSpent, covered: manaCovered });
      options.push(`<option value="${index}">${name} (${preview})</option>`);
    }
    altResourceFieldHTML = `<div class="form-group">
      <label>${game.i18n.localize('SKSK.Spell.Roll.AltResourceLabel')}</label>
      <select name="altResourceIndex">${options.join('')}</select>
    </div>`;
  }

  const readChoice = (overchargeCount) => (event, button) => {
    const extraCostTier = hasExtraTiers ? Number(button.form?.elements?.extraCostTier?.value ?? 0) : 0;
    // Only steps the chosen tier actually reaches can be repeated.
    const extraCostCounts = extraTiers.map((tierEntry, index) => {
      if (!tierEntry.repeatable || extraCostTier < index + 1) return 1;
      return Number(button.form?.elements?.[`extraCostCount${index}`]?.value ?? 1);
    });
    const ritualCast = ritualAllowed && !!button.form?.elements?.ritualCast?.checked;
    return {
    overchargeCount: ritualCast && ritualForcesOvercharge ? Math.max(1, overchargeCount) : overchargeCount,
    ritualCast,
    chantless: !!chantlessOption && !ritualCast && !!button.form?.elements?.chantless?.checked,
    quickCast: !!quickOption && !ritualCast && !!button.form?.elements?.quickCast?.checked,
    extraCostTier,
    variableMana: isVariable ? Math.max(0, Math.floor(Number(button.form?.elements?.variableMana?.value ?? variableDefault)) || 0) : null,
    extraCostCounts: normalizeExtraCostCounts(item.system, extraCostCounts),
    altResourceIndex: hasAltResources ? Number(button.form?.elements?.altResourceIndex?.value ?? -1) : -1,
    castCount: readCastCount(button.form),
    freeOvercharge: freeOption ? Number(button.form?.elements?.freeOvercharge?.value ?? 0) : 0,
    situational: situations.filter(({ index }) => !!button.form?.elements?.[`situation${index}`]?.checked).map(({ index }) => index),
    };
  };

  const buttonLabels = [game.i18n.localize('SKSK.Spell.Roll.CastWithoutOvercharge')];
  for (let count = 1; count <= max; count++) buttonLabels.push(game.i18n.format('SKSK.Spell.Roll.OverchargeCount', { count }));
  const buttons = [{
    action: 'noOvercharge',
    label: buttonLabels[0],
    callback: readChoice(0),
  }];
  for (let count = 1; count <= max; count++) {
    buttons.push({
      action: `overcharge${count}`,
      label: buttonLabels[count],
      callback: readChoice(count),
    });
  }
  return foundry.applications.api.DialogV2.wait({
    window: { title: game.i18n.format('SKSK.Spell.Roll.OverchargeTitle', { name: item.name }) },
    content: `<p>${game.i18n.localize('SKSK.Spell.Roll.ChooseOverchargePrompt')}</p>${ritualFieldHTML}${quickFieldHTML}${chantlessFieldHTML}${variableFieldHTML}${castCountFieldHTML}${extraCostFieldHTML}${situationFieldHTML}${altResourceFieldHTML}${freeFieldHTML}`,
    buttons,
    render: (event, dialog) => {
      const root = dialog?.element ?? event?.target?.element;
      if (!root?.querySelector) return;
      const tierSelect = root.querySelector('select[name="extraCostTier"]');
      const variableInput = root.querySelector('input[name="variableMana"]');
      // Re-reads the whole form: shows/hides the repeat counts of the steps
      // the chosen tier reaches, and updates every button's own Mana cost
      // plus every alternative resource's own points for each possible
      // number of Überladungen (the cast buttons only pick that number).
      const sync = () => {
        const tier = tierSelect ? Number(tierSelect.value) || 0 : 0;
        root.querySelectorAll('[data-extra-step]').forEach(row => {
          row.style.display = tier >= Number(row.dataset.extraStep) ? '' : 'none';
        });
        const counts = normalizeExtraCostCounts(item.system, extraTiers.map((entry, index) => (
          entry.repeatable && tier >= index + 1 ? Number(root.querySelector(`input[name="extraCostCount${index}"]`)?.value ?? 1) : 1
        )));
        const mana = isVariable ? Math.max(0, Math.floor(Number(variableInput?.value)) || 0) : null;
        const ritual = ritualAllowed && !!root.querySelector('input[name="ritualCast"]')?.checked;
        const quickBox = root.querySelector('input[name="quickCast"]');
        if (quickBox) quickBox.disabled = ritual;
        // A Ritual cannot be chantless.
        const chantlessBox = root.querySelector('input[name="chantless"]');
        if (chantlessBox) chantlessBox.disabled = ritual;
        const chantlessChecked = !ritual && !!chantlessBox?.checked;
        const data = chantlessChecked && chantlessSystem ? chantlessSystem : item.system;
        const costFor = (n) => computeSpellManaCost(data, actor, ritual && ritualForcesOvercharge ? Math.max(1, n) : n, tier, counts, mana, ritual).cost;
        // Mana preview of the chantless cast (without Überladung; the buttons show the cost of every Überladung).
        const preview = root.querySelector('.sksk-chantless-preview');
        if (preview) {
          preview.style.display = chantlessChecked ? '' : 'none';
          if (chantlessChecked) {
            const cost = costFor(0);
            const normal = computeSpellManaCost(item.system, actor, 0, tier, counts, mana).cost;
            const lines = [game.i18n.format('SKSK.Spell.Roll.ChantlessPreview', { cost, normal })];
            if (item.system.apCostVariable && (item.system.apCostUnit ?? 'ap') === 'ap') {
              lines.push(game.i18n.format('SKSK.Spell.Roll.ChantlessPreviewVariableAp', { ap: item.system.variableApPaid ?? 0 }));
            }
            const available = actor.system.mana?.value ?? 0;
            if (cost > available) lines.push(`<strong>${game.i18n.format('SKSK.Spell.Roll.ChantlessPreviewShortfall', { mana: available, missing: cost - available })}</strong>`);
            preview.innerHTML = lines.join('<br>');
          }
        }
        const casts = canMulti
          ? Math.max(1, Math.min(MAX_MULTI_CAST, Math.floor(Number(root.querySelector('input[name="castCount"]')?.value)) || 1))
          : 1;
        for (let n = 0; n <= max; n++) {
          const button = root.querySelector(`button[data-action="${n ? `overcharge${n}` : 'noOvercharge'}"]`);
          if (!button) continue;
          // A Ritual of the Ritualmagier is overcharged at least once.
          if (!n) button.style.display = ritual && ritualForcesOvercharge ? 'none' : '';
          const cost = costFor(n);
          button.textContent = casts > 1
            ? `${buttonLabels[n]} (${casts}× ${cost} = ${cost * casts} Mana)`
            : `${buttonLabels[n]} (${cost} Mana)`;
        }
        root.querySelectorAll('select[name="altResourceIndex"] option').forEach(option => {
          const found = altResources.find(entry => String(entry.index) === option.value);
          if (!found) return;
          const points = [];
          for (let n = 0; n <= max; n++) {
            points.push(`${n}×: ${computeManaAlternativeCoverage(found.resource, costFor(n), item.system.spellLevel).resourcePointsSpent}`);
          }
          option.textContent = `${found.resource.name || found.resource.abbreviation} (${points.join(' | ')})`;
        });
      };
      root.addEventListener('input', sync);
      root.addEventListener('change', sync);
      sync();
    },
    rejectClose: false,
  });
}

/**
 * Ask how many AP a "?"-AP-cost spell (data/spell.mjs#apCostVariable)
 * should cost this time (never below its apCostMin).
 * @param {Item} item
 * @return {Promise<number|null>}   null if the prompt was closed/cancelled.
 */
async function promptVariableAp(item) {
  const min = Math.max(0, item.system.apCostMin ?? 0);
  const fallback = Math.max(min, item.system.variableApPaid || min, 1);
  const value = await foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.format('SKSK.Spell.Roll.VariableApTitle', { name: item.name }) },
    content: `<div class="form-group">
      <label>${game.i18n.format('SKSK.Spell.Roll.VariableApLabel', { min })}</label>
      <input type="number" name="variableAp" value="${fallback}" min="${min}" step="1" autofocus />
    </div>`,
    ok: {
      label: game.i18n.localize('SKSK.Spell.Roll.VariableManaConfirm'),
      callback: (event, button) => Number(button.form?.elements?.variableAp?.value ?? fallback),
    },
    rejectClose: false,
  });
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  return Math.max(min, Math.floor(value));
}

/**
 * Ask how much Mana a "?"-cost spell (data/spell.mjs#manaCostVariable)
 * should cost this time.
 * @param {Item} item
 * @return {Promise<number|null>}   null if the prompt was closed/cancelled.
 */
async function promptVariableMana(item) {
  const fallback = Math.max(1, item.system.variableManaPaid || 1);
  const value = await foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.format('SKSK.Spell.Roll.VariableManaTitle', { name: item.name }) },
    content: `<div class="form-group">
      <label>${game.i18n.localize('SKSK.Spell.Roll.VariableManaLabel')}</label>
      <input type="number" name="variableMana" value="${fallback}" min="0" step="1" autofocus />
    </div>`,
    ok: {
      label: game.i18n.localize('SKSK.Spell.Roll.VariableManaConfirm'),
      callback: (event, button) => Number(button.form?.elements?.variableMana?.value ?? fallback),
    },
    rejectClose: false,
  });
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  return Math.max(0, Math.floor(value));
}

/**
 * Let the caster pick the element of a spell with an element choice
 * (data/spell.mjs#elementChoice, mode "choice") - one of its allowed
 * elements, or - if the spell allows it - "random" (rolled for every cast).
 * @param {Item} item
 * @return {Promise<string|null>}   An element key, "random", or null if the
 *   prompt was closed/cancelled.
 */
async function promptSpellElement(item) {
  const options = getSpellElementOptions(item.system);
  const allowRandom = !!item.system.elementChoice?.allowRandom;
  const optionHTML = [
    ...(allowRandom ? [`<option value="random">${game.i18n.format('SKSK.Spell.Element.RandomOption', { count: options.length })}</option>`] : []),
    ...options.map(key => `<option value="${key}">${game.i18n.localize(CONFIG.SKSK.damageTypes[key] ?? key)}</option>`),
  ].join('');
  const value = await foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.format('SKSK.Spell.Element.PromptTitle', { name: item.name }) },
    content: `<div class="form-group">
      <label>${game.i18n.localize('SKSK.Spell.Element.PromptLabel')}</label>
      <select name="element" autofocus>${optionHTML}</select>
    </div>`,
    ok: {
      label: game.i18n.localize('SKSK.Spell.Element.PromptConfirm'),
      callback: (event, button) => button.form?.elements?.element?.value ?? null,
    },
    rejectClose: false,
  });
  return value || null;
}

/**
 * The element of ONE cast of a spell with an element choice: the picked one,
 * or - for mode "random" / a picked "random" - a 1dN roll over the allowed
 * elements (N = how many there are, in CONFIG.SKSK.damageTypes order).
 * @param {Item} item
 * @param {string|null} pick   An element key, "random" or null (no choice).
 * @return {Promise<{element: string|null, html: string}>}   html: the chat
 *   lines announcing the element (and the roll, if one was made).
 */
async function resolveCastElement(item, pick) {
  const options = getSpellElementOptions(item.system);
  if (!options.length) return { element: null, html: '' };
  let element = options.includes(pick) ? pick : null;
  let rollHTML = '';
  if (!element) {
    const roll = await new Roll(`1d${options.length}`).evaluate();
    element = options[roll.total - 1];
    rollHTML = await roll.render();
  }
  const label = game.i18n.localize(CONFIG.SKSK.damageTypes[element] ?? element);
  const line = `<div class="sksk-roll-line sksk-roll-element"><strong>${game.i18n.localize('SKSK.Spell.Element.Label')}:</strong> ${label}</div>`;
  return { element, html: rollHTML + line };
}

/**
 * Ask how much Unterhalt a "?"-upkeep spell (data/spell.mjs#upkeepVariable)
 * should cost while it is sustained this time.
 * @param {Item} item
 * @return {Promise<number|null>}   null if the prompt was closed/cancelled.
 */
async function promptVariableUpkeep(item) {
  const fallback = Math.max(1, item.system.variableUpkeepPaid || 1);
  const value = await foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.format('SKSK.Spell.UpkeepVariableTitle', { name: item.name }) },
    content: `<div class="form-group">
      <label>${game.i18n.localize('SKSK.Spell.UpkeepVariableLabel')}</label>
      <input type="number" name="variableUpkeep" value="${fallback}" min="0" step="1" autofocus />
    </div>`,
    ok: {
      label: game.i18n.localize('SKSK.Spell.UpkeepVariableConfirm'),
      callback: (event, button) => Number(button.form?.elements?.variableUpkeep?.value ?? fallback),
    },
    rejectClose: false,
  });
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  return Math.max(0, Math.floor(value));
}

/**
 * Switch a spell's "sustaining" flag on or off (the Spells tab's quick
 * toggle and the item sheet's checkbox both come through here). For a "?"
 * Unterhalt (data/spell.mjs#upkeepVariable) switching it ON asks for the
 * amount first - closing the prompt leaves the spell as it was.
 * @param {Item} item
 * @param {boolean} [sustaining]   The wanted state; defaults to toggling.
 * @return {Promise<boolean>}   Whether the flag was changed.
 */
export async function setSpellSustaining(item, sustaining = !item.system.sustaining) {
  const update = { 'system.sustaining': sustaining };
  // An Unterhalt worked out at cast time (rules.upkeepFormula) is not asked again.
  const computed = item.system.rules?.upkeepFormula || item.system.rules?.climate > 0 || item.system.rules?.upkeepTiers || item.system.rules?.domain;
  if (sustaining && item.system.upkeepVariable && !computed) {
    const amount = await promptVariableUpkeep(item);
    if (amount === null) return false;
    update['system.variableUpkeepPaid'] = amount;
  }
  await item.update(update);
  return true;
}

/** Whether a damage entry of a spell harms (no healing, Barrier or Mana restore). */
function isHarmfulDamage(damage) {
  return !damage.heal && !['life', SPELL_BARRIER, SPELL_MANA_RESTORE].includes(damage.damageType) && damage.trigger !== 'ongoing';
}

/** Whether casting a spell is an attack on someone: attack rolls, saving throws or damage. */
function isOffensiveSpell(system) {
  return !!system.attackRoll?.enabled || !!system.savingThrows?.length || (system.damages ?? []).some(isHarmfulDamage);
}

/**
 * Roll one damage entry (its formula plus any attribute/skill scaling) and
 * render it as a chat-card line - also returns its own {damageType,
 * amount}, for the caller to feed into renderApplyDamageButton (Magic
 * Schools have no configured "kill" rate, so a spell's own Apply Damage
 * buttons are always rendered with a null killSkillKey). Überladen
 * (Overcharge)'s +50%/Überladung damage rule (cumulative-additive) is
 * applied to the roll's own total after the fact - there's no formula-level
 * value to scale beforehand, only a post-roll amount - with its own line
 * showing the boosted total; the entry itself carries that boosted amount
 * (not the raw roll) so Apply Damage reflects it too.
 * @param {object} damage   An entry from SKSKSpell#damages.
 * @param {Actor} actor     The caster, for scaling bonuses.
 * @param {number} [overchargeCount=0]
 * @param {object|null} [spellSystem]   The casting spell's own system data,
 *   for a Lehre damage bonus scoped to its magic school.
 * @param {object|null} [technique]   A consumed "attackBonus" Technique
 *   whose own Schadenswürfelerhöhung (see helpers/technique-rolls.mjs#
 *   applyTechniqueDiceIncrease) should scale this roll's own dice term -
 *   only ever passed for the first damage entry actually rolled (see
 *   rollDamageWithTechnique below), null otherwise.
 * Tödliche Magie's own "roll twice, take the better total" (helpers/
 * damageReroll.mjs#hasRollTwiceSpell) applies to the roll itself, before
 * Überladen's own scaling; Elementexperte's own Reroll-Ones icon captures
 * that scaling as its own postAdjust (so a reroll re-scales correctly
 * too) - but NOT a technique's own bonus, which rollDamageWithTechnique
 * below adds only AFTER this function returns, for the first damage
 * entry rolled only; a reroll used on that specific entry would omit it.
 * Accepted as a deliberately narrow gap (Technique-consumption AND an
 * Elementexperte reroll on that exact entry, in the same cast) rather
 * than threading that late adjustment back through this function too.
 * @return {Promise<{html: string, entry: {damageType: string, amount: number}}>}
 */
export async function renderDamageRoll(damage, actor, overchargeCount = 0, spellSystem = null, technique = null, source = null, ocSettings = null, maximize = false) {
  const isBarrier = damage.damageType === SPELL_BARRIER;
  // Mana restored or taken is rolled like damage, but none of the damage bonuses apply to it.
  const isLoss = damage.damageType === SPELL_MANA_LOSS;
  const isRestore = damage.damageType === SPELL_MANA_RESTORE || isLoss;
  // A fixed amount per Überladung (data/spell.mjs#overcharge.bonusFormula).
  const perOvercharge = overchargeCount > 0 && !isBarrier && !isRestore
    ? evaluateResourceFormula((ocSettings ?? getOverchargeSettings(spellSystem)).bonusFormula, actor) : 0;
  const bonus = computeDamageBonus(damage, actor, spellSystem) + perOvercharge * overchargeCount;
  const formulaBase = bonus ? `${damage.formula} + ${bonus}` : damage.formula;
  // Zeitbruch and the like: a spell cast inside a zone may roll more damage dice.
  const zoneDice = spellSystem && !isBarrier && !isRestore && !damage.heal ? await zoneBonusDice(actor, getSpellSchool(spellSystem), damage.damageType) : 0;
  // A heal of an element (Naturmagie) is no damage: no extra damage dice of the caster either.
  const formula = damage.heal ? formulaBase
    : addDamageDice(applyExtraDamageDice(applyTechniqueDiceIncrease(formulaBase, technique), actor, damage.damageType), zoneDice);
  // rollData exposes the actor's custom resources (see actor-base.mjs#
  // getRollData) as "@<abbreviation>", usable directly in the formula.
  const rollTwice = hasRollTwiceSpell(actor);
  // A Barrier entry may use the Mana paid for the spell (@mana) and the
  // caster's passive Mana regeneration (@manaRegen) in its formula.
  const rollData = actor?.getRollData();
  if ((isBarrier || isRestore) && rollData) {
    rollData.mana = source?.mana ?? 0;
    rollData.manaRegen = Math.max(0, computePassiveManaRegenPerSegment(actor));
  }
  // Perfektionierte Heilung: the dice of a healing spell show their maximum.
  let rollResult;
  // (Adlerauge: a primed attack shows the maximum of its damage dice.)
  if (((damage.damageType === 'life' || damage.heal) && (Number(actor?.system?.healingMaximized) || 0) > 0) || (maximize && isHarmfulDamage(damage))) {
    const maxRoll = await new Roll(formula, rollData).evaluate({ maximize: true });
    rollResult = { total: maxRoll.total, html: await maxRoll.render(), pickedRoll: maxRoll };
  } else {
    rollResult = await rollPossiblyDoubledDamage(formula, rollData, rollTwice);
  }
  const { total: rollTotal, html: rendered, pickedRoll } = rollResult;
  const typeName = game.i18n.localize(isBarrier ? 'SKSK.Barrier.DamageType' : isLoss ? 'SKSK.Ongoing.ManaLossType' : isRestore ? 'SKSK.ManaRestore.DamageType' : (CONFIG.SKSK.damageTypes[damage.damageType] ?? damage.damageType));
  const typeLabel = damage.heal ? game.i18n.format('SKSK.Nature.HealType', { type: typeName }) : typeName;
  // A Spell with its own "ignores Barrier" switch tags every damage entry it
  // produces - see helpers/damageApplication.mjs#applyResolvedDamageEntries.
  const barrierFlag = spellSystem?.ignoresBarrier ? { ignoresBarrier: true } : {};
  let amount = rollTotal;
  let overchargeHTML = '';
  const overchargeOnly = overchargeCount > 0
    ? (100 + (ocSettings ?? getOverchargeSettings(spellSystem)).damagePercent * overchargeCount) / 100 : null;
  // Percent modifiers of the caster (Elementarstärkung +50%, Fluch der magischen Impotenz halves) - not for Barrier/Mana.
  const percentFactor = isBarrier || isRestore || damage.heal ? 1 : getDamageFactor(actor, damage.damageType, 'spell') * (spellSystem?.vortexFactor ?? 1);
  const overchargeMultiplier = overchargeOnly || percentFactor !== 1 ? (overchargeOnly ?? 1) * percentFactor : null;
  if (overchargeMultiplier) {
    amount = Math.floor(amount * overchargeMultiplier);
    overchargeHTML = overchargeOnly
      ? `<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.OverchargeDamage', { amount })}</div>`
      : '';
    if (percentFactor !== 1) {
      const percent = Math.round((percentFactor - 1) * 100);
      overchargeHTML += `<div class="sksk-roll-line">${game.i18n.format('SKSK.DamagePercent.Line', { percent: `${percent > 0 ? '+' : ''}${percent}`, amount })}</div>`;
    }
  }
  if (zoneDice) overchargeHTML += `<div class="sksk-roll-line">${game.i18n.format('SKSK.Zone.ExtraDice', { count: zoneDice })}</div>`;
  const postAdjust = overchargeMultiplier ? { type: 'multiplier', value: overchargeMultiplier } : { type: 'delta', value: 0 };
  const blockId = foundry.utils.randomID();
  const rerollContext = actor && !isBarrier && !isRestore && !damage.heal ? buildAttackContext({
    attacker: actor, kind: 'spell', damageTypes: [damage.damageType],
  }) : null;
  const rerollOnesIcon = rerollContext ? renderDamageRerollOnesIcon(actor, damage.damageType, pickedRoll, blockId, postAdjust, rerollContext) : '';
  const html = wrapDamageBlock(blockId,
    `<div class="sksk-roll-damage"><strong>${isBarrier || isRestore || damage.heal ? typeLabel : `${typeLabel} ${game.i18n.localize('SKSK.Spell.Roll.Damage')}`}</strong>${wrapRerollIcons(rerollOnesIcon)}</div>${rendered}${overchargeHTML}`
  );
  if (isBarrier) {
    // Barrier granted instead of damage (helpers/barrier.mjs): the entry
    // carries what the Apply button needs to grant it.
    const barrier = {
      stackable: !!damage.barrierStackable,
      value: damage.barrierDuration ?? 0,
      units: damage.barrierDurationUnit ?? 'rounds',
      name: source?.name ?? '',
      origin: source?.uuid ?? null,
      profile: buildDefenseProfile(actor),
    };
    return { html, entry: { damageType: 'barrier', amount, barrier } };
  }
  if (isRestore) return { html, entry: { damageType: isLoss ? 'manaLoss' : 'manaRestore', amount } };
  const healDie = (damage.heal || damage.damageType === 'life') ? pickedRoll?.dice?.[0]?.faces : null;
  const healFlag = healDie ? { healDie } : {};
  if (damage.heal) return { html, entry: { damageType: damage.damageType, amount, pureHeal: true, ...healFlag, ...barrierFlag } };
  const entry = { damageType: damage.damageType, amount, ...healFlag, ...barrierFlag };
  // What an auto-resolved attack needs for its automatic reroll (damageReroll.mjs#autoRerollDamage).
  const reroll = { entry, damageType: damage.damageType, roll: pickedRoll, postAdjust, attackContext: rerollContext, blockId };
  return { html, entry, reroll };
}

/**
 * Roll the caster's own side of a "Wettstreit" (contest) saving throw (see
 * data/spell.mjs#savingThrows.contest): 1d20 plus this save's own
 * attribute-/skill-bonuses (the same bonuses a fixed-DC save would fold
 * into its DC - see computeSavingThrowValue), evaluated once right when
 * the saving-throw button is rendered and then fixed on that button for
 * every later opposing roll against it (see resolveAndRollSavingThrow's
 * contestTotal param) - the caster's own roll doesn't change just because
 * someone rolls against it later.
 * @param {object} save
 * @param {Actor} actor   The caster.
 * @return {Promise<{roll: Roll, total: number}>}
 */
async function rollContestCasterRoll(save, actor, dcBonus = 0, spellSystem = null) {
  const bonus = (spellSystem?.rules?.contestIsAttack && actor ? computeSpellAttackBonus(spellSystem, actor) : computeSavingThrowBonusSum(save, actor)) + dcBonus;
  const roll = await new Roll(`1d20 + ${bonus}`, actor?.getRollData()).evaluate();
  return { roll, total: roll.total };
}

/**
 * Render one saving throw as a clickable button carrying enough data
 * (item UUID + index) for rollSavingThrowFromChat to resolve it later,
 * whenever anyone clicks it - including the Überladen (Overcharge) count
 * this cast used (already DC-baked-in below, but also stashed on the
 * button so a later click reproduces the exact same DC rather than
 * recomputing off the item's current state).
 *
 * A "Wettstreit" (contest) saving throw (save.contest) has no fixed DC at
 * all - instead the caster's own d20 roll happens right here (see
 * rollContestCasterRoll), is shown inline, and its total is stashed on the
 * button so whoever clicks it later rolls their own d20 + bonus against
 * that fixed roll instead of a DC.
 * @param {object} save    An entry from SKSKSpell#savingThrows.
 * @param {number} index   Its index into savingThrows.
 * @param {Item} item      The spell item (owned by the caster).
 * @param {number} [overchargeCount=0]
 * @param {number} [dcBonus=0]   DC change from paid extra-cost steps.
 * @return {Promise<string>}
 */
async function renderSavingThrowButton(save, index, item, overchargeCount = 0, dcBonus = 0) {
  const label = save.label || game.i18n.format('SKSK.Spell.SavingThrow.Numbered', { number: index + 1 });
  if (save.contest) {
    const casterRoll = await rollContestCasterRoll(save, item.actor, dcBonus, item.system);
    const rollHTML = await casterRoll.roll.render();
    return `<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.ContestCasterRoll', { label })}</div>${rollHTML}
    <button type="button" class="sksk-roll-save" data-action="rollSavingThrow"
      data-item-uuid="${item.uuid}" data-save-index="${index}" data-overcharge="${overchargeCount}" data-dc-bonus="${dcBonus}" data-variants="${variantAttribute(item)}" data-contest-total="${casterRoll.total}">
      ${game.i18n.format('SKSK.Spell.Roll.ContestButton', { label, total: casterRoll.total })}
    </button>`;
  }
  const dc = computeSavingThrowValue(save, item.actor, overchargeCount, dcBonus, item.system);
  return `<button type="button" class="sksk-roll-save" data-action="rollSavingThrow"
    data-item-uuid="${item.uuid}" data-save-index="${index}" data-overcharge="${overchargeCount}" data-dc-bonus="${dcBonus}" data-variants="${variantAttribute(item)}">
    ${label} (DC ${dc})
  </button>`;
}

/** Vaporisieren in the heat: one AP less per 10 °C above 40 (on the stand-in of the cast). */
function withVapour(castItem) {
  if (!castItem.system.rules?.vapourHeat || !castItem.actor) return castItem;
  const steps = vapourSteps(temperatureOf(castItem.actor));
  if (!steps) return castItem;
  const system = castItem.system.toObject ? castItem.system.toObject() : foundry.utils.deepClone(castItem.system);
  system.rules.apCutFinal = (system.rules.apCutFinal ?? 0) + steps;
  return new Proxy(castItem, {
    get(target, prop) {
      if (prop === 'system') return system;
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

/**
 * Post a spell's chat card (own helper so both an immediate cast and a
 * later payoff - see handlePendingSpellTurnStart - share the exact same
 * message shape).
 * @param {Item} item
 * @param {string[]} parts
 * @return {Promise<ChatMessage>}
 */
async function postSpellChatCard(item, parts, flavor = item.name) {
  parts = [...parts, renderSpellResourceActionButtons(item)];
  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor: item.actor }),
    flavor,
    content: `<div class="sksk-chat-card sksk-spell-card">${parts.join('')}</div>`,
  };
  ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
  return ChatMessage.create(messageData);
}

/** The damage of a save missed by so many points (data/spell.mjs#rules.marginDamage), with the caster's bonuses. */
async function rollMarginDamage(item, margin, overchargeCount = 0) {
  const [first] = item.system.damages ?? [];
  const dice = tierFormula(item.system.rules.marginDamage, margin);
  if (!first || !dice) return null;
  const bonus = item.actor ? computeDamageBonus(first, item.actor, item.system) : 0;
  const roll = await new Roll(bonus ? `${dice} + ${bonus}` : dice, item.actor?.getRollData() ?? {}).evaluate();
  const school = getSpellSchool(item.system);
  return {
    html: `<div class="sksk-roll-line">${game.i18n.format('SKSK.Dark.Margin', { margin, dice })}</div>${await roll.render()}`,
    entry: {
      damageType: first.damageType, amount: roll.total, ...(school ? { school } : {}), onSave: 'none',
      ...(item.system.rules.sizeFactors ? { sizeFactors: parseSizeFactors(item.system.rules.sizeFactors) } : {}),
    },
  };
}

/** A weapon spell's button: the extra damage (with the caster's scaling frozen in), reach and duration of this cast. */
function renderWeaponSpellButton(item, actor, damages, { overchargeCount, scaledOvercharge, oc }) {
  const system = item.system;
  const rules = system.rules ?? {};
  // A coating (Naturmagie) may have no damage of its own; what only counts against the poisoned is kept apart.
  const rows = damages.filter(damage => damage.trigger === 'enchant' && !damage.vsPoisoned && !(damage.woundSteps > 0));
  // Blutreißerwaffe: so much more per started 10 of the target's Wound value, counted when the hit lands.
  const wounding = damages.find(damage => damage.trigger === 'enchant' && damage.woundSteps > 0);
  const woundBonus = wounding ? { step: wounding.woundSteps, per: Math.floor(evaluateResourceFormula(wounding.formula, actor)) } : null;
  if (!rows.length && !rules.coat) return '';
  const vsRows = damages.filter(damage => damage.trigger === 'enchant' && damage.vsPoisoned);
  const extra = scaledOvercharge > 0 ? evaluateResourceFormula(oc.bonusFormula, actor) * scaledOvercharge : 0;
  const [first] = rows;
  const formula = rows.map(damage => {
    const bonus = computeDamageBonus(damage, actor, system) + extra;
    return `${damage.formula}${bonus ? ` + ${bonus}` : ''}`;
  }).join(' + ');
  const level = system.magicSchool ? getActorSkillLevel(actor, system.magicSchool) : 0;
  const save = system.savingThrows?.[0];
  // Sturmklinge: every hit asks the spell's save.
  const struck = rules.enchantSave && save ? (system.statusEffects ?? []).find(entry => entry.trigger === 'save' && entry.statusId) : null;
  const hitSave = struck ? {
    name: item.name, attribute: Object.keys(save.testAttributes ?? {}).find(key => save.testAttributes[key]) ?? 'con',
    dc: computeSavingThrowValue(save, actor, overchargeCount, 0, system), status: struck.statusId, stacks: struck.stacks || 1,
  } : null;
  const reach = Math.max(0, ...(system.ranges ?? []).map(range => range.distance ?? 0));
  const coat = rules.coat ? {
    kind: rules.coat, poison: rules.coat === 'poison' ? rules.poison : '', name: item.name, img: item.img, itemUuid: item.uuid, casterUuid: actor.uuid,
    label: save?.label || item.name, dc: save ? computeSavingThrowValue(save, actor, overchargeCount, 0, system) : 0,
    vsFormula: vsRows.map(damage => damage.formula).join(' + '),
  } : null;
  return renderEnchantButton({
    itemUuid: item.uuid, name: item.name, img: item.img, formula: first ? `${formula}[${first.damageType}]` : '', damageType: first?.damageType ?? '',
    ...(coat ? { coat } : {}),
    ...(hitSave ? { hitSave } : {}),
    ...(rules.arcDistance > 0 ? { arc: rules.arcDistance } : {}),
    ...(rules.weaponJumps ? { jumpRange: reach, casterUuid: actor.uuid } : {}),
    minutes: (rules.enchantMinutes || 1) + (rules.enchantOverchargeMinutes || 0) * overchargeCount,
    rangePercent: (rules.enchantRangePercent || 0) * level, rangeMin: (rules.enchantRangeMin || 0) * level,
    bodyPercent: rules.enchantBodyPercent || 0, healCut: rules.healCut || 0,
    ...(woundBonus ? { woundBonus } : {}),
    ...(rules.enchantInflicts ? { inflicts: rules.enchantInflicts } : {}), ...(rules.enchantLocks ? { locks: true } : {}),
    ...(rules.enchantMundane ? { mundane: true } : {}),
    ...(rules.enchantAttribute ? { attribute: rules.enchantAttribute } : {}),
    ...(rules.enchantMaterials ? { materials: rules.enchantMaterials } : {}),
    ...(rules.enchantMana ? { manaPerHit: rules.enchantMana } : {}),
    heavyBonus: rules.heavyArmorBonus ? Math.max(0, Math.floor(evaluateResourceFormula(rules.heavyArmorBonus, actor))) : 0,
    onHit: (system.statusEffects ?? []).some(entry => entry.trigger === 'save' && entry.statusId === 'cauterization'),
    hitBonus: rules.enchantHit ? Math.max(0, Math.floor(evaluateResourceFormula(rules.enchantHit, actor))) : 0,
    firstStrike: !!rules.enchantFirstStrike,
    ...maxLifeCurseOf(item),
  });
}

/** Dämonische Waffe ("dark:100:60"): what of the damage also takes maximum Life as a curse. */
function maxLifeCurseOf(item) {
  const [damageType, breakMana, redirectMana] = String(item.system.rules?.maxLifeCurse ?? '').split(':');
  if (!damageType) return {};
  return { maxLifeCurse: { damageType, breakMana: Number(breakMana) || 0, redirectMana: Number(redirectMana) || 0, spellUuid: item.uuid, name: item.name, img: item.img } };
}

/**
 * The card of a spell's action (data/spell.mjs#actions): its damage and saving throw, with what the cast was made with.
 * @param {Item} item
 * @param {number} index
 * @param {object} cast   Noted at cast time.
 * @param {string} paid   The line about the AP paid.
 */
export async function postSpellActionCard(realItem, index, cast = {}, paid = '') {
  // The variants of the cast hold for its actions as well (Ladung, natural storm).
  const item = createVariantItem(realItem, cast.variants ?? []);
  const actor = item.actor;
  const system = item.system;
  const action = system.actions?.[index];
  if (!action) return;
  const { overcharge = 0, element = null, extraCostTier = 0, extraCostCounts = [], variableMana = null } = cast;
  const oc = getCastOverchargeSettings(system, actor, !!system.castingMethods?.ritual);
  const school = system.spellType === 'systemless' ? null : getSpellSchool(system);
  const flags = actor && !isAbilitySpellCopy(item) ? { reflectable: true, ...(school ? { school } : {}) } : {};
  if (actor) Object.assign(flags, castTags(item));
  const parts = [formatRollCardHeading(`${item.name}: ${action.label}`)];
  if (paid) parts.push(`<div class="sksk-roll-line">${paid}</div>`);
  if (action.note) parts.push(`<div class="sksk-roll-line">${foundry.utils.escapeHTML(action.note)}</div>`);
  // "@moved": how far the area was dragged (Feuerwand).
  const rows = resolveSpellDamages(system.damages, element, system).filter(damage => damage.trigger === 'action' && (damage.actionIndex ?? 0) === index)
    .map(damage => ({ ...damage, formula: String(damage.formula ?? '').replaceAll('@moved', String(cast.moved ?? 0)) }));
  const entries = [];
  // Eldritch-Hagel: every ray of the volley is rolled and applied on its own.
  const rays = rows.length ? await rollRayCount(system, { extraCostTier, extraCostCounts }) : null;
  if (rays) parts.push(rays.html);
  for (let ray = 1; ray <= (rays ? rays.count : 1); ray++) {
    const own = [];
    if (rays) parts.push(`<div class="sksk-multicast-heading">${game.i18n.format('SKSK.Chaos.Ray', { number: ray })}</div>`);
    for (const damage of rows) {
      const { html, entry } = await renderDamageRoll(damage, actor, overcharge, system, null, {
        name: item.name, uuid: item.uuid, mana: variableMana ?? system.manaCost ?? 0,
      }, oc);
      parts.push(html);
      own.push({ ...entry, ...flags, onSave: damage.onSave ?? 'none' });
    }
    if (rays) parts.push(renderApplyDamageButton(actor, own.map(({ onSave, ...entry }) => entry), null, null));
    else entries.push(...own);
  }
  const saveIndex = action.savingThrowIndex;
  if (saveIndex !== null && saveIndex !== undefined && system.savingThrows?.[saveIndex]) {
    if (entries.length) parts.push(renderApplyDamageButton(actor, entriesForSave(entries, false), null, null, null, 0, saveIndex));
    const extra = entries.length ? ` data-damage="${encodeURIComponent(JSON.stringify(entries))}"` : '';
    parts.push(await renderSpellEffectSaveButtonHTML(item, saveIndex, 0, cast.dcBonus?.[saveIndex] ?? 0, extraCostTier, extraCostCounts, element, extra));
  } else if (entries.length) {
    parts.push(renderApplyDamageButton(actor, entries.map(({ onSave, ...entry }) => entry), null, null));
  }
  return postSpellChatCard(item, parts, `${item.name}: ${action.label}`);
}

/**
 * Render every effect part of a spell - any attack rolls (and the damage
 * tied to each), any saving throws to request (and the damage/status
 * effects tied to them), and any unconditional damage/status effects.
 * Split out from rollSpellItem so a spell whose AP cost couldn't be fully
 * paid at cast time (see rollSpellItem/handlePendingSpellTurnStart) can
 * defer this until the debt is paid off, instead of the spell taking
 * effect the instant it's cast. This is also the single place shared by
 * every resolution path (immediate cast, AP-debt payoff, "minutes"-unit
 * rounds payoff), so a "Ritual" casting-method spell's own Ritualism
 * "hours spent" FP (see helpers/spells.mjs#computeRitualHours) is granted
 * right here - only once the spell actually resolves, never at commit
 * time, and never for one cancelled by a Concentration break first.
 *
 * Überladen (Overcharge)'s effect scaling (saving throw DC, ranges,
 * damage) is applied here too, gated by the spell's own
 * overchargeAutoEffects switch - "effectiveOvercharge" is overchargeCount
 * with that switch respected (zeroed out when it's off), while the raw
 * overchargeCount (unconditional) still drives the always-shown "Überladen
 * (×N)" marker, since the AP/Mana cost was paid either way.
 *
 * A primed Technique (helpers/technique-rolls.mjs) is consumed here too -
 * this is the one place shared by every resolution path, matching "the
 * spell's effect actually happening" rather than "cast" (a deferred spell
 * only consumes it once its AP debt/ritual minutes are paid off, not at the
 * initial cast). Its own styleAttackBonus (from any active same-Kampfstil
 * stand) applies to every attack roll this cast makes; its own attackBonus
 * payload (if any) applies once, to the first damage roll actually rolled
 * (attack-triggered first, else save-triggered, else unconditional).
 * @param {Item} item   The spell item.
 * @param {number} [overchargeCount=0]
 * @param {number[]} [extraCostCounts=[]]   Repeat count per extra-cost
 *   step (see helpers/spells.mjs#normalizeExtraCostCounts).
 * @param {number|null} [variableMana=null]   Base Mana chosen for a "?"
 *   cost spell (scales its ranges, see helpers/spells.mjs#computeEffectiveRanges).
 * @param {number} [extraCostTier=0]   Which "Es kann mehr Mana gezahlt
 *   werden" tier was paid (see data/spell.mjs#extraManaCosts) - gates any
 *   damages entry whose trigger is "extraCost" (see the "extraCost" damage
 *   loop below), independent of overchargeAutoEffects.
 * @param {number} [manaPaid=0]   The Mana the cast cost (resource triggers of the attack roll can refund it).
 * @return {Promise<string[]>}
 */
async function renderSpellEffectParts(item, overchargeCount = 0, extraCostTier = 0, extraCostCounts = [], variableMana = null, element = null, manaPaid = 0, paidOvercharge = null, ritualCast = false, lineNumber = 1, attackOnly = false) {
  const actor = item.actor;
  const system = item.system;
  const parts = [];
  const rules = system.rules ?? {};
  // Fire: entries of this cast are tagged, so that a cauterized Wound can take half of what reached the creature.
  const castId = foundry.utils.randomID();
  // Sturmschild: a new cast counts once, however often it strikes (helpers/stormShield.mjs).
  if (actor && lineNumber === 1 && !attackOnly) await markStormCast(item);
  let fireKey = `${item.uuid}|${castId}`;
  let fireRolled = 0;
  let areaRolled = 0;
  const cauterSaves = [...new Set((system.statusEffects ?? []).filter(entry => entry.trigger === 'save' && entry.statusId === 'cauterization').map(entry => entry.savingThrowIndex ?? 0))];
  // Several projectiles: the saves that stand with each attack (cauterization, or every one of the spell's effects).
  const projectileSaves = rules.savePerAttack
    ? [...new Set([...(system.statusEffects ?? []), ...(system.ongoing ?? [])].filter(entry => entry.trigger === 'save').map(entry => entry.savingThrowIndex ?? 0))]
    : cauterSaves;
  // Hexfluch: the attribute the target gets Disadvantage on.
  const attributeChoice = actor && rules.chooseAttribute && !attackOnly ? await promptAttribute(item) : '';
  // What the Death spells mark their damage with (helpers/damageApplication.mjs).
  const deathFlags = {
    ...(rules.pain ? { pain: true } : {}), ...(rules.livingOnly ? { livingOnly: true } : {}),
    ...(rules.drainOverflow ? { drainOverflow: true } : {}), ...(rules.doubleVsPlantsWater ? { doubleVsPlantsWater: true } : {}),
  };
  // A spell held by Concentration.
  if (actor && spellNeedsConcentration(system, actor) && !actor.system.concentrationBlocked) {
    if (getStatusStacks(actor, 'concentration') <= 0) await setStatusStacks(actor, 'concentration', 1);
    await noteConcentrationCast(actor, item);
  }
  // What the damage of this spell does to a Concentration.
  const concentrationRule = rules.concentrationDisadvantage || rules.concentrationAutoFail || rules.concentrationFailFormula || rules.breakConcentrationFormula
    ? { concentration: {
      ...(rules.concentrationDisadvantage ? { disadvantage: true } : {}), ...(rules.concentrationAutoFail ? { autoFail: true } : {}),
      ...(rules.concentrationFailFormula ? { formula: rules.concentrationFailFormula, type: rules.concentrationFailType } : {}),
      ...(rules.breakConcentrationFormula ? { breakFormula: rules.breakConcentrationFormula } : {}),
    } }
    : {};
  // Mächtige Rituale: a Ritual takes effect with the highest Überladung (its cost was only the chosen one).
  if ((ritualCast || system.castingMethods?.ritual) && (Number(actor?.system?.ritualMaxOvercharge) || 0) > 0) {
    overchargeCount = Math.max(overchargeCount, computeMaxOverchargeCount(actor));
    paidOvercharge = null;
    parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.RitualMaxOvercharge', { count: overchargeCount })}</div>`);
  }
  // The Damage entries with this cast's element filled in for "Gewähltes
  // Element" (see helpers/spells.mjs#resolveSpellDamages).
  // A Barrier entry (SPELL_BARRIER) is never attack- or save-gated: it is
  // granted unconditionally, or by a paid extra-cost step.
  // Verzögerte Explosion: attack, damage and saves only happen when it goes off (postBlastCard).
  const held = !!rules.blastDice && !item.blast;
  // A trap or Manaresonanz: damage, saves and Wounds come when the construct goes off (helpers/earthSpells.mjs).
  const triggered = !!CONSTRUCT_KINDS[rules.construct]?.trap || !!rules.resonator;
  let damages = resolveSpellDamages(system.damages, element, system)
    .map(damage => ((damage.damageType === SPELL_BARRIER || damage.damageType === SPELL_MANA_RESTORE) && !['extraCost', 'ongoing'].includes(damage.trigger)
      ? { ...damage, trigger: 'unconditional' } : damage))
    .filter(damage => !(held || triggered) || !['attack', 'save', 'unconditional'].includes(damage.trigger))
    // Kampfkunst: what an attack of the spell deals comes with the attack it is cast with (performStrike).
    .filter(damage => !(rules.strike && damage.trigger === 'attack'))
    // Dunkelspeerregen: its damage is rolled with each save (rules.marginDamage).
    .filter(damage => !(rules.marginDamage && damage.trigger === 'save'));
  // Heiliger Hammer: its dice come from the Life dice of the target.
  if (rules.lifeDiceCount > 0) {
    const dice = await lifeDiceOfTarget(item, rules.lifeDiceCount);
    if (dice) damages = damages.map(damage => (damage.trigger === 'attack' ? { ...damage, formula: dice } : damage));
  }
  // Tötungsfluch: the dice grow with the skill.
  if (rules.damageTiers && actor) {
    const dice = tierFormula(rules.damageTiers, getActorSkillLevel(actor, rules.tierSkill));
    damages = damages.map((damage, index) => (index === 0 && dice ? { ...damage, formula: dice } : damage));
  }
  // Natürlicher Strom: the next spell that fixes damage or healing at its cast (also for later ticks, areas,
  // constructs and weapons) takes twice as many dice.
  const stream = actor && !rules.doubleDiceNext && !attackOnly ? actor.effects.find(effect => effect.flags?.sksk?.doubleDice) : null;
  const doubles = damage => (['attack', 'save', 'unconditional', 'ongoing', 'action', 'enchant'].includes(damage.trigger)
    || (damage.trigger === 'extraCost' && extraCostTier >= (damage.extraCostIndex ?? 0) + 1))
    && ![SPELL_BARRIER, SPELL_MANA_RESTORE, SPELL_MANA_LOSS].includes(damage.damageType) && /d\d/.test(damage.formula);
  // The extra dice of this cast; null without the marker.
  const streamExtra = stream && damages.some(doubles) ? stream.flags.sksk.doubleDice.extra ?? 0 : null;
  const streamed = list => (streamExtra === null ? list
    : list.map(damage => (doubles(damage) ? { ...damage, formula: doubleDice(damage.formula, streamExtra) } : damage)));
  if (streamExtra !== null) {
    damages = streamed(damages);
    parts.push(`<div class="sksk-roll-line"><strong>${foundry.utils.escapeHTML(stream.name)}</strong> – ${game.i18n.localize('SKSK.Nature.DiceDoubled')}</div>`);
    await stream.delete();
  }
  // Light magic: what the damage of this spell does besides its amount (helpers/damageApplication.mjs).
  const lightFlags = {
    // Dark magic: large creatures, only some kinds of creatures, what a kill brings the caster.
    ...(rules.sizeFactors ? { sizeFactors: parseSizeFactors(rules.sizeFactors) } : {}),
    ...(rules.onlyCategories ? { onlyCategories: rules.onlyCategories.split(',').map(id => id.trim()).filter(Boolean) } : {}),
    ...(rules.killFpSkill ? { killFp: { skill: rules.killFpSkill, soulLevel: rules.killSoulLevel ?? 0, name: item.name } } : {}),
    ...(rules.weaknessPerStack > 1 ? { weaknessPerStack: rules.weaknessPerStack } : {}), ...(rules.targetAcShare > 0 ? { targetAcShare: rules.targetAcShare } : {}),
    ...(rules.statusBonus ? { statusBonus: rules.statusBonus } : {}), ...(rules.judgement ? { judgement: true } : {}),
    // Schneidender Ton: who dies of it is dearer to revive.
    ...(rules.reviveSurcharge > 0 ? { reviveSurcharge: rules.reviveSurcharge } : {}),
  };
  // This spell's own Überladen rules (data/spell.mjs#overcharge): the
  // DC/range/damage scaling only applies in "scaling" mode (and with the
  // auto-effects switch on) - in "extraAttack" mode each Überladung is one
  // more attack instead (see the attack section below).
  const oc = getCastOverchargeSettings(system, actor, ritualCast || !!system.castingMethods?.ritual);
  const effectiveOvercharge = system.overchargeAutoEffects !== false && oc.effect === 'scaling' ? overchargeCount : 0;
  // "extraAttack" spells may still raise DC and range per Überladung (Lufthammer).
  const rangeOvercharge = system.overchargeAutoEffects !== false && (oc.effect === 'scaling' || oc.keepDcRange) ? overchargeCount : 0;
  const ocDc = rangeOvercharge * oc.dcBonus + (item.blast?.overcharge >= 4 ? 4 : 0);
  // What the paid extra-cost steps change besides the cost: additional
  // attacks, saving-throw DCs (ranges: see the range line below).
  const castFx = computeExtraCostEffects(system, extraCostTier, extraCostCounts);
  // Wahrsagung: what was chosen at the cast (familiarity, questions) raises the DC of the saves.
  const chosen = item.getFlag?.('sksk', 'cast');
  if (chosen?.dc) (system.savingThrows ?? []).forEach((save, i) => { castFx.dcBonus[i] = (castFx.dcBonus[i] ?? 0) + chosen.dc; });
  // Wunsch: what the imitated school level adds to the DCs (the buttons work them out from the real spell).
  for (const [i, shift] of String(rules.dcShift ?? '').split(',').filter(Boolean).map(part => part.split(':').map(Number))) {
    if (shift > 0) castFx.dcBonus[i] = (castFx.dcBonus[i] ?? 0) + shift;
  }
  // Chaosfluch: the level of the best pair of opposed schools raises the DC.
  if (rules.dcDualSchool && actor) {
    const { level } = bestDualPair(skill => getActorSkillLevel(actor, skill));
    (system.savingThrows ?? []).forEach((save, i) => { castFx.dcBonus[i] = (castFx.dcBonus[i] ?? 0) + level; });
  }
  // Cast through another spell with a DC of its own (Blitzhagel).
  if (rules.castDc > 0) (system.savingThrows ?? []).forEach((save, i) => { castFx.dcBonus[i] = (castFx.dcBonus[i] ?? 0) + rules.castDc - (save.baseValue ?? 0); });
  // Damage entries only for casters with the skills (Testende Treffer).
  if (actor) damages = damages.filter(damage => !damage.requiresSkills || !missingRequirements(damage.requiresSkills, key => getActorSkillLevel(actor, key)).length);
  // Lebendreich: its attacks are those of its action, the cast itself makes none.
  const baseAttackCount = held || rules.strike || (rules.actionAttacks && !attackOnly) ? 0 : (system.attackRoll.enabled ? system.attackRoll.count : 0) + castFx.extraAttacks;
  // Only a spell that attacks at all gets the extra Überladungs-Angriffe.
  const overchargeAttackCount = oc.effect === 'extraAttack' && baseAttackCount > 0 ? overchargeCount : 0;
  const attackCount = baseAttackCount + overchargeAttackCount;
  // Sturmrufen: the attack comes with each bolt (an action), not with the cast.
  const attacksEnabled = attackCount > 0 && (attackOnly || !rules.noCastAttack);
  // A spell that is cast with an attack leaves the Technique to that attack (helpers/martialSpells.mjs).
  const technique = actor && !rules.strike ? await consumePrimedTechnique(actor, 'spell') : null;
  // Adlerauge: the next spell that attacks or harms hits by itself and deals the most its dice can.
  const primed = actor && (attacksEnabled || damages.some(damage => isHarmfulDamage(damage) && !['action', 'enchant'].includes(damage.trigger))) ? await consumePrimedAttack(actor, 'spell') : null;
  // A consumed Technique (Flare, Korona, Eklipse).
  const plan = technique?.plan ?? null;
  const autoHit = !!primed?.autoHit || !!plan?.autoHit;
  const maximize = !!primed?.maximize || !!plan?.maximize;
  if (primed) parts.push(primed.line);
  // An "effect" Technique's own saving-throw-gated apply button (if
  // configured) - independent of damage entirely, so rendered once here
  // regardless of which effect branch below actually fires.
  parts.push(renderTechniqueSavingThrowHTML(technique));
  let techniqueDamageApplied = false;
  // Consumed at most once, by whichever of the (up to 3) Apply-Damage
  // buttons below renders first - see renderApplyDamageButton's own
  // techniqueEffect param (helpers/damageApplication.mjs).
  let pendingTechniqueEffect = getTechniqueEffectPayload(technique);
  const takeTechniqueEffect = () => {
    const payload = pendingTechniqueEffect;
    pendingTechniqueEffect = null;
    return payload;
  };

  // Zusatzschaden from Active Effects (helpers/extraDamage.mjs): rolled once
  // per damage entry, as its own roll + entries.
  const usedEffects = new Set();
  const dealtTypes = new Set();
  let damageRolled = false;
  // The damage the cast itself rolled ("@rolled" in an after-effect).
  let rolledTotal = 0;
  const extraSchool = system.spellType === 'systemless' ? null : getSpellSchool(system);
  // Reflektierend (Reflective armor) only reflects the damage of real spells -
  // not that of an ability's effect spell (see helpers/abilitySpell.mjs).
  const reflectFlag = actor && !isAbilitySpellCopy(item) ? { reflectable: true } : {};
  // The spell's magic school rides on its damage entries (resource triggers with a schools filter, Blutmal).
  const schoolFlag = extraSchool && !isAbilitySpellCopy(item) ? { school: extraSchool } : {};
  // Lufthammer: more damage on a target close to the caster, checked when the damage is applied.
  const nearFlag = rules.nearBonus > 0 && rules.nearRange > 0 && actor ? { near: { metres: rules.nearRange, bonus: rules.nearBonus, casterUuid: actor.uuid } } : {};
  // Metal, grounding and Sturmschild: what the damage carries for who is hit.
  const tags = actor ? { ...castTags(item), ...(rules.immuneSwap ? { immuneSwap: rules.immuneSwap } : {}) } : {};
  if (rules.nearRange > 0 && rules.nearBonus > 0) parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.Near', { metres: rules.nearRange, bonus: rules.nearBonus })}</div>`);
  // What the conditions of an ability's attackBonus (Kinetiker Momentum) see for this spell's attack.
  const conditionalContext = (damageTypes = []) => {
    if (!actor) return null;
    const target = resolveClickDefender();
    return buildAttackContext({ attacker: actor, kind: 'spell', defender: target && target !== actor ? target : null, damageTypes, school: getSpellSchool(system) });
  };
  // Who was wounded before this cast (Blutdorn).
  const woundedAtCast = { wounded: [], unwounded: [] };
  for (const token of game.user.targets ?? []) {
    if (token.actor) woundedAtCast[woundValue(token.actor) > 0 ? 'wounded' : 'unwounded'].push(token.actor.uuid);
  }
  const rollDamageWithTechnique = async (damage) => {
    // "@steps": dice that grow with every paid extra-cost step (Höllische Zurückweisung).
    if (String(damage.formula).includes('@steps')) {
      const steps = normalizeExtraCostCounts(system, extraCostCounts).slice(0, extraCostTier).reduce((sum, times) => sum + times, 0);
      damage = { ...damage, formula: damage.formula.replaceAll('@steps', String(steps)) };
    }
    // A Barrier entry is no damage: no technique bonus, no extra damage, and
    // it does not count as "an attack/damage was rolled" for "Bis Nutzung".
    if (damage.damageType === SPELL_BARRIER) {
      const barrierRoll = await renderDamageRoll(damage, actor, effectiveOvercharge, system, null, {
        name: item.name, uuid: item.uuid,
        mana: system.manaCostVariable ? Math.max(0, Number(variableMana ?? system.variableManaPaid ?? 0) || 0) : (system.manaCost ?? 0),
      }, oc);
      return { html: barrierRoll.html, entry: barrierRoll.entry, extras: [] };
    }
    // A Mana restore entry is no damage either: no technique bonus, no extra damage.
    if (damage.damageType === SPELL_MANA_RESTORE || damage.damageType === SPELL_MANA_LOSS || damage.heal) {
      const restoreRoll = await renderDamageRoll(damage, actor, effectiveOvercharge, system, null, {
        name: item.name, uuid: item.uuid, mana: system.manaCostVariable ? Math.max(0, Number(variableMana ?? system.variableManaPaid ?? 0) || 0) : 0,
      }, oc);
      return { html: restoreRoll.html, entry: restoreRoll.entry, extras: [] };
    }
    const applyTech = technique && !techniqueDamageApplied;
    const { html, entry, reroll } = await renderDamageRoll(damage, actor, effectiveOvercharge, system, applyTech ? technique : null, null, oc, maximize);
    // Grüntalisman: part of the damage comes back to the caster.
    const drain = Math.max(system.drainPercent ?? 0, applyTech ? plan?.drain ?? 0 : 0);
    // "Already poisoned": counts only against who was poisoned before this cast (helpers/natureSpells.mjs).
    if (damage.vsPoisoned) entry.vsPoisoned = castId;
    // Blutmagie: nothing on the bloodless, only on who was wounded, once per started 10 of the Wound value.
    if (rules.needsBlood) entry.needsBlood = true;
    if (damage.onlyWounded) entry.onlyWounded = woundedAtCast;
    if (damage.woundSteps > 0) entry.woundSteps = damage.woundSteps;
    if (rules.inorganicFactor > 1) entry.inorganicFactor = rules.inorganicFactor;
    if (rules.sharedResistance) entry.resistTypes = [...new Set((system.damages ?? []).map(row => row.damageType))];
    if (rules.consumeSpell && rules.consumeBonus) {
      entry.consume = { spell: rules.consumeSpell, dice: rules.consumeBonus, heal: rules.consumeHeal ? evaluateResourceFormula(rules.consumeHeal, actor) : 0 };
    }
    Object.assign(entry, deathFlags, lightFlags, damage.trigger === 'attack' ? { attack: true } : {}, rules.killOnFail && damage.trigger === 'save' ? { skipIfKilled: true } : {},
      reflectFlag, schoolFlag, nearFlag, isHarmfulDamage(damage) ? { ...concentrationRule, ...tags } : {}, drain ? { drainPercent: drain } : {},
      rules.noHalfOnMiss && damage.trigger === 'attack' ? { hitOnly: true } : {},
      damage.negativeLifeShare ? { negativeLifeShare: damage.negativeLifeShare } : {}, damage.manaShare ? { manaShare: damage.manaShare } : {});
    let fullHTML = html;
    if (applyTech) {
      const adjusted = await applyTechniqueBonusDamage(entry.amount, technique, actor?.getRollData(), { maximize, damageType: entry.damageType });
      entry.amount = adjusted.total;
      techniqueDamageApplied = true;
      fullHTML = html + adjusted.line;
    }
    damageRolled = true;
    if (entry.damageType !== 'life') rolledTotal += entry.amount;
    if (damage.primaryOnly) entry.primaryOnly = true;
    else if (entry.damageType !== 'life') areaRolled += entry.amount;
    // What a cauterized Wound is measured by: the fire damage, for an acid spell that cauterizes the acid damage.
    if (entry.damageType === 'fire' || (entry.damageType === 'acid' && cauterSaves.length)) {
      fireRolled += entry.amount;
      entry.fireKey = fireKey;
      if (extraSchool === 'fire') entry.spellLevel = system.spellLevel ?? 0;
    }
    dealtTypes.add(entry.damageType);
    const extra = await rollExtraDamage(actor, { kind: 'spell', damageType: entry.damageType, school: extraSchool }, {
      entryFlags: { ...(system.ignoresBarrier ? { ignoresBarrier: true } : {}), ...reflectFlag, ...schoolFlag, ...deathFlags, ...tags }, used: usedEffects,
      attackContext: conditionalContext([entry.damageType]), maximize,
    });
    let planHTML = '';
    if (applyTech && plan) {
      finishEntries(plan, [entry, ...extra.entries], technique);
      const planDamage = await rollPlanDamage(actor, plan, entry.amount, entry.damageType, { maximize, entryFlags: { ...reflectFlag, ...schoolFlag } });
      planHTML = planDamage.html;
      extra.entries.push(...planDamage.entries);
    }
    return { html: fullHTML + extra.html + planHTML, entry, extras: extra.entries, reroll };
  };

  if (overchargeCount > 0) {
    parts.push(`<div class="sksk-roll-line"><strong>${game.i18n.format('SKSK.Spell.Roll.OverchargeActive', { count: overchargeCount })}</strong></div>`);
  }
  if (extraCostTier > 0) {
    const tierEntry = system.extraManaCosts?.[extraCostTier - 1];
    const tierLabel = tierEntry?.label || game.i18n.format('SKSK.Spell.ExtraManaCost.Numbered', { number: extraCostTier });
    const sum = computeExtraManaCostSum(system, extraCostTier, extraCostCounts);
    const used = normalizeExtraCostCounts(system, extraCostCounts);
    const repeated = (system.extraManaCosts ?? [])
      .map((entry, index) => ({ entry, index, count: used[index] }))
      .filter(({ index, count }) => index < extraCostTier && count > 1)
      .map(({ entry, index, count }) => `${entry.label || game.i18n.format('SKSK.Spell.ExtraManaCost.Numbered', { number: index + 1 })} ×${count}`);
    const fullLabel = repeated.length ? `${tierLabel} (${repeated.join(', ')})` : tierLabel;
    parts.push(`<div class="sksk-roll-line"><strong>${game.i18n.format('SKSK.Spell.Roll.ExtraCostActive', { label: fullLabel, amount: sum })}</strong></div>`);
  }
  if (rangeOvercharge > 0 && system.ranges?.length) {
    // The Elementarist ability's own Luft-Ladungen bonus (helpers/
    // elementalChargeEffects.mjs) applies on top of Überladen's own
    // percentage scaling, not before it.
    const airChargeBonus = actor ? getElementalAirRangeBonus(actor) : 0;
    const rangeLabel = computeOverchargedRanges(computeEffectiveRanges(system, extraCostTier, extraCostCounts, variableMana, actor), rangeOvercharge, oc)
      .map(r => formatRangeLabel(r, airChargeBonus))
      .join(', ');
    parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.OverchargeRanges', { ranges: rangeLabel })}</div>`);
  }
  // A free Überladung (Leerenmaid) does not lengthen the duration: only the paid ones do.
  const durationOvercharge = paidOvercharge ?? overchargeCount;
  if (durationOvercharge > 0 && oc.durationText) {
    parts.push(`<div class="sksk-roll-line"><strong>${game.i18n.localize('SKSK.Spell.Roll.OverchargeDuration')}:</strong> ${formatOverchargeDuration(oc.durationText, durationOvercharge)}</div>`);
  }

  const targets = targetCount(rules.targetLimit, rules.overchargeTargets, overchargeCount);
  if (targets > 0) parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.TargetCount', { count: targets })}</div>`);
  // What the temporary actions of this cast are rolled with later (helpers/spellActions.mjs).
  const cast = { overcharge: effectiveOvercharge, element, variableMana, dcBonus: Object.fromEntries((system.savingThrows ?? []).map((save, i) => [i, (castFx.dcBonus[i] ?? 0) + ocDc])), extraCostTier, extraCostCounts, variants: item.variantIndexes ?? [] };
  if (actor && lineNumber === 1 && (system.actions ?? []).some(action => action.where === 'temporary' && ['roll', 'attack', 'cast'].includes(action.kind))) {
    await item.setFlag?.('sksk', 'actionCast', cast);
  }

  if (actor && system.castingMethods?.ritual) {
    const hours = computeRitualHours(system);
    parts.push(formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'ritualism', 'ritualHour', hours)));
  }

  // 9. Angriffswurf, and its own attack-triggered damage right alongside
  // it (one Angriffswurf+Schaden+Apply-Damage group per iteration, for
  // multi-attack spells) - independent of any saving throws below, so a
  // spell may use both an attack roll and a save at once.
  if (attacksEnabled) {
    // A hurricane stops spells with a line or projectile as well - a warning, not a block.
    if (hasLineOrProjectile(system) && rangedBlocked(actor, 2)) {
      ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.RangedBlocked'));
      parts.push(`<div class="sksk-roll-line"><strong>${game.i18n.localize('SKSK.Spell.Roll.RangedBlocked')}</strong></div>`);
    }
    // Arkane Hand: its attack counts against the Armor Class with an attribute and the school.
    const comparison = rules.armorClassAttack ? 'armorClass' : 'magicResistance';
    const attackDamages = damages.filter(d => d.trigger === 'attack');
    // The dice of a direct hit (Feuerball) do not count for a critical hit.
    const damageDice = attackDamages.filter(damage => !damage.primaryOnly || attackDamages.every(other => other.primaryOnly)).map(damage => ({
      damageType: damage.damageType, dieSizes: getDamageDieSizes(damage.formula), ...(system.ignoresBarrier ? { ignoresBarrier: true } : {}),
      school: getSpellSchool(system), ...(manaPaid > 0 ? { manaPaid } : {}),
      // How far the spell reaches (Umleitung and Rückschritt, helpers/spaceSpells.mjs).
      spellRange: Math.max(0, ...(system.ranges ?? []).map(range => range.distance ?? 0)),
      // Nebel der Pestilenz: aimed spells without a projectile have their own keys (helpers/rollRecommendation.mjs).
      ...(!hasLineOrProjectile(system) && (system.ranges ?? []).some(range => range.indicator === 'targeted') ? { targetedSpell: true } : {}),
    }));
    // A spell attack without damage of its own (it extends an unarmed attack, Kampfkunst) still carries its school and
    // the Mana it cost to the attack roll's triggers (Kinetiker): a meta die without dice.
    if (!damageDice.length) damageDice.push({ damageType: '', dieSizes: [], meta: true, school: getSpellSchool(system), ...(manaPaid > 0 ? { manaPaid } : {}) });
    markAttackDice(plan, damageDice[0]);
    const ownBonus = () => (rules.armorClassAttack
      ? (actor.system.attributes?.[rules.attackAttribute]?.mod ?? 0) + getActorSkillLevel(actor, system.magicSchool)
        // What raises the attacks of spells counts for it too (Dualfokus).
        + (actor.system.magicSchoolAttackBonus?.[system.magicSchool] ?? 0) + (actor.system.spellAttackBonusAll ?? 0)
      : computeSpellAttackBonus(system, actor));
    const attackBonus = actor ? ownBonus() + (technique?.styleAttackBonus ?? 0) + (technique?.hitBonusAmount ?? 0)
      + computeConditionalHitBonus(actor, conditionalContext(attackDamages.map(damage => damage.damageType))) : 0;
    if (actor && !system.metaAutoHit && !autoHit) await consumeTargetHitBonus(actor, conditionalContext());
    // Heilig, Himmlische Projektile: each beam or projectile at its own target.
    const picks = rules.splitTargets && actor ? await assignTargets(item, attackCount) : null;
    // Elektrischer Stoß: of the targeted creatures only the nearest ones are struck.
    const nearest = rules.nearestTargets > 0 && actor ? sortActorsByDistance(actor, getOtherTargetedActors(actor)).slice(0, rules.nearestTargets) : null;
    if (nearest?.length) {
      parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Storm.Nearest', { names: nearest.map(target => foundry.utils.escapeHTML(target.name)).join(', ') })}</div>`);
    }
    // Who was attacked and hit, for what follows (jumps, the siege bolt); the roll mode chosen for the first target.
    const outcomes = [];
    const modes = new Map();
    const followed = rules.chainJumps > 0 || rules.siegeBolt || rules.hitApRefund > 0 ? { onOutcome: (defender, hit) => outcomes.push({ defender, hit }), modeMemory: modes } : {};
    const picked = number => ({ ...followed, ...(picks ? { targets: [picks[number - 1]].filter(Boolean) } : nearest ? { targets: nearest } : {}) });
    for (let i = 1; i <= attackCount; i++) {
      // Hasserfüllte Macht (Gezielter/Maximaler Hass): no attack roll, the spell hits.
      if (system.metaAutoHit || autoHit) {
        parts.push(`<div class="sksk-roll-line"><strong>${game.i18n.format(system.metaAutoHit ? 'SKSK.Metamagic.Hateful.AutoHit' : 'SKSK.PrimedAttack.SpellHits', { number: i })}</strong></div>`);
        const autoEntries = [];
        const autoRerolls = [];
        for (const damage of attackDamages) {
          const { html, entry, extras, reroll } = await rollDamageWithTechnique(damage);
          if (reroll) autoRerolls.push({ ...reroll, partIndex: parts.length });
          parts.push(html);
          autoEntries.push(entry, ...extras);
        }
        const autoTechnique = takeTechniqueEffect();
        const autoButtonIndex = parts.length;
        parts.push(renderApplyDamageButton(actor, autoEntries, null, autoTechnique, comparison));
        if (actor) {
          const autoHTML = await autoResolveAttackForTargets(null, comparison, actor, {
            damageEntries: autoEntries, damageDice, killSkillKey: null, techniqueItemUuid: autoTechnique?.itemUuid ?? null,
            isArea: isAreaSpell(system), lineProjectile: hasLineOrProjectile(system), autoHit: true, rerolls: autoRerolls, ...picked(i),
          });
          if (autoHTML) {
            for (const spec of autoRerolls) parts[spec.partIndex] = applyAutoRerollToBlock(parts[spec.partIndex], spec);
            if (autoRerolls.some(spec => spec.noteHTML)) parts[autoButtonIndex] = renderApplyDamageButton(actor, autoEntries, null, autoTechnique, comparison);
            parts[autoButtonIndex] = greyOutManualEvalButtons(parts[autoButtonIndex]);
            parts.push(autoHTML);
          }
        }
        continue;
      }
      // Gottes Hammer: for the first attack of the cast, on its own copy of the damage dice.
      const attackDice = damageDice.map(die => ({ ...die }));
      const strike = await takeSpellFaithStrike(actor, item);
      if (strike) {
        applyFaithStrike(attackDice, strike, false);
        parts.push(strike.line);
      }
      const rollBonus = attackBonus + (strike?.attackBonus ?? 0);
      const rolls = await rollAttackPair(rollBonus, actor);
      // The attacks an Überladung adds come last and give no FP.
      const isOverchargeAttack = i > baseAttackCount;
      const rendered = await renderAttackPairHTML(rolls, comparison, actor, {
        damageDice: attackDice, bonus: rollBonus, noFp: isOverchargeAttack, isArea: isAreaSpell(system), lineProjectile: hasLineOrProjectile(system),
        label: isOverchargeAttack
          ? game.i18n.format('SKSK.Spell.Roll.OverchargeAttack', { number: i - baseAttackCount })
          : game.i18n.format('SKSK.Spell.Roll.Attack', { number: i }),
        // Every spell's own attack bonus always includes its Willpower
        // modifier (see computeSpellAttackBonus above), regardless of
        // spellType - so "wil" is the one attribute a Spell-Angriffswurf's
        // own Attribute-Reroll icon ever needs to check.
        attributeKeys: [rules.armorClassAttack && rules.attackAttribute ? rules.attackAttribute : 'wil'],
      });
      const attackBlockIndex = parts.length;
      parts.push(rendered);
      // Grausame Hand: what follows the attack roll is its own (helpers/fireSpells.mjs).
      if (rules.cruelHand) {
        parts.push(renderCruelHandButton(item, rolls));
        continue;
      }
      // Several projectiles: each is cauterized by its own fire.
      if (attackCount > 1) {
        fireKey = `${item.uuid}|${castId}-${i}`;
        fireRolled = 0;
      }

      const damageEntries = [];
      const attackRerolls = [];
      for (const damage of attackDamages) {
        const { html, entry, extras, reroll } = await rollDamageWithTechnique(damage);
        if (reroll) attackRerolls.push({ ...reroll, partIndex: parts.length });
        parts.push(html);
        damageEntries.push(entry, ...extras);
      }
      const strikeDamage = strike ? await rollFaithStrikeDamage(strike, damageEntries, { maximize }) : null;
      if (strikeDamage) {
        parts.push(strikeDamage.html);
        damageEntries.push(strikeDamage.entry);
      }
      const techniqueEffect = takeTechniqueEffect();
      const applyButtonIndex = parts.length;
      parts.push(renderApplyDamageButton(actor, damageEntries, null, techniqueEffect, comparison));
      // Feuerball: who only stands in the blast takes less than who was hit.
      const areaEntries = damageEntries.filter(entry => !entry.primaryOnly);
      if (areaEntries.length && areaEntries.length < damageEntries.length) {
        parts.push(`<div class="sksk-roll-line">${game.i18n.localize('SKSK.Fire.AreaDamage')}</div>`, renderApplyDamageButton(actor, areaEntries, null, null, comparison));
      }
      if (attackCount > 1) {
        // Säureprojektil: what a failed save leaves behind is measured by this projectile's own roll.
        const own = projectileSaves.length && (system.ongoing ?? []).some(entry => entry.trigger === 'save')
          ? buildOngoingPayloads(item, {
            damages: streamed(resolveSpellDamages(system.damages, element, system)), overcharge: effectiveOvercharge, extraCostTier, extraCostCounts,
            dcBonus: Object.fromEntries((system.savingThrows ?? []).map((save, at) => [at, (castFx.dcBonus[at] ?? 0) + ocDc])),
            rolled: damageEntries.reduce((sum, entry) => sum + (entry.amount ?? 0), 0),
          }) : [];
        for (const index of projectileSaves) {
          parts.push(await renderSpellEffectSaveButtonHTML(item, index, 0, (castFx.dcBonus[index] ?? 0) + ocDc, extraCostTier, extraCostCounts, element,
            `${ongoingAttribute(own.filter(payload => payload.trigger === 'save' && payload.savingThrowIndex === index))} data-cast="${castId}-${i}" data-fire-damage="${fireRolled}"`));
        }
      }

      // Convenience: if the user has one or more OTHER tokens targeted,
      // resolve this attack against every one of them right away, no
      // manual Evaluate/Apply Damage click needed - see helpers/
      // attackRolls.mjs#autoResolveAttackForTargets. Unlike weapon/Martial
      // Arts attacks, a spell that misses still deals half this damage
      // (rounded up) unless the target's own Verbesserte Magieresistenz
      // switch is on - see that function's own doc comment. The manual
      // buttons above stay in place either way, just visually dimmed once
      // this actually did something.
      if (actor) {
        const autoResolveHTML = await autoResolveAttackForTargets(rolls, comparison, actor, {
          damageEntries, damageDice: attackDice, killSkillKey: null, techniqueItemUuid: techniqueEffect?.itemUuid ?? null, noFp: isOverchargeAttack, isArea: isAreaSpell(system), lineProjectile: hasLineOrProjectile(system), rerolls: attackRerolls, ...picked(i),
        });
        if (autoResolveHTML) {
          parts[attackBlockIndex] = stripRerollButton(greyOutManualEvalButtons(parts[attackBlockIndex]));
          for (const spec of attackRerolls) parts[spec.partIndex] = applyAutoRerollToBlock(parts[spec.partIndex], spec);
          if (attackRerolls.some(spec => spec.noteHTML)) parts[applyButtonIndex] = renderApplyDamageButton(actor, damageEntries, null, techniqueEffect, comparison);
          parts[applyButtonIndex] = greyOutManualEvalButtons(parts[applyButtonIndex]);
          parts.push(autoResolveHTML);
        }
      }
    }
    // Kettenblitz, Ionisierender Funken: the further jumps, each with an attack of its own.
    if (actor && rules.chainJumps > 0) {
      const mode = [...modes.values()][0] ?? 'neutral';
      const strikeNext = async (defender, number) => {
        const dice = chainDice(rules.chainDice, number);
        const rolls = await rollAttackPair(attackBonus, actor);
        const html = [await renderAttackPairHTML(rolls, comparison, actor, {
          damageDice, bonus: attackBonus, noFp: true, lineProjectile: hasLineOrProjectile(system), attributeKeys: ['wil'],
          label: game.i18n.format('SKSK.Spell.Roll.Attack', { number }),
        })];
        const entries = [];
        for (const damage of attackDamages) {
          const rolled = await rollDamageWithTechnique(dice ? { ...damage, formula: dice } : damage);
          html.push(rolled.html);
          entries.push(rolled.entry, ...rolled.extras);
        }
        let hit = false;
        const resolved = await autoResolveAttackForTargets(rolls, comparison, actor, {
          damageEntries: entries, damageDice, killSkillKey: null, noFp: true, lineProjectile: hasLineOrProjectile(system), targets: [defender],
          modeMemory: { get: () => mode, set: () => {} }, onOutcome: (target, wasHit) => { hit = wasHit; },
        });
        if (resolved) html.push(resolved);
        if (hit) {
          // The saves and marks of the spell for the creature that was jumped to.
          for (const status of (system.statusEffects ?? []).filter(entry => entry.trigger === 'save' && entry.statusId)) {
            html.push(renderStatusSave(item, status, defender, ocDc + (castFx.dcBonus[status.savingThrowIndex ?? 0] ?? 0)));
          }
          if (spellHasEffectsForGroup(system, 'attack', extraCostTier)) {
            const data = { itemUuid: item.uuid, group: 'attack', defenderUuid: defender.uuid, extraCostTier, extraCostCounts, element, variants: item.variantIndexes ?? [], ongoing: [], casterUuid: actor.uuid };
            if (defender.isOwner) await postSpellEffect(data);
            else requestGmAction('applySpellEffect', data);
          }
        }
        return { html: html.join(''), hit };
      };
      parts.push(await runChain({ item, first: outcomes[0] ?? null, strike: strikeNext }));
    }
    if (rules.hitApRefund > 0) parts.marked = outcomes.some(outcome => outcome.hit);
    if (actor && rules.siegeBolt) parts.push(await siegeAfterAttack(item, outcomes, { overcharge: effectiveOvercharge, variants: item.variantIndexes ?? [] }));
  }

  // 10. Schaden - save-triggered damage, grouped by savingThrowIndex: rolled here, with one saving-throw button per
  // index above it (filled in below, once every direct damage of the cast is rolled) that applies effects and
  // after-effects and offers the full or half damage. A blank/null savingThrowIndex counts as 0.
  const saveIndexesWithDamage = attackOnly ? [] : [...new Set(
    damages.filter(d => d.trigger === 'save').map(d => d.savingThrowIndex ?? 0)
  )];
  const saveBlocks = new Map();
  for (const idx of saveIndexesWithDamage) {
    if (!system.savingThrows[idx] || !isSavingThrowActive(system, idx, extraCostTier)) continue;
    const slot = parts.push('') - 1;
    const rolledEntries = [];
    for (const damage of damages.filter(d => d.trigger === 'save' && (d.savingThrowIndex ?? 0) === idx)) {
      const { html, entry, extras } = await rollDamageWithTechnique(damage);
      parts.push(html);
      rolledEntries.push({ ...entry, onSave: damage.onSave ?? 'none' }, ...extras.map(extra => ({ ...extra, onSave: damage.onSave ?? 'none' })));
    }
    if (rules.killOnFail) rolledEntries.push({ damageType: 'kill', amount: 1, school: 'death', onSave: 'none' });
    const techniqueEffect = takeTechniqueEffect();
    saveBlocks.set(idx, { slot, entries: rolledEntries, techniqueEffect });
    parts.push(renderApplyDamageButton(actor, entriesForSave(rolledEntries, false), null, techniqueEffect, null, 0, idx));
  }

  const unconditionalDamageEntries = [];
  // Chaoswelle: its damage and save come with each of its waves (helpers/chaosAreas.mjs).
  const unconditional = damages.filter(d => !attackOnly && !rules.waveMetres && d.trigger === 'unconditional');
  // Eldritch: every ray is rolled and applied on its own.
  const rays = unconditional.length && !attackOnly ? await rollRayCount(system, { extraCostTier, extraCostCounts, overcharge: overchargeCount }) : null;
  if (rays) {
    parts.push(rays.html);
    for (let ray = 1; ray <= rays.count; ray++) {
      const entries = [];
      parts.push(`<div class="sksk-multicast-heading">${game.i18n.format('SKSK.Chaos.Ray', { number: ray })}</div>`);
      for (const damage of unconditional) {
        const { html, entry, extras } = await rollDamageWithTechnique(damage);
        parts.push(html);
        entries.push(entry, ...extras);
      }
      parts.push(renderApplyDamageButton(actor, entries, null, takeTechniqueEffect()));
    }
  }
  for (const damage of rays ? [] : unconditional) {
    const { html, entry, extras } = await rollDamageWithTechnique(damage);
    parts.push(html);
    unconditionalDamageEntries.push(entry, ...extras);
  }
  if (actor && rules.audience && !rules.song) parts.push(renderAudienceButton(item, unconditionalDamageEntries));
  else parts.push(renderApplyDamageButton(actor, unconditionalDamageEntries, null, takeTechniqueEffect()));
  // A share of the damage for everyone around the target (Gedankenstachel with Schatteninfusion).
  parts.push(renderSplashButton(item, rolledTotal));

  // 10b. "Es kann mehr Mana gezahlt werden" - damage entries whose trigger
  // is "extraCost" (see data/spell.mjs#damages.extraCostIndex), gated on
  // whichever tier was actually paid at cast time (extraCostTier) -
  // cumulative, so a higher paid tier also rolls every lower-indexed entry
  // (extraCostIndex 0 = tier 1, etc. - see computeExtraManaCostSum's own
  // identical cumulative slicing). Independent of overchargeAutoEffects -
  // the extra cost was paid either way, so its damage always applies.
  // An entry tied to a repeatable step ("kann mehrfach gewählt werden") is
  // rolled once per time that step was chosen - the damage scales with the
  // repeat count just like its Mana cost does.
  const extraCostDamageEntries = [];
  const usedExtraCounts = normalizeExtraCostCounts(system, extraCostCounts);
  for (const damage of damages.filter(d => d.trigger === 'extraCost' && extraCostTier >= (d.extraCostIndex ?? 0) + 1)) {
    const repeats = usedExtraCounts[damage.extraCostIndex ?? 0] ?? 1;
    for (let n = 1; n <= repeats; n++) {
      if (repeats > 1) {
        parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.ExtraCostRepeatRoll', { n, total: repeats })}</div>`);
      }
      const { html, entry, extras } = await rollDamageWithTechnique(damage);
      parts.push(html);
      extraCostDamageEntries.push(entry, ...extras);
    }
  }
  parts.push(renderApplyDamageButton(actor, extraCostDamageEntries, null, takeTechniqueEffect()));
  if (attackOnly) return parts;

  // What the after-effects do, frozen with this cast's values.
  const payloads = buildOngoingPayloads(item, {
    damages: streamed(resolveSpellDamages(system.damages, element, system)), overcharge: effectiveOvercharge,
    overchargePercent: oc.damagePercent, overchargeBonus: effectiveOvercharge > 0 ? evaluateResourceFormula(oc.bonusFormula, actor) * effectiveOvercharge : 0, dcBonus: Object.fromEntries((system.savingThrows ?? []).map((save, i) => [i, (castFx.dcBonus[i] ?? 0) + ocDc])),
    extraCostTier, extraCostCounts, rolled: rolledTotal, choice: attributeChoice,
  });
  // What a cauterized Wound of this cast is measured by.
  const cauterAttrs = ` data-cast="${castId}" data-fire-damage="${fireRolled}" data-boost="${effectiveOvercharge}"`;
  // A spell held by Concentration: losing it ends them.
  if (actor && payloads.some(payload => payload.data.concentration) && getStatusStacks(actor, 'concentration') <= 0) {
    await setStatusStacks(actor, 'concentration', 1);
  }

  // 11. Status/Foundry effects and after-effects tied to the attack roll - merged into one "Effekt anwenden" button,
  // separate from the attack's own Apply Damage button(s) above (only relevant if the spell has an attack roll).
  if (attacksEnabled) {
    parts.push(renderSpellEffectApplyButtonHTML(item, 'attack', extraCostTier, extraCostCounts, element, payloads, cauterAttrs));
  }

  // 12. One saving-throw button per savingThrowIndex that decides damage, effects or after-effects.
  const saveIndexes = new Set(saveBlocks.keys());
  // Entries gated on an extra-cost step that was not paid don't count.
  for (const [i, entry] of (system.statusEffects ?? []).entries()) {
    if (entry.trigger === 'save' && resolveSpellStatusStacks(system, i, extraCostTier, extraCostCounts) !== null) {
      saveIndexes.add(entry.savingThrowIndex ?? 0);
    }
  }
  for (const [i, entry] of (system.foundryEffects ?? []).entries()) {
    if (['save', 'saveSuccess'].includes(entry.trigger) && isSpellFoundryEffectActive(system, i, extraCostTier)) {
      saveIndexes.add(entry.savingThrowIndex ?? 0);
    }
  }
  for (const payload of payloads) if (payload.trigger === 'save') saveIndexes.add(payload.savingThrowIndex);
  // Dunkelspeerregen: the damage is rolled for each creature by how far it missed the save.
  if (rules.marginDamage) saveIndexes.add(0);
  // Dislokationswelle: its save decides whether the creature is moved.
  if (rules.forcedTeleport) saveIndexes.add(0);
  // Analyse: its save decides what the caster learns.
  if (rules.reveal === 'analysis') saveIndexes.add(0);
  const actionSaves = new Set((system.actions ?? []).map(action => action.savingThrowIndex).filter(index => index !== null && index !== undefined));
  for (const index of actionSaves) saveIndexes.delete(index);
  // Tod's Sense asks its save on a hit with the scythe, Rache der Toten has its own button.
  // Schwächendes Licht asks its save with the spell it empowers (below), not with its own cast.
  // Vergossenes Blut asks its save only when the Mana overflows (a button of its own).
  if (rules.scythe || rules.revenge || rules.cruelHand || rules.chainSeal || rules.d20Charges || rules.bloodExchange || triggered || chosen?.self) saveIndexes.clear();
  // A weapon spell that burns on every hit (Brennende Waffe) is saved against with the hit, not with the cast.
  if (damages.some(damage => damage.trigger === 'enchant')) for (const index of cauterSaves) saveIndexes.delete(index);
  // Sturmklinge: so is its save.
  if (rules.enchantSave) saveIndexes.delete(0);
  // The save of each projectile stands with its attack.
  if (attackCount > 1) for (const index of projectileSaves) saveIndexes.delete(index);
  if (saveIndexes.size && rules.saveAfterHit) parts.push(`<div class="sksk-roll-line">${game.i18n.localize('SKSK.DeathSpell.SaveAfterHit')}</div>`);
  for (const idx of saveIndexes) {
    if (!isSavingThrowActive(system, idx, extraCostTier)) continue;
    const block = saveBlocks.get(idx);
    const extra = ongoingAttribute(payloads.filter(payload => payload.trigger === 'save' && payload.savingThrowIndex === idx))
      + (block?.entries.length ? ` data-damage="${encodeURIComponent(JSON.stringify(block.entries))}"` : '')
      + (block?.techniqueEffect ? ` data-technique-item-uuid="${block.techniqueEffect.itemUuid}"` : '')
      + cauterAttrs;
    const html = await renderSpellEffectSaveButtonHTML(item, idx, 0, (castFx.dcBonus[idx] ?? 0) + ocDc, extraCostTier, extraCostCounts, element, extra);
    if (block) parts[block.slot] = `<div class="sksk-roll-saves">${html}</div>`;
    else parts.push(html);
  }

  // 12b. A saving throw an extra-cost step makes necessary, with no damage
  // or effect of its own tied to it: still shown as a plain save button.
  // Saves that only belong to an after-effect are rolled with it.
  const repeatSaves = new Set((system.ongoing ?? []).filter(entry => entry.repeatSave !== 'none' || entry.washApCost > 0).map(entry => entry.repeatSaveIndex));
  // Elektrisches Feld: the second save of an after-effect is rolled with it as well.
  for (const entry of system.ongoing ?? []) if (entry.followStatus && entry.followSaveIndex !== null) repeatSaves.add(entry.followSaveIndex);
  const decidesSomething = idx => [damages, system.statusEffects, system.foundryEffects, payloads].some(rows => (rows ?? [])
    .some(row => row.trigger === 'save' && (row.savingThrowIndex ?? 0) === idx));
  for (const [idx, save] of (system.savingThrows ?? []).entries()) {
    // A coating is saved against with the hit, a vortex by whoever casts in it - not with the cast.
    if (rules.scythe || rules.revenge || rules.cruelHand || rules.chainSeal || rules.d20Charges || rules.bloodExchange || rules.coat || rules.vortex || rules.ballLightning || rules.blinkLine || rules.thunderstorm || rules.siegeBolt || rules.waveMetres
      || held || triggered || chosen?.self) break;
    if (attackCount > 1 && projectileSaves.includes(idx)) continue;
    if (saveIndexes.has(idx) || repeatSaves.has(idx) || actionSaves.has(idx) || !isSavingThrowActive(system, idx, extraCostTier)) continue;
    // A save that decides an effect only a paid step brings has no button without that step.
    if ((save.extraCostIndex === null || save.extraCostIndex === undefined) && decidesSomething(idx)) continue;
    parts.push(`<div class="sksk-roll-saves">${await renderSavingThrowButton(save, idx, item, 0, (castFx.dcBonus[idx] ?? 0) + ocDc)}</div>`);
  }

  // Schwächendes Licht: a creature hit by the empowered spell saves against it.
  const weakener = actor && rules.weakenNext ? actor.items.find(other => other.type === 'spell' && other.system.rules?.d20Charges) : null;
  if (weakener) {
    // At most 2 on Life magic and Aether damage.
    const capped = extraSchool === 'life' || damages.some(damage => damage.damageType === 'aether');
    await weakener.setFlag('sksk', 'chargeCap', capped ? 2 : 0);
    parts.push(`<div class="sksk-roll-line"><strong>${foundry.utils.escapeHTML(weakener.name)}</strong></div>`, await renderSpellEffectSaveButtonHTML(weakener, 0));
  }

  // Blutmagie: what the cast itself does (helpers/bloodSpells.mjs).
  if (actor && lineNumber === 1 && !attackOnly && !isAbilitySpellCopy(item)) {
    parts.push(await runBloodCast(item, actor, item.getFlag?.('sksk', 'bloodCast') ?? null));
    if (item.getFlag?.('sksk', 'bloodCast')) await item.setFlag('sksk', 'bloodCast', null);
  }

  // 13. Status/Foundry effects and after-effects applied unconditionally - those of a spell on its caster by themselves.
  if (actor && rules.song) {
    if (lineNumber === 1) {
      parts.push(await castSong(item, { overcharge: overchargeCount, paidOvercharge: paidOvercharge ?? overchargeCount, variableMana, payloads }));
    }
  } else if (actor && rules.selfEffects) parts.push(await applySpellEffectGroup(item.uuid, 'unconditional', null, actor, extraCostTier, extraCostCounts, element, item.variantIndexes ?? [], { cauter: { overcharge: effectiveOvercharge } }));
  // (Drachenblut and Brennendes Blut put theirs on by themselves.)
  else if (!rules.dragonBlood && !rules.burningBlood) parts.push(renderSpellEffectApplyButtonHTML(item, 'unconditional', extraCostTier, extraCostCounts, element, payloads, cauterAttrs));
  // Natürlicher Strom: it waits on its caster for the next spell (one extra die per Überladung).
  if (actor && rules.doubleDiceNext) {
    const old = actor.effects.filter(effect => effect.flags?.sksk?.doubleDice).map(effect => effect.id);
    if (old.length) await actor.deleteEmbeddedDocuments('ActiveEffect', old);
    await actor.createEmbeddedDocuments('ActiveEffect', [{ name: item.name, img: item.img, origin: item.uuid, flags: { sksk: { doubleDice: { extra: effectiveOvercharge } } } }]);
  }
  // Chaos-Käfig: how long it holds, and who goes in.
  if (actor && rules.cage) parts.push(await renderCageButton(item, { chosen: extraCostTier > 0 && rules.durationChoiceAp > 0 }));
  // Zweigling erschaffen: what comes and how many (no token yet).
  if (rules.summonName) {
    const plan = summonPlan(rules.summonSteps, overchargeCount, rules.summonSize);
    parts.push(`<div class="sksk-roll-line"><strong>${game.i18n.format('SKSK.Nature.Summon', {
      count: plan.count, name: foundry.utils.escapeHTML(rules.summonName), size: game.i18n.localize(CONFIG.SKSK.sizeCategories[plan.size] ?? plan.size),
    })}</strong></div>`);
  }
  // Vampirische Berührung: its damage rides on the unarmed attacks while it lasts.
  if (actor && rules.enchantSelf) await enchantCaster(item, actor, damages, { overcharge: effectiveOvercharge, extraCostTier, extraCostCounts });
  // Rache der Toten, the buttons of the other Death spells and the curse Verfluchte Magie holds ready.
  const revenge = actor && rules.revenge ? item.getFlag?.('sksk', 'revenge') : null;
  if (revenge) parts.push(renderRevengeButton(item, revenge.amount, fromUuidSync(revenge.targetUuid) ?? { name: '?' }));
  parts.push(renderDeathButtons(item, { steps: normalizeExtraCostCounts(system, extraCostCounts).slice(0, extraCostTier).reduce((sum, times) => sum + times, 0) }));
  if (actor && rules.cursedCast) {
    const picked = item.getFlag?.('sksk', 'cursedPick');
    const curse = picked ? actor.items.get(picked.curseId) : null;
    if (curse) {
      await actor.setFlag('sksk', 'cursedNext', picked);
      parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.DeathSpell.CursedReady', { curse: foundry.utils.escapeHTML(curse.name), ap: curse.system.apCost ?? 0 })}</div>`);
    }
  } else if (actor) parts.push(await renderCursedNext(item, actor, attacksEnabled || damageRolled || saveIndexes.size > 0));

  // 13b. What the spell does besides damage and statuses, and what it creates (helpers/spellTreatment.mjs).
  parts.push(renderTreatmentButton(item, {
    mana: variableMana ?? system.variableManaPaid ?? 0,
    extraTimes: normalizeExtraCostCounts(system, extraCostCounts).slice(0, extraCostTier).reduce((sum, times) => sum + times, 0),
  }));
  parts.push(await renderCreateButton(item, overchargeCount));
  parts.push(renderConjureButton(item), renderSimulacrumButtons(item), renderNapButton(item));
  if (actor) {
    parts.push(renderCardActions(item, cast), renderCheckButton(item), renderTransferButton(item));
    if (rules.chainSeal && system.savingThrows?.[0]) {
      parts.push(renderChainButton(item, {
        dc: computeSavingThrowValue(system.savingThrows[0], actor, 0, (castFx.dcBonus[0] ?? 0) + ocDc, system),
        mana: manaPaid || (system.manaCost ?? 0) + computeExtraManaCostSum(system, extraCostTier, extraCostCounts),
      }));
    }
    if (rules.lightJourney) parts.push(renderJourneyButton(item));
    if (rules.liftCurse) parts.push(renderLiftButton(item));
    parts.push(renderWeaponSpellButton(item, actor, damages, { overchargeCount, scaledOvercharge: effectiveOvercharge, oc }));
  }
  // Several lines (Schattendorn): each further one is placed and rolled on its own.
  const lineTotal = lineCount(rules.lines, overchargeCount);
  if (actor && lineNumber < lineTotal) {
    parts.push(renderLineButton(item, { overcharge: overchargeCount, extraCostTier, extraCostCounts, variableMana, element, ritualCast, line: lineNumber + 1 }, lineTotal));
  }

  // 14. The area on the map (helpers/spellArea.mjs): a template that targets who is in it and carries the
  // after-effects of the area.
  if (actor) {
    const ranges = computeOverchargedRanges(computeEffectiveRanges(system, extraCostTier, extraCostCounts, variableMana, actor), rangeOvercharge, oc);
    // rules.areaRange names the range of the template (Fackellicht: the heat, not the light).
    const area = (rules.areaRange > 0 ? ranges[rules.areaRange - 1] : null) ?? ranges.find(range => AREA_INDICATORS.includes(range.indicator));
    const heat = templateHeat(item, { rolled: areaRolled || rolledTotal, overcharge: overchargeCount });
    // A further line was placed before it was rolled.
    // An action with its own template (Luftspeer's explosion, the gust of Investitur) places it itself.
    const placedByConstruct = (rules.construct && rules.construct !== 'storm') || rules.resonator;
    // A coating goes on a weapon: there is nothing to place.
    if (area && area.distance > 0 && lineNumber === 1 && !placedByConstruct && !rules.coat && (rules.areaRange > 0 || !(system.actions ?? []).some(action => action.indicator))) {
      // A wall grows by every Überladung.
      const grown = (value, step) => (value ? value + (step ?? 0) * overchargeCount : value);
      // Verzögerte Explosion: from the first Überladung on the blast reaches 10 m further.
      const blastGrowth = rules.blastDice && overchargeCount > 0 ? 10 : 0;
      parts.push(renderAreaButton(item, {
        indicator: area.indicator, distance: grown(area.distance, rules.growLength) + blastGrowth + getElementalAirRangeBonus(actor),
        width: grown(area.width, rules.growWidth), payloads: payloads.filter(payload => payload.trigger === 'area'), heat,
        cast: { overcharge: overchargeCount, light: rules.lightRange > 0 ? ranges[rules.lightRange - 1]?.distance ?? 0 : 0, stream: streamExtra },
      }));
    }
    if (lineNumber === 1) {
      const reach = ranges.find(range => range.indicator === 'radius' || range.indicator === 'sphere')?.distance ?? 0;
      parts.push(await renderEarthButtons(item, { overcharge: overchargeCount, radius: reach, stream: streamExtra }));
    }
    // Brennende Kombination: the spell it changed can set its area on fire.
    for (const code of item.variantIndexes ?? []) {
      if (!isEnhancementCode(code)) continue;
      const source = resolveEnhancement(code)?.item;
      const radius = source?.system.rules?.burnRadius;
      if (!radius) continue;
      const burning = buildOngoingPayloads(source, { damages: resolveSpellDamages(source.system.damages, null, source.system) })
        .filter(payload => payload.trigger === 'area');
      parts.push(renderAreaButton(source, {
        indicator: 'radius', distance: radius, payloads: burning, heat: templateHeat(source), label: game.i18n.localize('SKSK.Fire.BurnButton'),
      }));
    }
  }

  // What the fire spells do on their own.
  if (actor && lineNumber === 1) {
    parts.push(await placeCastHeat(item, { rolled: areaRolled || rolledTotal, overcharge: overchargeCount }));
    if (rules.harvestRadius > 0) {
      const plan = await prepareHarvest(item, overchargeCount)
        ?? harvestPlan({ temperature: temperatureOf(actor), fireLevel: getActorSkillLevel(actor, 'fire'), overcharge: overchargeCount });
      if (plan.possible) parts.push(await doHarvest(item, plan, overchargeCount));
    }
    if (rules.climate > 0 && item.getFlag?.('sksk', 'climate')) parts.push(await doClimate(item, item.getFlag('sksk', 'climate')));
    if (rules.heatDraw > 0) parts.push(await markHeatDraw(item));
    if (rules.fireShield) parts.push(await castFireShield(item, overchargeCount));
    if (rules.stormShield > 0) parts.push(await castStormShield(item));
    const stormCast = { overcharge: effectiveOvercharge, variants: item.variantIndexes ?? [] };
    if (rules.ballLightning) parts.push(await castBall(item, stormCast));
    if (rules.blinkLine) parts.push(renderBlinkButtons(item, stormCast));
    if (rules.thunderstorm) parts.push(renderStrikeButton(item, stormCast));
    if (rules.sustainOnCast && !system.sustaining) await setSpellSustaining(item, true);
    if (rules.detect) await startDetection(item);
    // Dämonische Magie: the insight runs from here, the extra turn starts, the buttons of the soul spells.
    if (rules.insightDcs) await startInsight(item);
    if (rules.extraTurnMana > 0) parts.push(await startExtraTurn(item));
    parts.push(renderDemonButtons(item, { mana: system.manaCost ?? 0 }));
    parts.push(await divinationCastParts(item, { tier: extraCostTier }));
    if (rules.bindMana) parts.push(await bindMana(item, system.manaCost ?? 0));
    if (rules.vapourHeat) parts.push(await vapourCast(item));
    // Investitur des Feuers: the burning air around the caster moves with them.
    if (rules.selfAura > 0) await placeSelfAura(item, payloads.filter(payload => payload.trigger === 'area'), rules.selfAura);
    parts.push(await livingFlameAfterCast(item));
    parts.push(await timeCastParts(item, { overcharge: overchargeCount }));
  }

  // "Bis Nutzung": an effect this cast used (an attack/damage was rolled) is
  // removed now - see helpers/extraDamage.mjs#consumeUsedEffects.
  if (actor) {
    parts.push(await consumeUsedEffects(actor, {
      kind: 'spell', school: extraSchool, damageTypes: [...dealtTypes], rolled: attacksEnabled || damageRolled, attackRolled: attacksEnabled,
    }, usedEffects));
  }

  return parts;
}

/** Hexfluch: which attribute the cursed creature has Disadvantage on. */
async function promptAttribute(item) {
  const options = Object.entries(CONFIG.SKSK.attributes).map(([key, label]) => `<option value="${key}">${game.i18n.localize(label)}</option>`).join('');
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: foundry.utils.escapeHTML(item.name) },
    content: `<div class="form-group"><label>${game.i18n.localize('SKSK.DeathSpell.Attribute')}</label><select name="attribute">${options}</select></div>`,
    ok: { callback: (event, ok) => ok.form.elements.attribute.value },
    rejectClose: false,
  });
  return picked || 'str';
}

/** Vampirische Berührung: the damage of this cast, frozen, on the body of its caster. */
async function enchantCaster(item, actor, damages, { overcharge, extraCostTier, extraCostCounts }) {
  const system = item.system;
  const counts = normalizeExtraCostCounts(system, extraCostCounts);
  const terms = [];
  for (const damage of damages) {
    const paid = damage.trigger === 'extraCost' && extraCostTier >= (damage.extraCostIndex ?? 0) + 1;
    if (damage.trigger !== 'attack' && !paid) continue;
    const bonus = paid ? 0 : computeDamageBonus(damage, actor, system);
    for (let n = 0; n < (paid ? counts[damage.extraCostIndex ?? 0] || 1 : 1); n++) terms.push(bonus ? `${damage.formula} + ${bonus}` : damage.formula);
  }
  if (!terms.length) return;
  const rounds = (evaluateResourceFormula(system.ongoing?.[0]?.rounds || system.rules?.areaRounds || '5', actor) || 5) + overcharge;
  await putEnchant({
    targetUuid: actor.uuid, weaponId: null, itemUuid: item.uuid, name: item.name, img: item.img, formula: terms.join(' + '),
    damageType: damages.find(damage => damage.trigger === 'attack')?.damageType ?? 'death', rounds, bodyPercent: 100, drainPercent: system.drainPercent ?? 0,
  });
}

/** The curse Verfluchte Magie laid on the next spell: a button that applies it without a save. */
async function renderCursedNext(item, actor, harmful) {
  const picked = actor.getFlag('sksk', 'cursedNext');
  if (!picked || !harmful || ['life', 'light'].includes(getSpellSchool(item.system))) return '';
  const curse = actor.items.get(picked.curseId);
  await actor.unsetFlag('sksk', 'cursedNext');
  if (!curse) return '';
  const choice = curse.system.rules?.chooseAttribute ? await promptAttribute(curse) : '';
  const payloads = buildOngoingPayloads(curse, { damages: resolveSpellDamages(curse.system.damages, null, curse.system), choice })
    .map(payload => ({ ...payload, trigger: 'attack' }));
  return `<div class="sksk-roll-line">${game.i18n.format('SKSK.DeathSpell.CursedApply', { curse: foundry.utils.escapeHTML(curse.name) })}</div>`
    + renderSpellEffectApplyButtonHTML(curse, 'attack', 0, [], null, payloads);
}

/** A temporary action that attacks again with what the cast paid for (Vampirische Berührung). */
/**
 * Verzögerte Explosion goes off: attack, damage with the gathered dice and saves.
 * @param {Item} item
 * @param {{dice: string, rounds: number, overcharge: number}} blast
 */
export async function postBlastCard(item, blast) {
  const system = item.system.toObject();
  system.ranges = [];
  system.actions = [];
  system.castingMethods = { ...system.castingMethods, concentration: false };
  const [base] = system.damages;
  const gathered = String(blast.dice).match(/^\s*(\d+)d(\d+)\s*$/);
  if (base && gathered && blast.rounds > 0) {
    system.damages.push({ ...base, formula: `${Number(gathered[1]) * blast.rounds}d${gathered[2]}`, attributeBonuses: [], skillBonuses: [] });
  }
  const standIn = new Proxy(item, {
    get(target, prop) {
      if (prop === 'system') return system;
      if (prop === 'blast') return blast;
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const parts = [formatRollCardHeading(item.name), `<div class="sksk-roll-line">${game.i18n.format('SKSK.Fire.BlastGathered', { rounds: blast.rounds })}</div>`];
  parts.push(...await renderSpellEffectParts(standIn, 0, 0, [], null, null, 0, 0, false, 2));
  return postSpellChatCard(item, parts, item.name);
}

export async function postSpellAttackCard(realItem, cast = {}, paid = '', saveIndex = null) {
  // The variants of the cast hold for its attacks as well (Ladung, natural storm).
  const item = createVariantItem(realItem, cast.variants ?? []);
  const { overcharge = 0, element = null, extraCostTier = 0, extraCostCounts = [], variableMana = null } = cast;
  const parts = [formatRollCardHeading(item.name)];
  if (paid) parts.push(`<div class="sksk-roll-line">${paid}</div>`);
  parts.push(...await renderSpellEffectParts(item, overcharge, extraCostTier, extraCostCounts, variableMana, element, 0, 0, false, 1, true));
  // The saving throw the action asks for besides its attack (Lebendreich: restrained), with its after-effects.
  if (saveIndex !== null && saveIndex !== undefined && item.system.savingThrows?.[saveIndex]) {
    const payloads = buildOngoingPayloads(item, { damages: resolveSpellDamages(item.system.damages, element, item.system), overcharge, dcBonus: cast.dcBonus ?? {} })
      .filter(payload => payload.trigger === 'save' && payload.savingThrowIndex === saveIndex);
    parts.push(await renderSpellEffectSaveButtonHTML(item, saveIndex, 0, cast.dcBonus?.[saveIndex] ?? 0, extraCostTier, extraCostCounts, element, ongoingAttribute(payloads)));
  }
  return postSpellChatCard(item, parts, item.name);
}

/** The save button of one creature against a status of the spell (a jumped-to target). */
function renderStatusSave(item, status, defender, dcBonus = 0) {
  const save = item.system.savingThrows?.[status.savingThrowIndex ?? 0];
  if (!save) return '';
  const attribute = Object.keys(save.testAttributes ?? {}).find(key => save.testAttributes[key]) ?? 'con';
  return renderOnHitSaveHTML(item.actor, {
    name: item.name, attribute, dc: computeSavingThrowValue(save, item.actor, 0, dcBonus, item.system), status: status.statusId, stacks: status.stacks || 1, stormKey: stormSaveKey(item),
  }, defender.uuid, 'SKSK.Storm.SaveAgainst');
}

/** The saving throw a hit with the weapon of a spell asks for (the scythe of Tod's Sense: Qual). */
export async function renderOnHitSaveButton(item, attrs = '') {
  const system = item.system;
  if (!system.savingThrows?.[0]) return '';
  const payloads = buildOngoingPayloads(item, { damages: resolveSpellDamages(system.damages, null, system) })
    .filter(payload => payload.trigger === 'save' && payload.savingThrowIndex === 0);
  return renderSpellEffectSaveButtonHTML(item, 0, 0, 0, 0, [], null, ongoingAttribute(payloads) + attrs);
}

/**
 * Energiestrudel (helpers/natureSpells.mjs): the contest of a cast inside someone's vortex. A halved spell is cast as
 * another variant of itself.
 * @return {Promise<{html: string, negated: boolean, halved?: Item}>}
 */
async function passVortex(actor, item, indexes, manaPaid) {
  const region = actor ? vortexAt(actor) : null;
  if (!region) return { html: '', negated: false };
  const result = await contestVortex(actor, region, manaPaid);
  if (result.negated) return result;
  indexes.push(encodeMetamagic('vortex'));
  return { ...result, halved: withVapour(createVariantItem(item, indexes)) };
}

/**
 * Cast a spell: post one chat message with its description, its Mana/AP
 * cost, and (unless its AP cost couldn't be fully paid right away - see
 * below) its full effect (attack rolls, damage, saving throws).
 *
 * Mana cost is paid immediately - drains Mana first, then Life (and
 * Negative Life, once Life bottoms out) for whatever's left over (see
 * helpers/statusEffects.mjs#payManaCost). AP cost is paid immediately too,
 * as much as current AP allows; if that doesn't cover it, the remainder is
 * stored on system.pendingSpell and Concentration is turned on - the spell
 * doesn't take effect yet. From then on, helpers/statusEffects.mjs#
 * handlePendingSpellTurnStart pays down that remainder at the start of
 * each of the caster's later Combat turns (while Concentration holds),
 * and the spell finally takes effect once it reaches 0. Should
 * Concentration break first (see checkConcentration), the spell is
 * cancelled outright - the AP debt is forgiven, but the Mana already
 * spent at cast time is not.
 *
 * Casting is blocked entirely while a previous spell of this actor's is
 * still awaiting its AP payoff.
 * @param {Item} item   The spell item being cast.
 * @param {number} [overchargeCount=0]   How many times to Überladen
 *   (Overcharge) this cast - see helpers/spells.mjs#
 *   computeMaxOverchargeCount/chooseSpellCastOptions below.
 * @param {number} [extraCostTier=0]   Which "Es kann mehr Mana gezahlt
 *   werden" tier to pay this cast (see data/spell.mjs#extraManaCosts) -
 *   chosen via the same dialog as overchargeCount (chooseSpellCastOptions).
 * @param {number} [altResourceIndex=-1]   Index into the actor's own
 *   system.customResources to spend (instead of Mana) toward this cast's
 *   final Mana cost - -1 for none. Whatever the resource doesn't cover
 *   falls back to normal Mana payment. See helpers/customResources.mjs.
 * @param {number[]} [extraCostCounts=[]]
 * @param {number|null} [variableMana=null]
 * @param {number} [castCount=1]   How many times to cast it in a row
 *   (only honoured outside Combat, see canCastSpellMultiple): every cast pays
 *   its own costs and rolls its own effect, all in ONE compact chat card -
 *   without the spell description, just ranges/duration, the costs and
 *   every roll.
 * @param {{name: string, descriptionHTML?: string, pay: function(): Promise<string[]|null>, onPaid?: function(): Promise<void>}|null} [abilityOptions=null]
 *   Set when a Class/Species/Talent ability of the type "once" casts this
 *   (linked) spell as its effect (see helpers/abilityRolls.mjs#useOnceAbility):
 *   the spell's own costs, casting restrictions and prompts are skipped -
 *   `pay` settles the ABILITY's cost instead (null = it could not be paid, the
 *   cast is aborted), `onPaid` runs once after that - and the card carries
 *   the ability's name/description.
 * @param {{resource: string, amount: number, ability: string, onPaid?: function(): Promise<void>}|null} [freeCast=null]
 *   Set when an ability casts a spell the actor knows WITHOUT Mana (resourceUse kind "freeSpell", see
 *   helpers/abilityRolls.mjs#useFreeSpellAbility): the Mana cost is 0 and, once the cast is paid, `amount`
 *   points of the custom resource `resource` are spent. Only a single cast.
 * @return {Promise<ChatMessage|void>}
 */
export async function rollSpellItem(item, overchargeCount = 0, extraCostTier = 0, altResourceIndex = -1, extraCostCounts = [], variableMana = null, castCount = 1, abilityOptions = null, freeCast = null, useFreeOvercharge = false, ritualCast = false, chantless = false, apFree = false, quickCast = false, situational = null) {
  const actor = item.actor;
  const system = item.system;

  // Blutbestie: no magic while it lasts.
  if ((actor?.system.spellcastingBlocked ?? 0) > 0) return ui.notifications.warn(game.i18n.localize('SKSK.Vampire.NoMagic'));
  // Antimagiefeld: only mana gathered inside the body still works.
  if (actor && !abilityOptions && inAntimagic(actor) && !antimagicAllows(system)) {
    return ui.notifications.warn(game.i18n.format('SKSK.Space.Antimagic', { name: actor.name }));
  }
  // Melodie des Friedens: nothing that attacks or harms; healing and protection still work.
  if (actor && isOffensiveSpell(system) && isAttackForbidden(actor)) return;

  // Wunsch: cast another spell of the sheet in its place, or speak a free wish.
  if (actor && !abilityOptions && system.rules?.imitate) {
    const picked = await chooseImitation(actor, item);
    if (picked === null) return;
    if (picked) return castImitated(actor, item, picked);
  }

  // Prone/Restrained block any spell whose casting method is Movement -
  // see helpers/statusEffects.mjs#canCastMovementSpell.
  if (actor && !abilityOptions && system.castingMethods?.movement && !canCastMovementSpell(actor)) {
    ui.notifications.warn(game.i18n.localize('SKSK.StatusEffect.MovementSpellBlocked'));
    return;
  }

  // Kampfkunst: the schools the spell needs.
  if (actor && !abilityOptions && !meetsSpellRequirements(actor, item)) return;
  // Drachenblut: a Draken without the medium has no draconic powers for some rounds.
  if (actor && !abilityOptions && isDraconicLocked(actor, item)) return ui.notifications.warn(game.i18n.format('SKSK.Blood.LockedSpell', { name: item.name }));
  // Dualfokus: the Life it takes on top of the Mana has to be there.
  if (actor && !abilityOptions && system.rules?.upkeepLife && actor.system.life.value < (system.manaCost ?? 0)) {
    return ui.notifications.warn(game.i18n.localize('SKSK.Martial.NotEnoughLife'));
  }

  // Infusion: a spell that must be cast with an Infusion weapon needs one equipped.
  if (actor && system.requiresInfusionWeapon
    && !actor.items.some(i => i.type === 'weapon' && i.system.equipped && hasEffectiveProperty(i.system, 'infusion'))) {
    ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.InfusionWeaponRequired'));
    return;
  }

  // An ability cast over several turns holds the Concentration (helpers/channel.mjs).
  if (actor && !abilityOptions && isChannelRunning(actor)) return ui.notifications.warn(game.i18n.localize('SKSK.Channel.Busy'));

  if (actor && !abilityOptions) {
    const hasPendingDebt = (actor.system.pendingSpell?.apCost ?? 0) > 0 || (actor.system.pendingSpell?.roundsRemaining ?? 0) > 0;
    if (hasPendingDebt && getStatusStacks(actor, 'concentration') > 0) {
      ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.AlreadyConcentrating'));
      return;
    }
    if (hasPendingDebt) {
      // Concentration is gone but its own AP-debt/ritual-rounds fields were
      // left behind - normally these only clear together (a failed
      // Concentration check clears both at once, see helpers/
      // statusEffects.mjs#checkConcentration; handlePendingSpellTurnStart
      // below likewise only pays this down while Concentration is still
      // active). If Concentration was instead removed some other way (e.g.
      // a GM manually clearing the status), self-heal here instead of
      // leaving a stale debt that would silently block every future cast.
      await actor.update({ 'system.pendingSpell': { itemId: '', apCost: 0, roundsRemaining: 0 } });
    }
  }

  // Ritualmagier: a spell cast as a Ritual is overcharged at least once.
  ritualCast = !!ritualCast && canCastAsRitual(system, actor);
  if (ritualCast && (actor.system.ritualCasting ?? 0) > 0 && overchargeCount < 1) overchargeCount = 1;
  // A talisman keeps the Überladungen of who drew it.
  if (actor && !abilityOptions?.keepOvercharge) overchargeCount = Math.min(overchargeCount, computeMaxOverchargeCount(actor));
  extraCostTier = Math.max(0, Math.min(extraCostTier, computeMaxExtraCostTier(system)));
  extraCostCounts = normalizeExtraCostCounts(system, extraCostCounts);
  // Hitze (helpers/fireSpells.mjs): without the cast dialog the reached temperatures count by themselves.
  const heated = situational ?? heatVariantsReached(item);
  // Energie gewinnen needs enough warmth around to draw on.
  if (actor && system.rules?.harvestRadius > 0) {
    const temperature = temperatureOf(actor);
    if (!harvestPlan({ temperature, fireLevel: getActorSkillLevel(actor, 'fire') }).possible) {
      return ui.notifications.warn(game.i18n.format('SKSK.Fire.HarvestImpossible', { temperature }));
    }
  }

  // "?" as Mana cost: the caster chooses the base amount for this cast (the
  // Shift+Click dialog already asked; a plain click asks here). Closing the
  // prompt aborts the cast.
  // A spell with a number of uses per day (the essences).
  if (actor && !abilityOptions && !(await checkDailyUses(actor, item))) return;

  // Blutmagie: what a spell has to ask before it is paid (helpers/bloodSpells.mjs).
  let bloodAsk;
  if (actor && !abilityOptions) {
    bloodAsk = await askBloodCast(item, actor);
    if (bloodAsk === null) return;
    if (bloodAsk !== undefined) await item.setFlag('sksk', 'bloodCast', bloodAsk);
    // Autophagie: the Mana is as much as the days given.
    if (bloodAsk?.mana !== undefined) variableMana = bloodAsk.mana;
  }

  let costLines = [];
  let summonLevel = 0;
  let built = null;
  // Raummagie: destination, target or message decide the cost (helpers/spaceSpells.mjs).
  let space = null;
  if (actor && !abilityOptions && needsSpacePlan(system.rules)) {
    space = await planSpaceCast(actor, item);
    if (!space) return;
    costLines = space.lines;
    variableMana = space.mana;
    if (space.mana !== null) await item.update({ 'system.variableManaPaid': space.mana });
    if (space.forced?.steps) {
      extraCostTier = 1;
      extraCostCounts = [space.forced.steps];
    }
  } else if (actor && !abilityOptions && system.rules?.climate > 0) {
    // Wärme kontrollieren: degrees and radius decide the Mana and the Unterhalt.
    const climate = await promptClimate(item);
    if (!climate) return;
    variableMana = climate.mana;
    await item.update({ 'system.variableManaPaid': climate.mana, 'system.variableUpkeepPaid': climate.upkeep });
    await item.setFlag('sksk', 'climate', climate);
  } else if (actor && !abilityOptions && system.rules?.manaPerMetre > 0 && (variableMana === null || variableMana === undefined)) {
    // Schritt: the metres decide the Mana.
    const metres = await promptMetres(actor, item);
    if (!metres) return;
    variableMana = metres * system.rules.manaPerMetre;
    costLines = [`<div class="sksk-roll-line">${game.i18n.format('SKSK.Martial.Moved', { metres })}</div>`];
    await item.update({ 'system.variableManaPaid': variableMana });
  } else if (actor && !abilityOptions && system.rules?.buildCalculator) {
    const build = await promptBuild(item, ritualCast);
    if (!build) return;
    built = build;
    variableMana = build.mana;
    await item.update({ 'system.variableManaPaid': build.mana });
    await item.setFlag('sksk', 'build', build);
  } else if (actor && !abilityOptions && system.rules?.targetTiers) {
    // Seelenfalle, Seelensklave: the level and the Aura or Willpower of the target set the price.
    const soul = planSoulCost(actor, item);
    if (!soul) return;
    variableMana = soul.mana;
    costLines = [soul.html];
    await item.update({ 'system.variableManaPaid': soul.mana, ...(system.rules.upkeepTiers ? { 'system.variableUpkeepPaid': soul.upkeep } : {}) });
  } else if (actor && !abilityOptions && system.manaCostVariable) {
    const healing = ['woundDamage', 'cauterization'].includes(system.treatment?.kind);
    const cap = healing ? treatmentCap(item, actor, overchargeCount) : null;
    if (system.rules?.revenge) {
      // Rache der Toten: as much Mana as the damage against the targeted creature.
      const revenge = revengeTarget(item, actor);
      if (!revenge) return;
      variableMana = revenge.amount;
      await item.setFlag('sksk', 'revenge', { targetUuid: revenge.target.uuid, amount: revenge.amount });
    } else if (system.rules?.cursedCast) {
      // Verfluchte Magie: the Mana of the chosen curse is paid with the cast.
      const curse = await pickCurse(actor);
      if (!curse) return;
      variableMana = curse.system.manaCost ?? 0;
      await item.setFlag('sksk', 'cursedPick', { curseId: curse.id });
    } else if (system.manaFormula) {
      const computed = await computeFormulaMana(item, actor);
      if (!computed) return;
      variableMana = computed.mana;
      costLines = computed.lines;
      if (computed.upkeep !== null) {
        // Several Simulacra are kept up together.
        const held = system.rules?.simulacrum && system.sustaining ? system.variableUpkeepPaid ?? 0 : 0;
        await item.update({ 'system.variableUpkeepPaid': held + computed.upkeep });
      }
    } else if (system.rules?.summonChoices) {
      // Chaosbeschwörung: which creature of which level sets the price.
      const summon = await chooseSummon(actor, item);
      if (!summon) return;
      variableMana = summon.mana;
      summonLevel = summon.level;
      costLines = [summon.html];
    } else if (variableMana === null || variableMana === undefined) {
      if (healing) {
        const amount = await promptHealAmount(item, actor, cap);
        variableMana = amount === null ? null : Math.ceil(amount * system.treatment.manaPerPoint);
      } else variableMana = await promptVariableMana(item);
      if (variableMana === null) return;
    }
    variableMana = Math.max(0, Math.floor(Number(variableMana)) || 0);
    if (cap !== null && variableMana > Math.ceil(cap * system.treatment.manaPerPoint)) {
      variableMana = Math.ceil(cap * system.treatment.manaPerPoint);
      costLines = [`<div class="sksk-roll-line">${game.i18n.format('SKSK.Treatment.HealCap', { max: cap })}</div>`];
    }
    if (variableMana !== system.variableManaPaid) await item.update({ 'system.variableManaPaid': variableMana });
  } else {
    variableMana = null;
  }

  // Dämonische Domäne: the rank decides radius, Unterhalt and effects.
  if (actor && !abilityOptions && system.rules?.domain) {
    const rank = await chooseDomainRank(item);
    if (!rank) return;
    costLines = [...costLines, rank.html];
  }

  // The Unterhalt of the paid extra-cost steps is remembered on the spell:
  // it is switched to "sustaining" only after the cast (setSpellSustaining),
  // by when the chosen steps would otherwise be forgotten.
  if (actor && !abilityOptions) {
    const extraUpkeep = computeExtraUpkeep(system, extraCostTier, extraCostCounts);
    if (extraUpkeep !== (system.extraUpkeepPaid ?? 0)) await item.update({ 'system.extraUpkeepPaid': extraUpkeep });
  }

  // "?" as AP cost: likewise asked once per cast (closing the prompt aborts
  // it). Only the plain "ap" unit has an AP amount to choose.
  let variableAp = null;
  if (actor && !abilityOptions && system.apCostVariable && system.apCostUnit === 'ap') {
    variableAp = built ? built.ap : space?.ap ?? await promptVariableAp(item);
    if (variableAp === null) return;
    if (variableAp !== system.variableApPaid) await item.update({ 'system.variableApPaid': variableAp });
  }

  // A Metamagie spell (helpers/metamagic.mjs) may need a choice (how many
  // levels, which element, ...): asked now, closing the prompt aborts the cast.
  let metaChoice = null;
  if (actor && !abilityOptions && system.metamagic) {
    metaChoice = await promptMetamagicChoice(item);
    if (metaChoice === null) return;
  }

  // An element-choice spell (data/spell.mjs#elementChoice): "choice" asks
  // which element once (closing the prompt aborts the cast); each cast then
  // resolves it - a "random" pick (or mode "random") is rolled per cast.
  let elementPick = null;
  let elementCheckHTML = '';
  if (actor && system.elementChoice?.mode === 'choice' && getSpellElementOptions(system).length) {
    // Chaosbolzen: only a passed check lets the caster pick, otherwise the table is rolled.
    const check = system.rules?.elementCheck ? await rollElementCheck(actor, item) : null;
    if (system.rules?.elementCheck && !check) return;
    elementCheckHTML = check?.html ?? '';
    elementPick = check && !check.passed ? 'random' : await promptSpellElement(item);
    if (elementPick === null) return;
  }

  // Variants the caster chooses at cast time (variant.choice): asked once;
  // closing the prompt aborts the cast. Applied together with the detected ones.
  let chosenVariant = null;
  if (actor && getChoiceVariants(item).length) {
    chosenVariant = await promptVariantChoice(item);
    if (chosenVariant === null || chosenVariant === undefined) return;
  }

  // Chaos-Käfig: its AP are rolled; choosing the duration costs a fixed amount instead.
  let castAp = 0;
  if (actor && !abilityOptions && system.rules?.apCostFormula) {
    castAp = extraCostTier > 0 && system.rules.durationChoiceAp > 0 ? system.rules.durationChoiceAp
      : (await new Roll(system.rules.apCostFormula).evaluate()).total;
  }

  // Zerspringen, Eldritch-Strahl: the tier the caster's level reaches, or a cheaper one.
  let castTier = -1;
  if (actor && !abilityOptions && system.rules?.castTiers) {
    castTier = await chooseCastTier(actor, item);
    if (castTier === null) return;
  }

  // Kampfkunst: which effects the cast puts on, and the attack it is made with.
  let effectChoice = { extraMana: 0, line: '' };
  let strike = null;
  if (actor && !abilityOptions) {
    effectChoice = await chooseSpellEffects(actor, item);
    if (!effectChoice) return;
    // Wahrsagung: familiarity, number of questions, spell level.
    const divined = await chooseDivinationOptions(actor, item);
    if (!divined) return;
    effectChoice = { extraMana: effectChoice.extraMana + divined.extraMana, line: effectChoice.line + divined.line };
    if (system.rules?.strike) {
      strike = await chooseStrike(actor, item);
      if (!strike) return;
    }
  }

  // Casting the same spell several times in a row (Shift+Click dialog, only
  // outside Combat - see canCastSpellMultiple): one compact card instead.
  castCount = !abilityOptions && !freeCast && !strike && canCastSpellMultiple(item)
    ? Math.max(1, Math.min(MAX_MULTI_CAST, Math.floor(Number(castCount)) || 1))
    : 1;
  if (system.rules?.noAltResource) altResourceIndex = -1;
  const ctx = { overchargeCount, extraCostTier, extraCostCounts, variableMana, variableAp, altResourceIndex, element: null, variants: [], freeMana: !!freeCast, ritual: ritualCast, apFree,
    extraMana: effectChoice.extraMana + (strike?.extraMana ?? 0), noDeferral: !!strike,
    manaFactor: bloodAsk?.manaFactor ?? 1, manaShare: bloodAsk?.manaShare ?? 0, shareTargetUuid: bloodAsk?.targetUuid ?? '',
    ...(built?.ritual ? { apFree: true, apNote: game.i18n.format('SKSK.Earth.BuildTime', { minutes: built.minutes }) } : {}) };
  // Spruchlose Magie travels with the variants (helpers/metamagic.mjs "chantless"), so a pending cast keeps it. The AP saved
  // count against the casting time of the spell as cast (with its other variants).
  const addChantless = (indexes) => {
    const quick = quickCast && !ritualCast && !abilityOptions ? getQuickCastOption(actor, item.name) : null;
    if (quick) indexes.push(encodeMetamagic('quick', quick.apCost * 100 + quick.rounds));
    if (!chantless || !actor || abilityOptions) return;
    const offTurn = !isActorsOwnTurn(actor);
    const spell = createVariantItem(item, indexes).system;
    if (!getChantlessOption(spell, actor, { variableAp, offTurn, ritualCast })) return;
    indexes.push(encodeMetamagic('chantless', offTurn && (spell.rpCost ?? 0) > 0 ? 1 : 0));
  };

  // Further targets paid with extra Mana (rules.targets): counted from the current targets.
  const addTargets = (indexes) => {
    if (castTier >= 0) indexes.push(encodeMetamagic('castTier', castTier));
    if (summonLevel > 0) indexes.push(encodeMetamagic('summonLevel', summonLevel));
    if (castAp > 0) indexes.push(encodeMetamagic('apCost', castAp));
    if (!actor || abilityOptions) return;
    const rule = createVariantItem(item, indexes).system.rules?.targets;
    const chosen = [...(game.user.targets ?? [])].filter(token => token.actor && token.actor !== actor).length;
    let extra = extraTargets(rule, chosen);
    if (rule?.max > 0) extra = Math.min(extra, Math.max(0, rule.max - Math.max(1, rule.included)));
    if (extra > 0) indexes.push(encodeMetamagic('targets', extra));
  };
  // A way of casting the caster cannot use right now (system.castingMethodBlocked).
  const blockedMethod = (spell) => Object.entries(spell.castingMethods ?? {})
    .find(([key, used]) => used && (actor?.system.castingMethodBlocked?.[key] ?? 0) > 0)?.[0];
  const warnBlocked = (key) => ui.notifications.warn(game.i18n.format('SKSK.SpellSpecial.MethodBlocked', {
    method: game.i18n.localize(CONFIG.SKSK.castingMethods?.[key] ?? key), name: actor.name,
  }));

  // 1. Heading, 2. Magic school (an ability shows its own name instead).
  const parts = [formatRollCardHeading(abilityOptions?.name ?? item.name)];
  const schoolLabel = abilityOptions ? '' : resolveSpellSchoolLabel(system);
  if (schoolLabel) parts.push(`<div class="sksk-roll-magic-school">${schoolLabel}</div>`);
  if (ritualCast) parts.push(`<div class="sksk-roll-line"><strong>${game.i18n.format(overchargeCount > 0 ? 'SKSK.Spell.Roll.RitualCastLine' : 'SKSK.Spell.Roll.RitualCastLinePlain', { count: overchargeCount })}</strong></div>`);

  if (castCount > 1) {
    // Only the values that matter (ranges, duration, per-cast costs) and
    // every roll - no casting methods, no description.
    parts.push(...(await renderSpellInfoParts(item, ctx, true)));
    let totalMana = 0;
    for (let number = 1; number <= castCount; number++) {
      // Varianten (helpers/spellVariants.mjs): re-detected for every cast, so
      // a marker with "Bis Nutzung" only changes the first of them.
      const found = detectSpellVariants(item);
      found.indexes.unshift(...heated);
      if (chosenVariant !== null) found.indexes.unshift(chosenVariant);
      addChantless(found.indexes);
      addTargets(found.indexes);
      let castItem = withVapour(createVariantItem(item, found.indexes));
      const blocked = blockedMethod(castItem.system);
      if (blocked) return warnBlocked(blocked);
      const cast = await resolveCastElement(castItem, elementPick);
      const castOvercharge = overchargeCount + (castItem.system.metaOvercharge ?? 0);
      const castCtx = { ...ctx, overchargeCount: castOvercharge, element: cast.element, variants: found.indexes };
      const paid = await paySpellCast(castItem, castCtx);
      if (paid.aborted) {
        if (number === 1) return;
        break;
      }
      totalMana += paid.manaCost;
      await noteBreak(actor, 'spell');
      if (actor) await sendSpellEvent('spellCast', { actor, item, manaCost: paid.manaCost ?? 0, schools: getSpellSchoolKeys(castItem.system) });
      const markerHTML = await consumeVariantMarkers(actor, found.markerIds);
      const vortex = await passVortex(actor, item, found.indexes, paid.manaCost);
      if (vortex.halved) castItem = vortex.halved;
      const entry = [`<div class="sksk-multicast-heading">${game.i18n.format('SKSK.Spell.Roll.MultiCastNumber', { number, total: castCount })}</div>`, renderVariantLines(item, found.indexes), markerHTML, cast.html, ...paid.parts, vortex.html];
      const stream = actor && !abilityOptions ? await checkInterference(actor) : { replaced: false, html: '' };
      entry.push(elementCheckHTML, stream.html);
      if (!paid.deferred && !vortex.negated && !stream.replaced) {
        entry.push(...(await renderSpellEffectParts(castItem, castOvercharge, extraCostTier, extraCostCounts, variableMana, cast.element, paid.manaCost, null, ritualCast)));
        if (castItem.system.metaDouble) {
          entry.push(`<div class="sksk-multicast-heading">${game.i18n.localize('SKSK.Metamagic.SecondTarget')}</div>`,
            ...(await renderSpellEffectParts(castItem, castOvercharge, extraCostTier, extraCostCounts, variableMana, cast.element, paid.manaCost, null, ritualCast)));
        }
      }
      if ((actor?.system.wildMagicOnCast ?? 0) > 0) entry.push(await wildMagicLine(actor));
      parts.push(`<div class="sksk-multicast-entry">${entry.join('')}</div>`);
    }
    if (actor && totalMana > 0) {
      parts.push(`<div class="sksk-roll-mana-cost sksk-multicast-total"><strong>${game.i18n.localize('SKSK.Spell.Roll.MultiCastTotalMana')}:</strong> ${totalMana}</div>`);
    }
    return postSpellChatCard(item, parts);
  }

  // Varianten (helpers/spellVariants.mjs): markers on the caster that change
  // this cast - everything below runs on the variant-modified stand-in item.
  const found = detectSpellVariants(item);
  found.indexes.unshift(...heated);
  if (chosenVariant !== null) found.indexes.unshift(chosenVariant);
  addChantless(found.indexes);
  addTargets(found.indexes);
  let castItem = withVapour(createVariantItem(item, found.indexes));
  const blocked = abilityOptions ? null : blockedMethod(castItem.system);
  if (blocked) return warnBlocked(blocked);
  const cast = await resolveCastElement(castItem, elementPick);
  ctx.element = cast.element;
  ctx.variants = found.indexes;
  // Überlade (Metamagie): extra Überladungen on top of the chosen ones.
  overchargeCount += castItem.system.metaOvercharge ?? 0;
  ctx.overchargeCount = overchargeCount;
  const paid = abilityOptions ? await payAbilityCast(abilityOptions) : await paySpellCast(castItem, ctx);
  if (paid.aborted) return;
  // An invisibility may end with this spell.
  if (actor && !abilityOptions) await noteBreak(actor, 'spell');
  parts.push(...costLines, ...paid.parts);
  // Demonic corruption near a dark or demonic spell (helpers/demonSpells.mjs).
  if (actor && !abilityOptions) await sendSpellEvent('spellCast', { actor, item, manaCost: paid.manaCost ?? 0, schools: getSpellSchoolKeys(castItem.system) });
  // Dualfokus: as much Life as Mana, past every defense.
  if (actor && !abilityOptions && castItem.system.rules?.upkeepLife && (paid.manaCost ?? 0) > 0) {
    await applyLifeChange(actor, -paid.manaCost, { cost: true });
    parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.StatusEffect.TurnStartLifeCost', { amount: paid.manaCost })}</div>`);
  }
  // Energiestrudel: a spell cast inside another's vortex is contested.
  const vortex = abilityOptions ? { html: '', negated: false } : await passVortex(actor, item, found.indexes, paid.manaCost ?? 0);
  parts.push(vortex.html);
  // A spell still being cast is lost with the vortex, or keeps the halved damage until it takes effect.
  if (vortex.negated && paid.deferred) {
    await actor.update({ 'system.pendingSpell': { itemId: '', apCost: 0, roundsRemaining: 0 } });
    await releaseConcentration(actor);
  }
  if (vortex.negated) return postSpellChatCard(item, parts);
  if (vortex.halved) {
    castItem = vortex.halved;
    if (paid.deferred) await actor.update({ 'system.pendingSpell.variants': found.indexes });
  }
  if (actor && !abilityOptions) parts.push(await recordDailyUse(actor, item));
  if (freeCast) parts.push(await payFreeCast(actor, freeCast, item));
  // Resource triggers of the event "spellCast" (Mystiker: Yin/Yang, Nekromant: Heilung bei Todesmagie).
  if (actor && !paid.deferred) {
    parts.push(...await triggerResources(actor, 'spellCast', Math.max(1, castItem.system.spellLevel ?? 1), { schools: getSpellSchoolKeys(castItem.system), kinds: ['spell'] }));
  }
  // Auslöser-Aktionen "spellCast" (Wilder Magier: the Wildmagie counter) - not for the effect spell of an ability.
  if (actor && !paid.deferred && !abilityOptions) parts.push(...await fireTriggerActions(actor, 'spellCast'));
  // "manaSpent" (Arkane Quelle) - the Mana of an ability's effect spell is paid with the ability.
  if (actor && !abilityOptions && (paid.manaCost ?? 0) > 0) parts.push(...await fireTriggerActions(actor, 'manaSpent'));
  // Leerenmaid: 1 Leere for a free Überladung - the total is limited to the maximum Überladung + 1.
  let freeLevels = 0;
  if (useFreeOvercharge && actor && !abilityOptions && !freeCast) {
    const option = findFreeOvercharge(actor, system);
    if (option && paid.deferred) {
      parts.push(`<div class="sksk-roll-line">${game.i18n.localize('SKSK.FreeOvercharge.Deferred')}</div>`);
    } else if (option) {
      const applied = await payFreeOvercharge(actor, option, Number(useFreeOvercharge), computeMaxOverchargeCount(actor), overchargeCount);
      freeLevels = applied.levels;
      if (applied.line) parts.push(applied.line);
    }
  }
  const effectOvercharge = overchargeCount + freeLevels;
  if (metaChoice !== null) parts.push(await placeMetamagicMarker(actor, item, metaChoice));
  parts.push(renderVariantLines(item, found.indexes), await consumeVariantMarkers(actor, found.markerIds));
  parts.push(elementCheckHTML);
  if (cast.html) parts.push(cast.html);
  if (abilityOptions?.descriptionHTML) parts.push(abilityOptions.descriptionHTML);
  parts.push(...(await renderSpellInfoParts(castItem, ctx, !!abilityOptions)));
  if (actor) parts.push(effectChoice.line, renderMartialLines(actor, castItem));
  // Dämonische Magie: missing blood, worship, pact or language (warnings only).
  if (actor && !abilityOptions && castItem.system.spellType === 'combined') {
    parts.push(demonWarnings(actor, castItem, COMBINED_SCHOOL_RULES[castItem.system.combinedSchool]));
  }
  // Chaotischer Strom: a failed save loses the spell (the costs are paid).
  const stream = actor && !abilityOptions ? await checkInterference(actor) : { replaced: false, html: '' };
  parts.push(stream.html);
  if (stream.replaced && paid.deferred) {
    await actor.update({ 'system.pendingSpell': { itemId: '', apCost: 0, roundsRemaining: 0 } });
    await releaseConcentration(actor);
  }
  if (!paid.deferred && !stream.replaced) {
    const effectParts = await renderSpellEffectParts(castItem, effectOvercharge, extraCostTier, extraCostCounts, variableMana, cast.element, paid.manaCost ?? 0, overchargeCount, ritualCast);
    parts.push(...effectParts);
    // Ionisierender Strom, Ladung: AP back for a marked target.
    const refund = castItem.system.rules?.hitApRefund ?? 0;
    if (refund > 0 && effectParts.marked && actor && !abilityOptions && !freeCast && !apFree && isCombatActive()) {
      const points = actor.system.actionPoints;
      await actor.update({ 'system.actionPoints.value': Math.min(points.max ?? points.value + refund, points.value + refund) });
      parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Storm.ApBack', { ap: refund })}</div>`);
    }
    // Verdopple (Metamagie): the spell takes effect a second time.
    if (castItem.system.metaDouble) {
      parts.push(`<div class="sksk-multicast-heading">${game.i18n.localize('SKSK.Metamagic.SecondTarget')}</div>`,
        ...(await renderSpellEffectParts(castItem, effectOvercharge, extraCostTier, extraCostCounts, variableMana, cast.element, paid.manaCost ?? 0, overchargeCount, ritualCast)));
    }
    if (actor && !abilityOptions) {
      parts.push(renderRetriggerButton(castItem, { overcharge: effectOvercharge, extraCostTier, extraCostCounts, variableMana, element: cast.element, ritualCast }));
      parts.push(renderInvestRecast(castItem, { overcharge: effectOvercharge, extraCostTier, extraCostCounts, variableMana, element: cast.element, ritualCast }));
    }
  }

  // Chaosfluch: the table after every spell.
  if (actor && !abilityOptions && (actor.system.wildMagicOnCast ?? 0) > 0) parts.push(await wildMagicLine(actor));

  // Bannbrecher: a charge back once Zauberkontrolle / Hebe Fluch auf had their effect.
  if (actor && !abilityOptions) parts.push(renderChargeReturnButtons(actor, item.name));
  // The teleport of the cast, or its button if the casting has to be finished first.
  if (space) parts.push(await resolveSpaceCast(actor, item, space, paid.deferred));
  const message = await postSpellChatCard(item, parts, abilityOptions?.name ?? item.name);
  // Kampfkunst: the attack the spell is cast with, on a card of its own.
  if (strike) await performStrike(actor, castItem, strike, { overcharge: effectOvercharge });
  return message;
}

/** The water magic levels of the circle's helpers (Tsunami); null if closed. */
async function promptHelperLevels(item) {
  const text = await foundry.applications.api.DialogV2.prompt({
    window: { title: item.name },
    content: `<div class="form-group"><label>${game.i18n.localize('SKSK.Water.Helpers')}</label><input type="text" name="helpers" placeholder="10, 8" autofocus /></div>`,
    ok: { callback: (event, button) => button.form.elements.helpers.value },
    rejectClose: false,
  });
  return text === null || text === undefined ? null : parseHelperLevels(text);
}

/**
 * Pay the resource points of a free cast (rollSpellItem's freeCast) once the cast itself is paid.
 * @param {Actor} actor
 * @param {{resource: string, amount: number, ability: string, onPaid?: function(): Promise<void>, line?: string}} freeCast
 * @param {Item} item   The spell.
 * @return {Promise<string>}   The chat line.
 */
async function payFreeCast(actor, freeCast, item) {
  // Without a resource (the Inspiration charges of the Bard) onPaid pays and "line" tells what was paid.
  if (!freeCast.resource) {
    await freeCast.onPaid?.();
    return freeCast.line ?? '';
  }
  const change = await changeResource(actor, freeCast.resource, -freeCast.amount);
  await freeCast.onPaid?.();
  return `<div class="sksk-roll-line">${game.i18n.format('SKSK.ResourceUse.FreeSpellPaid', {
    ability: foundry.utils.escapeHTML(freeCast.ability), spell: foundry.utils.escapeHTML(item.name),
    amount: freeCast.amount, resource: foundry.utils.escapeHTML(change?.name ?? freeCast.resource), from: change?.from ?? 0, to: change?.to ?? 0,
  })}</div>`;
}

/**
 * Settle the cost of an ability that casts a spell as its effect (see
 * rollSpellItem's abilityOptions) - the counterpart of paySpellCast.
 * @param {{pay: function(): Promise<string[]|null>, onPaid?: function(): Promise<void>}} options
 * @return {Promise<{aborted: boolean, parts: string[], deferred: boolean, manaCost: number}>}
 */
async function payAbilityCast(options) {
  const costLines = await options.pay();
  if (costLines === null) return { aborted: true, parts: [], deferred: false, manaCost: 0 };
  await options.onPaid?.();
  return { aborted: false, parts: costLines, deferred: false, manaCost: 0 };
}

/**
 * Whether a spell cast may be repeated several times in one go (the
 * Shift+Click dialog's "how many times" field, see chooseSpellCastOptions):
 * only outside Combat (nothing is turn-bound then), only for an owned spell,
 * and only for the units that resolve immediately - a "minutes" ritual (AP
 * drain over Combat rounds) or a pure-reaction "rp" spell can't be repeated.
 * @param {Item} item
 * @return {boolean}
 */
export function canCastSpellMultiple(item) {
  if (!item?.actor || isCombatActive() || item.system.metamagic) return false;
  // Uses per day and a cost by target level are settled once per cast.
  if (item.system.createItems?.perDay || item.system.manaFormula || item.system.rules?.revenge || item.system.rules?.cursedCast) return false;
  return ['ap', 'minutes', 'hours', 'days'].includes(item.system.apCostUnit ?? 'ap');
}

/**
 * Pay for ONE cast of a spell (AP/RP, Mana, Manakapazität/skill FP, ...) and
 * collect its own chat lines - the cost part of rollSpellItem, split out so
 * a repeated cast can run it once per cast. Posts nothing itself.
 * @param {Item} item
 * @param {{overchargeCount: number, extraCostTier: number, extraCostCounts: number[],
 *   variableMana: number|null, variableAp: number|null, altResourceIndex: number,
 *   element: string|null, variants: number[]}} ctx   element: this cast's element (see
 *   data/spell.mjs#elementChoice), kept on a pending spell until it resolves.
 * @return {Promise<{aborted: boolean, parts: string[], deferred: boolean, manaCost: number}>}
 *   aborted: the cast was blocked (a notification was shown, nothing paid).
 *   deferred: its effect has to wait for an AP/ritual debt to be paid off.
 */
async function paySpellCast(item, ctx) {
  const actor = item.actor;
  const system = item.system;
  const { overchargeCount, extraCostTier, extraCostCounts, variableMana, variableAp, altResourceIndex } = ctx;
  const ritualCast = !!ctx.ritual;
  const parts = [];
  let manaCost = 0;
  let deferred = false;

  // Outside the caster's own turn, only apCostUnit "ap" (paying rpCost, or
  // apCost itself if rpCost isn't set) and the pure-reaction "rp" unit can
  // be cast at all - Ritual spells (minutes/hours/days) have no off-turn
  // path, and a "rp"-unit spell conversely has no AP path, so it can only
  // ever be cast off-turn. Unlike the on-turn "ap" branch's own AP-debt/
  // pendingSpell mechanic, insufficient RP is a hard block (no partial
  // payment, no chat card, no Mana spent) - see the plan's own confirmed
  // design choice.
  const offTurn = actor && !isActorsOwnTurn(actor);

  // Puppenspieler: the Mana is the Magic Resistance of the one target, nothing changes it.
  let targetMr = null;
  if (actor && system.rules?.manaFromTargetMr) {
    const targets = [...(game.user.targets ?? [])].map(token => token.actor).filter(other => other && other !== actor);
    if (targets.length !== 1) {
      ui.notifications.warn(game.i18n.format('SKSK.Water.NeedTarget', { name: item.name }));
      return { aborted: true, parts: [], deferred: false, manaCost: 0 };
    }
    targetMr = Math.max(0, targets[0].system.magicResistance ?? 0);
  }

  // Fluch der Sperre: nothing that costs Mana can be cast - checked before anything is paid.
  if (actor && !ctx.freeMana && altResourceIndex < 0 && !isCycleInverted(actor) && isManaBlocked(actor.system)
    && manaPrice(actor, computeSpellManaCost(system, actor, overchargeCount, extraCostTier, extraCostCounts, variableMana, ritualCast).cost) === null) {
    return { aborted: true, parts: [], deferred: false, manaCost: 0 };
  }

  if (actor) {
    // 3. AP/RP cost (or ritual minutes/downtime line).
    if (ctx.apFree) {
      // Resonante Magie: a free action - only the Mana is paid.
      parts.push(`<div class="sksk-roll-ap-cost">${ctx.apNote ?? game.i18n.localize('SKSK.Spell.Roll.ApFree')}</div>`);
    } else if (system.apCostUnit === 'minutes' || system.apCostUnit === 'hours' || system.apCostUnit === 'days') {
      if (offTurn) {
        ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.RitualBlockedOffTurn'));
        return { aborted: true, parts: [], deferred: false, manaCost: 0 };
      }
      // Tsunami: every mage of the circle shortens the casting, in rounds.
      let circle = null;
      if (system.apCostUnit === 'minutes' && system.rules?.castTimeSkill) {
        const helpers = await promptHelperLevels(item);
        if (helpers === null) return { aborted: true, parts: [], deferred: false, manaCost: 0 };
        circle = circleCastRounds(system.apCost, [getActorSkillLevel(actor, system.rules.castTimeSkill), ...helpers]);
        parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Water.CastTime', {
          saved: circle.saved, minutes: Math.floor(circle.rounds / ROUNDS_PER_MINUTE), rounds: circle.rounds % ROUNDS_PER_MINUTE,
        })}</div>`);
      }
      // Rounds only pass in Combat: outside of it a ritual of minutes takes effect at once, like one of hours.
      // Wiederbelebung, Reinkarnation: the time grows with the level of the target, the line of the cost says how long.
      const perLevel = system.castHoursPerLevel > 0;
      if (system.apCostUnit === 'minutes' && isCombatActive() && !perLevel) {
        if (actor.system.concentrationBlocked) {
          ui.notifications.warn(game.i18n.format('SKSK.StatusEffect.ConcentrationBlocked', { name: actor.name }));
          return { aborted: true, parts: [], deferred: false, manaCost: 0 };
        }
        const totalRounds = circle?.rounds ?? Math.max(1, system.apCost) * ROUNDS_PER_MINUTE;
        await actor.update({ 'system.pendingSpell': { itemId: item.id, apCost: 0, roundsRemaining: totalRounds, overchargeCount, ritual: ritualCast, extraCostTier, extraCostCounts, variableMana: variableMana ?? 0, element: ctx.element ?? '', variants: ctx.variants ?? [] } });
        await setStatusStacks(actor, 'concentration', 1);
        parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.RitualMinutesStarted', { minutes: Math.ceil(totalRounds / ROUNDS_PER_MINUTE), rounds: totalRounds })}</div>`);
        deferred = true;
      } else if (!perLevel) {
        const unitLabel = game.i18n.localize(CONFIG.SKSK.apCostUnits[system.apCostUnit]);
        parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.RitualDowntime', { value: system.apCost, unit: unitLabel })}</div>`);
      }
    } else if (system.apCostUnit === 'rp') {
      if (!offTurn) {
        ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.ReactiveOnlyBlocked'));
        return { aborted: true, parts: [], deferred: false, manaCost: 0 };
      }
      const rpCost = computeSpellApCost(system, actor, overchargeCount, variableAp, ritualCast);
      const rp = actor.system.reactionPoints.value;
      if (rp < rpCost) {
        ui.notifications.warn(game.i18n.localize('SKSK.Action.NotEnoughRP'));
        return { aborted: true, parts: [], deferred: false, manaCost: 0 };
      }
      parts.push(`<div class="sksk-roll-rp-cost"><strong>${game.i18n.localize('SKSK.Spell.RPCost')}:</strong> ${rpCost}</div>`);
      await actor.update({ 'system.reactionPoints.value': rp - rpCost });
      parts.push(formatSkillFpGrantLine(await checkReflexActionTrigger(actor)));
    } else if (offTurn) {
      const apCost = computeSpellApCost(system, actor, overchargeCount, variableAp, ritualCast);
      const rpCost = (system.rpCost ?? 0) > 0 ? system.rpCost : apCost;
      const rp = actor.system.reactionPoints.value;
      if (rp < rpCost) {
        ui.notifications.warn(game.i18n.localize('SKSK.Action.NotEnoughRP'));
        return { aborted: true, parts: [], deferred: false, manaCost: 0 };
      }
      parts.push(`<div class="sksk-roll-rp-cost"><strong>${game.i18n.localize('SKSK.Spell.RPCost')}:</strong> ${rpCost}</div>`);
      await actor.update({ 'system.reactionPoints.value': rp - rpCost });
      parts.push(formatSkillFpGrantLine(await checkReflexActionTrigger(actor)));
    } else {
      const apCost = computeSpellApCost(system, actor, overchargeCount, variableAp, ritualCast);
      parts.push(`<div class="sksk-roll-ap-cost"><strong>${game.i18n.localize('SKSK.Spell.APCost')}:</strong> ${apCost}</div>`);

      if (!isCombatActive()) {
        // Outside Combat, AP is never actually spent (see helpers/
        // statusEffects.mjs#isCombatActive) - no partial payment/AP-debt
        // tracking, no Concentration, no Reflexe FP (nothing was actually
        // spent to react to).
        parts.push(`<div class="sksk-roll-line">${game.i18n.localize('SKSK.Action.FreeOutsideCombat')}</div>`);
      } else {
        const ap = actor.system.actionPoints.value;
        const paidNow = Math.min(ap, apCost);
        const remaining = apCost - paidNow;
        // An attack is made at once or not at all.
        if (remaining > 0 && ctx.noDeferral) {
          ui.notifications.warn(game.i18n.localize('SKSK.Action.NotEnoughAP'));
          return { aborted: true, parts: [], deferred: false, manaCost: 0 };
        }
        // Not enough AP would leave the spell pending under Concentration.
        if (remaining > 0 && actor.system.concentrationBlocked) {
          ui.notifications.warn(game.i18n.format('SKSK.StatusEffect.ConcentrationBlocked', { name: actor.name }));
          return { aborted: true, parts: [], deferred: false, manaCost: 0 };
        }
        if (paidNow) {
          await actor.update({ 'system.actionPoints.value': ap - paidNow }, { skskSpell: true });
          parts.push(formatSkillFpGrantLine(await checkReflexActionTrigger(actor)));
        }

        if (remaining > 0) {
          await actor.update({ 'system.pendingSpell': { itemId: item.id, apCost: remaining, roundsRemaining: 0, overchargeCount, ritual: ritualCast, extraCostTier, extraCostCounts, variableMana: variableMana ?? 0, element: ctx.element ?? '', variants: ctx.variants ?? [] } });
          await setStatusStacks(actor, 'concentration', 1);
          parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.ApOwed', { paid: paidNow, remaining })}</div>`);
          deferred = true;
        }
      }
    }

    // 4. Mana cost.
    const manaResult = computeSpellManaCost(system, actor, overchargeCount, extraCostTier, extraCostCounts, variableMana, ritualCast);
    // Kampfkunst: further picked effects and an added spell cost on top.
    manaCost = ctx.freeMana ? 0 : targetMr ?? Math.max(0, manaResult.cost + (ctx.extraMana ?? 0));
    // Blutbindung with older blood.
    if (ctx.manaFactor > 0 && ctx.manaFactor !== 1) manaCost = Math.ceil(manaCost * ctx.manaFactor);
    // Hitzewirken: the warmth around the caster pays a part.
    if (manaCost > 0 && targetMr === null) {
      const drawn = await useHeatDraw(item, manaCost);
      manaCost = drawn.cost;
      parts.push(drawn.line);
    }
    const increased = manaResult.increased;
    const costClass = increased ? 'sksk-roll-mana-cost-increased' : '';
    parts.push(`<div class="sksk-roll-mana-cost"><strong>${game.i18n.localize('SKSK.Spell.ManaCost')}:</strong> <span class="${costClass}">${manaCost}</span></div>`);

    // Das schwarze Buch, Geheimnis: nobody knows what was cast.
    if ((Number(actor.system.spellsUnrecognizable) || 0) > 0) {
      parts.push(`<div class="sksk-roll-line">${game.i18n.localize('SKSK.Spell.Roll.Unrecognizable')}</div>`);
    }

    // Zyklus umkehren: the spell fills the Mana up instead of using it.
    const inverted = isCycleInverted(actor);
    // Linienweihe: the target pays its agreed part. Fluch der Machtketten: a creature in the chains pays all.
    if (!inverted && manaCost > 0 && ctx.manaShare > 0) {
      const share = Math.min(ctx.manaShare, manaCost);
      payByTarget(ctx.shareTargetUuid, share);
      manaCost -= share;
      parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Blood.Shared', { amount: share, own: manaCost })}</div>`);
    }
    if (!inverted && manaCost > 0) {
      const payer = await payByChain(actor, manaCost);
      if (payer !== null) {
        parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Blood.PaidByChain', { name: foundry.utils.escapeHTML(payer), amount: manaCost })}</div>`);
        manaCost = 0;
      }
    }
    if (inverted && manaCost > 0) {
      const mana = actor.system.mana;
      const restored = Math.max(0, Math.min(mana.max, mana.value + gainedMana(actor, manaCost)) - mana.value);
      if (restored) await actor.update({ 'system.mana.value': mana.value + restored });
      parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.InvertedMana', { amount: restored })}</div>`);
    }

    // Manakapazität's own FP accumulator (see helpers/rest.mjs#applyRest,
    // which turns this into FP on the next Anpassungs-/Genesungspause) -
    // the real mana cost above (after mali/boni), regardless of whether it
    // actually got paid from Mana, a custom resource, or overflowed into
    // Life/Negative Life.
    if (manaCost > 0 && !inverted) {
      await actor.update({ 'system.manaCapacityAccumulator': (actor.system.manaCapacityAccumulator ?? 0) + manaCost });
    }

    // A custom resource spent instead of Mana (see helpers/
    // customResources.mjs) - computed against the FINAL manaCost (after
    // Überladen/extra-cost tier/discounts), unlike the dialog's own preview
    // which only ever showed the base cost. Whatever it doesn't cover falls
    // back to the normal Mana payment below.
    let manaCostAfterAltResource = inverted ? 0 : manaCost;
    const altEntry = altResourceIndex >= 0 && !inverted ? actor.system.customResources?.[altResourceIndex] : null;
    const altResource = altEntry ? effectiveManaAlternative(altEntry, 'spells', item, actor) : null;
    if (altResource?.isManaAlternative) {
      const { resourcePointsSpent, manaCovered } = computeManaAlternativeCoverage(altResource, manaCost, system.spellLevel);
      if (resourcePointsSpent > 0) {
        await payWithManaAlternative(actor, altResourceIndex, resourcePointsSpent);
        manaCostAfterAltResource = manaCost - manaCovered;
        const resourceName = altResource.name || altResource.abbreviation;
        parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.AltResourcePaid', { name: resourceName, spent: resourcePointsSpent, covered: manaCovered })}</div>`);
      }
    }

    const { lifeDelta, negativeLifeDelta } = await payManaCost(actor, manaCostAfterAltResource);
    // Abschaum: the next cast is dearer.
    await noteRepeatCast(actor, system);
    if (lifeDelta || negativeLifeDelta) {
      const fromLife = -lifeDelta + negativeLifeDelta;
      parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.ManaShortfallFromLife', { amount: fromLife })}</div>`);
      parts.push(negativeLifeOverflowHTML(actor, negativeLifeDelta));
    }

    // Hasserfüllte Macht (helpers/metamagic.mjs): the chosen hatreds cost Life.
    const hatefulLife = Math.max(0, Math.floor(system.hatefulLifeCost ?? 0));
    if (hatefulLife > 0) {
      const paidLife = await applyLifeChange(actor, -hatefulLife, { cost: true });
      parts.push(`<div class="sksk-roll-line"><strong>${game.i18n.format('SKSK.Metamagic.Hateful.LifePaid', { amount: hatefulLife })}</strong></div>`);
      parts.push(negativeLifeOverflowHTML(actor, paidLife?.negativeLifeDelta ?? 0));
    }

    // Runenzeichen leave a rune (Intarsal, helpers/runes.mjs). The Echowirkung of a rune is paid by payAbilityCast
    // instead, so it never gets here.
    await registerRune(actor, item);

    // Mana regained for casting a spell of a school (Active Effect keys
    // system.manaGainOnCast...BySchool, e.g. Wiederholte Erkenntnis) - not for
    // an ability's own effect spell.
    if (!isAbilitySpellCopy(item)) {
      const regeneration = computeCastRegeneration(actor, system);
      if (regeneration.life > 0) {
        const healed = await applyLifeChange(actor, regeneration.life);
        if (healed.lifeDelta > 0) parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.LifeGainOnCast', { amount: healed.lifeDelta })}</div>`);
      }
      const gain = computeManaGainOnCast(actor, system) + regeneration.mana;
      if (gain > 0) {
        const mana = actor.system.mana;
        const restored = Math.max(0, Math.min(mana.max, mana.value + gainedMana(actor, gain)) - mana.value);
        if (restored > 0) await actor.update({ 'system.mana.value': mana.value + restored });
        parts.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.ManaGainOnCast', { amount: restored })}</div>`);
      }
    }

    // FP for casting a spell (per its own spellLevel) belongs to its magic
    // school - only meaningful for Simple/Advanced spells, which each
    // belong to exactly one (Systemless spells have none - see
    // CONFIG.SKSK.simpleMagicSchools/advancedMagicSchools). Granted now,
    // at cast time, regardless of whether its AP cost is still owed above.
    // Split into two separately GM-configured rates by whether a Combat is
    // currently active (isCombatActive - same started/not-yet-started
    // distinction every AP/RP waiver in the system already uses), not by
    // whether THIS cast itself was part of a combat action.
    if (system.spellType === 'simple' || system.spellType === 'advanced') {
      const trigger = isCombatActive() ? 'spellCastPerLevelInCombat' : 'spellCastPerLevelOutOfCombat';
      const fpGrant = await grantSkillUsageFp(actor, system.magicSchool, trigger, system.spellLevel);
      parts.push(formatSkillFpGrantLine(fpGrant));

      // Bardic magic (an Advanced school) is also Singing's own "using
      // Bardic magic" trigger - a flat grant alongside Bardic's own
      // spellCastPerLevelInCombat/OutOfCombat above, not instead of it.
      if (system.magicSchool === 'bardic') {
        parts.push(formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'singing', 'bardicSpellCast')));
      }

      // Elementarladungen Bottom-Bar widget (opt-in, see helpers/
      // elementalCharges.mjs) - only Einfache Magieschulen charge a slot,
      // not Advanced ones.
      if (system.spellType === 'simple') {
        await registerElementalCharge(actor, system.magicSchool);
      }
    } else if (system.spellType === 'combined') {
      // Combined spells belong to no single magic-school skill, so their
      // own per-level "cast" FP uses its own GM-configured rate (the
      // "combinedMagic" pseudo-skill row on the Magieschulen tab, see
      // apps/skill-usage-fp-config.mjs) rather than grantSkillUsageFp's own
      // skill-keyed one, then gets credited to whichever real skill(s)
      // actually enabled this cast - see helpers/spells.mjs#
      // computeCombinedSpellFpTargets for the override-vs-combinedSkills
      // split logic.
      const trigger = isCombatActive() ? 'spellCastPerLevelInCombat' : 'spellCastPerLevelOutOfCombat';
      const totalAmount = Math.floor(getSkillFpRate('combinedMagic', trigger) * system.spellLevel);
      for (const { skill, amount } of computeCombinedSpellFpTargets(system, actor, totalAmount)) {
        parts.push(formatSkillFpGrantLine(await grantFlatSkillFp(actor, skill, amount)));
      }
    }

    // Magic Control and Chant Shortening both generate FP per spell cast,
    // flat (not per level) and regardless of spellType (unlike the
    // magic-school grant above) - Chant Shortening's own trigger is
    // additionally gated on Magic Control being at least level 1, per the
    // design spreadsheet.
    parts.push(formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'magicControl', 'spellCast')));
    if (getActorSkillLevel(actor, 'magicControl') >= 1) {
      parts.push(formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'chantShortening', 'spellCast')));
    }

    // Manakern's own FP grant is a flat, spell-specific value (system.
    // manaCoreFpGrant) rather than a GM-configured rate - see
    // helpers/skillFp.mjs#grantFlatSkillFp.
    parts.push(formatSkillFpGrantLine(await grantFlatSkillFp(actor, 'manaCore', system.manaCoreFpGrant)));

    // Überladen's own "used" FP, scaled by how many times this cast was
    // overcharged - granted now, at commit time (the cost was already
    // paid above), regardless of whether the effect itself is deferred.
    if (overchargeCount > 0) {
      parts.push(formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'overcharge', 'overchargeUsed', overchargeCount)));
    }
  }

  return { aborted: false, parts, deferred, manaCost };
}

/**
 * The informational lines of a cast: ranges, duration and - unless compact -
 * the casting methods and the (enriched) description.
 * @param {Item} item
 * @param {object} ctx   See paySpellCast.
 * @param {boolean} compact   Leave out casting methods and description.
 * @return {Promise<string[]>}
 */
async function renderSpellInfoParts(item, ctx, compact) {
  const actor = item.actor;
  const system = item.system;
  const parts = [];

  // 5. Ranges + indicator.
  if (system.ranges?.length) {
    // The Elementarist ability's own Luft-Ladungen bonus (helpers/
    // elementalChargeEffects.mjs) - +2m per charge on top of the spell's
    // own stored range (never on a cuboid's volume).
    const airChargeBonus = actor ? getElementalAirRangeBonus(actor) : 0;
    const rangesLabel = computeEffectiveRanges(system, ctx.extraCostTier, ctx.extraCostCounts, ctx.variableMana, actor)
      .map(r => formatRangeLabel(r, airChargeBonus))
      .join(', ');
    parts.push(`<div class="sksk-roll-line"><strong>${game.i18n.localize('SKSK.Spell.Ranges')}:</strong> ${rangesLabel}</div>`);
  }

  // 6. Duration, only when described.
  if (system.duration) {
    // The caster's own duration factor (Active Effect keys
    // system.spellDurationMultiplier...) changes the shown duration too.
    const durationFactor = getSpellDurationMultiplier(item.actor, getSpellSchool(system));
    const scaled = durationFactor !== 1 ? scaleDurationText(system.duration, durationFactor) : null;
    // Nachhallende Stimme: the effects of the spell last at least that many rounds.
    const minRounds = item.actor?.system?.spellMinDurationRounds?.[getSpellSchool(system)] ?? 0;
    const atLeast = minRounds > 0 ? ` (${game.i18n.format('SKSK.Spell.MinimumDuration', { rounds: minRounds })})` : '';
    parts.push(`<div class="sksk-roll-line"><strong>${game.i18n.localize('SKSK.Spell.DurationLabel')}:</strong> ${scaled ? scaled.text : system.duration}${atLeast}</div>`);
  }
  if (compact) return parts;

  // 7. Wirkmethoden (casting methods).
  const castingMethodsLabel = formatCastingMethodsLine(system);
  if (castingMethodsLabel) {
    parts.push(`<div class="sksk-roll-line"><strong>${game.i18n.localize('SKSK.Spell.CastingMethodsLabel')}:</strong> ${castingMethodsLabel}</div>`);
  }

  // 8. Description.
  const descriptionHTML = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
    system.description ?? '', { relativeTo: item, secrets: item.isOwner }
  );
  parts.push(`<div class="sksk-roll-description">${descriptionHTML}</div>`);
  return parts;
}


/**
 * Post a mid-payoff progress line for a still-pending spell (own chat
 * message, speaking as the actor - not yet the spell's own card) - shared
 * by both debt kinds' "still not done" branch in handlePendingSpellTurnStart.
 * @param {Actor} actor
 * @param {string} label
 * @param {string} lineHTML
 * @param {{label: string, amount: number}|null} reflexGrant
 * @return {Promise<ChatMessage>}
 */
async function postPendingSpellProgress(actor, label, lineHTML, reflexGrant) {
  const parts = [formatRollCardHeading(label), lineHTML, formatSkillFpGrantLine(reflexGrant)];
  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: label,
    content: `<div class="sksk-chat-card sksk-action-card">${parts.join('')}</div>`,
  };
  ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
  return ChatMessage.create(messageData);
}

/**
 * A pending spell's debt fully paid off (either kind - see
 * handlePendingSpellTurnStart): clears pendingSpell, turns Concentration
 * off, and finally lets the spell take effect (see renderSpellEffectParts,
 * with whatever Überladen count/extra-cost tier the original cast used -
 * see data/actor-base.mjs#pendingSpell.overchargeCount/extraCostTier),
 * posted in its own chat message.
 * @param {Actor} actor
 * @param {Item|undefined} item
 * @param {{label: string, amount: number}|null} reflexGrant
 * @param {number} [overchargeCount=0]
 * @param {number} [extraCostTier=0]
 * @return {Promise<void>}
 */
async function resolvePendingSpell(actor, item, reflexGrant, overchargeCount = 0, extraCostTier = 0, extraCostCounts = [], variableMana = null, element = null, variants = [], ritualCast = false) {
  await actor.update({ 'system.pendingSpell.itemId': '' });
  await releaseConcentration(actor);
  if (!item) return;

  const parts = [formatRollCardHeading(item.name)];
  if (element) {
    parts.push(`<div class="sksk-roll-line sksk-roll-element"><strong>${game.i18n.localize('SKSK.Spell.Element.Label')}:</strong> ${game.i18n.localize(CONFIG.SKSK.damageTypes[element] ?? element)}</div>`);
  }
  const pendingItem = createVariantItem(item, variants);
  parts.push(...(await renderSpellEffectParts(pendingItem, overchargeCount, extraCostTier, extraCostCounts, variableMana, element, 0, null, ritualCast)));
  if (pendingItem.system.metaDouble) {
    parts.push(`<div class="sksk-multicast-heading">${game.i18n.localize('SKSK.Metamagic.SecondTarget')}</div>`,
      ...(await renderSpellEffectParts(pendingItem, overchargeCount, extraCostTier, extraCostCounts, variableMana, element, 0, null, ritualCast)));
  }
  parts.push(renderInvestRecast(pendingItem, { overcharge: overchargeCount, extraCostTier, extraCostCounts, variableMana, element, ritualCast }));
  parts.push(formatSkillFpGrantLine(reflexGrant));
  await postSpellChatCard(item, parts);
}

/**
 * Pay down a pending spell's still-owed debt at the start of this actor's
 * Combat turn - either kind (see rollSpellItem): a fixed AP amount, paying
 * as much as current AP allows each turn, or a "minutes"-unit ritual's own
 * round counter, which instead drains ALL current AP every turn regardless
 * of amount and just counts down by 1. Once either debt reaches 0, the
 * spell finally takes effect (see resolvePendingSpell) and Concentration is
 * turned off. A no-op outside of Concentration (a failed Concentration
 * check already reset both debt fields itself - see helpers/
 * statusEffects.mjs#checkConcentration - which is what actually cancels
 * the spell).
 * @param {Actor} actor
 * @return {Promise<void>}
 */
export async function handlePendingSpellTurnStart(actor) {
  const pending = actor.system.pendingSpell;
  const hasApDebt = (pending?.apCost ?? 0) > 0;
  const hasRoundsDebt = (pending?.roundsRemaining ?? 0) > 0;
  if ((!hasApDebt && !hasRoundsDebt) || getStatusStacks(actor, 'concentration') <= 0) return;

  const item = actor.items.get(pending.itemId);
  const label = item?.name ?? game.i18n.localize('SKSK.StatusEffect.Concentration.Name');
  const overchargeCount = pending.overchargeCount ?? 0;
  const extraCostTier = pending.extraCostTier ?? 0;
  const extraCostCounts = pending.extraCostCounts ?? [];
  const variableMana = item?.system.manaCostVariable ? (pending.variableMana ?? 0) : null;
  const element = pending.element || null;
  const variants = [...(pending.variants ?? [])];

  if (hasRoundsDebt) {
    const drained = actor.system.actionPoints.value;
    const remaining = pending.roundsRemaining - 1;
    await actor.update({
      'system.actionPoints.value': 0,
      'system.pendingSpell.roundsRemaining': remaining,
    });
    const reflexGrant = drained > 0 ? await checkReflexActionTrigger(actor) : null;

    if (remaining > 0) {
      await postPendingSpellProgress(
        actor, label,
        `<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.RitualRoundPassed', { remaining })}</div>`,
        reflexGrant
      );
      return;
    }

    await resolvePendingSpell(actor, item, reflexGrant, overchargeCount, extraCostTier, extraCostCounts, variableMana, element, variants, !!pending.ritual);
    return;
  }

  const ap = actor.system.actionPoints.value;
  const paid = Math.min(ap, pending.apCost);
  const remaining = pending.apCost - paid;
  await actor.update({
    'system.actionPoints.value': ap - paid,
    'system.pendingSpell.apCost': remaining,
  });
  const reflexGrant = paid > 0 ? await checkReflexActionTrigger(actor) : null;

  if (remaining > 0) {
    await postPendingSpellProgress(
      actor, label,
      `<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.ApPaidTowardSpell', { paid, remaining })}</div>`,
      reflexGrant
    );
    return;
  }

  await resolvePendingSpell(actor, item, reflexGrant, overchargeCount, extraCostTier, extraCostCounts, variableMana, element, variants, !!pending.ritual);
}

/**
 * Shared core of rolling a Spell's own saving throw, self-service: the
 * clicking user's own assigned character (never resolveClickDefender - a
 * saving-throw button is posted in public chat for the TARGET's own player
 * to roll for themselves) rolls 1d20 plus their best applicable attribute
 * modifier or skill level (they "may use whichever they have") against the
 * DC (computed from the CASTER's own bonuses). Shared by both
 * rollSavingThrowFromChat below (the plain, informational button rendered
 * above Damage entries - see renderSavingThrowButton) and
 * rollSpellEffectSaveFromChat (the separate, effect-gating button rendered
 * for statusEffects/foundryEffects entries - see
 * renderSpellEffectSaveButtonHTML), which both need the exact same roll
 * resolution but differ in what happens afterward.
 * @param {Actor} rollingActor   The clicking user's own character - who
 *   actually rolls (and, for the effect-gating caller, who the effect(s)
 *   land on if they fail).
 * @param {Item} casterItem   The spell item, for computing the DC against
 *   its own caster's bonuses.
 * @param {object} save   An entry from SKSKSpell#savingThrows.
 * @param {number} saveIndex
 * @param {number} overchargeCount
 * @param {string} mode   See helpers/criticalRolls.mjs#chooseGenericRollMode.
 * @param {boolean} ignoreSpecial   Shift+click - excludes Spezial-Boni from
 *   the best applicable attribute modifier for this one roll (Modifikator-
 *   Boni still apply; skill-based saves are unaffected either way).
 * @param {number|null} [contestTotal=null]   For a "Wettstreit" (contest)
 *   saving throw (save.contest) - the caster's own roll total, already
 *   fixed at button-render time (see renderSavingThrowButton/
 *   rollContestCasterRoll) and passed through from the button's own
 *   data-contest-total. Used as the value to beat instead of computing a
 *   DC from save.baseValue.
 * @return {Promise<{dc: number, roll: Roll, criticalType: string|null, success: boolean, saveLabel: string, outcome: string, luckHTML: string, best: {label: string, value: number, attributeKey: string|null}, result: object, isContest: boolean}>}
 */
export async function resolveAndRollSavingThrow(rollingActor, casterItem, save, saveIndex, overchargeCount, mode, ignoreSpecial, contestTotal = null, dcBonus = 0) {
  let best = null;
  const modField = ignoreSpecial ? 'modExcludingSpecial' : 'mod';
  for (const [attributeKey, enabled] of Object.entries(save.testAttributes ?? {})) {
    if (!enabled) continue;
    const mod = rollingActor.system.attributes?.[attributeKey]?.[modField] ?? 0;
    if (!best || mod > best.value) {
      best = { label: game.i18n.localize(CONFIG.SKSK.attributeAbbreviations[attributeKey]).toUpperCase(), value: mod, attributeKey };
    }
  }
  for (const skillKey of save.testSkills ?? []) {
    const level = getActorSkillLevel(rollingActor, skillKey);
    if (!best || level > best.value) {
      best = { label: game.i18n.localize(getSkillLabel(skillKey)), value: level, attributeKey: null };
    }
  }
  // Tod: every tested attribute adds up instead of the best one.
  if (casterItem.system.rules?.saveSum) {
    const tested = Object.entries(save.testAttributes ?? {}).filter(([, enabled]) => enabled).map(([key]) => key);
    best = {
      label: tested.map(key => game.i18n.localize(CONFIG.SKSK.attributeAbbreviations[key]).toUpperCase()).join(' + '),
      value: tested.reduce((sum, key) => sum + (rollingActor.system.attributes?.[key]?.[modField] ?? 0), 0),
      attributeKey: tested[0] ?? null,
    };
  }
  best ??= { label: '', value: 0, attributeKey: null };

  // Blutfluch: saves against Wounds are harder for who is under it.
  const wounds = (casterItem.system.statusEffects ?? []).some(entry => entry.statusId === 'wound' && entry.trigger === 'save' && (entry.savingThrowIndex ?? 0) === saveIndex);
  const dc = contestTotal ?? computeSavingThrowValue(save, casterItem.actor, overchargeCount, dcBonus, casterItem.system)
    + (wounds ? Number(rollingActor.system.woundSaveDc) || 0 : 0);
  // Fluch der Machtketten: a second attribute on top.
  const extraAttribute = save.extraTargetAttribute ? rollingActor.system.attributes?.[save.extraTargetAttribute]?.[modField] ?? 0 : 0;
  // Saves against a spell get the flat bonus of the key system.saveBonusVsMagic (Runenaura).
  const magicBonus = (casterItem.type === 'spell' ? (rollingActor.system.saveBonusVsMagic ?? 0) : 0)
    + (rollingActor.system.saveBonusAll ?? 0);
  // Magischer Scharfschütze: a spell without an attack roll whose damage a save decides gives the target a malus on that roll.
  const damageMalus = casterItem.type === 'spell' && !casterItem.system.attackRoll?.enabled
    && (casterItem.system.damages ?? []).some(damage => damage.trigger === 'save' && (damage.savingThrowIndex ?? 0) === saveIndex)
    ? Math.max(0, Number(casterItem.actor?.system?.spellDamageSaveMalus) || 0) : 0;
  // Spiegelbild: a spell without an attack roll aimed at a creature with duplicates.
  const mirrorBonus = casterItem.type === 'spell' && casterItem.actor !== rollingActor && !casterItem.system.attackRoll?.enabled
    && !hasAreaShape(casterItem.system) && getMirror(rollingActor) ? 5 : 0;
  // A Concentration check: the skill and its bonus come on top of the attribute.
  const concentration = save.concentration
    ? getActorSkillLevel(rollingActor, 'concentration') + (Number(rollingActor.system.concentrationBonus) || 0) : 0;
  const formula = applyHolyAura(applyD20Malus(`1d20 + ${best.value + magicBonus - damageMalus + mirrorBonus + concentration + extraAttribute}`, rollingActor, best.attributeKey), rollingActor);
  const result = await evaluateD20WithMode(formula, rollingActor.getRollData(), mode);
  const { roll, doubleCritical } = result;
  // Magische Erfahrung: a critical failure of a save (or contest) against a spell is a normal roll.
  const failureIgnored = casterItem.type === 'spell' && result.criticalType === 'failure'
    && (Number(rollingActor.system.spellCritFailureIgnored) || 0) > 0;
  const criticalType = failureIgnored ? null : result.criticalType;
  // Meisterhafte Fähigkeiten: the save counts at least as much as the value of the attribute it uses.
  const saveFloor = getAttributeRollFloor(rollingActor, best.attributeKey ? [best.attributeKey] : []);
  const saveRaised = raiseRollToFloor(roll, criticalType, saveFloor);
  const caught = String(save.autoFailStatuses ?? '').split(',').map(id => id.trim()).some(id => id && rollingActor.statuses.has(id));
  const success = !caught && (resolveCheckSuccess(roll.total, dc, criticalType) || await rescueFailedSave(rollingActor, criticalType));
  await memorizeSpell(rollingActor, casterItem);
  const saveLabel = save.label || game.i18n.format('SKSK.Spell.SavingThrow.Numbered', { number: saveIndex + 1 });
  const outcomeKey = caught ? 'SKSK.Spell.Roll.Failure'
    : criticalType === 'success' ? 'SKSK.Spell.Roll.CriticalSuccess'
    : criticalType === 'failure' ? 'SKSK.Spell.Roll.CriticalFailure'
    : success ? 'SKSK.Spell.Roll.Success' : 'SKSK.Spell.Roll.Failure';
  const outcome = wrapCriticalInline(game.i18n.localize(outcomeKey), criticalType);

  // Luck's own "criticalRoll"/"doubleCriticalRoll" FP - any generic (non-
  // Angriffswurf) D20 roll's critical success/double critical, see
  // helpers/criticalRolls.mjs#evaluateD20WithMode.
  let luckHTML = (saveRaised ? floorNoteHTML(saveFloor) : '') + (criticalType === 'success'
    ? formatSkillFpGrantLine(await grantSkillUsageFp(rollingActor, 'luck', 'criticalRoll'))
    : '');
  if (doubleCritical) {
    luckHTML += formatSkillFpGrantLine(await grantSkillUsageFp(rollingActor, 'luck', 'doubleCriticalRoll'));
  }
  if (failureIgnored) luckHTML += `<div class="sksk-roll-line">${game.i18n.localize('SKSK.Spell.Roll.CritFailureIgnoredSave')}</div>`;
  if (criticalType === 'voluntary') luckHTML += `<div class="sksk-roll-line">${game.i18n.localize('SKSK.GenericRoll.FailedOnPurpose')}</div>`;
  if (caught) luckHTML += `<div class="sksk-roll-line">${game.i18n.localize('SKSK.Earth.AutoFail')}</div>`;

  return { dc, roll, criticalType, success, saveLabel, outcome, luckHTML, best, result, isContest: contestTotal != null };
}

/**
 * Perfektes Gedächtnis (system.spellMemory): keep the names of the spells saved against, so the next save against one of
 * them recommends Advantage (helpers/rollRecommendation.mjs).
 * @param {Actor} actor   The one who rolled.
 * @param {Item} item   The spell.
 */
async function memorizeSpell(actor, item) {
  if (item?.type !== 'spell' || getSpellSchool(item.system) === 'special' || (actor?.system?.spellMemory ?? 0) <= 0) return;
  const seen = actor.getFlag('sksk', 'spellsSeen') ?? [];
  if (!seen.includes(item.name)) await actor.setFlag('sksk', 'spellsSeen', [...seen, item.name]);
}

/**
 * Reminder lines under a saving throw against a spell (Magieschlächter: Vorteil, wenn der Zaubernde in Waffenreichweite ist).
 * @param {Actor} actor   The one who rolls.
 * @param {Item} item   The spell.
 * @return {string}
 */
function renderSaveReminders(actor, item) {
  if (item?.type !== 'spell' || (actor?.system?.spellSaveAdvantageNearCaster ?? 0) <= 0) return '';
  return `<div class="sksk-roll-line">${game.i18n.localize('SKSK.Spell.Roll.SaveNearCasterReminder')}</div>`;
}

/**
 * Magiebann: remember a passed save against a spell (helpers/spellNegation.mjs).
 * @param {Actor} actor   The one who rolled.
 * @param {Item} item   The spell.
 * @param {string|undefined} messageId   The spell card.
 * @param {number} saveIndex
 * @param {boolean} success
 * @return {Promise<string>}   The chat line.
 */
async function recordNegatedSpell(actor, item, messageId, saveIndex, success) {
  if (item.type !== 'spell') return '';
  const negated = await recordSpellSave(actor, messageId, saveIndex, success);
  return negated ? `<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.Negated', { name: foundry.utils.escapeHTML(actor.name) })}</div>` : '';
}

/**
 * Whether this creature stands too far for the saving throw of a spell that only asks for one up close (Lufthammer);
 * says so if it does.
 */
function isBeyondNearRange(item, actor) {
  const near = item.system.rules?.nearRange ?? 0;
  if (!(near > 0) || !item.actor || actor === item.actor) return false;
  const metres = actorDistance(item.actor, actor);
  if (metres === null || metres <= near) return false;
  ui.notifications.info(game.i18n.format('SKSK.Spell.Roll.TooFarForSave', { name: actor.name, metres: near }));
  return true;
}

/**
 * Handle a click on a saving-throw button in chat: roll 1d20 plus the
 * clicking user's (selected token's, else assigned character's - see
 * helpers/damageApplication.mjs#resolveClickRoller) best applicable attribute modifier or skill level (the
 * target "may use whichever they have"), and post the result against the
 * saving throw's DC - including whatever Überladen (Overcharge) count the
 * original cast baked into the button (see renderSavingThrowButton). Purely
 * informational - never gates anything itself (Damage stays manually
 * applied via its own Apply Damage button either way); see
 * rollSpellEffectSaveFromChat below for the separate, effect-gating sibling.
 * @param {string} itemUuid
 * @param {number} saveIndex
 * @param {number} [overchargeCount=0]
 * @param {boolean} [ignoreSpecial=false]   Shift+click on the chat button
 *   (see sksk.mjs's "rollSavingThrow" delegate).
 * @param {number|null} [contestTotal=null]   See resolveAndRollSavingThrow's
 *   own contestTotal param - passed through from the button's
 *   data-contest-total for a "Wettstreit" (contest) saving throw.
 * @return {Promise<ChatMessage|void>}
 */
export async function rollSavingThrowFromChat(itemUuid, saveIndex, overchargeCount = 0, ignoreSpecial = false, contestTotal = null, dcBonus = 0, variants = [], messageId = undefined) {
  const realItem = await fromUuid(itemUuid);
  const item = realItem ? createVariantItem(realItem, variants) : null;
  if (!item) return ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.ItemNotFound'));

  const save = item.system.savingThrows?.[saveIndex];
  if (!save) return ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.ItemNotFound'));

  const actor = resolveClickRoller();
  if (!actor) return ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.NoCharacter'));
  if (isBeyondNearRange(item, actor)) return;

  const mode = await chooseGenericRollMode(recommendSaveMode(actor, {
    testAttributes: save.testAttributes, testSkills: save.testSkills, disadvantageStatuses: save.disadvantageStatuses,
    modField: ignoreSpecial ? 'modExcludingSpecial' : 'mod', getSkillLevel: key => getActorSkillLevel(actor, key),
    fromSpell: getSpellSchool(item.system) !== 'special', spellName: item.name,
  }), { allowFail: true });
  if (!mode) return;

  const r = await resolveAndRollSavingThrow(actor, item, save, saveIndex, overchargeCount, mode, ignoreSpecial, contestTotal, dcBonus);
  const negatedHTML = await recordNegatedSpell(actor, item, messageId, saveIndex, r.success);
  await sendSpellEvent('spellSave', { item: realItem, saver: actor, success: r.success });
  let bloodHTML = '';
  if (item.system.rules?.siphon && item.actor) bloodHTML += await siphonMana(item, actor, r.success);
  if (item.system.rules?.powerChain && r.success && item.actor) bloodHTML += await chainRecoil(item);

  const vsLabel = r.isContest ? game.i18n.format('SKSK.Spell.Roll.VsContestTotal', { total: r.dc }) : `DC ${r.dc}`;
  const flavor = `${r.saveLabel} (${r.best.label}) ${game.i18n.localize('SKSK.Spell.Roll.Vs')} ${vsLabel}: ${r.outcome}`;
  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor,
    content: `<div class="sksk-chat-card sksk-action-card">${formatRollCardHeading(r.saveLabel)}${wrapCriticalBlock(await r.roll.render(), r.criticalType)}${r.luckHTML}${renderSaveReminders(actor, item)}${negatedHTML}${bloodHTML}</div>`,
    rolls: [r.roll],
  };
  ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
  return ChatMessage.create(messageData);
}

/**
 * Render a spell's own saving-throw button for a specific savingThrowIndex's
 * status/Foundry effect entries (see data/spell.mjs#statusEffects/
 * foundryEffects) - unlike renderSavingThrowButton (purely informational),
 * clicking this one rolls the save AND (on failure) immediately applies
 * every entry tied to that same index, all in one click (see
 * rollSpellEffectSaveFromChat below) - multiple entries sharing the same
 * savingThrowIndex are naturally merged into this one button. Empty string
 * if that index has no qualifying entries.
 * A "Wettstreit" (contest) saving throw (save.contest) has no fixed DC -
 * the caster's own d20 roll happens right here instead (see
 * rollContestCasterRoll), shown inline, with its total stashed on the
 * button for whoever clicks it later to roll against.
 * @param {Item} item
 * @param {number} savingThrowIndex
 * @param {number} [overchargeCount=0]
 * @return {Promise<string>}
 */
async function renderSpellEffectSaveButtonHTML(item, savingThrowIndex, overchargeCount = 0, dcBonus = 0, extraCostTier = 0, extraCostCounts = [], element = null, extra = '') {
  const extraAttrs = `data-extra-tier="${extraCostTier}" data-extra-counts="${extraCostCounts.join(',')}"${element ? ` data-element="${element}"` : ''} data-variants="${variantAttribute(item)}"${extra}`;
  const save = item.system.savingThrows?.[savingThrowIndex];
  if (!save) return '';
  const label = save.label || game.i18n.format('SKSK.Spell.SavingThrow.Numbered', { number: savingThrowIndex + 1 });
  if (save.contest) {
    const casterRoll = await rollContestCasterRoll(save, item.actor, dcBonus, item.system);
    const rollHTML = await casterRoll.roll.render();
    return `<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.ContestCasterRoll', { label })}</div>${rollHTML}
    <button type="button" class="sksk-roll-hit-eval" data-action="rollSpellEffectSave"
      data-item-uuid="${item.uuid}" data-save-index="${savingThrowIndex}" data-overcharge="${overchargeCount}" data-dc-bonus="${dcBonus}" ${extraAttrs} data-contest-total="${casterRoll.total}">
      ${game.i18n.format('SKSK.Spell.RollEffectSavingThrowContest', { label, total: casterRoll.total })}
    </button>`;
  }
  const dc = computeSavingThrowValue(save, item.actor, overchargeCount, dcBonus, item.system);
  return `<button type="button" class="sksk-roll-hit-eval" data-action="rollSpellEffectSave"
    data-item-uuid="${item.uuid}" data-save-index="${savingThrowIndex}" data-overcharge="${overchargeCount}" data-dc-bonus="${dcBonus}" ${extraAttrs}>
    ${game.i18n.format('SKSK.Spell.RollEffectSavingThrow', { label, dc })}
  </button>`;
}

/**
 * Handle a click on a spell effect's own saving-throw button (see
 * renderSpellEffectSaveButtonHTML above): the clicking user's own character
 * rolls their save (same self-service resolution as rollSavingThrowFromChat,
 * sharing its core via resolveAndRollSavingThrow) and - unlike that plain
 * informational button - immediately applies every statusEffects/
 * foundryEffects entry tied to this savingThrowIndex (see helpers/
 * damageApplication.mjs#applySpellEffectGroup) if, and only if, the save was
 * FAILED (a successful save resists every one of them).
 * @param {string} itemUuid
 * @param {number} saveIndex
 * @param {number} [overchargeCount=0]
 * @param {boolean} [ignoreSpecial=false]
 * @param {number|null} [contestTotal=null]   See resolveAndRollSavingThrow's
 *   own contestTotal param - passed through from the button's
 *   data-contest-total for a "Wettstreit" (contest) saving throw.
 * @return {Promise<ChatMessage|void>}
 */
export async function rollSpellEffectSaveFromChat(itemUuid, saveIndex, overchargeCount = 0, ignoreSpecial = false, contestTotal = null, dcBonus = 0, extraCostTier = 0, extraCostCounts = [], element = null, variants = [], messageId = undefined, { damage = [], ongoing = [], techniqueItemUuid = null, cauter = null } = {}) {
  const realItem = await fromUuid(itemUuid);
  const item = realItem ? createVariantItem(realItem, variants) : null;
  if (!item) return ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.ItemNotFound'));

  const save = item.system.savingThrows?.[saveIndex];
  if (!save) return ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.ItemNotFound'));

  const actor = resolveClickRoller();
  if (!actor) return ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.NoCharacter'));
  if (isBeyondNearRange(item, actor)) return;
  if (item.system.rules?.saveAfterHit && getRecordedHitEvaluation(messageId, actor.uuid)?.hit === false) {
    return ui.notifications.info(game.i18n.localize('SKSK.DeathSpell.NotHit'));
  }

  // Gravitationsreduktion: the target may take the spell without resisting.
  if (item.system.rules?.voluntarySave) {
    const resists = await foundry.applications.api.DialogV2.confirm({
      window: { title: item.name }, content: `<p>${game.i18n.format('SKSK.Space.Resist', { name: foundry.utils.escapeHTML(actor.name) })}</p>`, rejectClose: false,
    });
    if (resists === null || resists === undefined) return;
    if (!resists) {
      const applied = await applySpellEffectGroup(itemUuid, 'save', saveIndex, actor, extraCostTier, extraCostCounts, element, variants, { cauter });
      return ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        content: `<div class="sksk-chat-card sksk-action-card">${formatRollCardHeading(item.name)}${applied}</div>`,
      });
    }
  }

  const mode = await chooseGenericRollMode(recommendSaveMode(actor, {
    testAttributes: save.testAttributes, testSkills: save.testSkills, disadvantageStatuses: save.disadvantageStatuses,
    modField: ignoreSpecial ? 'modExcludingSpecial' : 'mod', getSkillLevel: key => getActorSkillLevel(actor, key),
    fromSpell: getSpellSchool(item.system) !== 'special', spellName: item.name,
    // A save that decides over instant death counts as one against death.
    damageTypes: [...(item.system.damages ?? []).map(damage => damage.damageType),
      ...(item.system.rules?.critFailKills || item.system.rules?.killOnFail ? ['kill'] : [])],
    statuses: (item.system.statusEffects ?? []).filter(entry => entry.trigger === 'save' && (entry.savingThrowIndex ?? 0) === saveIndex).map(entry => entry.statusId),
  }), { allowFail: true });
  if (!mode) return;

  const r = await resolveAndRollSavingThrow(actor, item, save, saveIndex, overchargeCount, mode, ignoreSpecial, contestTotal, dcBonus);
  const negatedHTML = await recordNegatedSpell(actor, item, messageId, saveIndex, r.success);
  await sendSpellEvent('spellSave', { item: realItem, saver: actor, success: r.success });
  let appliedHTML = negatedHTML;
  if (!r.success) {
    await noteAnalysisFailed(item, actor);
    appliedHTML += await applySpellEffectGroup(itemUuid, 'save', saveIndex, actor, extraCostTier, extraCostCounts, element, variants, { cauter })
      + await applyOngoingGroup(ongoing, 'save', saveIndex, actor);
  } else if ((item.system.foundryEffects ?? []).some(entry => entry.trigger === 'saveSuccess')) {
    appliedHTML += await applySpellEffectGroup(itemUuid, 'saveSuccess', saveIndex, actor, extraCostTier, extraCostCounts, element, variants, { cauter });
  }
  const rules = item.system.rules ?? {};
  // Dislokationswelle: a failed save moves the creature.
  if (!r.success && rules.forcedTeleport) appliedHTML += await forcedTeleport(realItem, actor);
  if (r.success && rules.immunityMinutes > 0) await addSpellImmunity(actor, item.name, rules.immunityMinutes);
  // Bezaubernd: a contest lost badly turns the spell on its caster.
  if (r.success && r.isContest && rules.reverseMargin > 0 && item.actor && item.actor !== actor && r.roll.total - r.dc >= rules.reverseMargin) {
    appliedHTML += `<div class="sksk-roll-line">${game.i18n.format('SKSK.SpellLink.Reversed', { name: foundry.utils.escapeHTML(item.actor.name) })}</div>`;
    const data = { itemUuid, group: 'save', savingThrowIndex: saveIndex, defenderUuid: item.actor.uuid, extraCostTier, extraCostCounts, element, variants, ongoing: [], casterUuid: actor.uuid };
    if (item.actor.isOwner) await postSpellEffect(data);
    else requestGmAction('applySpellEffect', data);
  }
  // Changed memories: the caster's roll is noted for the later Aura roll; the target sees nothing of it.
  if (!r.success && r.isContest && rules.memory) {
    const data = { casterName: item.actor?.name ?? '', spellName: item.name, targetUuid: actor.uuid, total: r.dc };
    if (game.user.isGM) await noteMemory(data);
    else requestGmAction('noteMemory', data);
  }
  // Full, half or no damage, for the creature that rolled. A negated spell (Magiebann) does nothing.
  // Richten: a creature weak to the element dies on a failed save.
  const weak = !!rules.judgement && !actor.system.ignoreWeaknesses && getSkillStacks(actor, `${rules.judgement}Weakness`) > 0;
  const dealt = rules.judgement ? judgementEntries(damage, weak, r.success) : damage;
  let entries = r.success && negatedHTML ? [] : entriesForSave(dealt, r.success);
  if (r.success && rules.negativeLifeOnFail) entries = entries.map(({ negativeLifeShare, ...entry }) => entry);
  // Schneidender Ton: nothing on a critical success, death on a critical failure.
  if (rules.critSaveNone && r.criticalType === 'success') entries = [];
  if (rules.critFailKills && r.criticalType === 'failure') {
    entries = [...entries, { damageType: 'kill', amount: 1, school: getSpellSchool(item.system), ...(rules.reviveSurcharge > 0 ? { reviveSurcharge: rules.reviveSurcharge } : {}) }];
  }
  // Dunkelspeerregen: the further the save is missed, the more dice.
  if (!r.success && rules.marginDamage) {
    const margin = await rollMarginDamage(item, failedBy(r.dc, r.roll.total), overchargeCount);
    if (margin) {
      appliedHTML += margin.html;
      entries = [...entries, margin.entry];
    }
  }
  // Innblutstachel: the further the save is missed, the more dice and Wounds.
  if (!r.success && rules.marginStep > 0) {
    const extra = await marginWounds(item, actor, r.dc, r.roll.total);
    if (extra) {
      appliedHTML += extra.html;
      entries = [...entries, extra.entry];
    }
  }
  if (rules.siphon && item.actor) appliedHTML += await siphonMana(item, actor, r.success);
  if (rules.powerChain && r.success && item.actor) appliedHTML += await chainRecoil(item);
  const technique = !r.success && techniqueItemUuid ? { itemUuid: techniqueItemUuid } : null;
  if (entries.length || technique) {
    if (r.success && dealt.some(entry => entry.onSave === 'half')) appliedHTML += `<div class="sksk-roll-line">${game.i18n.localize('SKSK.Ongoing.HalfDamage')}</div>`;
    appliedHTML += renderApplyDamageButton(item.actor, entries, null, technique, null, 0, null, actor.uuid);
  } else if (r.success && damage.length) {
    appliedHTML += `<div class="sksk-roll-line">${game.i18n.localize('SKSK.Ongoing.NoDamage')}</div>`;
  }

  const vsLabel = r.isContest ? game.i18n.format('SKSK.Spell.Roll.VsContestTotal', { total: r.dc }) : `DC ${r.dc}`;
  const flavor = `${r.saveLabel} (${r.best.label}) ${game.i18n.localize('SKSK.Spell.Roll.Vs')} ${vsLabel}: ${r.outcome}`;
  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor,
    content: `<div class="sksk-chat-card sksk-action-card">${formatRollCardHeading(r.saveLabel)}${wrapCriticalBlock(await r.roll.render(), r.criticalType)}${r.luckHTML}${renderSaveReminders(actor, item)}${appliedHTML}</div>`,
    rolls: [r.roll],
    // The save that lays Schwächendes Licht does not use up one of its charges.
    ...(item.system.rules?.d20Charges ? { flags: { sksk: { noCharge: true } } } : {}),
  };
  ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
  return ChatMessage.create(messageData);
}

/**
 * Whether a spell has any status/Foundry effect entries tied to the given
 * non-save trigger group - "save" entries are handled separately, keyed by
 * savingThrowIndex (see renderSpellEffectSaveButtonHTML above).
 * @param {object} system
 * @param {"attack"|"unconditional"} group
 * @return {boolean}
 */
function spellHasEffectsForGroup(system, group, extraCostTier = 0) {
  return (system.statusEffects ?? []).some((e, i) => e.trigger === group && resolveSpellStatusStacks(system, i, extraCostTier) !== null)
    || (system.foundryEffects ?? []).some((e, i) => e.trigger === group && isSpellFoundryEffectActive(system, i, extraCostTier));
}

/**
 * Render a spell's own "Effekt anwenden" button for a non-save trigger
 * group ("attack"/"unconditional") - applies every status/Foundry effect
 * entry tied to that group (see helpers/damageApplication.mjs#
 * applySpellEffectGroup), merged into one click, resolving the defender the
 * same way Apply Damage does (helpers/damageApplication.mjs#
 * resolveClickDefender - unlike the self-service saving-throw buttons
 * above, since these groups aren't gated by a roll at all). Empty string if
 * the spell has no such entries.
 * @param {Item} item
 * @param {"attack"|"unconditional"} group
 * @return {string}
 */
export function renderSpellEffectApplyButtonHTML(item, group, extraCostTier = 0, extraCostCounts = [], element = null, payloads = [], extra = '') {
  const ongoing = payloads.filter(payload => payload.trigger === group);
  if (!ongoing.length && !spellHasEffectsForGroup(item.system, group, extraCostTier)) return '';
  return `<button type="button" class="sksk-apply-damage" data-action="applySpellEffect"
    data-item-uuid="${item.uuid}" data-group="${group}" data-extra-tier="${extraCostTier}" data-extra-counts="${extraCostCounts.join(',')}"${element ? ` data-element="${element}"` : ''} data-variants="${variantAttribute(item)}"${ongoingAttribute(ongoing)}${extra}>
    ${game.i18n.localize('SKSK.Spell.ApplyEffect')}
  </button>`;
}

/**
 * Handle a click on a spell effect's own "Effekt anwenden" button (see
 * renderSpellEffectApplyButtonHTML above) - resolves the defender (helpers/
 * damageApplication.mjs#resolveClickDefender) and applies every entry tied
 * to that group unconditionally (see helpers/damageApplication.mjs#
 * applySpellEffectGroup).
 * @param {string} itemUuid
 * @param {"attack"|"unconditional"} group
 * @return {Promise<ChatMessage|void>}
 */
export async function applySpellEffectFromChat(itemUuid, group, extraCostTier = 0, extraCostCounts = [], element = null, variants = [], ongoing = [], cauter = null) {
  const item = await fromUuid(itemUuid);
  const defender = resolveClickDefender(item?.actor ?? null);
  if (!defender) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoDefender'));
  const data = { itemUuid, group, defenderUuid: defender.uuid, extraCostTier, extraCostCounts, element, variants, ongoing, cauter };
  // A player cannot write to someone else's creature: the GM does it.
  if (!defender.isOwner) {
    if (requestGmAction('applySpellEffect', data)) return;
    return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  }
  return postSpellEffect(data);
}

async function postSpellEffect({ itemUuid, group, defenderUuid, extraCostTier, extraCostCounts, element, variants, ongoing, savingThrowIndex = null, casterUuid = null, cauter = null }) {
  const item = await fromUuid(itemUuid);
  const defender = await fromUuid(defenderUuid);
  if (!defender) return;

  const html = await applySpellEffectGroup(itemUuid, group, savingThrowIndex, defender, extraCostTier, extraCostCounts, element, variants, { casterUuid, cauter })
    + await applyOngoingGroup(ongoing, group, savingThrowIndex, defender);
  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor: defender }),
    flavor: item?.name ?? '',
    content: `<div class="sksk-chat-card sksk-action-card">${html}</div>`,
  };
  ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
  return ChatMessage.create(messageData);
}

/**
 * Cast a spell from a click on a sheet/window: a plain click casts it with the
 * standard options, Shift+click first asks for the cast options (Überladen/
 * extra Mana/alternative resource, see chooseSpellCastOptions).
 * @param {Actor} actor
 * @param {Item} item
 * @param {boolean} [shiftKey=false]
 * @return {Promise<*>}
 */
registerGmRelayAction('applySpellEffect', postSpellEffect);

/** The button for the next line of a spell with several (data/spell.mjs#rules.lines). */
function renderLineButton(item, params, total) {
  const range = (item.system.ranges ?? []).find(entry => entry.indicator === 'line');
  const payload = encodeURIComponent(JSON.stringify(params));
  return `<button type="button" class="sksk-roll-hit-eval" data-action="spellLine" data-item-uuid="${item.uuid}" data-variants="${variantAttribute(item)}"
    data-params="${payload}" data-shape="line" data-distance="${range?.distance ?? 0}" data-width="${range?.width ?? ''}">
    ${game.i18n.format('SKSK.SpellSpecial.NextLine', { number: params.line, total })}
  </button>`;
}

/** Place the next line on the map and roll the spell's effect for it. */
export async function spellLineFromChat(button, params, variants = []) {
  const realItem = await fromUuid(button.dataset.itemUuid);
  if (!realItem?.actor?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const item = createVariantItem(realItem, variants);
  if (Number(button.dataset.distance) > 0) await placeSpellAreaFromChat(button);
  const { overcharge = 0, extraCostTier = 0, extraCostCounts = [], variableMana = null, element = null, ritualCast = false, line = 2 } = params;
  const parts = [formatRollCardHeading(item.name),
    `<div class="sksk-roll-line">${game.i18n.format('SKSK.SpellSpecial.Line', { number: line, total: lineCount(item.system.rules.lines, overcharge) })}</div>`,
    ...(await renderSpellEffectParts(item, overcharge, extraCostTier, extraCostCounts, variableMana, element, 0, null, ritualCast, line))];
  return postSpellChatCard(item, parts);
}

/** Investitur der Erde: after an earth spell (no ritual) a button to cast it once more for 1 AP. */
function renderInvestRecast(item, params) {
  const system = item.system;
  if (!item.actor || !earthInvestiture(item.actor) || system.spellType === 'systemless' || getSpellSchool(system) !== 'earth') return '';
  if (system.rules?.investiture || params.ritualCast || system.castingMethods?.ritual) return '';
  const payload = encodeURIComponent(JSON.stringify(params));
  return `<button type="button" class="sksk-roll-hit-eval" data-action="investRecast" data-item-uuid="${item.uuid}" data-variants="${variantAttribute(item)}" data-params="${payload}">
    ${game.i18n.localize('SKSK.Earth.Recast')}
  </button>`;
}

/** Pay 1 AP and the Mana and cast the spell once more; this one offers no further recast. */
export async function investRecastFromChat(button, params, variants = []) {
  const realItem = await fromUuid(button.dataset.itemUuid);
  const actor = realItem?.actor;
  if (!actor) return ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.ItemNotFound'));
  if (!actor.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const item = createVariantItem(realItem, variants);
  const { overcharge = 0, extraCostTier = 0, extraCostCounts = [], variableMana = null, element = null } = params;
  const inCombat = isCombatActive();
  const pool = inCombat && !isActorsOwnTurn(actor) ? 'reactionPoints' : 'actionPoints';
  if (inCombat && actor.system[pool].value < 1) return ui.notifications.warn(game.i18n.localize(pool === 'reactionPoints' ? 'SKSK.Ongoing.NoRp' : 'SKSK.Ongoing.NoAp'));
  const paid = await paySpellCast(item, {
    overchargeCount: overcharge, extraCostTier, extraCostCounts, variableMana, variableAp: null, altResourceIndex: -1, element, variants,
    freeMana: false, ritual: false, apFree: true, apNote: game.i18n.localize(inCombat ? 'SKSK.Earth.RecastAp' : 'SKSK.Action.FreeOutsideCombat'),
  });
  if (paid.aborted) return;
  if (inCombat) await actor.update({ [`system.${pool}.value`]: actor.system[pool].value - 1 });
  const parts = [formatRollCardHeading(item.name), ...paid.parts,
    ...(await renderSpellEffectParts(item, overcharge, extraCostTier, extraCostCounts, variableMana, element, paid.manaCost, null, false))];
  return postSpellChatCard(item, parts);
}

/** "For X AP again": the button that repeats the effect of a cast (data/spell.mjs#retrigger). */
function renderRetriggerButton(item, params) {
  const rule = item.system.retrigger;
  if (!rule?.enabled) return '';
  const payload = encodeURIComponent(JSON.stringify(params));
  return `<button type="button" class="sksk-roll-hit-eval" data-action="retriggerSpell" data-item-uuid="${item.uuid}" data-variants="${variantAttribute(item)}" data-params="${payload}">
    ${game.i18n.format('SKSK.Ongoing.Retrigger', { ap: rule.apCost })}
  </button>`;
}

/** Pay the AP (or RP off the own turn) and roll the spell's effect again, without its Mana cost. */
export async function retriggerSpellFromChat(itemUuid, params, variants = []) {
  const realItem = await fromUuid(itemUuid);
  const actor = realItem?.actor;
  if (!actor) return ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.ItemNotFound'));
  if (!actor.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const item = createVariantItem(realItem, variants);
  const rule = item.system.retrigger;
  // Like casting: AP and RP only count in Combat.
  const inCombat = isCombatActive();
  const offTurn = inCombat && !isActorsOwnTurn(actor);
  const pool = offTurn ? 'reactionPoints' : 'actionPoints';
  const cost = offTurn && rule.rpCost > 0 ? rule.rpCost : rule.apCost;
  if (inCombat) {
    const points = actor.system[pool].value;
    if (points < cost) return ui.notifications.warn(game.i18n.localize(offTurn ? 'SKSK.Ongoing.NoRp' : 'SKSK.Ongoing.NoAp'));
    await actor.update({ [`system.${pool}.value`]: points - cost });
  }
  const { overcharge = 0, extraCostTier = 0, extraCostCounts = [], variableMana = null, element = null, ritualCast = false } = params;
  const parts = [formatRollCardHeading(item.name),
    `<div class="sksk-roll-line">${inCombat ? game.i18n.format(offTurn ? 'SKSK.Ongoing.RetriggeredRp' : 'SKSK.Ongoing.Retriggered', { cost })
      : game.i18n.localize('SKSK.Action.FreeOutsideCombat')}</div>`];
  parts.push(...(await renderSpellEffectParts(item, overcharge, extraCostTier, extraCostCounts, variableMana, element, 0, null, ritualCast)));
  parts.push(renderRetriggerButton(item, params));
  return postSpellChatCard(item, parts);
}

/** The imitated spell of a Wunsch, with its own cast options (its roll() has to stay with the imitation). */
async function castImitated(actor, wish, picked) {
  const imitated = new Proxy(picked, {
    get(target, prop) {
      if (prop === 'roll') {
        return (overcharge, tier, alt, counts, mana, count, free, ritual, chant, quick, situational) => rollSpellItem(
          imitated, overcharge, tier, alt, counts, mana, count, null, null, free, ritual, chant, false, quick, situational);
      }
      return Reflect.get(target, prop);
    },
  });
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="sksk-chat-card sksk-action-card"><div class="sksk-roll-line">${game.i18n.format('SKSK.Chaos.Imitates', {
      name: foundry.utils.escapeHTML(wish.name), spell: foundry.utils.escapeHTML(picked.name),
    })}</div></div>`,
  });
  return castSpellFromSheet(actor, imitated, true);
}

export async function castSpellFromSheet(actor, item, shiftKey = false) {
  await clearSpellFaithStrike(actor);
  if (shiftKey) {
    const pendingSpell = actor.system.pendingSpell;
    if ((pendingSpell?.apCost ?? 0) > 0 || (pendingSpell?.roundsRemaining ?? 0) > 0) {
      return ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.AlreadyConcentrating'));
    }
    const choice = await chooseSpellCastOptions(actor, item);
    if (!choice) return;
    // Gottes Hammer: asked with the other cast options, used at the attack roll.
    if (!(await queueSpellFaithStrike(actor, item))) return;
    const result = await item.roll(choice.overchargeCount, choice.extraCostTier, choice.altResourceIndex, choice.extraCostCounts, choice.variableMana, choice.castCount, choice.freeOvercharge, choice.ritualCast, choice.chantless, choice.quickCast, choice.situational);
    await clearSpellFaithStrike(actor);
    return result;
  }
  return item.roll();
}
