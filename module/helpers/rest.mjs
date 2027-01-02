import { offerCurseRepeats } from './curses.mjs';
import { restTimeEffects } from './timeSpells.mjs';
import { advanceDecayByPause } from './ongoing.mjs';
import { healRevengeDamage } from './deathSpells.mjs';
import { cappedMana, gainedMana } from './deathRules.mjs';
import {
  getActorSkillLevel, isActorSkillUnlocked, getTrainedSkillLevel, findSkillDefinition, computeSkillBonusTotals,
} from './skills.mjs';
import { clearInfusionsOnRest } from './bladeInfusion.mjs';
import { postActionChatCard, getRegenerationDieSizes } from './actions.mjs';
import { getStatusStacks, decreaseStatusStacks, increaseStatusStacks, getAdrenalinDamage, reduceAdrenalinDamage } from './statusEffects.mjs';
import { grantSkillUsageFp, formatSkillFpGrantText } from './skillFp.mjs';
import { computeExtraFaithIntegration } from './religion.mjs';
import { countActiveSummons } from './summoning.mjs';
import { isCalendariaDailySettlementEnabled, isCalendariaActive } from './calendarIntegration.mjs';
import { recoverChargesOnRest } from './abilityCharges.mjs';
import { sufferNaturalHealing, checkPestilenceDays } from './pestilence.mjs';
import { restSpellStorage } from './specialAbilities.mjs';
import { restRepeatCosts } from './darkSpells.mjs';
import { removeBoostEffects } from './manaBoost.mjs';
import { removeSelfEffects } from './selfEffect.mjs';
import { applyRestFatigue } from './deathAbilities.mjs';
import { resetDailySpellState } from './spellTreatment.mjs';
import { restFpTransfer } from './fpTransfer.mjs';
import { applyElapsedRegen } from './passiveRegen.mjs';
import { grantBarrierOnRest } from './livingBarrier.mjs';
import { grantBarrier } from './barrier.mjs';
import { evaluateResourceFormula, recoverResources, applyHalfLifeDecay } from './resourceDefinitions.mjs';
import { offerResourceExchange } from './resourceExchange.mjs';
import { computeChargeRestore } from './chargeRestore.mjs';
import {
  isSurvivalActive, isDehydrated, settleSurvivalDays, searchForFood, planSurvivalPause, paySurvivalCosts, getSurvivalEnvironment,
} from './survival.mjs';
import { restManaGain, searchesLeft, SEARCH_DCS, SEARCH_TARGETS } from './survivalRules.mjs';
import { restDivination } from './divinationSpells.mjs';

/**
 * A time segment - the atomic unit "spending time" is measured in.
 * @type {number}
 */
export const SEGMENT_MINUTES = 30;

/**
 * The minimum segment counts for each Pause tier, per the design
 * spreadsheet - Erholungspause (>= 1h), Anpassungspause (>= 8h, sleeping),
 * Genesungspause (>= 16h, doesn't need to be contiguous). Each tier's
 * effects include every lower tier's, plus its own extra ones - see
 * applyRest below.
 */
const TIER_THRESHOLDS = { genesung: 32, anpassung: 16, erholung: 2 };

/**
 * Which Pause tier a given segment count qualifies for (the highest one it
 * meets), or null if it's too short for any tier.
 * @param {number} segments
 * @return {"erholung"|"anpassung"|"genesung"|null}
 */
export function determineRestTier(segments) {
  if (segments >= TIER_THRESHOLDS.genesung) return 'genesung';
  if (segments >= TIER_THRESHOLDS.anpassung) return 'anpassung';
  if (segments >= TIER_THRESHOLDS.erholung) return 'erholung';
  return null;
}

/**
 * An actor's passive Mana regeneration per time segment (not yet doubled by
 * an Erholungspause-or-higher tier - see applyRest): Aura modifier + Mana
 * Regeneration skill level + Source Bound skill level.
 * @param {Actor} actor
 * @return {number}
 */
export function computePassiveManaRegenPerSegment(actor) {
  const auraMod = actor.system.attributes?.aur?.baseMod ?? 0;
  return auraMod + getActorSkillLevel(actor, 'manaRegeneration') + getActorSkillLevel(actor, 'sourceBound');
}

/**
 * The max number of Regeneration charges that can be spent healing
 * Exhaustion levels at the given tier - Anpassungspause allows exactly 1;
 * Genesungspause allows as many as the Constitution modifier (at least 1).
 * 0 below Anpassungspause (the effect isn't unlocked at all).
 * @param {Actor} actor
 * @param {"erholung"|"anpassung"|"genesung"|null} tier
 * @return {number}
 */
function computeExhaustionChargeMax(actor, tier) {
  if (tier === 'genesung') return Math.max(1, actor.system.attributes?.con?.baseMod ?? 0);
  if (tier === 'anpassung') return 1;
  return 0;
}

/**
 * A Character's own level cap for the XP-driven level-up below - 25, or 30
 * with the Unlimitiert skill unlocked.
 * @param {Actor} actor
 * @return {number}
 */
export function computeLevelCap(actor) {
  return isActorSkillUnlocked(actor, 'unlimited') ? 30 : 25;
}

/**
 * A Character cannot be written above its level cap (25 without the Unlimitiert skill, 30 at the very most), by whatever way the
 * level is changed. A level above the cap that is already there stays until it is written again.
 */
