/**
 * Conditional attack bonuses of Class/Species abilities (data/abilityResources.mjs "attackBonus"): while the
 * ability counts and ALL its conditions hold for the attack at hand - including the attack checks such as
 * "target has the status Zeichen des Jägers" (helpers/conditions.mjs, scope attack) - the attack gets
 *
 * - hit: a Trefferbonus (formula, @lvl etc.), added to the attack roll of a weapon or Martial Arts attack;
 * - damage: Zusatzschaden (a dice formula, "(1 + floor(@lvl / 6))d6[patron]"), rolled as its own damage like
 *   the extra-damage keys (helpers/extraDamage.mjs). The flavor "[patron]" stands for an element of the
 *   actor's Patron (a Patron with several elements: the user picks one); without a Patron the damage type of
 *   the attack counts.
 *
 * Used by Fanatiker "Zeichen des Fanatikers" (extra damage and hit bonus against marked creatures).
 */

import { isAbilityAvailable, holdsAbilityList } from './abilityChoice.mjs';
import { evaluateConditions } from './conditions.mjs';
import { evaluateChargeFormula } from './abilityCharges.mjs';
import { attackKindMatches } from './attackStatus.mjs';
import { patronElements } from './manaBoost.mjs';
import { attackStackBonus, noteStackAttack } from './attackStack.mjs';
import { markRules, isMarkedBy } from './marks.mjs';
import { multiplyDice } from './techniqueRules.mjs';

/**
 * The ability entries of the actor that give a bonus to this attack.
 * @param {Actor|null} actor
 * @param {object} attackContext   See conditions.mjs#buildAttackContext.
 * @return {Array<{name: string, data: object, conditions: Array<object>}>}
 */
function applicableEntries(actor, attackContext) {
  const found = [];
  if (!actor || !attackContext) return found;
  for (const item of actor.items) {
    if (!holdsAbilityList(item)) continue;
    (item.system.abilities ?? []).forEach((entry, index) => {
      const data = entry.attackBonus;
      if (!data?.enabled || !isAbilityAvailable(actor, item, index)) return;
      if (!attackKindMatches(data.kind, attackContext.kind)) return;
      if (!evaluateConditions(actor, entry.conditions, { attack: attackContext })) return;
      found.push({ name: entry.name || item.name, data, conditions: entry.conditions ?? [] });
    });
  }
  return found;
}

/**
 * The Trefferbonus the actor's abilities give this attack.
 * @param {Actor|null} actor
 * @param {object} attackContext
 * @return {number}
 */
export function computeConditionalHitBonus(actor, attackContext) {
  let total = targetHitBonusEffects(actor, attackContext?.defender)
    .reduce((sum, effect) => sum + (Number(effect.getFlag('sksk', 'targetHitBonus').amount) || 0), 0);
  // Blutrausch: the attacks made before this one.
  total += attackStackBonus(actor, attackContext?.kind);
  for (const { data } of applicableEntries(actor, attackContext)) {
    const formula = String(data.hit ?? '').trim();
    if (formula) total += evaluateChargeFormula(formula, actor);
  }
  return total;
}

/** The one-time hit bonuses of the actor against this creature (Beschützer, helpers/guardAlly.mjs). */
function targetHitBonusEffects(actor, defender) {
  if (!defender) return [];
  return [...(actor?.effects ?? [])].filter(effect => !effect.disabled && effect.getFlag('sksk', 'targetHitBonus')?.targetUuid === defender.uuid);
}

/**
 * Remove those bonuses once an attack was rolled with them.
 * @param {Actor|null} actor
 * @param {object|null} attackContext
 * @return {Promise<void>}
 */
export async function consumeTargetHitBonus(actor, attackContext) {
  const ids = targetHitBonusEffects(actor, attackContext?.defender).map(effect => effect.id);
  if (ids.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
  await noteStackAttack(actor, attackContext?.kind);
}

/**
 * Ask which Patron element a "[patron]" extra damage uses (only if there are several).
 * @param {string} name
 * @param {string[]} elements
 * @return {Promise<string|null>}
 */
async function pickPatronElement(name, elements) {
  const options = elements.map(key => `<option value="${key}">${foundry.utils.escapeHTML(game.i18n.localize(CONFIG.SKSK.damageTypes[key]))}</option>`).join('');
  const picked = await foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content: `<div class="form-group"><label>${game.i18n.localize('SKSK.ManaBoost.DamageType')}</label><select name="element">${options}</select></div>`,
    buttons: [{
      action: 'ok', label: game.i18n.localize('SKSK.ManaBoost.Confirm'), default: true,
      callback: (event, button) => button.form.elements.element.value,
    }],
    rejectClose: false,
  });
  return picked ?? elements[0];
}

/**
 * The extra-damage formulas the actor's abilities add to this attack, "[patron]" already replaced by an element
 * of the Patron (or removed - the attack's damage type counts then).
 * @param {Actor|null} actor
 * @param {object} attackContext
 * @return {Promise<Array<{name: string, formula: string}>>}
 */
export async function collectConditionalDamage(actor, attackContext) {
  const result = [];
  const rows = applicableEntries(actor, attackContext).map(({ name, data, conditions }) => ({
    name,
    formula: String(data.damage ?? '').trim(),
    marks: conditions.filter(condition => condition.check === 'targetStatus').map(condition => condition.param),
  }));
  // Zeichen des Jägers: the Technique's own damage, unless an ability deals its own instead (Zeichen des Fanatikers).
  for (const rule of markRules(actor)) {
    if (!attackKindMatches('weapon', attackContext.kind) || !isMarkedBy(actor, attackContext.defender, rule.status)) continue;
    if (!rows.some(row => row.formula && row.marks.includes(rule.status))) rows.push({ name: rule.name, formula: rule.formula, marks: [rule.status] });
  }
  for (const row of rows) {
    const { name } = row;
    let { formula } = row;
    if (!formula) continue;
    // Erlegen: the dice of this mark count several times.
    const factor = attackContext.markFactor;
    if (factor && row.marks.includes(factor.status)) formula = multiplyDice(formula, factor.factor);
    // A flat bonus that comes to nothing (Momentum 0) is no damage at all.
    if (!/\d\s*d\s*[\d(]|\)\s*d\s*[\d(]|\bd\s*\(/i.test(formula) && evaluateChargeFormula(formula, actor) <= 0) continue;
    if (/\[patron\]/i.test(formula)) {
      const elements = patronElements(actor);
      const element = elements.length > 1 ? await pickPatronElement(name, elements) : (elements[0] ?? null);
      formula = element ? formula.replace(/\[patron\]/gi, `[${element}]`) : formula.replace(/\[patron\]/gi, '');
    }
    result.push({ name, formula });
  }
  return result;
}
