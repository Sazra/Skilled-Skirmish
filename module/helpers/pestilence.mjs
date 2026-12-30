/**
 * The disease Pestilenz (status "pestilence", its stacks are the symptom stage, at most 20) and its carriers
 * (Seuchenfluch, system.pestilenceCarrier).
 *
 * - Every day the sick creature passes a Constitution save (DC 15) or gets one stage worse; three successes in a row take
 *   one stage away.
 * - Natural healing (Regeneration dice, rests) costs it 2 death damage per stage.
 * - A carrier has it for good and suffers nothing. Its poison or acid damage infects on a 1 of 1d4 (or worsens it by a
 *   stage), and each stage it inflicts gives system.pestilenceGain points of Seuchenmacht (resource "SM").
 *
 * Kinds: "plagueMana" (restores the maximum of a Meditation), "plagueDrain" (the targeted sick creature takes the damage
 * of its stage and the user heals that much).
 */
import { gainedMana } from './deathRules.mjs';
import { saveScore, automaticRollMode } from './rollRecommendation.mjs';
import { getStatusStacks, setStatusStacks, increaseStatusStacks, isStatusImmune, applyLifeChange, getStatusEffectName } from './statusEffects.mjs';
import { changeResource, findResource } from './resourceUse.mjs';
import { registerGmRelayAction, requestGmAction } from './gmRelay.mjs';
import { getActorSkillLevel } from './skills.mjs';
import { evaluateD20WithMode, resolveCheckSuccess } from './criticalRolls.mjs';
import { rescueFailedSave } from './saveRescue.mjs';
import { payPlainAbility } from './abilityRolls.mjs';
import { postActionChatCard } from './actions.mjs';

export const PESTILENCE = 'pestilence';
const DC = 15;
const SUCCESSES = 3;
const DAMAGE_PER_STAGE = 2;

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = text => `<div class="sksk-roll-line">${text}</div>`;

export const isCarrier = actor => Number(actor?.system?.pestilenceCarrier) > 0;
const isImmune = actor => isStatusImmune(actor, PESTILENCE) || getActorSkillLevel(actor, 'diseaseImmunity') > 0;

/** One stage worse (or newly infected), with the Seuchenmacht of the one who did it. */
async function infect(defender, source) {
  if (getStatusStacks(defender, PESTILENCE) >= 20) return;
  await increaseStatusStacks(defender, PESTILENCE, 1);
  const gain = Math.floor(Number(source?.system?.pestilenceGain) || 0);
  if (gain > 0 && findResource(source, 'SM')) await changeResource(source, 'SM', gain);
}

registerGmRelayAction('pestilenceInfect', async (data) => {
  const defender = await fromUuid(data.defenderUuid);
  const source = data.sourceUuid ? await fromUuid(data.sourceUuid) : null;
  if (defender) await infect(defender, source);
});

/**
 * A carrier dealt damage: on poison or acid roll 1d4, a 1 infects.
 * @param {Actor} attacker
 * @param {Actor} defender
 * @param {Array<{damageType: string, amount: number}>} entries
 * @return {Promise<string[]>}   Chat lines.
 */
export async function spreadPestilence(attacker, defender, entries) {
  if (!isCarrier(attacker) || !defender || defender === attacker || isCarrier(defender) || isImmune(defender)) return [];
  if (!entries.some(entry => ['poison', 'acid'].includes(entry.damageType) && entry.amount > 0)) return [];
  const roll = await new Roll('1d4').evaluate();
  if (roll.total !== 1) return [];
  if (defender.isOwner && attacker.isOwner) await infect(defender, attacker);
  else if (!requestGmAction('pestilenceInfect', { defenderUuid: defender.uuid, sourceUuid: attacker.uuid })) return [];
  return [line(`<strong>${L('SKSK.Pestilence.Infected', { name: esc(defender.name), status: esc(getStatusEffectName(PESTILENCE)) })}</strong>`)];
}

/**
 * Natural healing of a sick creature costs it damage.
 * @param {Actor} actor
 * @return {Promise<string|null>}   The chat line, null if nothing happened.
 */