export function registerLevelCapHook() {
  Hooks.on('preUpdateActor', (actor, changes) => {
    if (actor.type !== 'character') return;
    const level = foundry.utils.getProperty(changes, 'system.resources.level.value');
    if (level === undefined || level === null) return;
    const cap = computeLevelCap(actor);
    if (Number(level) <= cap) return;
    foundry.utils.setProperty(changes, 'system.resources.level.value', Math.max(actor.system.resources?.level?.value ?? 1, 0) > cap ? Number(actor.system.resources.level.value) : cap);
    if (game.user.isGM || actor.isOwner) ui.notifications.warn(game.i18n.format('SKSK.Rest.LevelCap', { cap, name: actor.name }));
  });
}

/**
 * The Character level an actor would reach at this Pause from its own
 * (Character-only, hand-entered - see data/actor-base.mjs#resources.xp)
 * XP total, or null if no level-up would happen. At most one level per
 * Pause even if XP would cover more (excess XP carries over to the next
 * one); a no-op once at the level cap (XP is preserved, not spent). NPCs
 * never qualify - the XP field isn't even shown for them (see templates/
 * actor/parts/header.hbs vs header-npc.hbs).
 * @param {Actor} actor
 * @param {"erholung"|"anpassung"|"genesung"|null} tier
 * @param {number} [extraXp]   XP this same Pause already grants (e.g. from
 *   computeSkillLevelUpXpTotal above), on top of the actor's own stored
 *   total - so a skill level-up crossing the 1000 threshold can trigger a
 *   Character level-up in the very same Pause rather than only banking it
 *   for the next one.
 * @return {number|null}
 */
function computeLevelGainPreview(actor, tier, extraXp = 0) {
  if (actor.type !== 'character' || !(tier === 'anpassung' || tier === 'genesung')) return null;
  const level = actor.system.resources.level.value;
  if ((actor.system.resources.xp ?? 0) + extraXp < 1000 || level >= computeLevelCap(actor)) return null;
  return level + 1;
}

/**
 * XP granted for crossing from beforeLevel to afterLevel on a single skill
 * via Pause's own gain-integration (see applyRest/computeRestPreview
 * below) - 20 * level for a maxLevel-10 skill, 50 * level for a
 * maxLevel-5 skill, per newly-crossed level (summed if more than one is
 * crossed in a single Pause). Deliberately keyed off the level actually
 * crossed THIS Pause, never off the skill's overall achieved level - a
 * character's starting skill levels (however they got there: manual entry
 * at character creation, a Species/Class/Talent skillBonus, or an earlier
 * Pause) never re-grant XP, since beforeLevel already accounts for them.
 * @param {number} beforeLevel
 * @param {number} afterLevel
 * @param {5|10} maxLevel
 * @return {number}
 */
function computeSkillLevelUpXp(beforeLevel, afterLevel, maxLevel) {
  if (afterLevel <= beforeLevel) return 0;
  const perLevel = maxLevel === 5 ? 50 : 20;
  let total = 0;
  for (let level = beforeLevel + 1; level <= afterLevel; level++) total += perLevel * level;
  return total;
}

/**
 * Total XP every skill's pending gain would grant via computeSkillLevelUpXp
 * above, were it integrated right now - shared by computeRestPreview and
 * applyRest below (keep in sync). Skills with no real level (maxLevel
 * other than 5/10 - see helpers/skills.mjs#getActorSkillLevel) never grant
 * any.
 * @param {Actor} actor
 * @return {number}
 */
function computeSkillLevelUpXpTotal(actor) {
  const skillBonusTotals = computeSkillBonusTotals(actor);
  let total = 0;
  for (const [key, skillData] of Object.entries(actor.system.skills)) {
    if ((skillData.gain ?? 0) <= 0) continue;
    const def = findSkillDefinition(key);
    if (!def || (def.maxLevel !== 5 && def.maxLevel !== 10)) continue;
    const bonus = skillBonusTotals[key] ?? 0;
    const beforeLevel = getTrainedSkillLevel(actor, key, skillData.points ?? 0, bonus);
    const afterLevel = getTrainedSkillLevel(actor, key, (skillData.points ?? 0) + skillData.gain, bonus);
    total += computeSkillLevelUpXp(beforeLevel, afterLevel, def.maxLevel);
  }
  // Every Zusatzpatron's own Gunst is a 10-level skill too.
  for (const entry of computeExtraFaithIntegration(actor).entries) {
    total += computeSkillLevelUpXp(entry.beforeLevel, entry.afterLevel, 10);
  }
  return total;
}

/**
 * The mana the passing of this time gives. With Calendaria the clock already gives the normal rate (helpers/
 * calendarIntegration.mjs), so a Pause adds only what it gives on top and plain waiting adds nothing.
 */
function computeRestMana(actor, segments, tier) {
  return gainedMana(actor, restManaGain({ segments, baseRate: computePassiveManaRegenPerSegment(actor), isPause: !!tier, clock: isCalendariaActive() }));
}

