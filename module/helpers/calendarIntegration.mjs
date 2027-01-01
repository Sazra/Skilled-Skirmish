import { gainedMana } from './deathRules.mjs';
import { bloodDaysPassed } from './bloodSpells.mjs';
import { countActiveSummons } from './summoning.mjs';
import { advanceOngoingByTime } from './ongoing.mjs';
import { advanceAreasByTime } from './spellArea.mjs';
import { grantSkillUsageFp } from './skillFp.mjs';
import { advanceTechniquesByRounds } from './statusEffects.mjs';
import { applyLongevityDelta } from './longevity.mjs';
import { recoverChargesOnDayChange, postChargeLines } from './abilityCharges.mjs';
import { checkPestilenceDays } from './pestilence.mjs';
import { isCombatActive } from './statusEffects.mjs';
import { recoverResources } from './resourceDefinitions.mjs';
import {
  applyElapsedRegen, hasPassiveRegen, MINUTE_SECONDS, TEN_MINUTE_SECONDS, THIRTY_MINUTE_SECONDS, SIXTY_MINUTE_SECONDS,
} from './passiveRegen.mjs';
import { computePassiveManaRegenPerSegment } from './rest.mjs';
import {
  isSurvivalEnabled, isSurvivalTracked, settleSurvivalDays, skipSurvivalDays, chargeNaturalMana, MAX_SETTLED_DAYS,
} from './survival.mjs';

/**
 * Whether the optional "Calendaria" module (github.com/Sayshal/calendaria)
 * is installed and active in this world - the base gate every other export
 * here relies on, so every caller safely no-ops when it's missing. Calendaria
 * doesn't register a game.modules.get('calendaria').api like most modules
 * do; it only installs a global CALENDARIA namespace (see its own scripts/
 * api.mjs#createGlobalNamespace), checked here instead.
 * @return {boolean}
 */
export function isCalendariaActive() {
  return !!(game.modules.get('calendaria')?.active && globalThis.CALENDARIA?.api);
}

/**
 * Whether this world has opted into automatic daily settlement of
 * Beschwörung's "Tag der Beschwörungs-Existenz" and Manakapazität/
 * -regeneration's "Tagesabrechnung" FP (see settleDailyAccumulators) on
 * every real Calendaria day change, instead of only at the next manually
 * confirmed Anpassungs-/Genesungspause (helpers/rest.mjs#applyRest). Always
 * false while Calendaria itself isn't active, so callers can check this
 * alone without also calling isCalendariaActive() first.
 * @return {boolean}
 */
export function isCalendariaDailySettlementEnabled() {
  return isCalendariaActive() && !!game.settings.get('sksk', 'calendariaDailySettlementEnabled');
}

/**
 * Grant one Character's pending "gain" FP (not real skill points yet - an
 * Anpassungs-/Genesungspause is still needed to integrate it, same as every
 * other skillFp trigger) for however many calendar days just elapsed:
 * Beschwörung's "summonExistenceDay" scaled by both its active summon-slot
 * count and the day count, and a flat settlement of its Manakapazität/
 * -regeneration accumulators (reset to 0 either way, even if the configured
 * rate is 0 - mirrors applyRest's own unconditional reset).
 * @param {Actor} actor
 * @param {number} days
 * @return {Promise<void>}
 */
export async function settleDailyAccumulators(actor, days) {
  if (actor.type !== 'character' || days <= 0) return;

  const activeSummons = countActiveSummons(actor);
  if (activeSummons > 0) {
    await grantSkillUsageFp(actor, 'summoning', 'summonExistenceDay', activeSummons * days);
  }

  const updates = {};
  const manaCapacityAccumulator = actor.system.manaCapacityAccumulator ?? 0;
  if (manaCapacityAccumulator > 0) {
    await grantSkillUsageFp(actor, 'manaCapacity', 'dailyManaSpent', manaCapacityAccumulator);
    updates['system.manaCapacityAccumulator'] = 0;
  }
  const manaRegenerationAccumulator = actor.system.manaRegenerationAccumulator ?? 0;
  if (manaRegenerationAccumulator > 0) {
    await grantSkillUsageFp(actor, 'manaRegeneration', 'dailyManaSpent', manaRegenerationAccumulator);
    updates['system.manaRegenerationAccumulator'] = 0;
  }
  if (Object.keys(updates).length) await actor.update(updates);
}

