import { gainedMana } from './deathRules.mjs';
import {
  getStatusEffectDefinitions, getStatusStacks, applyLifeChange,
} from './statusEffects.mjs';
import { getElementalLifeChargeHeal, getElementalNatureManaGen } from './elementalChargeEffects.mjs';

/**
 * Life/Mana regeneration of the effects that heal at the start of the
 * actor's own Combat turn, counted OUTSIDE of Combat too - but less often:
 * - once per 10 minutes: custom status effects with a Life/Mana gain per
 *   stack (data: Status Effects settings) and the Active Effect targets
 *   system.manaRegenTurnStart / lifeRegenTurnStart (unless the out-of-combat
 *   keys system.manaRegenOutOfCombat.* / lifeRegenOutOfCombat.* replace them:
 *   those count once per 10, 30 or 60 minutes).
 * - once per full minute: the Elementarladungen's own heals (Lebensmagie
 *   Life, Naturmagie Mana, see helpers/elementalChargeEffects.mjs).
 *
 * With Calendaria the world time passing drives it (helpers/
 * calendarIntegration.mjs); without it the time of a Pause counts instead
 * (helpers/rest.mjs#applyRest). Inside Combat the normal turn-start handlers
 * (helpers/statusEffects.mjs#handleCombatTurnStart) apply them.
 */

/** Seconds per "10 minutes" / "30 minutes" / "60 minutes" tick and per "minute" tick. */
export const TEN_MINUTE_SECONDS = 600;
export const THIRTY_MINUTE_SECONDS = 1800;
export const SIXTY_MINUTE_SECONDS = 3600;
export const MINUTE_SECONDS = 60;

/**
 * The out-of-combat amounts of Life or Mana the effect keys give per cadence. If any of them is set it
 * replaces the turn-start amount for these ticks.
 * @param {Actor} actor
 * @param {"mana"|"life"} resource
 * @param {number} turnStart   The turn-start amount (the 10-minute fallback if none is set).
 * @return {{min10: number, min30: number, min60: number}}
 */
function outOfCombatAmounts(actor, resource, turnStart) {
  const keys = actor.system[`${resource}RegenOutOfCombat`] ?? {};
  const amounts = {
    min10: Math.max(0, keys.min10 ?? 0),
    min30: Math.max(0, keys.min30 ?? 0),
    min60: Math.max(0, keys.min60 ?? 0),
  };
  if (amounts.min10 || amounts.min30 || amounts.min60) return amounts;
  return { min10: Math.max(0, turnStart ?? 0), min30: 0, min60: 0 };
}

/**
 * What one tick of each cadence gives an actor.
 * @param {Actor} actor
 * @return {{tenMinute: {life: number, mana: number}, thirtyMinute: {life: number, mana: number}, sixtyMinute: {life: number, mana: number}, minute: {life: number, mana: number}}}
 */
export function collectRegenSources(actor) {
  let tenLife = 0;
  let tenMana = 0;
  for (const def of getStatusEffectDefinitions()) {
    if (def.predefined) continue;
    const stacks = getStatusStacks(actor, def.id);
    if (stacks <= 0) continue;
    tenLife += Math.max(0, (Number(def.lifeChangePerStack) || 0) * stacks);
    tenMana += Math.max(0, (Number(def.manaChangePerStack) || 0) * stacks);
  }
  const mana = outOfCombatAmounts(actor, 'mana', actor.system.manaRegenTurnStart);
  const life = outOfCombatAmounts(actor, 'life', actor.system.lifeRegenTurnStart);
  return {
    tenMinute: { life: tenLife + life.min10, mana: tenMana + mana.min10 },
    thirtyMinute: { life: life.min30, mana: mana.min30 },
    sixtyMinute: { life: life.min60, mana: mana.min60 },
    minute: { life: getElementalLifeChargeHeal(actor), mana: getElementalNatureManaGen(actor) },
  };
}

/**
 * Whether an actor has anything that would regenerate outside of Combat.
 * @param {Actor} actor
 * @return {boolean}
 */
export function hasPassiveRegen(actor) {
  return Object.values(collectRegenSources(actor)).some(source => source.life > 0 || source.mana > 0);
}

/**
 * Apply the regeneration of the given number of ticks at once.
 * @param {Actor} actor
 * @param {{tenMinuteTicks?: number, thirtyMinuteTicks?: number, sixtyMinuteTicks?: number, minuteTicks?: number}} ticks
 * @return {Promise<string[]>}   Description lines for what was regained.
 */
export async function applyElapsedRegen(actor, { tenMinuteTicks = 0, thirtyMinuteTicks = 0, sixtyMinuteTicks = 0, minuteTicks = 0 } = {}) {
  const { tenMinute, thirtyMinute, sixtyMinute, minute } = collectRegenSources(actor);
  const amount = resource => tenMinute[resource] * Math.max(0, tenMinuteTicks)
    + thirtyMinute[resource] * Math.max(0, thirtyMinuteTicks)
    + sixtyMinute[resource] * Math.max(0, sixtyMinuteTicks)
    + minute[resource] * Math.max(0, minuteTicks);
  const life = amount('life');
  const mana = amount('mana');
  const lines = [];

  if (life > 0) {
    const { lifeDelta } = await applyLifeChange(actor, life);
    if (lifeDelta > 0) lines.push(game.i18n.format('SKSK.Regen.Life', { amount: lifeDelta }));
  }
  if (mana > 0) {
    const current = actor.system.mana;
    const newValue = Math.min(current.max, current.value + gainedMana(actor, mana));
    if (newValue > current.value) {
      await actor.update({ 'system.mana.value': newValue });
      lines.push(game.i18n.format('SKSK.Regen.Mana', { amount: newValue - current.value }));
    }
  }
  return lines;
}