/** What this Pause gives back and therefore costs in food (helpers/survival.mjs#planSurvivalPause takes it). */
function computeSurvivalWants(actor, { segments, tier, regenForHealing, regenForExhaustion }) {
  const system = actor.system;
  const pauseHours = segments * SEGMENT_MINUTES / 60;
  const longRest = tier === 'anpassung' || tier === 'genesung';
  const gain = (charges, resource) => (tier
    ? Math.max(0, Math.min(Math.max(charges.max, charges.value), charges.value + computeChargeRestore(actor, resource, tier, pauseHours)) - charges.value)
    : 0);
  const regeneration = gain(system.regenerationCharges, 'regeneration');
  const conMod = system.attributes?.con?.baseMod ?? 0;
  const reduction = tier === 'genesung' ? Math.max(system.resources.level.value, conMod) : conMod;
  const charges = system.regenerationCharges.value + regeneration;
  const healing = tier && segments >= 8 ? Math.min(regenForHealing, charges) : 0;
  return {
    longRest,
    regeneration,
    meditation: gain(system.meditationCharges, 'meditation'),
    adrenalin: longRest ? Math.max(0, Math.min(getAdrenalinDamage(actor), reduction)) : 0,
    mana: Math.max(0, Math.min(system.mana.max - system.mana.value, computeRestMana(actor, segments, tier))),
    exhaustion: Math.max(0, Math.min(regenForExhaustion, computeExhaustionChargeMax(actor, tier), charges - healing, getStatusStacks(actor, 'exhaustion'))),
  };
}

/** Without Calendaria the day of food and water passes with a long rest. */
const restSettlesDay = tier => !isCalendariaActive() && (tier === 'anpassung' || tier === 'genesung');

/** The searches for food still possible in this Pause. */
function computeSearchMax(actor, tier) {
  const state = actor.system.survival;
  const usedToday = !restSettlesDay(tier) && state.searchDay === state.day ? state.searches : 0;
  return searchesLeft(tier, usedToday);
}

/**
 * A live preview of what confirming the current Rest dialog state would do
 * - used to render the dialog's read-only summary lines/input maximums
 * without touching the actor. Mirrors applyRest's own logic; keep the two
 * in sync.
 * @param {Actor} actor
 * @param {{segments: number, isBreak: boolean}} state
 * @return {object}
 */
export function computeRestPreview(actor, state) {
  const segments = Math.max(1, Number(state.segments) || 1);
  const tier = state.isBreak ? determineRestTier(segments) : null;

  // A qualifying Pause (any tier) doubles the passive rate, at least 1 Mana per segment.
  const manaGain = computeRestMana(actor, segments, tier);

  // What a Pause gives back to each general resource (helpers/chargeRestore.mjs).
  const pauseHours = segments * SEGMENT_MINUTES / 60;
  const restoreOf = resource => computeChargeRestore(actor, resource, tier, pauseHours);
  const meditationRestore = restoreOf('meditation');

  const conMod = actor.system.attributes?.con?.baseMod ?? 0;
  const level = actor.system.resources.level.value;
  const survivalPlan = planSurvivalPause(actor, {
    ...computeSurvivalWants(actor, {
      segments, tier, regenForHealing: state.regenForHealing ?? 0, regenForExhaustion: state.regenForExhaustion ?? 0,
    }),
    settlesDay: restSettlesDay(tier),
  });
  // Without enough food at hand not every Regeneration die comes back.
  const regenerationRestore = survivalPlan && !survivalPlan.profile.noFood ? survivalPlan.regeneration : restoreOf('regeneration');
  // A Genesungspause's own restored charges are already spendable on the
  // healing/Exhaustion rolls of that very Pause (see applyRest), up to the
  // actor's max - so the dialog offers them as available too.
  const regenCharges = actor.system.regenerationCharges;
  const availableRegenerationCharges = Math.min(
    Math.max(regenCharges.max, regenCharges.value), regenCharges.value + regenerationRestore
  );

  const skillIntegrationUnlocked = tier === 'anpassung' || tier === 'genesung';
  const skillIntegrationCount = skillIntegrationUnlocked
    ? Object.values(actor.system.skills).filter(s => (s.gain ?? 0) > 0).length + computeExtraFaithIntegration(actor).entries.length
    : 0;
  const skillLevelUpXpPreview = skillIntegrationUnlocked ? computeSkillLevelUpXpTotal(actor) : 0;

  const refillOf = (resource, charges) => Math.max(0, Math.min(restoreOf(resource), charges.max - charges.value));
  const adrenalinChargesRestore = refillOf('adrenalin', actor.system.adrenalinCharges);
  const inspirationChargesRestore = refillOf('inspiration', actor.system.inspirationCharges);
  const luckChargesRestore = refillOf('luck', actor.system.luckCharges);

  // Any qualifying Pause resets Adrenalin's used count (driving its future
  // (uses-1)d4 rolls) to 0 - but its Adrenalin Damage status (the max-Life
  // damage already dealt) is a separate thing, only ever REDUCED (not
  // fully healed), and only at Anpassungspause/Genesungspause - see
  // applyRest.
  const adrenalinUsedCountToReset = tier ? actor.system.adrenalinUsedCount : 0;
  const adrenalinDamageToReduce = skillIntegrationUnlocked
    ? Math.min(getAdrenalinDamage(actor), tier === 'genesung' ? Math.max(level, conMod) : conMod)
    : 0;

  const levelGainPreview = computeLevelGainPreview(actor, tier, skillLevelUpXpPreview);

  const searchMax = survivalPlan ? computeSearchMax(actor, tier) : 0;
  const searches = Math.min(state.searches ?? 0, searchMax);
  let survival = null;
  if (survivalPlan) {
    const { profile, parts } = survivalPlan;
    const target = SEARCH_TARGETS.includes(state.searchTarget) ? state.searchTarget : 'food';
    survival = {
      showFood: !profile.noFood,
      np: survivalPlan.np,
      need: profile.need,
      available: survivalPlan.available,
      total: survivalPlan.total,
      after: survivalPlan.after,
      parts: Object.entries(parts).filter(([, value]) => value > 0)
        .map(([key, value]) => ({ label: `SKSK.Survival.Cost.${key}`, value })),
      starved: !!tier && survivalPlan.starved,
      toll: survivalPlan.toll,
      showWater: !profile.noWater,
      dry: actor.system.survival.dry,
      limit: profile.waterLimit,
      dehydrated: survivalPlan.dehydrated,
      searchMax,
      searches,
      searchTarget: target,
      searchTargetChoices: Object.fromEntries(SEARCH_TARGETS.map(key => [key, `SKSK.Survival.Target.${key}`])),
      environmentLabel: `SKSK.Survival.Environment.${getSurvivalEnvironment()}`,
      searchDc: SEARCH_DCS[target][getSurvivalEnvironment()],
    };
  }

  return {
    survival,
    segments,
    hours: segments * SEGMENT_MINUTES / 60,
    tier,
    tierLabelKey: tier ? `SKSK.Rest.Tier.${tier}` : null,
    manaGain,
    availableRegenerationCharges,
    availableMeditationCharges: actor.system.meditationCharges.value,
    healingUnlocked: !!tier && segments >= 8,
    skillIntegrationUnlocked,
    skillIntegrationCount,
    skillLevelUpXpPreview,
    exhaustionMax: computeExhaustionChargeMax(actor, tier),
    meditationRestore,
    regenerationRestoreUnlocked: regenerationRestore > 0,
    regenerationRestore,
    negativeLifeHealUnlocked: tier === 'anpassung' || tier === 'genesung',
    adrenalinChargesRestore,
    adrenalinUsedCountToReset,
    adrenalinDamageToReduce,
    inspirationChargesRestore,
    luckChargesRestore,
    levelGainPreview,
  };
}

