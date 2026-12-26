/**
 * The resource use kind "diveAttack" (Sturmflug): the user drops onto the targeted creature from a height. An attack
 * roll with Dexterity and Martial Arts, +1 for every `count` metres; for every `rate` metres the target takes `bonus`
 * damage (damageType) and the user `cures` on a hit, on a miss only the user takes damage (helpers/diveRules.mjs).
 * The target's damage counts like a Martial Arts attack's: Dexterity modifier, damage bonuses, extra damage and percent
 * modifiers come once on top of the dice (which stay as the ability says). The user's own damage gets none of them.
 */
import { payPlainAbility } from './abilityRolls.mjs';
import { computeMartialArtsDamageBonus, postActionChatCard } from './actions.mjs';
import { computeConditionalHitBonus, consumeTargetHitBonus } from './attackBonus.mjs';
import {
  autoResolveAttackForTargets, computeMartialArtsAttackBonus, getDamageDieSizes, greyOutManualEvalButtons,
  renderAttackPairHTML, rollAttackPair, stripRerollButton,
} from './attackRolls.mjs';
import { buildAttackContext } from './conditions.mjs';
import { applyResolvedDamageEntries, renderApplyDamageButton } from './damageApplication.mjs';
import { applyDamageFactor, applyExtraDamageDice } from './damagePercent.mjs';
import { rollPossiblyDoubledDamage } from './damageReroll.mjs';
import { rollExtraDamage, consumeUsedEffects } from './extraDamage.mjs';
import { formatSkillFpGrantLine, grantSkillUsageFp } from './skillFp.mjs';
import { isAttackForbidden, canUseWeaponAttack } from './statusEffects.mjs';
import { diveValues } from './diveRules.mjs';

const line = text => `<div class="sksk-roll-line">${text}</div>`;

/** The height difference between the actor's token and the target token, never below 0. */
function heightAbove(actor, targetToken) {
  const own = actor.getActiveTokens?.()[0]?.document.elevation ?? 0;
  return Math.max(0, Math.floor(own - (targetToken.document.elevation ?? 0)));
}

async function promptHeight(name, preset) {
  const answer = await foundry.applications.api.DialogV2.wait({
    window: { title: name },
    rejectClose: false,
    content: `<div class="form-group"><label>${game.i18n.localize('SKSK.Dive.Height')}</label>
      <input type="number" name="height" min="0" step="1" value="${preset}" autofocus /></div>`,
    buttons: [{
      action: 'ok', label: game.i18n.localize('SKSK.ManaBoost.Confirm'), default: true,
      callback: (event, button) => button.form.elements.height.value,
    }],
  });
  if (answer === null || answer === undefined) return null;
  return Math.max(0, Math.floor(Number(answer) || 0));
}

export async function useDiveAttackAbility(actor, item, ability) {
  const use = ability.resourceUse;
  const name = ability.name;
  if (!canUseWeaponAttack(actor)) return ui.notifications.warn(game.i18n.localize('SKSK.StatusEffect.AttackBlocked'));
  if (isAttackForbidden(actor)) return;
  const targets = [...(game.user.targets ?? [])].filter(token => token.actor && token.actor !== actor);
  if (targets.length !== 1) return ui.notifications.warn(game.i18n.localize('SKSK.SpecialAbility.OneTarget'));
  const defender = targets[0].actor;

  const height = await promptHeight(name, heightAbove(actor, targets[0]));
  if (height === null) return;
  const dive = diveValues(height, use);
  if (!dive.steps) return ui.notifications.warn(game.i18n.format('SKSK.Dive.TooLow', { name, metres: Number(use.rate) || 2 }));
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;

  const damageType = use.damageType || 'blunt';
  const attack = { attributes: { dex: true }, attributeUsage: 'highestSingle' };
  const context = buildAttackContext({ attacker: actor, kind: 'martialArts', defender, damageTypes: [damageType] });
  const attackBonus = computeMartialArtsAttackBonus(actor, attack) + dive.attackBonus + computeConditionalHitBonus(actor, context);
  const rolls = await rollAttackPair(attackBonus, actor);
  await consumeTargetHitBonus(actor, context);
  const damageDice = [{ damageType, dieSizes: getDamageDieSizes(dive.damage), melee: true }];
  const bonus = (actor.system.attributes?.dex?.mod ?? 0) + computeMartialArtsDamageBonus(actor, damageType);
  let attackHTML = await renderAttackPairHTML(rolls, 'armorClass', actor, {
    damageDice, killSkillKey: 'martialArts', bonus: attackBonus, label: game.i18n.localize('SKSK.AttackRoll.Attack'),
    attributeKeys: ['dex'],
  });
  const formula = applyExtraDamageDice(bonus ? `${dive.damage} + ${bonus}` : dive.damage, actor, damageType);
  const damage = await rollPossiblyDoubledDamage(formula, actor.getRollData(), false);
  const percent = applyDamageFactor(actor, damageType, damage.total, 'martialArts');
  const entries = [{ damageType, amount: percent.amount, melee: true }];
  const usedEffects = new Set();
  const extra = await rollExtraDamage(actor, { kind: 'martialArts', damageType }, { entryFlags: { melee: true }, used: usedEffects, attackContext: context });
  entries.push(...extra.entries);
  let applyHTML = renderApplyDamageButton(actor, entries, 'martialArts');

  let hit = null;
  const autoHTML = await autoResolveAttackForTargets(rolls, 'armorClass', actor, {
    damageEntries: entries, damageDice, killSkillKey: 'martialArts',
    onOutcome: (target, success) => { hit = success; },
  });
  if (autoHTML) {
    attackHTML = stripRerollButton(greyOutManualEvalButtons(attackHTML));
    applyHTML = greyOutManualEvalButtons(applyHTML);
  }

  // The diver's own damage: a part per step on a hit, much more on a miss.
  let selfHTML = '';
  if (hit === null) {
    selfHTML = line(game.i18n.format('SKSK.Dive.SelfOpen', { hit: dive.selfHit, miss: dive.selfMiss }));
  } else {
    const self = await rollPossiblyDoubledDamage(hit ? dive.selfHit : dive.selfMiss, actor.getRollData(), false);
    const { lines } = await applyResolvedDamageEntries(actor, actor, [{ damageType, amount: self.total }], null);
    selfHTML = line(`<strong>${game.i18n.localize(hit ? 'SKSK.Dive.SelfHit' : 'SKSK.Dive.SelfMiss')}</strong>`)
      + (hit ? '' : self.html) + lines.join('');
  }

  // "Bis Nutzung": an effect this attack used is removed now.
  const consumedHTML = await consumeUsedEffects(actor, {
    kind: 'martialArts', damageType, damageTypes: entries.map(entry => entry.damageType), rolled: true, attackRolled: true,
  }, usedEffects);
  const fpHTML = formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'martialArts', 'weaponAttack'));
  const summary = line(game.i18n.format('SKSK.Dive.Summary', { height: dive.height, bonus: dive.attackBonus }));
  const damageHTML = `<div class="sksk-roll-damage"><strong>${game.i18n.localize('SKSK.Spell.Roll.Damage')}</strong></div>${damage.html}${extra.html}${percent.line}`;
  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0,
    costLines.join('') + summary + attackHTML + damageHTML + applyHTML + fpHTML + autoHTML + selfHTML + consumedHTML);
}
