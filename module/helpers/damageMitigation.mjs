/**
 * Damage mitigation: reduce the damage an attack deals to a defender - fully
 * ("negate"), by an amount ("flat") or by a percentage ("percent"), see
 * data/mitigation.mjs for the setting.
 *
 * The building blocks (classifyDamageKind, findMitigationItems,
 * mitigateEntries) know nothing of abilities and can serve any source of
 * mitigation; offerDamageMitigation is the "whenHit" trigger of a "mitigate"
 * ability (helpers/abilityTriggers.mjs): it asks the defender's owner whether
 * to use one, pays it and reduces the damage. It runs inside
 * damageApplication.mjs#applyResolvedDamageEntries, i.e. for every source of
 * damage, on the raw damage entries before Resistance, armor and Barrier.
 */

import { isDurabilityEnabled } from './materials.mjs';
import { hasEffectiveProperty } from './weaponProperties.mjs';
import { findTriggerAbilities, spendTriggerAbility, describeCost } from './abilityTriggers.mjs';
import { onceAbilityCostLines } from './abilityRolls.mjs';
import { isCombatActive, isActorsOwnTurn } from './statusEffects.mjs';
import { buildAttackContext } from './conditions.mjs';

/** Entries that are no damage (a Barrier grant, restored Mana) are never reduced. */
const isDamageEntry = entry => entry.damageType !== 'barrier' && entry.damageType !== 'manaRestore' && entry.damageType !== 'kill';

/**
 * The kind of attack behind damage entries (see abilityTriggers.mjs#ATTACK_KINDS),
 * from what they carry: Martial Arts by the skill credited with the kill, a
 * spell by having none (or by the reflectable flag), a weapon by its melee flag.
 * @param {Array<{melee?: boolean, reflectable?: boolean}>} entries
 * @param {string|null} killSkillKey
 * @return {"martialArts"|"meleeWeapon"|"rangedWeapon"|"spell"}
 */
export function classifyDamageKind(entries, killSkillKey = null) {
  if (killSkillKey === 'martialArts') return 'martialArts';
  if (!killSkillKey || entries.some(entry => entry.reflectable)) return 'spell';
  return entries.some(entry => entry.melee) ? 'meleeWeapon' : 'rangedWeapon';
}

/**
 * The equipped items of the actor a mitigation can use (empty if it needs one
 * and has none); [null] if it needs no item.
 * @param {Actor} actor
 * @param {object} mitigation   data/mitigation.mjs
 * @return {Array<Item|null>}
 */
export function findMitigationItems(actor, mitigation) {
  if (mitigation.itemType === 'none') return [null];
  const properties = String(mitigation.properties ?? '').split(',').map(text => text.trim()).filter(Boolean);
  return actor.items.filter((item) => {
    if (item.type !== mitigation.itemType || !item.system.equipped) return false;
    const types = mitigation.itemType === 'weapon' ? mitigation.weaponTypes : mitigation.armorTypes;
    const type = mitigation.itemType === 'weapon' ? item.system.weaponType : item.system.armorType;
    if (types?.length && !types.includes(type)) return false;
    return properties.every(property => hasEffectiveProperty(item.system, property));
  });
}

/**
 * Reduce damage entries.
 * @param {Array<{damageType: string, amount: number}>} entries
 * @param {object} mitigation   data/mitigation.mjs
 * @param {number} amount   The flat amount, or the percentage.
 * @return {{entries: Array, reduced: number, matched: number, left: number}}   reduced: the damage
 *   removed, matched: the damage that could be reduced at all, left: of that, what remains.
 */
export function mitigateEntries(entries, mitigation, amount) {
  const types = mitigation.damageTypes ?? [];
  const applies = entry => isDamageEntry(entry) && (!types.length || types.includes(entry.damageType));
  let remaining = Math.max(0, Math.floor(amount));
  let matched = 0;
  let left = 0;
  const result = [];
  for (const entry of entries) {
    if (!applies(entry)) {
      result.push(entry);
      continue;
    }
    matched += entry.amount;
    let value = entry.amount;
    if (mitigation.mode === 'negate') {
      value = 0;
    } else if (mitigation.mode === 'percent') {
      value = Math.ceil(entry.amount * (1 - Math.min(100, Math.max(0, amount)) / 100));
    } else {
      const cut = Math.min(entry.amount, remaining);
      remaining -= cut;
      value = entry.amount - cut;
    }
    left += value;
    if (value > 0) result.push({ ...entry, amount: value });
  }
  return { entries: result, reduced: matched - left, matched, left };
}

/**
 * Roll the amount formula of a mitigation ("L" is the level; "@item.*" the bound item).
 * @param {string} formula
 * @param {Actor} actor
 * @param {Item|null} item
 * @return {Promise<{value: number, rollHTML: string}>}
 */
async function rollMitigationAmount(formula, actor, item) {
  const text = String(formula ?? '').trim();
  if (!text) return { value: 0, rollHTML: '' };
  const materialBonus = item ? (item.system.materialAttackBonus ?? item.system.materialArmorBonus ?? 0) : 0;
  const data = { ...actor.getRollData(), item: { materialBonus, name: item?.name ?? '' }, materialBonus };
  try {
    const roll = await new Roll(text.replace(/\bL\b/g, '@lvl').replace(/\^/g, '**'), data).evaluate();
    return { value: Number.isFinite(roll.total) ? Math.max(0, Math.floor(roll.total)) : 0, rollHTML: await roll.render() };
  } catch (error) {
    console.warn('sksk | invalid mitigation formula', text, error);
    return { value: 0, rollHTML: '' };
  }
}