/**
 * Apply "spending time" (optionally as a Pause) to an actor, per the design
 * spreadsheet, and post a chat summary. Mirrors computeRestPreview's own
 * tier/amount logic; keep the two in sync.
 *
 * Any qualifying tier (Erholungspause or higher) resets Adrenalin's own
 * used count (the "lifetime uses" driving its (uses-1)d4 formula) back to
 * 0. This is deliberately separate from its accumulated Adrenalin Damage
 * status effect (see helpers/statusEffects.mjs#applyAdrenalinDamage/
 * reduceAdrenalinDamage) - the max-Life damage already dealt - which is
 * only ever REDUCED (not fully healed), and only at Anpassungspause/
 * Genesungspause (see below).
 *
 * Every tier includes the lower tiers' effects:
 * With the survival rules (helpers/survival.mjs) a Pause also costs food for what it gives back, and no Exhaustion is
 * healed while hungry or thirsting. With Calendaria the clock gives the normal Mana rate, a Pause only the rest.
 *
 * - Erholungspause (>= 2 segments): doubles passive Mana regen (at least 1) for the
 *   whole duration; from 8 segments (4h) on, up to as many currently-held
 *   Regeneration charges as chosen can each roll a Regeneration to heal
 *   Life (summed into one roll).
 * - Anpassungspause (>= 16 segments, sleeping): integrates every skill's
 *   pending "gain" into its real points; converts 1000 XP into +1 Character
 *   level (see computeLevelGainPreview - Character-only, at most one level
 *   per Pause, capped at 25/30); up to 1 Regeneration charge can heal 1
 *   Exhaustion level; restores Meditation charges/Meditation skill level +
 *   1; refills Adrenalin/Inspiration/Luck charges to max; reduces Adrenalin
 *   Damage by the Constitution modifier; the Life-healing Regeneration rolls
 *   above also heal that much Negative Life (whatever the actor's Life).
 * - Genesungspause (>= 32 segments, not required to be contiguous):
 *   restores Meditation charges/(2 + Meditation skill level * 2) instead
 *   (replacing, not stacking with, Anpassungspause's own restore);
 *   restores Regeneration charges/min(1 + Constitution modifier, level) -
 *   BEFORE the healing/Exhaustion rolls below, so those freshly restored
 *   charges (up to the actor's max) can be spent on this very Pause;
 *   up to (Constitution modifier, at least 1) Regeneration
 *   charges can instead heal that many Exhaustion levels; reduces
 *   Adrenalin Damage by whichever is higher between Character level and
 *   Constitution modifier instead (replacing, not stacking with,
 *   Anpassungspause's own reduction).
 *
 * @param {Actor} actor
 * @param {{segments: number, isBreak: boolean, regenForHealing?: number, regenForExhaustion?: number, searches?: number,
 *   searchTarget?: string}} options
 * @return {Promise<ChatMessage>}
 */
