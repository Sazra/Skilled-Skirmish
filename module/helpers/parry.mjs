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
import { isPatronEnemy } from './patronEnemies.mjs';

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
 * Every equipped weapon the defender can parry with, whatever its properties (Duellstil), the best first.
 * @param {Actor} defender
 * @return {Array<{weapon: Item, bonus: number}>}
 */
export function listAnyParryWeapons(defender) {
  return defender.items
    .filter(item => item.type === 'weapon' && item.system.equipped)
    .map(weapon => ({ weapon, bonus: computeParryBonus(defender, weapon) }))
    .sort((a, b) => b.bonus - a.bonus);
}

/**
 * The button of the guaranteed counterattack after a parry (Duellstil with the Talent Parieren): its payment was made with the parry.
 * @param {Actor} defender
 * @param {Actor|null} attacker
 * @param {import('./abilityCharges.mjs').AbilityDescriptor} ability
 * @return {string}
 */
function renderParryCounterButton(defender, attacker, ability) {
  if (!ability.reaction.parryCounter || !defender.items.some(item => item.type === 'talent' && item.name === 'Parieren')) return '';
  const payload = { attackerUuid: defender.uuid, effect: 'counterAttack', context: { attackerUuid: attacker?.uuid ?? null, prepaid: true, autoHit: true } };
  const label = game.i18n.localize('SKSK.Parry.CounterButton');
  return `<div class="sksk-roll-line"><button type="button" class="sksk-roll-hit-eval sksk-ability-trigger" data-action="abilityTrigger"
    data-ability-item="${ability.item.uuid}" data-ability-index="${ability.index ?? ''}"
    data-payload="${encodeURIComponent(JSON.stringify(payload))}">${foundry.utils.escapeHTML(label)}</button></div>`;
}

/**
 * Offer the defender to parry an attack that would hit. Every ready parry ability (Parieren, Duellstil) that turns the hit into a miss
 * is one choice.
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
  // Pff, Reaktionen: the attacker's targets cannot react.
  if (Number(attacker?.system?.noReactionsTriggered) > 0) return none;
  if (comparisonType === 'magicResistance' && !lineProjectile) return none;
  const kind = classifyAttack({ comparisonType, killSkillKey, damageDice });
  const options = [];
  for (const ability of findTriggerAbilities(defender, 'whenHit', kind, null).filter(entry => entry.reaction.effect === 'parry')) {
    const best = (ability.reaction.parryAnyWeapon ? listAnyParryWeapons(defender) : listParryWeapons(defender))[0];
    if (best && best.bonus > 0) options.push({ ability, best });
  }
  if (!options.length) return none;

  // The d20 that counts, and whether the parry would turn the hit into a miss.
  let total = rollA;
  let crit = critA;
  if (mode !== 'neutral' && (mode === 'advantage' ? rollB > rollA : rollB < rollA)) {
    total = rollB;
    crit = critB;
  }
  const stat = (comparisonType === 'magicResistance' ? defender.system.magicResistance : defender.system.armorClass)
    + (isPatronEnemy(defender, attacker) ? Number(defender.system.acMrBonusVsPatronEnemy) || 0 : 0);
  if (!resolveCheckSuccess(total, stat + 1, crit)) return none;
  const working = options.filter(option => !resolveCheckSuccess(total, stat + option.best.bonus + 1, crit));
  if (!working.length) return none;

  const first = working[0];
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: game.i18n.format('SKSK.Parry.Title', { defender: defender.name }) },
    content: `<p>${game.i18n.format('SKSK.Parry.Prompt', {
      defender: foundry.utils.escapeHTML(defender.name), attacker: foundry.utils.escapeHTML(attacker?.name ?? '?'), total,
      stat: game.i18n.localize(comparisonType === 'magicResistance' ? 'SKSK.Resource.MR' : 'SKSK.Resource.AC'), value: stat, bonus: first.best.bonus,
      weapon: foundry.utils.escapeHTML(first.best.weapon.name),
    })}</p>`,
    buttons: [
      ...working.map((option, position) => {
        const cost = describeCost(defender, option.ability);
        const detail = working.length > 1 ? ` - ${option.best.weapon.name} +${option.best.bonus}` : '';
        return { action: String(position), label: game.i18n.format('SKSK.Parry.Button', { name: option.ability.name, cost: cost ? ` (${cost})` : '' }) + detail, callback: () => position };
      }),
      { action: 'none', label: game.i18n.localize('SKSK.Parry.None'), default: true, callback: () => null },
    ],
    rejectClose: false,
  });
  const picked = typeof choice === 'number' ? working[choice] : null;
  if (!picked) return none;
  const paid = await spendTriggerAbility(defender, picked.ability);
  if (paid === null) return none;
  return {
    bonus: picked.best.bonus,
    html: `<div class="sksk-roll-line"><strong>${game.i18n.format('SKSK.Parry.Used', { defender: foundry.utils.escapeHTML(defender.name), weapon: foundry.utils.escapeHTML(picked.best.weapon.name), bonus: picked.best.bonus })}</strong></div>${paid.join('')}${renderParryCounterButton(defender, attacker, picked.ability)}`,
  };
}