/**
 * Run settleDailyAccumulators across every Character actor in the world
 * that actually has something to settle, then post one GM-whispered summary
 * chat message - one combined message rather than one chat card per actor
 * (which would spam the log on a table with many Characters, unlike
 * helpers/rest.mjs#applyRest's single-actor dialog confirm).
 * @param {number} days
 * @return {Promise<void>}
 */
async function settleDailyAccumulatorsForAllActors(days) {
  let settledCount = 0;
  for (const actor of game.actors) {
    if (actor.type !== 'character') continue;
    const hasSummons = countActiveSummons(actor) > 0;
    const hasAccumulator = (actor.system.manaCapacityAccumulator ?? 0) > 0 || (actor.system.manaRegenerationAccumulator ?? 0) > 0;
    if (!hasSummons && !hasAccumulator) continue;
    await settleDailyAccumulators(actor, days);
    settledCount++;
  }
  if (settledCount > 0) {
    ChatMessage.create({
      content: `<p>${game.i18n.format('SKSK.Calendar.DailySettlementSummary', { days, count: settledCount })}</p>`,
      whisper: ChatMessage.getWhisperRecipients('GM'),
    });
  }
}

/**
 * Seconds of world time already advanced but not yet worth a whole round
 * (CONFIG.time.roundTime seconds) - carried over to the next advance, so a
 * clock ticking forward a second at a time still eventually adds up to
 * rounds. Kept in memory only (on whichever client is the active GM), so at
 * most one round's worth of seconds is lost across a reload.
 */
let pendingTechniqueSeconds = 0;

/** Same idea for the out-of-Combat Life/Mana regeneration (helpers/passiveRegen.mjs). */
let pendingMinuteSeconds = 0;
let pendingTenMinuteSeconds = 0;
let pendingThirtyMinuteSeconds = 0;
let pendingSixtyMinuteSeconds = 0;

/**
 * World time passed outside of Combat: effects that heal Life/Mana at turn
 * start count once per 10 minutes (the out-of-combat keys once per 10, 30 or
 * 60 minutes), the Elementarladungen once per minute.
 * @param {number} seconds
 * @return {Promise<void>}
 */
async function tickRegenForElapsedTime(seconds) {
  pendingMinuteSeconds += seconds;
  pendingTenMinuteSeconds += seconds;
  pendingThirtyMinuteSeconds += seconds;
  pendingSixtyMinuteSeconds += seconds;
  const minuteTicks = Math.floor(pendingMinuteSeconds / MINUTE_SECONDS);
  const tenMinuteTicks = Math.floor(pendingTenMinuteSeconds / TEN_MINUTE_SECONDS);
  const thirtyMinuteTicks = Math.floor(pendingThirtyMinuteSeconds / THIRTY_MINUTE_SECONDS);
  const sixtyMinuteTicks = Math.floor(pendingSixtyMinuteSeconds / SIXTY_MINUTE_SECONDS);
  pendingMinuteSeconds -= minuteTicks * MINUTE_SECONDS;
  pendingTenMinuteSeconds -= tenMinuteTicks * TEN_MINUTE_SECONDS;
  pendingThirtyMinuteSeconds -= thirtyMinuteTicks * THIRTY_MINUTE_SECONDS;
  pendingSixtyMinuteSeconds -= sixtyMinuteTicks * SIXTY_MINUTE_SECONDS;
  if (minuteTicks < 1 && tenMinuteTicks < 1 && thirtyMinuteTicks < 1 && sixtyMinuteTicks < 1) return;
  for (const actor of getTechniqueTickActors()) {
    if (thirtyMinuteTicks > 0) await applyNaturalManaRegen(actor, thirtyMinuteTicks);
    if (!hasPassiveRegen(actor)) continue;
    await postChargeLines(actor, await applyElapsedRegen(actor, { tenMinuteTicks, thirtyMinuteTicks, sixtyMinuteTicks, minuteTicks }));
  }
}

