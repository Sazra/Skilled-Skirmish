/**
 * Parieren: the defender with a refined or masterful weapon (and the weapon's skill) may use a reaction ability with the effect
 * "parry" when an attack would hit: the weapon's modifier plus the skill level count on top of the AC (or the Magieresistenz against
 * a spell with a line or projectile), which can turn the hit into a miss. A parried spell deals no damage to the defender (its side
 * effects still happen).
 */

import { findTriggerAbilities, spendTriggerAbility, describeCost, classifyAttack } from './abilityTriggers.mjs';
import { resolveCheckSuccess } from './criticalRolls.mjs';
import { getActorSkillLevel } from './skills.mjs';
import { hasEffectiveProperty } from './weaponProperties.mjs';
import { computeDurabilityRatio } from './materials.mjs';

/**
 * The parry bonus of a weapon: its modifier (Material and Model bonus, scaled like its attack bonus) plus the level of its skill.
 * @param {Actor} actor
 * @param {Item} weapon
 * @return {number}
 */
export function computeParryBonus(actor, weapon) {
  const system = weapon.system;
  const raw = (system.materialAttackBonus ?? 0) + (system.resolvedModel?.flatBonus ?? 0);
  const itemBonus = Math.ceil(Math.floor(raw * (system.quality ?? 100) / 100) * computeDurabilityRatio(system));
  return Math.max(0, itemBonus + getActorSkillLevel(actor, system.weaponType));
}

/**
 * The equipped weapons the defender can parry with (refined or masterful, skill level 1+), the best first.
 * @param {Actor} defender
 * @return {Array<{weapon: Item, bonus: number}>}
 */
export function listParryWeapons(defender) {
  return defender.items
    .filter(item => item.type === 'weapon' && item.system.equipped
      && (hasEffectiveProperty(item.system, 'refined') || hasEffectiveProperty(item.system, 'masterful'))
      && getActorSkillLevel(defender, item.system.weaponType) > 0)
    .map(weapon => ({ weapon, bonus: computeParryBonus(defender, weapon) }))
    .sort((a, b) => b.bonus - a.bonus);
}

/**
 * Offer the defender to parry an attack that would hit.
 * @param {object} context
 * @param {Actor} context.defender
 * @param {Actor|null} context.attacker
 * @param {"advantage"|"disadvantage"|"neutral"} context.mode
 * @param {number} context.rollA
 * @param {number} context.rollB
 * @param {string|null} context.critA
 * @param {string|null} context.critB
 * @param {"armorClass"|"magicResistance"} context.comparisonType
 * @param {object[]} context.damageDice
 * @param {string|null} context.killSkillKey
 * @param {boolean} [context.lineProjectile]   The spell has a line or a projectile.
 * @return {Promise<{bonus: number, html: string}>}   bonus: what counts on top of the AC/MR (0 = no parry).
 */
export async function offerParry({ defender, attacker, mode, rollA, rollB, critA, critB, comparisonType, damageDice = [], killSkillKey = null, lineProjectile = false }) {
  const none = { bonus: 0, html: '' };
  if (!defender?.isOwner) return none;
  if (comparisonType === 'magicResistance' && !lineProjectile) return none;
  const kind = classifyAttack({ comparisonType, killSkillKey, damageDice });
  const ability = findTriggerAbilities(defender, 'whenHit', kind, null).find(entry => entry.reaction.effect === 'parry');
  if (!ability) return none;
  const best = listParryWeapons(defender)[0];
  if (!best || best.bonus <= 0) return none;

  // The d20 that counts, and whether the parry would turn the hit into a miss.
  let total = rollA;
  let crit = critA;
  if (mode !== 'neutral' && (mode === 'advantage' ? rollB > rollA : rollB < rollA)) {
    total = rollB;
    crit = critB;
  }
  const stat = comparisonType === 'magicResistance' ? defender.system.magicResistance : defender.system.armorClass;
  if (!resolveCheckSuccess(total, stat + 1, crit) || resolveCheckSuccess(total, stat + best.bonus + 1, crit)) return none;

  const cost = describeCost(defender, ability);
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: game.i18n.format('SKSK.Parry.Title', { defender: defender.name }) },
    content: `<p>${game.i18n.format('SKSK.Parry.Prompt', {
      defender: foundry.utils.escapeHTML(defender.name), attacker: foundry.utils.escapeHTML(attacker?.name ?? '?'), total,
      stat: game.i18n.localize(comparisonType === 'magicResistance' ? 'SKSK.Resource.MR' : 'SKSK.Resource.AC'), value: stat, bonus: best.bonus,
      weapon: foundry.utils.escapeHTML(best.weapon.name),
    })}</p>`,
    buttons: [
      { action: 'parry', label: game.i18n.format('SKSK.Parry.Button', { name: ability.name, cost: cost ? ` (${cost})` : '' }), callback: () => true },
      { action: 'none', label: game.i18n.localize('SKSK.Parry.None'), default: true, callback: () => false },
    ],
    rejectClose: false,
  });
  if (choice !== true) return none;
  const paid = await spendTriggerAbility(defender, ability);
  if (paid === null) return none;
  return {
    bonus: best.bonus,
    html: `<div class="sksk-roll-line"><strong>${game.i18n.format('SKSK.Parry.Used', { defender: foundry.utils.escapeHTML(defender.name), weapon: foundry.utils.escapeHTML(best.weapon.name), bonus: best.bonus })}</strong></div>${paid.join('')}`,
  };
}