export async function applyRest(actor, options) {
  const segments = Math.max(1, Number(options.segments) || 1);
  const isBreak = !!options.isBreak;
  // Searching for food asks for its attribute before anything happens - closing that window cancels the whole rest.
  let search = null;
  const searchTier = isBreak ? determineRestTier(segments) : null;
  const searchCount = isSurvivalActive(actor) ? Math.min(Number(options.searches) || 0, computeSearchMax(actor, searchTier)) : 0;
  // A magical Pause (Zeitige Rast) costs no food or water.
  if (searchCount > 0) {
    const { chooseSkillRollAttributeAndMode } = await import('./skillRolls.mjs');
    const choice = await chooseSkillRollAttributeAndMode('survival', findSkillDefinition('survival'), actor);
    if (!choice) return;
    search = { ...choice, count: searchCount, target: SEARCH_TARGETS.includes(options.searchTarget) ? options.searchTarget : 'food' };
  }
  // A Mana-Verstärkung nobody used does not survive a rest.
  await removeBoostEffects(actor);
  await removeSelfEffects(actor);
  const regenForHealing = Math.max(0, Number(options.regenForHealing) || 0);
  const regenForExhaustion = Math.max(0, Number(options.regenForExhaustion) || 0);

  const tier = isBreak ? determineRestTier(segments) : null;
  if (isBreak && !tier) ui.notifications.warn(game.i18n.localize('SKSK.Rest.TooShort'));

  const updates = {};
  const lines = [];
  let healingRoll = null;

  // Manaregeneration's own FP accumulator (see helpers/skillFp.mjs and the
  // tier block below) - tracked locally since this same call may both add
  // to it (the passive regen just below) and settle/reset it (the tier
  // block), before either ever gets persisted.
  let manaRegenerationAccumulator = actor.system.manaRegenerationAccumulator ?? 0;

  // The day's food and water first (without Calendaria), then what was searched for, then the costs of this Pause.
  if (isSurvivalActive(actor) && restSettlesDay(tier)) lines.push(...await settleSurvivalDays(actor, 1));
  if (search) lines.push(...await searchForFood(actor, search));
  const survival = options.magical ? null : planSurvivalPause(actor, computeSurvivalWants(actor, { segments, tier, regenForHealing, regenForExhaustion }));

  const manaGain = computeRestMana(actor, segments, tier);
  const mana = actor.system.mana;
  const newMana = cappedMana(mana, manaGain);
  if (newMana !== mana.value) {
    updates['system.mana.value'] = newMana;
    lines.push(game.i18n.format('SKSK.Rest.ManaGained', { amount: newMana - mana.value }));
    // Passive regen "durch Zeit/Pausen" counts the same as Meditation's own
    // restored amount (see helpers/actions.mjs#rollMeditation).
    manaRegenerationAccumulator += (newMana - mana.value);
  }

  // Nickerchen: after an Anpassungspause (or longer) the spell may give its Pause again.
  if (tier === 'anpassung' || tier === 'genesung') {
    if (actor.getFlag('sksk', 'napUses')) await actor.unsetFlag('sksk', 'napUses');
  }
  // Wahrsagung: what ends with this pause, and the counters of Prophezeiung and Schnelles Begreifen.
  await restDivination(actor, tier);
  // A Pause of at least the Erholungspause tier (the longer tiers include it) sets the Unsterbliche Wut DC back.
  if (tier && actor.system.lifeSaveUses > 0) updates['system.lifeSaveUses'] = 0;

  let regenerationCharges = actor.system.regenerationCharges.value;
  let meditationCharges = actor.system.meditationCharges.value;

  if (tier) {
    // Any qualifying Pause resets Adrenalin's used count - see the doc
    // comment above. Its Adrenalin Damage status is handled separately,
    // below, only at Anpassungspause/Genesungspause.
    const adrenalinUsedCount = actor.system.adrenalinUsedCount;
    if (adrenalinUsedCount > 0) {
      updates['system.adrenalinUsedCount'] = 0;
      lines.push(game.i18n.format('SKSK.Rest.AdrenalinUsedCountReset', { amount: adrenalinUsedCount }));
    }

    // Genesungspause: the restored Regeneration charges are credited first, up
    // to the actor's max, so the healing/Exhaustion spends below can already
    // use them (e.g. 3 held + 3 restored, max 8 -> 6 spendable; max 5 -> 5).
    const pauseHours = segments * SEGMENT_MINUTES / 60;
    const regenerationRestore = survival && !survival.profile.noFood
      ? survival.regeneration : computeChargeRestore(actor, 'regeneration', tier, pauseHours);
    if (regenerationRestore > 0) {
      const newRegenerationCharges = Math.min(
        Math.max(actor.system.regenerationCharges.max, regenerationCharges), regenerationCharges + regenerationRestore
      );
      if (newRegenerationCharges !== regenerationCharges) {
        lines.push(game.i18n.format('SKSK.Rest.RegenerationRestored', { amount: newRegenerationCharges - regenerationCharges }));
      }
      regenerationCharges = newRegenerationCharges;
    }
    if (survival && !survival.profile.noFood && survival.regeneration < computeChargeRestore(actor, 'regeneration', tier, pauseHours)
      && regenerationCharges < actor.system.regenerationCharges.max) {
      lines.push(game.i18n.localize('SKSK.Survival.Line.NoRegeneration'));
    }

    if (segments >= 8 && regenForHealing > 0) {
      const spend = Math.min(regenForHealing, regenerationCharges);
      if (spend > 0) {
        const conMod = actor.system.attributes?.con?.baseMod ?? 0;
        const healthLevel = getActorSkillLevel(actor, 'health');
        const dieSizes = getRegenerationDieSizes(actor);
        const singlePart = [...dieSizes.map(size => `1d${size}`), conMod, healthLevel, ...(actor.system.regenerationHealBonus ? [actor.system.regenerationHealBonus] : [])].join(' + ');
        const formula = Array(spend).fill(`(${singlePart})`).join(' + ');
        healingRoll = await new Roll(formula, actor.getRollData()).evaluate({ maximize: (Number(actor.system.regenerationMaximized) || 0) > 0 });

        regenerationCharges -= spend;
        const life = actor.system.life;
        const newLife = Math.min(life.max, life.value + healingRoll.total);
        updates['system.life.value'] = newLife;
        lines.push(game.i18n.format('SKSK.Rest.LifeGained', { amount: newLife - life.value }));

        // Negative Life is a remaining buffer (full = safely clinging on, 0 =
        // truly dead - see helpers/statusEffects.mjs#applyLifeChange), only
        // ever refilled here - by the same healing roll as Life, whatever
        // the actor's current Life is (it can have been worn down without
        // Life itself being at 0 right now).
        if (tier === 'anpassung' || tier === 'genesung') {
          const negativeLife = actor.system.negativeLife;
          // Verschone die Sterbenden: in the Genesungspause the dice count their maximum for the Negative Life (only there).
          const spared = tier === 'genesung' && actor.effects.some(effect => effect.getFlag('sksk', 'maxNegativeHeal'));
          const negativeHealing = spared
            ? (await new Roll(formula, actor.getRollData()).evaluate({ maximize: true })).total : healingRoll.total;
          const newNegativeLife = Math.min(negativeLife.max, negativeLife.value + negativeHealing);
          if (newNegativeLife !== negativeLife.value) {
            updates['system.negativeLife.value'] = newNegativeLife;
            lines.push(game.i18n.format('SKSK.Rest.NegativeLifeHealed', { amount: newNegativeLife - negativeLife.value }));
          }
        }
      }
    }

    if (tier === 'anpassung' || tier === 'genesung') {
      let integratedCount = 0;
      let skillLevelUpXp = 0;
      const skillBonusTotals = computeSkillBonusTotals(actor);
      for (const [key, skillData] of Object.entries(actor.system.skills)) {
        if ((skillData.gain ?? 0) > 0) {
          const beforePoints = skillData.points ?? 0;
          const afterPoints = beforePoints + skillData.gain;
          updates[`system.skills.${key}.points`] = afterPoints;
          updates[`system.skills.${key}.gain`] = 0;
          integratedCount++;

          const def = findSkillDefinition(key);
          if (def && (def.maxLevel === 5 || def.maxLevel === 10)) {
            const bonus = skillBonusTotals[key] ?? 0;
            const beforeLevel = getTrainedSkillLevel(actor, key, beforePoints, bonus);
            const afterLevel = getTrainedSkillLevel(actor, key, afterPoints, bonus);
            skillLevelUpXp += computeSkillLevelUpXp(beforeLevel, afterLevel, def.maxLevel);
          }
        }
      }
      const extraFaith = computeExtraFaithIntegration(actor);
      if (extraFaith.entries.length) {
        updates['system.religion.extraFaith'] = extraFaith.list;
        integratedCount += extraFaith.entries.length;
        for (const entry of extraFaith.entries) skillLevelUpXp += computeSkillLevelUpXp(entry.beforeLevel, entry.afterLevel, 10);
      }
      if (integratedCount > 0) lines.push(game.i18n.format('SKSK.Rest.SkillsIntegrated', { count: integratedCount }));
      if (skillLevelUpXp > 0) {
        updates['system.resources.xp'] = (actor.system.resources.xp ?? 0) + skillLevelUpXp;
        lines.push(game.i18n.format('SKSK.Rest.SkillLevelUpXpGained', { amount: skillLevelUpXp }));
      }

      const newLevel = computeLevelGainPreview(actor, tier, skillLevelUpXp);
      if (newLevel !== null) {
        updates['system.resources.level.value'] = newLevel;
        updates['system.resources.xp'] = (updates['system.resources.xp'] ?? actor.system.resources.xp ?? 0) - 1000;
        lines.push(game.i18n.format('SKSK.Rest.LevelGained', { level: newLevel }));
      }

      // Manakapazität/Manaregeneration's own "Tagesabrechnung" FP and
      // Beschwörung's own "Tag der Beschwörungs-Existenz" FP (one grant per
      // currently-active (summoned) list entry, combined into a single
      // scaled grant - see apps/summoning-dialog.mjs) - skipped here
      // entirely once the optional Calendaria integration is settling both
      // automatically on every real calendar day change instead (see
      // helpers/calendarIntegration.mjs#settleDailyAccumulators), so a
      // Pause taken in between two day changes doesn't double-grant them.
      // Without Calendaria (or with its world setting off), both still
      // settle here exactly as before.
      if (!isCalendariaDailySettlementEnabled()) {
        const manaCapacityFpText = formatSkillFpGrantText(
          await grantSkillUsageFp(actor, 'manaCapacity', 'dailyManaSpent', actor.system.manaCapacityAccumulator ?? 0)
        );
        if (manaCapacityFpText) lines.push(manaCapacityFpText);
        updates['system.manaCapacityAccumulator'] = 0;

        const manaRegenFpText = formatSkillFpGrantText(
          await grantSkillUsageFp(actor, 'manaRegeneration', 'dailyManaSpent', manaRegenerationAccumulator)
        );
        if (manaRegenFpText) lines.push(manaRegenFpText);
        manaRegenerationAccumulator = 0;

        const activeSummons = countActiveSummons(actor);
        if (activeSummons > 0) {
          const summoningFpText = formatSkillFpGrantText(
            await grantSkillUsageFp(actor, 'summoning', 'summonExistenceDay', activeSummons)
          );
          if (summoningFpText) lines.push(summoningFpText);
        }
      }

      const exhaustionMax = computeExhaustionChargeMax(actor, tier);
      const currentExhaustion = getStatusStacks(actor, 'exhaustion');
      // No healing of Exhaustion while hungry or thirsting.
      const starving = isDehydrated(actor) || (survival && !survival.profile.noFood && survival.starved)
        || (survival?.toll && !survival.toll.paid);
      if (starving && regenForExhaustion > 0 && currentExhaustion > 0) lines.push(game.i18n.localize('SKSK.Survival.Line.NoHealing'));
      const exhaustionSpend = starving ? 0 : Math.min(regenForExhaustion, exhaustionMax, regenerationCharges, currentExhaustion);
      if (exhaustionSpend > 0) {
        regenerationCharges -= exhaustionSpend;
        await decreaseStatusStacks(actor, 'exhaustion', exhaustionSpend);
        lines.push(game.i18n.format('SKSK.Rest.ExhaustionHealed', { amount: exhaustionSpend }));
      }

      // Adrenalin Damage - the max-Life damage already dealt - is only REDUCED
      // here, by the Constitution modifier at Anpassungspause, or by
      // whichever is higher between Character level and Constitution
      // modifier at Genesungspause (replacing, not stacking with,
      // Anpassungspause's own reduction).
      const conMod = actor.system.attributes?.con?.baseMod ?? 0;
      const level = actor.system.resources.level.value;
      const adrenalinDamageReduction = tier === 'genesung' ? Math.max(level, conMod) : conMod;
      const adrenalinDamageReduced = await reduceAdrenalinDamage(actor, adrenalinDamageReduction);
      if (adrenalinDamageReduced > 0) {
        lines.push(game.i18n.format('SKSK.Rest.AdrenalinDamageReduced', { amount: adrenalinDamageReduced }));
      }
    }
  }

  // Meditation, Adrenalin, Inspiration and Luck charges: what the tier (and the hours of the Pause) give back
  // - helpers/chargeRestore.mjs (the Active Effect keys system.chargeRestoreBonus.* change it).
  if (tier) {
    const pauseHours = segments * SEGMENT_MINUTES / 60;
    const newMeditationCharges = Math.min(actor.system.meditationCharges.max, meditationCharges + computeChargeRestore(actor, 'meditation', tier, pauseHours));
    if (newMeditationCharges > meditationCharges) {
      lines.push(game.i18n.format('SKSK.Rest.MeditationRestored', { amount: newMeditationCharges - meditationCharges }));
      meditationCharges = newMeditationCharges;
    }
    for (const [resource, field, langKey] of [
      ['adrenalin', 'adrenalinCharges', 'AdrenalinChargesRestored'],
      ['inspiration', 'inspirationCharges', 'InspirationChargesRestored'],
      ['luck', 'luckCharges', 'LuckChargesRestored'],
    ]) {
      const charges = actor.system[field];
      const restored = Math.min(charges.max, charges.value + computeChargeRestore(actor, resource, tier, pauseHours));
      if (restored > charges.value) {
        updates[`system.${field}.value`] = restored;
        lines.push(game.i18n.format(`SKSK.Rest.${langKey}`, { amount: restored - charges.value }));
      }
    }
  }

  // A long rest: new Omen values (Meister der Wahrsagung), the day's repeated critical failures and the gifted luck charge are gone.
  if (tier === 'anpassung' || tier === 'genesung') {
    const omenDice = Number(actor.system.omenDice) || 0;
    if (omenDice > 0) {
      const omen = await new Roll(`${omenDice}d20`).evaluate();
      const values = omen.dice[0].results.map(result => result.result);
      updates['system.omenValues'] = values;
      lines.push(game.i18n.format('SKSK.Fate.OmenRolled', { values: values.join(', ') }));
    } else if (actor.system.omenValues?.length) updates['system.omenValues'] = [];
    if (actor.system.fumbleRerollsUsed) updates['system.fumbleRerollsUsed'] = 0;
    if (actor.system.luckGift) updates['system.luckGift'] = 0;
  }

  updates['system.regenerationCharges.value'] = regenerationCharges;
  updates['system.meditationCharges.value'] = meditationCharges;
  updates['system.manaRegenerationAccumulator'] = manaRegenerationAccumulator;
  await actor.update(updates);
  // The mark of Verschone die Sterbenden lasts until the next Genesungspause.
  if (tier === 'genesung') {
    const marks = actor.effects.filter(effect => effect.getFlag('sksk', 'maxNegativeHeal'));
    if (marks.length) await actor.deleteEmbeddedDocuments('ActiveEffect', marks.map(effect => effect.id));
  }
  // A Genesungspause: the save against a curse again, and part of Rache der Toten heals.
  if (tier === 'genesung') {
    const revenge = await healRevengeDamage(actor, Math.max(actor.system.resources.level.value, actor.system.attributes?.con?.baseMod ?? 0));
    if (revenge) lines.push(revenge);
    lines.push(...await offerCurseRepeats(actor));
  }
  if (restSettlesDay(tier)) await resetDailySpellState(actor);
  if (survival) {
    lines.push(...await paySurvivalCosts(actor, { total: survival.total, isPause: !!tier, starved: survival.starved, toll: survival.toll }));
  }
  // Pestilenz: the healing of the dice costs damage; without Calendaria the daily save comes with a long rest.
  if (healingRoll) lines.push(await sufferNaturalHealing(actor) ?? '');
  if (!isCalendariaActive() && (tier === 'anpassung' || tier === 'genesung')) await checkPestilenceDays(actor, 1);
  // Resources with a half-life (Blutpool) decay twice as fast during a Pause, unless the creature is immune (Vampire).
  if (tier && !actor.system.noPauseDecayAcceleration) await applyHalfLifeDecay(actor, segments * SEGMENT_MINUTES * 60);

  // Zeitige Rast counts from the last long rest.
  lines.push(...await restTimeEffects(actor, tier));

  // Charges of "once" abilities: per Abschnitt of a Pause, and - without
  // Calendaria - the "change of day" recovery after an Anpassungspause.
  lines.push(...await recoverChargesOnRest(actor, { segments, isBreak, tier, calendariaActive: isCalendariaActive() }));
  // Gashaks Vorbereitung: released runes can be reloaded after a Pause.
  lines.push(...await restSpellStorage(actor, tier));
  // Abschaum: the Pause takes its surcharge back.
  lines.push(...await restRepeatCosts(actor, { tier, segments, segmentMinutes: SEGMENT_MINUTES }));
  // The week after a Perfekte Wiedergeburt (Meister) and the Perspektive of the schwarze Buch.
  if (tier === 'anpassung' || tier === 'genesung') {
    lines.push(await applyRestFatigue(actor, rested => increaseStatusStacks(rested, 'exhaustion', 1)));
    lines.push(await restFpTransfer(actor));
  }
  lines.push(...await recoverResources(actor, { mode: 'rest', segments, isBreak, tier, calendariaActive: isCalendariaActive() }));
  // Klingentänzer: the elemental infusions of the weapons end with a long rest (from Level 12 an Erholungspause).
  lines.push(...await clearInfusionsOnRest(actor, tier, actor.system.resources?.level?.value ?? 1));
  // Krieger der Natur: Lebende Rüstung gives its Barrier after a Pause.
  lines.push(...await grantBarrierOnRest(actor, tier));
  // Dämonische Magie: what a Pause gives back, and the Barrier of the Fluch der falschen Tapferkeit.
  if (tier) lines.push(...await restDemonEffects(actor, { segments, tier }));
  // A long rest: resources that can be exchanged for FP (helpers/resourceExchange.mjs).
  if (tier === 'anpassung' || tier === 'genesung') lines.push(...await offerResourceExchange(actor));

  // Effects that heal Life/Mana at the start of a turn also run outside of
  // Combat: with Calendaria the passing world time does that (helpers/
  // calendarIntegration.mjs), without it the time of this Pause/waiting does -
  // once per 10 minutes (the out-of-combat keys per 10/30/60 minutes), the
  // Elementarladungen once per minute. A segment is
  // SEGMENT_MINUTES (30) minutes.
  if (!isCalendariaActive()) {
    lines.push(...await applyElapsedRegen(actor, {
      tenMinuteTicks: Math.floor(segments * SEGMENT_MINUTES / 10),
      thirtyMinuteTicks: Math.floor(segments * SEGMENT_MINUTES / 30),
      sixtyMinuteTicks: Math.floor(segments * SEGMENT_MINUTES / 60),
      minuteTicks: segments * SEGMENT_MINUTES,
    }));
    // Pein hurts a character every time segment of the Pause.
    lines.push(...await advanceDecayByPause(actor, segments * SEGMENT_MINUTES * 60));
  }

  const title = tier ? game.i18n.localize(`SKSK.Rest.Tier.${tier}`) : game.i18n.localize('SKSK.Rest.PlainTime');
  const hours = segments * SEGMENT_MINUTES / 60;
  const opening = tier
    ? game.i18n.format('SKSK.Rest.DescriptionTier', { name: actor.name, hours, tier: game.i18n.localize(`SKSK.Rest.Tier.${tier}`) })
    : game.i18n.format('SKSK.Rest.DescriptionPlain', { name: actor.name, hours });
  const extraHTML = `<div class="sksk-roll-description">${[opening, ...lines].join(' ')}</div>`;
  return postActionChatCard(actor, title, healingRoll, 0, extraHTML);
}