/** The options the defender can pick from: every ready "mitigate" ability with each of its items. */
function collectOptions(defender, entries, kind, used, attackContext) {
  const options = [];
  for (const ability of findTriggerAbilities(defender, 'whenHit', kind, attackContext)) {
    if (ability.reaction.effect !== 'mitigate' || used.has(`${ability.item.uuid}#${ability.index}`)) continue;
    const mitigation = ability.reaction.mitigation;
    const types = mitigation.damageTypes ?? [];
    if (!entries.some(entry => isDamageEntry(entry) && entry.amount > 0 && (!types.length || types.includes(entry.damageType)))) continue;
    for (const item of findMitigationItems(defender, mitigation)) options.push({ ability, item });
  }
  return options;
}

/**
 * Offer the defender to use its "mitigate" abilities against the damage of an
 * attack that hit, and carry out what it picks. Asked only where the defender
 * can be written to (its owner, or the GM who resolves the attack for it).
 * @param {object} context
 * @param {Actor} context.defender
 * @param {Actor|null} context.attacker
 * @param {Array<{damageType: string, amount: number}>} context.entries
 * @param {string} context.kind   One of abilityTriggers.mjs#ATTACK_KINDS.
 * @return {Promise<{entries: Array, lines: string[], negatedAll: boolean}>}   The (reduced) entries
 *   and the chat lines; negatedAll: damage was there and none is left.
 */
export async function offerDamageMitigation({ defender, attacker, entries, kind }) {
  const unchanged = { entries, lines: [], negatedAll: false };
  if (!defender?.isOwner || !entries.some(entry => isDamageEntry(entry) && entry.amount > 0)) return unchanged;

  const used = new Set();
  const lines = [];
  let current = entries;
  // What the conditions of the defender's abilities may look at: the incoming
  // hit (its kind and damage types; the defender is the attack's target).
  const attackContext = buildAttackContext({
    attacker, kind, defender, hit: true, weaponKnown: false, damageTypes: [...new Set(entries.filter(isDamageEntry).map(entry => entry.damageType))],
  });
  // One ability after the other until the defender declines or nothing fits any more.
  for (;;) {
    const options = collectOptions(defender, current, kind, used, attackContext);
    if (!options.length) break;

    const buttons = options.map(({ ability, item }, index) => {
      const cost = describeCost(defender, ability);
      const label = game.i18n.format('SKSK.Mitigation.Option', {
        name: ability.name, item: item ? ` – ${item.name}` : '', cost: cost ? ` (${cost})` : '',
      });
      return { action: `m${index}`, label, callback: () => index };
    });
    buttons.push({ action: 'none', label: game.i18n.localize('SKSK.Mitigation.None'), default: true, callback: () => -1 });
    const total = current.filter(isDamageEntry).reduce((sum, entry) => sum + entry.amount, 0);
    const choice = await foundry.applications.api.DialogV2.wait({
      window: { title: game.i18n.format('SKSK.Mitigation.DialogTitle', { defender: defender.name }) },
      content: `<p>${game.i18n.format('SKSK.Mitigation.Prompt', { defender: defender.name, attacker: attacker?.name ?? '?', damage: total })}</p>`,
      buttons,
      rejectClose: false,
    });
    if (typeof choice !== 'number' || choice < 0) break;

    const { ability, item } = options[choice];
    used.add(`${ability.item.uuid}#${ability.index}`);
    const paidLines = await spendTriggerAbility(defender, ability);
    if (paidLines === null) continue;

    const mitigation = ability.reaction.mitigation;
    const { value, rollHTML } = mitigation.mode === 'negate'
      ? { value: 0, rollHTML: '' }
      : await rollMitigationAmount(mitigation.amount, defender, item);
    const result = mitigateEntries(current, mitigation, value);
    current = result.entries;

    lines.push(`<div class="sksk-roll-line"><strong>${foundry.utils.escapeHTML(game.i18n.format('SKSK.Mitigation.Used', { name: ability.name, defender: defender.name }))}</strong></div>`);
    lines.push(...onceAbilityCostLines(ability, isCombatActive() && !isActorsOwnTurn(defender)), ...paidLines);
    if (rollHTML) lines.push(rollHTML);
    // NPCs report only the qualitative outcome, never the real amounts.
    if (defender.type === 'npc') {
      lines.push(`<div class="sksk-roll-line">${game.i18n.localize(result.left > 0 ? 'SKSK.Mitigation.ReducedNpc' : 'SKSK.Mitigation.NegatedNpc')}</div>`);
    } else if (result.left > 0) {
      lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Mitigation.Reduced', { reduced: result.reduced, left: result.left })}</div>`);
    } else {
      lines.push(`<div class="sksk-roll-line">${game.i18n.localize('SKSK.Mitigation.Negated')}</div>`);
    }
    if (result.matched > 0 && result.left <= 0 && mitigation.zeroNote) {
      lines.push(`<div class="sksk-roll-line">${foundry.utils.escapeHTML(mitigation.zeroNote)}</div>`);
    }
    if (item && mitigation.durabilityLoss > 0 && isDurabilityEnabled() && item.system.durability) {
      await item.update({ 'system.durability.value': Math.max(0, item.system.durability.value - mitigation.durabilityLoss) });
    }
    if (!current.some(entry => isDamageEntry(entry) && entry.amount > 0)) break;
  }

  return { entries: current, lines, negatedAll: lines.length > 0 && !current.some(entry => isDamageEntry(entry) && entry.amount > 0) };
}
