/**
 * Two attack rules of Class/Species abilities (data/abilityResources.mjs), evaluated while a hit is resolved
 * (helpers/attackRolls.mjs#evaluateHitAgainstDefender):
 *
 * - attackStatus (Schwere Hand, Raufbold): a hit with the matching kind of attack gives the target stacks of a
 *   status - after a d20 roll against a formula ("chance": the roll must be at most that), or without a roll
 *   if the chance is blank. If the target already has the status the rule can instead add `ifHasStacks`
 *   stacks without a roll, and (`ifHasAutoHit`) the attack always hits.
 * - sneakSave (Todesstich): a hit from Concealment (Attentat) lets the target roll a saving throw; on a
 *   failure the damage is dealt a second time.
 */

import { isAbilityAvailable } from './abilityChoice.mjs';
import { evaluateConditions } from './conditions.mjs';
import { evaluateChargeFormula } from './abilityCharges.mjs';
import { getStatusStacks, getStatusEffectDefinitions, applyLifeChange } from './statusEffects.mjs';

/**
 * Whether an attack of this kind (classifyAttack) is one a rule of that kind applies to.
 * @param {string} ruleKind   "any" (weapons and Martial Arts), "martialArts" or "weapon" (melee/ranged weapons only).
 * @param {string} attackKind   "martialArts", "meleeWeapon", "rangedWeapon" or "spell".
 * @return {boolean}
 */
export function attackKindMatches(ruleKind, attackKind) {
  // "spell" (only the conditional attack bonus knows it): the spell attacks, nothing else.
  if (ruleKind === 'spell') return attackKind === 'spell';
  if (attackKind === 'spell') return false;
  if (ruleKind === 'martialArts') return attackKind === 'martialArts';
  if (ruleKind === 'weapon') return attackKind === 'meleeWeapon' || attackKind === 'rangedWeapon';
  return true;
}

/**
 * The ability entries of the actor (Class/Species) that count now and have the field enabled.
 * @param {Actor|null} actor
 * @param {"attackStatus"|"sneakSave"|"statusGain"} field
 * @return {Array<{name: string, data: object}>}
 */
function activeEntries(actor, field) {
  const found = [];
  if (!actor) return found;
  for (const item of actor.items) {
    if (item.type !== 'class' && item.type !== 'species') continue;
    (item.system.abilities ?? []).forEach((entry, index) => {
      if (!entry[field]?.enabled || !isAbilityAvailable(actor, item, index)) return;
      if (!evaluateConditions(actor, entry.conditions)) return;
      found.push({ name: entry.name || item.name, data: entry[field] });
    });
  }
  return found;
}

/**
 * The attackStatus rule that makes this attack hit automatically (the target already has its status), if any.
 * @param {Actor|null} attacker
 * @param {Actor|null} defender
 * @param {string} attackKind
 * @return {{name: string, status: string}|null}
 */
export function findAttackStatusAutoHit(attacker, defender, attackKind) {
  if (!attacker || !defender) return null;
  for (const { name, data } of activeEntries(attacker, 'attackStatus')) {
    if (!data.ifHasAutoHit || !attackKindMatches(data.kind, attackKind)) continue;
    if (getStatusStacks(defender, data.status) > 0) return { name, status: data.status };
  }
  return null;
}

/**
 * The name of a status for chat lines.
 * @param {string} id
 * @return {string}
 */
export function statusLabel(id) {
  return getStatusEffectDefinitions().find(def => def.id === id)?.name || id;
}

/**
 * Run the attackStatus rules of a hit: roll where a roll is called for and collect the stacks to apply.
 * @param {Actor|null} attacker
 * @param {Actor|null} defender
 * @param {string} attackKind
 * @return {Promise<{applications: Array<{status: string, stacks: number}>, lines: string[]}>}
 */
