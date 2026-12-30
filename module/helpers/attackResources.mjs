/**
 * Resources that strengthen a weapon attack (Mystiker: Yin and Yang) - data-driven by the actor's
 * system.attackResources (data/actor-base.mjs), set by Active Effects of the class abilities:
 * - damageResource / damagePerPoint: every point of that resource used adds this much damage.
 * - hitResource / hitPerPoint: every point of that resource used adds this much to the attack roll.
 * - dual: the attacker may use both at once (the bonuses double, the attack cannot fail critically),
 *   dualExhaustion: that costs this many levels of Erschöpfung.
 * - manaPerDamagePoint / lifePerHitPoint: using the resource also gives that much Mana / Life per point.
 * The attack asks which to use when it is made with Shift held (helpers/actions.mjs).
 */

import { gainedMana } from './deathRules.mjs';
import { findResource, changeResource } from './resourceUse.mjs';
import { chooseFaithStrike, getFaithStrikeResource } from './faithStrike.mjs';
import { getStatusStacks, setStatusStacks, applyLifeChange } from './statusEffects.mjs';

/**
 * The configuration of the actor, if it has resources for attacks that count.
 * @param {Actor} actor
 * @return {object|null}
 */
export function getAttackResourceConfig(actor) {
  const cfg = actor?.system?.attackResources;
  if (!cfg || (!String(cfg.damageResource ?? '').trim() && !String(cfg.hitResource ?? '').trim())) return null;
  return cfg;
}

/**
 * Ask which of the resources to use for this attack and spend them: Gottes Hammer (helpers/faithStrike.mjs) and
 * the stance resources below.
 * @param {Actor} actor
 * @return {Promise<{aborted: boolean, attackBonus: number, damageBonus: number, noCrit: false|"fail", lines: string[],
 *   extraDice?: string, faithStrike?: object, afterRoll?: function(): Promise<any>}>}
 */
export async function chooseAttackResources(actor) {
  // Asked first, paid last: closing either dialog costs nothing.
  const strike = await chooseFaithStrike(actor);
  if (strike?.aborted) return { aborted: true, attackBonus: 0, damageBonus: 0, noCrit: false, lines: [] };
  const result = await chooseStanceResources(actor);
  if (result.aborted || !strike) return result;
  await strike.pay();
  return {
    ...result, attackBonus: result.attackBonus + strike.attackBonus, damageBonus: result.damageBonus + strike.damageBonus,
    extraDice: strike.extraDice, faithStrike: strike.faithStrike, lines: [...result.lines, strike.line],
  };
}

/**
 * Ask which of the stance resources to use for this attack and spend them.
 * @param {Actor} actor
 * @return {Promise<{aborted: boolean, attackBonus: number, damageBonus: number, noCrit: false|"fail", lines: string[], afterRoll?: function(): Promise<any>}>}
 */
async function chooseStanceResources(actor) {
  const none = { aborted: false, attackBonus: 0, damageBonus: 0, noCrit: false, lines: [] };
  const cfg = getAttackResourceConfig(actor);
  if (!cfg) return none;
  const damage = cfg.damageResource ? findResource(actor, cfg.damageResource) : null;
  const hit = cfg.hitResource ? findResource(actor, cfg.hitResource) : null;
  const damagePoints = damage?.value ?? 0;
  const hitPoints = hit?.value ?? 0;
  if (damagePoints <= 0 && hitPoints <= 0) return none;

  const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const buttons = [{ action: 'none', label: L('SKSK.AttackResources.None'), default: true }];
  if (damagePoints > 0) buttons.push({ action: 'damage', label: L('SKSK.AttackResources.UseDamage', { resource: damage.name, points: damagePoints, bonus: damagePoints * cfg.damagePerPoint }) });
  if (hitPoints > 0) buttons.push({ action: 'hit', label: L('SKSK.AttackResources.UseHit', { resource: hit.name, points: hitPoints, bonus: hitPoints * cfg.hitPerPoint }) });
  if (cfg.dual > 0 && damagePoints > 0 && hitPoints > 0) {
    buttons.push({ action: 'both', label: L('SKSK.AttackResources.UseBoth', { damage: damage.name, hit: hit.name }) });
  }
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: L('SKSK.AttackResources.Title') },
    content: `<p>${L('SKSK.AttackResources.Prompt')}</p>`,
    buttons,
    rejectClose: false,
  });
  if (!choice) return { ...none, aborted: true };
  if (choice === 'none') return none;

  const both = choice === 'both';
  const factor = both ? 2 : 1;
  const useDamage = choice === 'damage' || both;
  const useHit = choice === 'hit' || both;
  const result = { aborted: false, attackBonus: 0, damageBonus: 0, noCrit: both ? 'fail' : false, lines: [] };
  const name = foundry.utils.escapeHTML(actor.name);

  if (useDamage) {
    await changeResource(actor, cfg.damageResource, -damagePoints);
    result.damageBonus = damagePoints * cfg.damagePerPoint * factor;
    result.lines.push(`<div class="sksk-roll-line">${L('SKSK.AttackResources.UsedDamage', { name, resource: foundry.utils.escapeHTML(damage.name), points: damagePoints, bonus: result.damageBonus })}</div>`);
    const mana = Math.min(gainedMana(actor, damagePoints * (cfg.manaPerDamagePoint ?? 0)), Math.max(0, actor.system.mana.max - actor.system.mana.value));
    if (mana > 0) {
      await actor.update({ 'system.mana.value': actor.system.mana.value + mana });
      result.lines.push(`<div class="sksk-roll-line">${L('SKSK.AttackResources.ManaGained', { name, amount: mana })}</div>`);
    }
  }
  if (useHit) {
    await changeResource(actor, cfg.hitResource, -hitPoints);
    result.attackBonus = hitPoints * cfg.hitPerPoint * factor;
    result.lines.push(`<div class="sksk-roll-line">${L('SKSK.AttackResources.UsedHit', { name, resource: foundry.utils.escapeHTML(hit.name), points: hitPoints, bonus: result.attackBonus })}</div>`);
    const life = hitPoints * (cfg.lifePerHitPoint ?? 0);
    if (life > 0) {
      await applyLifeChange(actor, life);
      result.lines.push(`<div class="sksk-roll-line">${L('SKSK.AttackResources.LifeGained', { name, amount: life })}</div>`);
    }
  }
  if (both) {
    result.lines.push(`<div class="sksk-roll-line">${L('SKSK.AttackResources.DualNoCritFail')}</div>`);
    if (cfg.dualExhaustion > 0) {
      // After the attack roll: the Erschöpfung comes once the effect was used.
      result.afterRoll = () => setStatusStacks(actor, 'exhaustion', getStatusStacks(actor, 'exhaustion') + cfg.dualExhaustion);
      result.lines.push(`<div class="sksk-roll-line">${L('SKSK.AttackResources.Exhaustion', { name, amount: cfg.dualExhaustion })}</div>`);
    }
  }
  return result;
}

/**
 * Whether the attack is made with the Shift key held and the actor has resources to use for it.
 * @param {Actor|null} actor
 * @return {boolean}
 */
export function wantsAttackResources(actor) {
  return !!actor && !!game.keyboard?.isModifierActive?.('Shift') && !!(getAttackResourceConfig(actor) || getFaithStrikeResource(actor));
}