/**
 * Effects that fade with Pauses (flags.sksk.restRecovery: {step, tier} per such Pause, or {perHour}), and an after-effect
 * that gives a Barrier after a long enough one (ongoing data restBarrier "@level:8": formula, Abschnitte).
 */
async function restDemonEffects(actor, { segments, tier }) {
  const lines = [];
  for (const effect of [...actor.effects]) {
    const recovery = effect.flags?.sksk?.restRecovery;
    if (recovery) {
      const step = recovery.perHour ? recovery.perHour * Math.floor(segments * SEGMENT_MINUTES / 60)
        : (!recovery.tier || recovery.tier === tier ? recovery.step ?? 1 : 0);
      if (!(step > 0)) continue;
      const changes = (effect.system?.changes ?? effect.changes).map(change => {
        const value = Number(change.value) || 0;
        return { ...change, value: String(value < 0 ? Math.min(0, value + step) : Math.max(0, value - step)) };
      });
      const over = changes.every(change => Number(change.value) === 0);
      const name = foundry.utils.escapeHTML(effect.name);
      if (over) await effect.delete();
      else await effect.update({ 'system.changes': changes });
      lines.push(game.i18n.format(over ? 'SKSK.Demon.Recovered' : 'SKSK.Demon.Recovering', { name, step }));
      continue;
    }
    const barrier = effect.flags?.sksk?.ongoing?.restBarrier;
    if (!barrier) continue;
    const [formula, needed] = String(barrier).split(':');
    if (segments < (Number(needed) || 0)) continue;
    const amount = Math.max(0, Math.floor(evaluateResourceFormula(formula, actor)));
    if (!amount) continue;
    await grantBarrier(actor, { amount, name: effect.name });
    lines.push(game.i18n.format('SKSK.Demon.Barrier', { name: foundry.utils.escapeHTML(actor.name), amount }));
  }
  return lines;
}