export async function rollAttackStatuses(attacker, defender, attackKind) {
  const applications = [];
  const lines = [];
  if (!attacker || !defender) return { applications, lines };
  const line = text => `<div class="sksk-roll-line">${text}</div>`;
  for (const { name, data } of activeEntries(attacker, 'attackStatus')) {
    if (!attackKindMatches(data.kind, attackKind)) continue;
    const status = statusLabel(data.status);
    const values = { name: foundry.utils.escapeHTML(name), defender: foundry.utils.escapeHTML(defender.name), status };
    if (getStatusStacks(defender, data.status) > 0) {
      if (data.ifHasStacks > 0) {
        applications.push({ status: data.status, stacks: data.ifHasStacks });
        lines.push(line(game.i18n.format('SKSK.AttackStatus.AlreadyHas', { ...values, stacks: data.ifHasStacks })));
      }
      continue;
    }
    if (data.stacks <= 0) continue;
    const needed = String(data.chance ?? '').trim();
    if (!needed) {
      applications.push({ status: data.status, stacks: data.stacks });
      lines.push(line(game.i18n.format('SKSK.AttackStatus.Applied', { ...values, stacks: data.stacks })));
      continue;
    }
    const limit = evaluateChargeFormula(needed, attacker);
    const roll = await new Roll('1d20').evaluate();
    if (roll.total <= limit) {
      applications.push({ status: data.status, stacks: data.stacks });
      lines.push(line(game.i18n.format('SKSK.AttackStatus.RollSuccess', { ...values, roll: roll.total, limit, stacks: data.stacks })));
    } else {
      lines.push(line(game.i18n.format('SKSK.AttackStatus.RollFailure', { ...values, roll: roll.total, limit })));
    }
  }
  return { applications, lines };
}

/**
 * The statusGain rules (Fluchvampirismus) of the attacker's abilities that match a status that was just
 * applied: the attacker gains Mana or Life.
 * @param {Actor|null} attacker
 * @param {string[]} statusIds   The statuses the attack gave stacks of.
 * @return {Promise<string>}   The chat lines.
 */
export async function applyStatusGains(attacker, statusIds) {
  if (!attacker || !statusIds?.length) return '';
  let html = '';
  for (const { name, data } of activeEntries(attacker, 'statusGain')) {
    const listed = String(data.statuses ?? '').split(',').map(id => id.trim()).filter(Boolean);
    if (listed.length && !statusIds.some(id => listed.includes(id))) continue;
    const amount = Math.max(1, Math.floor(evaluateChargeFormula(String(data.amount || '1'), attacker)));
    let kind = data.kind;
    if (kind === 'choice') {
      kind = await foundry.applications.api.DialogV2.wait({
        window: { title: foundry.utils.escapeHTML(name) },
        content: `<p>${game.i18n.format('SKSK.StatusGain.Prompt', { amount })}</p>`,
        buttons: [
          { action: 'mana', label: game.i18n.localize('SKSK.StatusGain.Mana'), default: true, callback: () => 'mana' },
          { action: 'life', label: game.i18n.localize('SKSK.StatusGain.Life'), callback: () => 'life' },
        ],
        rejectClose: false,
      }) ?? 'mana';
    }
    const values = { name: foundry.utils.escapeHTML(name), amount };
    if (kind === 'life') {
      await applyLifeChange(attacker, amount);
      html += `<div class="sksk-roll-line">${game.i18n.format('SKSK.StatusGain.LifeLine', values)}</div>`;
    } else {
      const mana = attacker.system.mana;
      await attacker.update({ 'system.mana.value': Math.min(mana.max, mana.value + amount) });
      html += `<div class="sksk-roll-line">${game.i18n.format('SKSK.StatusGain.ManaLine', values)}</div>`;
    }
  }
  return html;
}

/**
 * The sneakSave rule of the attacker (Todesstich), if it has one: the saving throw attribute and the DC.
 * @param {Actor|null} attacker
 * @return {{name: string, attribute: string, dc: number}|null}
 */
export function findSneakSave(attacker) {
  const [first] = activeEntries(attacker, 'sneakSave');
  if (!first) return null;
  const formula = String(first.data.dc ?? '').trim() || '8';
  return { name: first.name, attribute: first.data.attribute || 'con', dc: evaluateChargeFormula(formula, attacker) };
}
