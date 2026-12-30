/**
 * Retaliation ("Schaden zurückwerfen"): Active Effect keys that make an attacker suffer damage when it hits the owner of the
 * effect - Feuerschuppen (the attacker of a melee attack takes fire damage), thorns, burning auras.
 *
 * - system.retaliation.melee: a formula, rolled when a melee attack (weapon or Martial Arts) hit the owner;
 * - system.retaliation.any: a formula, rolled when anything that deals damage hit the owner (melee, ranged, spell).
 * - system.retaliation.save: "attribute dc status rounds" ("con 15 poisonMild 10") - a melee attacker also rolls that
 *   saving throw and gets the status on a failure (Gifthaut).
 * - system.retaliation.woundRepeat: above 0, a hit that also caused Wounds throws the damage back twice.
 *
 * The formula is a damage formula as for the extra-damage keys (helpers/extraDamage.mjs): "(@bloodlineValues.feuerschuppen)d8[fire]"
 * - the flavor names the damage type (piercing without one), "@..." variables come from the owner ("@ac" = its Armor Class). Every matching effect rolls
 * on its own. The damage goes through the normal application on the attacker (its Resistance counts) but triggers nothing
 * further (helpers/damageApplication.mjs#applyHitBackDamage).
 */

import { evaluateExtraFormula } from './extraDamage.mjs';
import { parseRetaliationSave } from './abilityAttackRules.mjs';

const ROOT = 'system.retaliation';

/** Damage types of an entry that are no damage (so they do not trigger a retaliation). */
const NON_DAMAGE_TYPES = new Set(['barrier', 'manaRestore', 'manaLoss', 'kill', 'hitDice', 'negativeLife', 'life']);

/**
 * The actor schema of the retaliation keys - one text field (formula) each.
 * @param {object} fields   foundry.data.fields
 * @return {foundry.data.fields.SchemaField}
 */
export function buildRetaliationSchema(fields) {
  const text = () => new fields.StringField({ required: true, blank: true, initial: '' });
  return new fields.SchemaField({ melee: text(), any: text(), save: text(), woundRepeat: text() });
}

/**
 * The saving throws the defender forces on a melee attacker.
 * @param {Actor} defender
 * @param {Array<object>} entries
 * @return {Array<{name: string, attribute: string, dc: number, status: string, rounds: number, stacks: number}>}
 */
export function retaliationSaves(defender, entries) {
  if (!retaliationKeysFor(entries).includes('melee')) return [];
  const saves = [];
  for (const effect of defender.appliedEffects) {
    for (const change of effect.changes ?? []) {
      if (change.key !== `${ROOT}.save`) continue;
      const save = parseRetaliationSave(change.value);
      if (save) saves.push({ name: effect.name, ...save });
    }
  }
  return saves;
}

/**
 * Which retaliation keys a hit triggers.
 * @param {Array<{damageType: string, amount: number, melee?: boolean}>} entries   The damage entries of the hit.
 * @return {string[]}   Keys (without the root) - empty if the hit did no damage.
 */
export function retaliationKeysFor(entries) {
  const damaging = (entries ?? []).filter(entry => !NON_DAMAGE_TYPES.has(entry.damageType) && entry.amount > 0);
  if (!damaging.length) return [];
  const keys = ['any'];
  if (damaging.some(entry => entry.melee)) keys.push('melee');
  return keys;
}

/**
 * Roll the retaliation of a defender against one hit.
 * @param {Actor} defender   The creature that was hit.
 * @param {Array<object>} entries   The damage entries of the hit.
 * @param {{wounded?: boolean}} [options]   wounded: the hit also caused Wounds.
 * @return {Promise<{hitBack: Array<{damageType: string, amount: number}>, lines: string[]}>}
 */
export async function rollRetaliation(defender, entries, { wounded = false } = {}) {
  const result = { hitBack: [], lines: [] };
  const keys = retaliationKeysFor(entries).map(key => `${ROOT}.${key}`);
  if (!keys.length) return result;
  // "@ac": the defender's Armor Class (Stacheln: AC / 5).
  const rollData = { ...defender.getRollData(), ac: defender.system.armorClass ?? 0 };
  const changes = defender.appliedEffects.flatMap(effect => (effect.changes ?? []).map(change => ({ effect, change })));
  const times = wounded && changes.some(({ change }) => change.key === `${ROOT}.woundRepeat` && Number(change.value) > 0) ? 2 : 1;
  for (let time = 0; time < times; time++) {
    for (const { effect, change } of changes) {
      const formula = String(change.value ?? '').trim();
      if (!keys.includes(change.key) || !formula) continue;
      const evaluated = await evaluateExtraFormula(formula, rollData, 'piercing');
      if (!evaluated) continue;
      result.lines.push(await evaluated.roll.render());
      for (const [damageType, amount] of evaluated.amounts) {
        if (amount <= 0) continue;
        result.hitBack.push({ damageType, amount });
        result.lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Retaliation.Applied', {
          amount, type: game.i18n.localize(CONFIG.SKSK.damageTypes[damageType] ?? damageType), source: foundry.utils.escapeHTML(effect.name), defender: foundry.utils.escapeHTML(defender.name),
        })}</div>`);
      }
    }
  }
  return result;
}
