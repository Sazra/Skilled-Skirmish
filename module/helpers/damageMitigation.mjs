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
import { findResource, changeResource } from './resourceUse.mjs';
import { getActorSkillLevel } from './skills.mjs';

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
 * Roll the amount formula of a mitigation ("L" is the level; "@item.*" the bound item: materialBonus, name and for a weapon
 * also skill (the actor's level in its skill) and attributeBonus (its attack attribute bonus - all attributes of a masterful
 * weapon together) - Waffenmeister: "@item.materialBonus + @item.skill + @item.attributeBonus").
 * @param {string} formula
 * @param {Actor} actor
 * @param {Item|null} item
 * @param {object} [extra]   More variables for the formula ("@mana": the sacrificed Mana).
 * @return {Promise<{value: number, rollHTML: string}>}
 */
async function rollMitigationAmount(formula, actor, item, extra = {}) {
  const text = String(formula ?? '').trim();
  if (!text) return { value: 0, rollHTML: '' };
  const materialBonus = item ? (item.system.materialAttackBonus ?? item.system.materialArmorBonus ?? 0) : 0;
  let skill = 0;
  let attributeBonus = 0;
  if (item?.type === 'weapon') {
    const { computeWeaponAttributeBonus, getWeaponAttackAttributeKeys } = await import('./attackRolls.mjs');
    skill = getActorSkillLevel(actor, item.system.weaponType);
    attributeBonus = computeWeaponAttributeBonus(actor, item.system);
    // A masterful weapon counts all its attributes together (Waffenmeister).
    if ((item.system.effectiveProperties ?? []).some(p => p.property === 'masterful')) {
      attributeBonus = getWeaponAttackAttributeKeys(item.system, false).reduce((sum, key) => sum + (actor.system.attributes?.[key]?.mod ?? 0), 0);
    }
  }
  const data = { ...actor.getRollData(), item: { materialBonus, name: item?.name ?? '', skill, attributeBonus }, materialBonus, ...extra };
  try {
    const roll = await new Roll(text.replace(/\bL\b/g, '@lvl').replace(/\^/g, '**'), data).evaluate();
    return { value: Number.isFinite(roll.total) ? Math.max(0, Math.floor(roll.total)) : 0, rollHTML: await roll.render() };
  } catch (error) {
    console.warn('sksk | invalid mitigation formula', text, error);
    return { value: 0, rollHTML: '' };
  }
}

/**
 * Ask how much Mana to sacrifice (0 to the Mana the user has).
 * @param {string} name   The ability.
 * @param {number} available
 * @return {Promise<number|null>}   null if the dialog was closed.
 */
async function promptSacrificedMana(name, available) {
  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content: `<p>${game.i18n.format('SKSK.Mitigation.ManaPrompt', { available })}</p><div class="form-group"><label>${game.i18n.localize('SKSK.Mitigation.ManaAmount')}</label><input type="number" name="mana" value="${available}" min="0" max="${available}" step="1" autofocus></div>`,
    buttons: [{ action: 'ok', label: game.i18n.localize('SKSK.Mitigation.ManaConfirm'), default: true, callback: (event, button) => Number(button.form.elements.mana.value) }],
    rejectClose: false,
  });
  if (result === null || result === undefined) return null;
  return Math.max(0, Math.min(available, Math.floor(Number(result) || 0)));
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
 * Legendärer Schutz (system.legendaryProtection, resource "LS"): the defender may ward off the whole hit of a creature that has no
 * talent Legendär and a level not above its own. It costs as many LS as the level of the attacker and 1 RP (RP only in combat);
 * both are free if the attacker is at least 12 levels below the defender.
 * @param {Actor} defender
 * @param {Actor|null} attacker
 * @return {{ls: number, rp: number, free: boolean}|null}   null if it cannot be used now.
 */