export async function sufferNaturalHealing(actor) {
  const stage = getStatusStacks(actor, PESTILENCE);
  if (!stage || isCarrier(actor)) return null;
  const amount = stage * DAMAGE_PER_STAGE;
  await applyLifeChange(actor, -amount);
  return L('SKSK.Pestilence.HealingDamage', { name: esc(actor.name), amount, stage });
}

/** The daily save of a sick creature; `days` of them at once after a jump in time. */
export async function checkPestilenceDays(actor, days = 1) {
  if (isCarrier(actor) || !getStatusStacks(actor, PESTILENCE)) return;
  const mod = actor.system.attributes?.con?.mod ?? 0;
  const lines = [];
  const rolls = [];
  let successes = Number(actor.getFlag('sksk', 'pestilenceSuccesses')) || 0;
  for (let day = 0; day < Math.min(days, 30) && getStatusStacks(actor, PESTILENCE) > 0; day++) {
    const { roll, criticalType } = await evaluateD20WithMode(`1d20 + ${mod}`, actor.getRollData(),
      automaticRollMode(actor, saveScore(actor, { testAttributes: { con: true }, statuses: [PESTILENCE] })));
    const success = resolveCheckSuccess(roll.total, DC, criticalType) || await rescueFailedSave(actor, criticalType);
    rolls.push(roll);
    const stage = getStatusStacks(actor, PESTILENCE);
    if (success) {
      successes += 1;
      if (successes >= SUCCESSES) {
        successes = 0;
        await setStatusStacks(actor, PESTILENCE, stage - 1);
      }
    } else {
      successes = 0;
      await setStatusStacks(actor, PESTILENCE, Math.min(20, stage + 1));
    }
    lines.push(line(L(success ? 'SKSK.Pestilence.Success' : 'SKSK.Pestilence.Failure', {
      total: roll.total, dc: DC, stage: getStatusStacks(actor, PESTILENCE), successes,
    })));
  }
  await actor.setFlag('sksk', 'pestilenceSuccesses', successes);
  if (!lines.length) return;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="sksk-chat-card sksk-action-card"><div class="sksk-roll-line"><strong>${L('SKSK.Pestilence.Daily', { name: esc(actor.name) })}</strong></div>${lines.join('')}</div>`,
    rolls,
  });
}

export async function usePlagueManaAbility(actor, item, ability) {
  const aura = actor.system.attributes?.aur?.value ?? 0;
  const skillBonus = getActorSkillLevel(actor, 'manaRegeneration') + getActorSkillLevel(actor, 'sourceBound');
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  const factor = Math.max(1, Number(actor.system.meditationManaMultiplier) || 1);
  const total = (aura + skillBonus + (Number(actor.system.meditationManaBonus) || 0)) * factor + (Number(actor.system.meditationManaExtra) || 0);
  const mana = actor.system.mana;
  const value = Math.min(mana.max, mana.value + gainedMana(actor, total));
  await actor.update({ 'system.mana.value': value });
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name: ability.name }), null, 0,
    costLines.join('') + line(L('SKSK.StatusGain.ManaLine', { name: esc(ability.name), amount: value - mana.value })));
}

export async function usePlagueDrainAbility(actor, item, ability) {
  const target = [...(game.user.targets ?? [])].map(token => token.actor)
    .find(other => other && other !== actor && getStatusStacks(other, PESTILENCE) > 0 && !isCarrier(other));
  if (!target) return ui.notifications.warn(L('SKSK.Pestilence.NeedSick', { name: ability.name }));
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  const amount = getStatusStacks(target, PESTILENCE) * DAMAGE_PER_STAGE;
  if (target.isOwner) await applyLifeChange(target, -amount);
  else requestGmAction('pestilenceDamage', { defenderUuid: target.uuid, amount });
  await applyLifeChange(actor, amount);
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name: ability.name }), null, 0,
    costLines.join('') + line(L('SKSK.Pestilence.Drain', { name: esc(target.name), amount })));
}

registerGmRelayAction('pestilenceDamage', async (data) => {
  const defender = await fromUuid(data.defenderUuid);
  if (defender) await applyLifeChange(defender, -data.amount);
});
