/**
 * The resource use kind "distanceStrike" (Hammerarm): an unarmed attack against one target within the reach, its damage
 * dice growing the closer the target stands (helpers/distanceStrikeRules.mjs). It counts like a Martial Arts attack: the
 * higher of the Strength and Dexterity modifiers, damage bonuses, extra damage and percent modifiers on top of the dice.
 */
import { payPlainAbility } from './abilityRolls.mjs';
import { computeMartialArtsDamageBonus, postActionChatCard } from './actions.mjs';
import { computeConditionalHitBonus, consumeTargetHitBonus } from './attackBonus.mjs';
import {
  autoResolveAttackForTargets, computeMartialArtsAttackBonus, getDamageDieSizes, greyOutManualEvalButtons,
  renderAttackPairHTML, rollAttackPair, stripRerollButton,
} from './attackRolls.mjs';
import { buildAttackContext } from './conditions.mjs';
import { renderApplyDamageButton } from './damageApplication.mjs';
import { applyDamageFactor, applyExtraDamageDice } from './damagePercent.mjs';
import { rollPossiblyDoubledDamage } from './damageReroll.mjs';
import { rollExtraDamage, consumeUsedEffects } from './extraDamage.mjs';
import { formatSkillFpGrantLine, grantSkillUsageFp } from './skillFp.mjs';
import { isAttackForbidden, canUseWeaponAttack } from './statusEffects.mjs';
import { getActorToken, measureTokenDistance } from './tokenDistance.mjs';
import { distanceStrikeValues } from './distanceStrikeRules.mjs';

const line = text => `<div class="sksk-roll-line">${text}</div>`;

export async function useDistanceStrikeAbility(actor, item, ability) {
  const use = ability.resourceUse;
  const name = ability.name;
  if (!canUseWeaponAttack(actor)) return ui.notifications.warn(game.i18n.localize('SKSK.StatusEffect.AttackBlocked'));
  if (isAttackForbidden(actor)) return;
  const targets = [...(game.user.targets ?? [])].filter(token => token.actor && token.actor !== actor);
  if (targets.length !== 1) return ui.notifications.warn(game.i18n.localize('SKSK.SpecialAbility.OneTarget'));
  const defender = targets[0].actor;
  const own = getActorToken(actor);
  if (!own) return ui.notifications.warn(game.i18n.localize('SKSK.Escape.NoToken'));

  const distance = Math.round(measureTokenDistance(own, targets[0]) * 10) / 10;
  const strike = distanceStrikeValues(distance, use);
  if (!strike.inReach) return ui.notifications.warn(game.i18n.format('SKSK.DistanceStrike.TooFar', { name, reach: strike.reach, distance }));
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;

  const damageType = use.damageType || 'blunt';
  const attack = { attributes: { str: true, dex: true }, attributeUsage: 'highestSingle' };
  const context = buildAttackContext({ attacker: actor, kind: 'martialArts', defender, damageTypes: [damageType] });
  const attackBonus = computeMartialArtsAttackBonus(actor, attack) + computeConditionalHitBonus(actor, context);
  const rolls = await rollAttackPair(attackBonus, actor);
  await consumeTargetHitBonus(actor, context);
  const damageDice = [{ damageType, dieSizes: getDamageDieSizes(strike.dice), melee: true }];
  const mods = actor.system.attributes ?? {};
  const bonus = Math.max(mods.str?.mod ?? 0, mods.dex?.mod ?? 0) + computeMartialArtsDamageBonus(actor, damageType);
  let attackHTML = await renderAttackPairHTML(rolls, 'armorClass', actor, {
    damageDice, killSkillKey: 'martialArts', bonus: attackBonus, label: game.i18n.localize('SKSK.AttackRoll.Attack'),
    attributeKeys: ['str', 'dex'],
  });
  const formula = applyExtraDamageDice(bonus ? `${strike.dice} + ${bonus}` : strike.dice, actor, damageType);
  const damage = await rollPossiblyDoubledDamage(formula, actor.getRollData(), false);
  const percent = applyDamageFactor(actor, damageType, damage.total, 'martialArts');
  const entries = [{ damageType, amount: percent.amount, melee: true }];
  const usedEffects = new Set();
  const extra = await rollExtraDamage(actor, { kind: 'martialArts', damageType }, { entryFlags: { melee: true }, used: usedEffects, attackContext: context });
  entries.push(...extra.entries);
  let applyHTML = renderApplyDamageButton(actor, entries, 'martialArts');

  const autoHTML = await autoResolveAttackForTargets(rolls, 'armorClass', actor, {
    damageEntries: entries, damageDice, killSkillKey: 'martialArts',
  });
  if (autoHTML) {
    attackHTML = stripRerollButton(greyOutManualEvalButtons(attackHTML));
    applyHTML = greyOutManualEvalButtons(applyHTML);
  }
  const consumedHTML = await consumeUsedEffects(actor, {
    kind: 'martialArts', damageType, damageTypes: entries.map(entry => entry.damageType), rolled: true, attackRolled: true,
  }, usedEffects);
  const fpHTML = formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'martialArts', 'weaponAttack'));
  const summary = line(game.i18n.format('SKSK.DistanceStrike.Summary', { distance, dice: strike.dice }));
  const damageHTML = `<div class="sksk-roll-damage"><strong>${game.i18n.localize('SKSK.Spell.Roll.Damage')}</strong></div>${damage.html}${extra.html}${percent.line}`;
  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0,
    costLines.join('') + summary + attackHTML + damageHTML + applyHTML + fpHTML + autoHTML + consumedHTML);
}
