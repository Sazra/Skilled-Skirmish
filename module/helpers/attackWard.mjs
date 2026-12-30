/**
 * Dominante Aura: whoever attacks such a creature from within its running aura has to pass a Willenskraft saving throw,
 * else the attack has to go to another creature (or fails). The defender's keys are system.attackWard (DC formula),
 * attackWardAura (the self effect that has to run) and attackWardRange (metres, a formula).
 */

import { getRollScore, automaticRollMode } from './rollRecommendation.mjs';
import { isSelfEffectRunning } from './selfEffect.mjs';
import { evaluateResourceFormula } from './resourceDefinitions.mjs';
import { getActorToken, measureTokenDistance } from './tokenDistance.mjs';
import { evaluateD20WithMode, resolveCheckSuccess } from './criticalRolls.mjs';
import { applyD20Malus } from './statusEffects.mjs';
import { postActionChatCard } from './actions.mjs';

/** The DC the attacker has to meet, or 0 if the defender's ward does not apply to this attack. */
function wardDc(attacker, defender) {
  const system = defender?.system;
  if (!attacker || !system?.attackWard || attacker === defender) return 0;
  if (system.attackWardAura && !isSelfEffectRunning(defender, system.attackWardAura)) return 0;
  const from = getActorToken(attacker);
  const to = getActorToken(defender);
  const range = evaluateResourceFormula(system.attackWardRange, defender);
  if (range > 0 && from && to && measureTokenDistance(from, to) > range) return 0;
  return evaluateResourceFormula(system.attackWard, defender);
}

/**
 * The saving throws of the attacker against the wards of its targets.
 * @param {Actor|null} attacker
 * @param {Actor[]} defenders
 * @return {Promise<Actor[]>}   The targets the attack may still go to.
 */
export async function passAttackWards(attacker, defenders) {
  const passed = [];
  for (const defender of defenders) {
    const dc = wardDc(attacker, defender);
    if (dc <= 0) {
      passed.push(defender);
      continue;
    }
    const modifier = attacker.system.attributes?.wil?.mod ?? 0;
    const formula = applyD20Malus(`1d20 + ${modifier}`, attacker, 'wil');
    const { roll, criticalType } = await evaluateD20WithMode(formula, attacker.getRollData(), automaticRollMode(attacker, getRollScore(attacker, { attributes: ['wil'] })));
    const success = resolveCheckSuccess(roll.total, dc, criticalType);
    const key = success ? 'SKSK.AttackWard.Passed' : 'SKSK.AttackWard.Failed';
    await postActionChatCard(attacker, game.i18n.localize('SKSK.AttackWard.Title'), roll, 0,
      `<div class="sksk-roll-line">${game.i18n.format(key, { name: foundry.utils.escapeHTML(defender.name), dc })}</div>`, criticalType);
    if (success) passed.push(defender);
  }
  return passed;
}