export function getLegendaryProtectionOffer(defender, attacker) {
  if ((defender?.system?.legendaryProtection ?? 0) <= 0 || !attacker || attacker === defender) return null;
  const resource = findResource(defender, 'LS');
  if (!resource) return null;
  const ownLevel = defender.system.resources?.level?.value ?? 0;
  const attackerLevel = attacker.system.resources?.level?.value ?? 0;
  if (attackerLevel > ownLevel) return null;
  if (attacker.items.some(item => item.type === 'talent' && item.name === 'Legendär')) return null;
  const free = ownLevel - attackerLevel >= 12;
  const ls = free ? 0 : attackerLevel;
  const rp = free || !isCombatActive() ? 0 : 1;
  if (resource.value < ls || (defender.system.reactionPoints?.value ?? 0) < rp) return null;
  return { ls, rp, free };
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
    const protection = used.has('legendary') ? null : getLegendaryProtectionOffer(defender, attacker);
    if (protection) options.push({ legendary: protection });
    if (!options.length) break;

    const buttons = options.map(({ ability, item, legendary }, index) => {
      if (legendary) {
        const parts = [legendary.ls ? `${legendary.ls} LS` : '', legendary.rp ? `${legendary.rp} RP` : ''].filter(Boolean).join(', ') || game.i18n.localize('SKSK.Legendary.ProtectionFree');
        return { action: `m${index}`, label: game.i18n.format('SKSK.Legendary.ProtectionOption', { cost: parts }), callback: () => index };
      }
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

    if (options[choice].legendary) {
      // Legendärer Schutz: the whole damage (and with it wounds and technique effects) is warded off.
      const { ls, rp } = options[choice].legendary;
      used.add('legendary');
      if (ls > 0) await changeResource(defender, 'LS', -ls);
      if (rp > 0) await defender.update({ 'system.reactionPoints.value': Math.max(0, defender.system.reactionPoints.value - rp) });
      current = mitigateEntries(current, { mode: 'negate', damageTypes: [] }, 0).entries;
      lines.push(`<div class="sksk-roll-line"><strong>${game.i18n.format('SKSK.Legendary.ProtectionUsed', { defender: foundry.utils.escapeHTML(defender.name) })}</strong></div>`);
      lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Legendary.ProtectionPaid', { ls, rp })}</div>`);
      lines.push(`<div class="sksk-roll-line">${game.i18n.localize('SKSK.Mitigation.Negated')}</div>`);
      if (!current.some(entry => isDamageEntry(entry) && entry.amount > 0)) break;
      continue;
    }

    const { ability, item } = options[choice];
    used.add(`${ability.item.uuid}#${ability.index}`);
    const mitigation = ability.reaction.mitigation;
    // Klingenschild: the user decides how much Mana to sacrifice (asked before anything is paid).
    let sacrificed = 0;
    if (mitigation.payMana) {
      const available = Math.max(0, Math.floor(defender.system.mana?.value ?? 0));
      sacrificed = await promptSacrificedMana(ability.name, available);
      if (sacrificed === null) continue;
    }
    const paidLines = await spendTriggerAbility(defender, ability);
    if (paidLines === null) continue;
    if (sacrificed > 0) await defender.update({ 'system.mana.value': defender.system.mana.value - sacrificed });
    const { value, rollHTML } = mitigation.mode === 'negate'
      ? { value: 0, rollHTML: '' }
      : await rollMitigationAmount(mitigation.amount, defender, item, { mana: sacrificed });
    const result = mitigateEntries(current, mitigation, value);
    current = result.entries;

    lines.push(`<div class="sksk-roll-line"><strong>${foundry.utils.escapeHTML(game.i18n.format('SKSK.Mitigation.Used', { name: ability.name, defender: defender.name }))}</strong></div>`);
    lines.push(...onceAbilityCostLines(ability, isCombatActive() && !isActorsOwnTurn(defender)), ...paidLines);
    if (mitigation.payMana) lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Mitigation.ManaSacrificed', { amount: sacrificed })}</div>`);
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