/**
 * The natural Mana regeneration (Aura modifier, Manaregeneration, Quellengebunden) of the passed half hours. A Pause
 * adds only what it gives on top (helpers/rest.mjs). With the survival rules every point costs 1 NP.
 * @param {Actor} actor
 * @param {number} segments
 * @return {Promise<void>}
 */
async function applyNaturalManaRegen(actor, segments) {
  const mana = actor.system.mana;
  if (!mana || mana.value >= mana.max) return;
  const gained = Math.min(Math.max(0, mana.max - mana.value), gainedMana(actor, segments * Math.max(0, computePassiveManaRegenPerSegment(actor))));
  if (gained <= 0) return;
  const update = { 'system.mana.value': mana.value + gained };
  // Counts for Manaregeneration's own FP like every other passive regeneration.
  if (actor.type === 'character') update['system.manaRegenerationAccumulator'] = (actor.system.manaRegenerationAccumulator ?? 0) + gained;
  await actor.update(update);
  await chargeNaturalMana(actor, gained);
}

/** Days passed: food and water of every participant (not for a long jump of the calendar). */
async function settleSurvivalForAll(days) {
  if (!isSurvivalEnabled()) return;
  const participants = game.actors.filter(isSurvivalTracked);
  if (days > MAX_SETTLED_DAYS) {
    for (const actor of participants) await skipSurvivalDays(actor, days);
    await ChatMessage.create({
      content: `<p>${game.i18n.format('SKSK.Survival.Skipped', { days, max: MAX_SETTLED_DAYS })}</p>`,
      whisper: ChatMessage.getWhisperRecipients('GM'),
    });
    return;
  }
  for (const actor of participants) {
    const lines = await settleSurvivalDays(actor, days);
    if (!lines.length) continue;
    const owners = game.users.filter(user => !user.isGM && actor.testUserPermission(user, 'OWNER')).map(user => user.id);
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `<div class="sksk-chat-card sksk-action-card">${lines.map(line => `<div class="sksk-roll-line">${line}</div>`).join('')}</div>`,
      whisper: [...ChatMessage.getWhisperRecipients('GM').map(user => user.id), ...owners],
    });
  }
}

/**
 * Every Actor whose Techniques a world-time advance should tick: all world
 * actors, plus the (synthetic) actors of the active Scene's unlinked tokens,
 * which aren't in game.actors.
 * @return {Actor[]}
 */
function getTechniqueTickActors() {
  const actors = new Map(game.actors.map(actor => [actor.uuid, actor]));
  for (const token of canvas.scene?.tokens ?? []) {
    if (token.actor && !token.actorLink) actors.set(token.actor.uuid, token.actor);
  }
  return [...actors.values()];
}

/**
 * Tick every Technique's duration/cooldown for the rounds a Calendaria world-
 * time advance represents (see statusEffects.mjs#advanceTechniquesByRounds),
 * posting one chat note per Actor whose Techniques changed state - whispered
 * to the GM and the Actor's owners rather than the whole table.
 * @param {number} rounds
 * @return {Promise<void>}
 */
async function tickTechniquesForElapsedRounds(rounds) {
  for (const actor of getTechniqueTickActors()) {
    if (!actor.items.some(item => item.type === 'technique')) continue;
    const lines = await advanceTechniquesByRounds(actor, rounds);
    if (!lines.length) continue;
    const owners = game.users.filter(user => !user.isGM && actor.testUserPermission(user, 'OWNER')).map(user => user.id);
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `<div class="sksk-chat-card sksk-action-card"><div class="sksk-roll-line">${lines.join(' ')}</div></div>`,
      whisper: [...ChatMessage.getWhisperRecipients('GM').map(user => user.id), ...owners],
    });
  }
}

/**
 * Wire this system's optional Calendaria integration up - safe to call
 * unconditionally (from the system's own 'ready' hook, see sksk.mjs) even
 * when Calendaria isn't installed, since the hook it listens for then simply
 * never fires. Re-checks isCalendariaDailySettlementEnabled on every fire
 * (not just once here), so toggling the world setting takes effect
 * immediately without a reload.
 *
 * Only the current table's active GM ever runs the settlement - Hooks fire
 * on every connected client, and only one of them should actually write to
 * every actor in the world.
 */
export function registerCalendariaIntegration() {
  // Time advancing outside the Combat tracker (a Calendaria time jump or
  // running clock) ticks every Technique's duration/cooldown, a Combat round
  // being CONFIG.time.roundTime (6) seconds - see tickTechniquesForElapsedRounds.
  // Foundry's own Combat turn/round changes also move world time, but are
  // already ticked per turn (statusEffects.mjs#handleTechniqueTurnStart) and
  // must not count twice; those arrive through a Combat document update,
  // while a direct world-time change (Calendaria, the Time controls) is a
  // Setting update - hence the documentName check.
  Hooks.on('updateWorldTime', async (worldTime, dt, options) => {
    if (game.user.id !== game.users.activeGM?.id) return;
    if (!isCalendariaActive()) return;
    if (options?.documentName !== 'Setting' || !(dt > 0)) return;

    // Out of Combat only - inside it the turn-start handlers apply them.
    if (!isCombatActive()) {
      await advanceOngoingByTime(dt, getTechniqueTickActors());
      await advanceAreasByTime(dt);
      await tickRegenForElapsedTime(dt);
    }

    const roundTime = CONFIG.time.roundTime > 0 ? CONFIG.time.roundTime : 6;
    pendingTechniqueSeconds += dt;
    const rounds = Math.floor(pendingTechniqueSeconds / roundTime);
    if (rounds < 1) return;
    pendingTechniqueSeconds -= rounds * roundTime;
    await tickTechniquesForElapsedRounds(rounds);
  });

  // Calendaria's hook payload has its own INTERNAL component shape
  // (0-indexed month, "dayOfMonth") - its public daysBetween API expects the
  // public shape (1-indexed "month"/"day") instead, since it re-converts
  // internally (see Calendaria's own scripts/api.mjs#toInternal) - passing
  // the internal shape straight through would silently double-shift both by
  // one.
  const getElapsedDays = ({ previous, current }) => {
    const toPublicDate = (components) => ({ year: components.year, month: components.month + 1, day: components.dayOfMonth + 1 });
    return Math.round(globalThis.CALENDARIA.api.daysBetween(toPublicDate(previous), toPublicDate(current)));
  };

  Hooks.on('calendaria.dayChange', async (payload) => {
    if (game.user.id !== game.users.activeGM?.id) return;
    if (!isCalendariaActive()) return;

    const days = getElapsedDays(payload);
    if (days <= 0) return;

    // Lebenszeit (Longevity) runs down with the calendar: every Character
    // that has one loses the elapsed days (and ages by the whole years among
    // them - see longevity.mjs#applyLongevityDelta). Not gated by the
    // opt-in daily-settlement setting below - that one grants FP, this is
    // plain bookkeeping. Moving the calendar backwards gives nothing back.
    for (const actor of game.actors) {
      if (actor.type !== 'character' || !actor.system.longevity?.initialized) continue;
      await applyLongevityDelta(actor, -days);
    }

    // "Zum Tageswechsel" charge recoveries of "once" abilities (see helpers/
    // abilityCharges.mjs) - without Calendaria they come back after an
    // Anpassungspause instead (helpers/rest.mjs#applyRest).
    for (const actor of getTechniqueTickActors()) {
      if (!actor.items.some(item => item.type === 'class' || item.type === 'species' || item.type === 'talent')) continue;
      await postChargeLines(actor, await recoverChargesOnDayChange(actor, days));
    }
    // Blutmagie: Bluttoxizität, its Constitution damage, Manavampirismus and what it left behind.
    for (const actor of getTechniqueTickActors()) await bloodDaysPassed(actor, days);
    // Pestilenz: one Constitution save per day.
    for (const actor of getTechniqueTickActors()) await checkPestilenceDays(actor, days);
    // The "change of day" recovery rules of resources (Ressourcen-Definitionen).
    for (const actor of getTechniqueTickActors()) {
      await postChargeLines(actor, await recoverResources(actor, { mode: 'day', days }));
    }

    await settleSurvivalForAll(days);

    if (isCalendariaDailySettlementEnabled()) await settleDailyAccumulatorsForAllActors(days);
  });
}
