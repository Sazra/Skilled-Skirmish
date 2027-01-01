import { effectOnHitSaves, renderStrikeButtons } from './martialSpells.mjs';
import {
  ammunitionState, magazineState, planSeries, postWeaponCard, restoreTargets, useAmmunition, warnNoAmmunition,
} from './weaponSeries.mjs';
import { renderOnHitSaveButton } from './spell-rolls.mjs';
import { cappedMana, gainedMana } from './deathRules.mjs';
import { getActorSkillLevel } from "./skills.mjs";
import { getMartialArtsAttacks } from './shapeRules.mjs';
import { RANGED_WEAPON_TYPES } from "../data/weapon.mjs";
import { stepDamageDice } from "./unarmedDice.mjs";
import { applyTwoHandedExtraDie } from "./damagePercent.mjs";
import { reducedHealing } from "./package11Rules.mjs";
import { fireTriggerActions } from "./triggerActions.mjs";
import { renderTriggerButtons, classifyAttack } from './abilityTriggers.mjs';
import { placeDodgeEffect } from './dodge.mjs';
import { chooseAttackResources, wantsAttackResources } from './attackResources.mjs';
import { applyFaithStrike } from './faithStrike.mjs';
import { buildAttackContext, isDualWielding, isSecondWeapon } from './conditions.mjs';
import { damageAttributeBonus, secondWeaponCost } from './weaponStyleRules.mjs';
import { getClassAbilityLevels, actorHasAdvancedClass } from "./abilities.mjs";
import { computeMovementSpeeds } from "./movement.mjs";
import { canUseWeaponAttack, canMove, applyAdrenalinDamage, isActorsOwnTurn, isCombatActive, isAttackForbidden } from "./statusEffects.mjs";
import { consumePrimedAttack } from "./primedAttack.mjs";
import { isActionPointsFixed } from "./zones.mjs";
import {
  computeWeaponAttackBonus, computeWeaponAttributeBonus, computeMartialArtsAttackBonus, rollAttackPair, renderAttackPairHTML,
  getDamageDieSizes, getWeaponDamageType, autoResolveAttackForTargets, greyOutManualEvalButtons, stripRerollButton,
  getWeaponAttributeKeys, getMartialArtsAttributeKeys, getWeaponAttackAttributeKeys,
} from "./attackRolls.mjs";
import {
  buildWeaponFlags, hasEffectiveProperty, isDistantAttack, isRangedAttackBlocked, getDistantAttackAttributes,
  getUnmetRequirements, renderUnmetRequirementsLine, getReachDamageHalving,
} from "./weaponProperties.mjs";
import { wrapCriticalBlock } from "./criticalRolls.mjs";
import { formatRollCardHeading } from "./rollCard.mjs";
import { grantSkillUsageFp, formatSkillFpGrantLine, checkReflexActionTrigger, grantFlatSkillFp } from "./skillFp.mjs";
import { renderApplyDamageButton, resolveClickDefender } from "./damageApplication.mjs";
import { renderWeaponSaveHTML, renderOnHitSaveHTML } from "./weaponAttack.mjs";
import { getAttackOnHitSave } from "./attackStatusRules.mjs";
import { evaluateChargeFormula } from "./abilityCharges.mjs";
import { rollBarrierEntry } from "./barrier.mjs";
import {
  consumePrimedTechnique, applyTechniqueBonusDamage, applyTechniqueDiceIncrease,
  getTechniqueEffectPayload, renderTechniqueSavingThrowHTML,
} from "./technique-rolls.mjs";
import { peekPrimedTechnique } from "./technique-rolls.mjs";
import { markAttackDice, finishEntries, rollPlanDamage, killSavePlan, addSaveDamage } from "./techniqueActions.mjs";
import { checkFlanking } from "./flanking.mjs";
import { computeLehrenTargetBonus } from "./lehren.mjs";
import { isDurabilityEnabled } from "./materials.mjs";
import { isSurvivalEnabled, isFood, isWaterContainer, eatFromItem, eatBerry, drinkFromItem } from './survival.mjs';
import { computePatronDamageBonus, getEffectiveClassLife } from "./religion.mjs";
import { getElementalFireDamageBonus } from "./elementalChargeEffects.mjs";
import {
  hasRollTwiceWeapon, rollPossiblyDoubledDamage, renderDamageRerollOnesIcon, wrapDamageBlock, applyAutoRerollToBlock,
} from "./damageReroll.mjs";
import { wrapRerollIcons } from "./luck.mjs";
import { rollExtraDamage, consumeUsedEffects, evaluateExtraFormula } from "./extraDamage.mjs";
import { rollEnchantDamage, enchantHitBonus, enchantAttributeKey, takeFirstStrike } from "./weaponEnchant.mjs";
import { rangedBlocked } from "./rangedBlock.mjs";
import { applyDamageFactor, applyExtraDamageDice } from "./damagePercent.mjs";
import { computeConditionalHitBonus, consumeTargetHitBonus } from "./attackBonus.mjs";
import { noteStackAttack } from "./attackStack.mjs";
import { sufferNaturalHealing } from "./pestilence.mjs";
import { rollBladeInfusion, computeInfusionHitBonus } from "./bladeInfusion.mjs";

/**
 * The intended target's flanking result (see helpers/flanking.mjs) for an
 * about-to-roll Angriffswurf, resolved via the same defender-lookup used at
 * Evaluate-time (helpers/damageApplication.mjs#resolveClickDefender) - here
 * called BEFORE rolling, since Flankieren's own flat attack bonus (equal to
 * the attacker's own Tactic level) needs to go into the roll itself, not
 * just the later hit comparison. A no-op ({flanking: false}) if there's no
 * resolvable defender yet, or it would resolve to the attacker itself.
 * @param {Actor} actor
 * @return {{flanking: boolean}}
 */
export function resolveAttackFlanking(actor) {
  const defender = resolveAttackDefender(actor);
  return defender ? checkFlanking(actor, defender) : { flanking: false };
}

/**
 * The intended target of an about-to-be-rolled attack (see resolveAttackFlanking):
 * null if there is none yet or it would be the attacker itself.
 * @param {Actor} actor
 * @return {Actor|null}
 */
function resolveAttackDefender(actor) {
  const defender = resolveClickDefender();
  return defender && defender !== actor ? defender : null;
}

/**
 * A short chat line noting a detected Flankieren bonus, or '' if none
 * applied - shared by rollWeaponItem/rollMartialArtsAttack.
 * @param {{flanking: boolean}} flank
 * @param {number} bonus
 * @return {string}
 */
function formatFlankingBonusLine(flank, bonus) {
  if (!flank.flanking) return '';
  return `<div class="sksk-roll-line">${game.i18n.format('SKSK.AttackRoll.FlankingBonus', { bonus })}</div>`;
}

/**
 * Post a simple chat card (an optional Roll, an AP-cost line, and a
 * flavor/title) on the given actor's behalf. criticalType (see
 * helpers/criticalRolls.mjs) colors roll's own rendered HTML green/red when
 * given - used by D20 checks (Restrained/Poison/Concentration, see
 * helpers/statusEffects.mjs), left null by every non-D20 roll (Regeneration,
 * Meditation, Adrenalin, ...).
 * @param {Actor} actor
 * @param {string} title
 * @param {Roll|null} roll
 * @param {number} apCost
 * @param {string} [extraHTML]
 * @param {"success"|"failure"|null} [criticalType]
 * @param {number} [rpCost]   Alternate cost paid off the actor's own turn -
 *   see helpers/statusEffects.mjs#isActorsOwnTurn. Never non-zero together
 *   with apCost - RP and AP are alternate payment paths, not combined.
 * @param {string} [headingExtraHTML]   Rendered right after the title, inside
 *   the heading itself - see helpers/rollCard.mjs#formatRollCardHeading and
 *   helpers/luck.mjs#renderRerollButton (currently the only user).
 * @return {Promise<ChatMessage>}
 */
export async function postActionChatCard(
  actor, title, roll, apCost, extraHTML = '', criticalType = null, rpCost = 0, headingExtraHTML = '', flags = null
) {
  const parts = [formatRollCardHeading(title, headingExtraHTML)];
  if (apCost) {
    parts.push(`<div class="sksk-roll-ap-cost"><strong>${game.i18n.localize('SKSK.Spell.APCost')}:</strong> ${apCost}</div>`);
  }
  if (rpCost) {
    parts.push(`<div class="sksk-roll-rp-cost"><strong>${game.i18n.localize('SKSK.Spell.RPCost')}:</strong> ${rpCost}</div>`);
  }
  if (roll) parts.push(wrapCriticalBlock(await roll.render(), criticalType));
  if (extraHTML) parts.push(extraHTML);

  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: title,
    content: `<div class="sksk-chat-card sksk-action-card">${parts.join('')}</div>`,
    rolls: roll ? [roll] : [],
    ...(flags ? { flags: { sksk: flags } } : {}),
  };
  ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
  return ChatMessage.create(messageData);
}

/**
 * Post a simple "reloading" chat card for a Nachladen(X)-property weapon
 * (see CONFIG.SKSK.modelProperties.reload) and clear its own "ammoRemaining"
 * flag (back to a full magazine next fire) - no attack/damage roll happens
 * on this click at all, it's entirely spent reloading. See rollWeaponItem,
 * which routes here instead of its normal attack flow once the magazine is
 * empty.
 * @param {Item} item
 * @param {number} baseApCost   The weapon's Nachladen(X) cost, before the actor's reloadApReduction.
 * @return {Promise<ChatMessage|void>}
 */
async function rollWeaponReload(item, baseApCost, free = false) {
  const actor = item.actor;
  const apCost = free ? 0 : Math.max(0, (baseApCost ?? 0) - (actor?.system.reloadApReduction ?? 0));
  if (actor && !hasEnoughActionPoints(actor, apCost)) return;
  if (actor) await actor.update(spendActionPoints(actor, apCost));
  await item.unsetFlag('sksk', 'ammoRemaining');
  const descriptionHTML = `<div class="sksk-roll-description">${game.i18n.format('SKSK.AttackRoll.ReloadDescription', { name: actor?.name ?? item.name, weapon: item.name })}</div>`;
  return postActionChatCard(actor, item.name, null, apCost, descriptionHTML);
}

/**
 * Use a weapon. A use of the weapon itself can make several attacks (system.multiAttack, helpers/weaponSeries.mjs);
 * all attacks of one use are on one card. Returns the message, {reloaded} for a reload, null if nothing happened.
 * @param {Item} item
 * @param {object} [options]   See rollWeaponAttack. options.card: collect the blocks in this list instead of
 *   posting a card (abilities with several attacks).
 * @return {Promise<ChatMessage|object|null>}
 */
export async function rollWeaponItem(item, options = {}) {
  if (options.card) return rollWeaponAttack(item, options);
  const card = [];
  const after = [];
  const result = await rollWeaponUse(item, { ...options, card, after });
  return card.length ? postWeaponCard(item.actor, item.name, [...card, ...after]) : result;
}

/** The attacks of one use of the weapon. */
async function rollWeaponUse(item, options) {
  const actor = item.actor;
  let series = null;
  // Shift (attack resources) is read before any window of the series, by then the key is released.
  const withResources = wantsAttackResources(actor);
  // Several attacks only for a use of the weapon itself, not for the attack an ability or a spell adds.
  if (actor && !isAttackForbidden(actor) && !options.followUp && !options.spell && !options.savePlan) {
    const magazine = magazineState(item);
    const ammunition = ammunitionState(item);
    if (!(magazine && magazine.remaining <= 0) && !(ammunition && ammunition.stock <= 0)) {
      series = await planSeries(item, { magazine: magazine?.remaining ?? null, stock: ammunition?.stock ?? null });
      if (!series) return null;
    }
  }
  const count = series?.count ?? 1;
  const targets = Array.from(game.user.targets ?? []);
  // The Advantage/Disadvantage of a target is asked once for all attacks at it.
  const modeMemory = new Map();
  let first = null;
  try {
    for (let index = 0; index < count; index++) {
      series?.targets?.[index].setTarget(true, { releaseOthers: true });
      const made = await rollWeaponAttack(item, {
        ...options, modeMemory, withResources, hitBonus: series?.hitBonus ?? 0,
        ...(count > 1 ? { series: { index, count } } : {}),
        // The first attack only: primed Technique, attack resources, attack points and "after the attack".
        ...(index ? { further: true, skipUseFp: true } : {}),
      });
      if (!made) {
        // A target of a series may be too close for the weapon: the attacks at the others still happen.
        if (!index || !series?.targets) break;
        continue;
      }
      first ??= made;
    }
    // The further attacks of a Technique (Trinität, Astral): each with its own attack and damage roll.
    if (first?.plan && !options.followUp) {
      for (let n = 1; n < (first.plan.attacks ?? 1); n++) {
        const made = await rollWeaponAttack(item, {
          ...options, modeMemory, followUp: `${first.plan.name} ${n + 1}`, noCrit: first.plan.noCrit,
          technique: first.technique.alone ?? first.technique, skipUseFp: true, further: true,
        });
        if (!made) break;
      }
    }
  } finally {
    if (series?.targets) restoreTargets(targets);
  }
  return first;
}

/**
 * One attack of a weapon, its block added to options.card: its Angriffswurf (attack roll) - two d20s plus
 * computeWeaponAttackBonus, see helpers/attackRolls.mjs - followed by its
 * existing damage formula (or plain description, if it has no formula),
 * both in one chat card. See documents/item.mjs#roll, which routes every
 * weapon-type Item here (mirrors the existing spell-type routing to
 * helpers/spell-rolls.mjs#rollSpellItem).
 *
 * Nachladen(X)/Magazin(X) (see CONFIG.SKSK.modelProperties.reload): a
 * weapon carrying this property fires Magazin(X) times (its resolvedModel's
 * own reloadMagazineSize - a Model-only field, defaulting to 1 when unset,
 * i.e. "fires once then must reload") before its own next Angriffswurf-
 * button click instead spends Nachladen(X)'s own AP cost reloading (see
 * rollWeaponReload above) rather than firing. A "sksk.ammoRemaining" flag
 * (pure per-Item runtime state, not schema data) tracks shots left in the
 * current magazine, refilling to a full magazine once reloaded.
 * @param {Item} item   The weapon item being used.
 * @param {object} [options]
 * @param {string|null} [options.followUp]   The name of the ability this attack was added by
 *   (helpers/abilityTriggers.mjs, helpers/abilityRolls.mjs) - it uses up no primed Technique and offers no
 *   further follow-ups.
 * @param {boolean} [options.noCrit]   It cannot hit critically.
 * @param {boolean} [options.autoHit]   No attack roll, the attack always hits (Durchschuss).
 * @param {number} [options.damageStep]   Every further targeted creature (by distance) takes this much less
 *   damage per creature before it (Durchschuss).
 * @param {object|null} [options.savePlan]   A saving throw of the target (Herzschuss, data/weaponAttack.mjs
 *   "save" + name): the attack is not applied automatically, the card offers the save button instead.
 * @param {boolean} [options.freeReload]   Reloading an empty weapon costs no AP (Revolverheld).
 * @param {string|null} [options.fpGroup]   Attacks of one use that give the kill points only once (weaponAttack.fpOnce).
 * @param {boolean} [options.skipUseFp]   This attack gives no points for attacking (the use already did).
 * @param {number} [options.damageBonus]   Flat extra damage of this attack (Sturmangriff).
 * @param {object|null} [options.targetSave]   A saving throw of the target against a status, offered on the card whether
 *   the attack hits or not ({name, status, stacks, attribute, dc}).
 * @param {boolean} [options.further]   A further attack of the same use: no Technique, resources, points or
 *   "after the attack" anymore, and an empty magazine ends the series.
 * @param {{index: number, count: number}} [options.series]   Numbers the heading.
 * @param {number} [options.hitBonus]   Of the multi attack.
 * @return {Promise<{plan: object|null, technique: object|null}|{reloaded: true}|null>}
 */
async function rollWeaponAttack(item, options) {
  let { autoHit = false } = options;
  const { further = false, series = null, hitBonus = 0 } = options;
  const { followUp = null, damageStep = 0, freeReload = false, fpGroup = null, skipUseFp = false, targetSave = null } = options;
  let { savePlan = null } = options;
  let { damageBonus = 0 } = options;
  let noCrit = options.noCrit ?? false;
  const actor = item.actor;
  // The stack of ammunition it shoots from, before anything else: without a shot there is no reload either.
  const ammunition = actor ? ammunitionState(item) : null;
  if (ammunition && ammunition.stock <= 0) {
    warnNoAmmunition(item, ammunition);
    return null;
  }
  const magazine = magazineState(item);
  if (magazine && magazine.remaining <= 0) {
    if (further) return null;
    return (await rollWeaponReload(item, magazine.reload.value ?? 0, freeReload)) ? { reloaded: true } : null;
  }

  if (actor && isAttackForbidden(actor)) return null;

  // Fernkampf (Ranged): such a weapon can't attack a target at 2m or less.
  if (actor && hasEffectiveProperty(item.system, 'ranged') && isRangedAttackBlocked(actor)) {
    ui.notifications.warn(game.i18n.localize('SKSK.WeaponProperty.RangedBlocked'));
    return null;
  }
  // Reach/Long/Very Long: an attack over more than 2m is rolled with the
  // attributes picked on those properties (if any) instead of the usual ones.
  const distant = actor ? isDistantAttack(actor) : false;

  // Resources that strengthen the attack (Mystiker: Yin/Yang), asked for with Shift held.
  const resourceUse = actor && !followUp && !further && (options.withResources ?? wantsAttackResources(actor)) ? await chooseAttackResources(actor) : null;
  if (resourceUse?.aborted) return null;
  if (resourceUse?.noCrit) noCrit = resourceUse.noCrit;
  const numbered = series ? ` ${game.i18n.format('SKSK.MultiAttack.Number', { n: series.index + 1, count: series.count })}` : '';
  const parts = [formatRollCardHeading((options.spell ? `${options.spell.name}: ` : '') + (followUp ? `${item.name} (${followUp})` : item.name) + numbered)];
  if (resourceUse?.lines.length) parts.push(...resourceUse.lines);
  // Adlerauge: the next ranged attack hits by itself and deals the most its dice can.
  const ranged = hasEffectiveProperty(item.system, 'ranged') || RANGED_WEAPON_TYPES.includes(item.system.weaponType);
  // A primed attack (Adlerauge) counts for the first attack of a use.
  const primed = actor && !further ? await consumePrimedAttack(actor, ranged ? 'ranged' : 'melee', hasEffectiveProperty(item.system, 'light')) : null;
  // A Kampfkunst spell cast with this weapon (helpers/martialSpells.mjs): it counts as such an attack too.
  const spell = options.spell ?? null;
  const spellPrimed = spell && actor ? await consumePrimedAttack(actor, 'unarmed') : null;
  const doubled = !!primed?.double || !!spellPrimed?.double;
  for (const mark of [primed, spellPrimed].filter(Boolean)) {
    autoHit ||= mark.autoHit;
    damageBonus += mark.damageBonus;
    parts.push(mark.line);
  }
  let maximize = !!primed?.maximize;
  const damageType = getWeaponDamageType(item.system);
  // A Weapon with its own "ignores Barrier" switch tags every damage entry it
  // produces, so helpers/damageApplication.mjs#applyResolvedDamageEntries
  // sends them straight to Life.
  const barrierFlag = item.system.ignoresBarrier ? { ignoresBarrier: true } : {};
  // The properties of this weapon that matter for hit evaluation/damage
  // application (see helpers/weaponProperties.mjs).
  const weaponFlags = buildWeaponFlags(item);
  // A ranged weapon attack: a ranged weapon, or one that is thrown at a distance.
  const rangedAttack = RANGED_WEAPON_TYPES.includes(item.system.weaponType) || hasEffectiveProperty(item.system, 'ranged')
    || (distant && hasEffectiveProperty(item.system, 'throwable'));
  const damageDice = [{ damageType, dieSizes: getDamageDieSizes(item.system.formula), ...barrierFlag, ...weaponFlags.dice, ...(rangedAttack ? { ranged: true } : {}) }];
  applyFaithStrike(damageDice, resourceUse, noCrit);
  if (actor && await takeFirstStrike(actor, item.id)) damageDice[0].firstStrike = true;
  // Tornado, Niederdrücken: no ranged attacks from or into there - a warning, not a block.
  if (rangedAttack && rangedBlocked(actor, 1)) {
    ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.RangedBlocked'));
    parts.push(`<div class="sksk-roll-line"><strong>${game.i18n.localize('SKSK.Spell.Roll.RangedBlocked')}</strong></div>`);
  }
  // The "Verwundend" property (from the Model or the Material): a hit also
  // inflicts a Wound - rolled and added to the target's Wound status when the
  // damage is applied (see helpers/wounds.mjs#applyWounds).
  const woundCount = ((item.system.effectiveProperties ?? []).some(p => p.property === 'wounding') ? 1 : 0) + (actor?.system.weaponWounds ?? 0);
  const damageEntries = [];

  // A primed Technique (helpers/technique-rolls.mjs) is consumed by this
  // actor's own very next weapon/Martial Arts attack, whichever comes
  // first - its styleAttackBonus (from any active same-Kampfstil stand)
  // applies to the attack roll below; its own attackBonus payload (if
  // any) applies to the damage roll further down.
  // A Technique with several attacks (Trinität) hands itself on to the further ones.
  // The attack of a spell takes a primed Technique too, if that works with this attack.
  const technique = options.technique ?? (actor && !followUp && !further ? await consumePrimedTechnique(actor, 'weapon', item) : null);
  const plan = technique?.plan ?? null;
  const techniqueEffect = getTechniqueEffectPayload(technique);
  // The hit evaluation needs to know which Technique this attack used up (Schlag auf den Kopf).
  if (technique) damageDice[0].technique = technique.item.name;
  markAttackDice(plan, damageDice[0]);
  if (spell?.defense) damageDice[0].defense = { ...(damageDice[0].defense ?? {}), ...spell.defense };
  if (doubled) damageDice[0].doubled = true;
  if (plan?.noCrit) noCrit = true;
  if (plan?.autoHit) autoHit = true;
  if (plan?.maximize) maximize = true;
  const allWounds = woundCount + (plan?.wounds ?? 0);

  let rolls = null;
  let flank = { flanking: false };
  let attackBlockIndex = -1;
  let conditionalContext = null;
  if (actor) {
    flank = resolveAttackFlanking(actor);
    const flankBonus = flank.flanking ? getActorSkillLevel(actor, 'tactic') : 0;
    // Abilities with an attackBonus (Zeichen des Fanatikers): Trefferbonus while their attack conditions hold.
    conditionalContext = buildAttackContext({
      attacker: actor, kind: classifyAttack({ comparisonType: 'armorClass', killSkillKey: item.system.weaponType, damageDice }), weapon: item,
      defender: resolveAttackDefender(actor), damageTypes: [damageType],
    });
    conditionalContext.markFactor = plan?.markFactor ?? null;
    const attackBonus = computeWeaponAttackBonus(actor, item, { distant }) + (technique?.styleAttackBonus ?? 0) + (technique?.hitBonusAmount ?? 0) + flankBonus
      + computeConditionalHitBonus(actor, conditionalContext) + computeInfusionHitBonus(actor, item) + (resourceUse?.attackBonus ?? 0)
      + enchantHitBonus(actor, item.id) + hitBonus
      // The attack bonus for Kampfkunst counts for the attack of its spells (Dualfokus).
      + (spell ? actor.system.weaponAttackBonus?.martialArts ?? 0 : 0);
    attackBlockIndex = parts.length;
    if (autoHit) {
      // Durchschuss: no attack roll, the attack always hits.
      await resourceUse?.afterRoll?.();
      await noteStackAttack(actor, conditionalContext.kind);
      parts.push(`<div class="sksk-roll-line"><strong>${game.i18n.localize('SKSK.WeaponAttack.AutoHitLine')}</strong></div>`);
    } else {
      rolls = await rollAttackPair(attackBonus, actor);
      await resourceUse?.afterRoll?.();
      await consumeTargetHitBonus(actor, conditionalContext);
      parts.push(await renderAttackPairHTML(rolls, 'armorClass', actor, {
        damageDice, killSkillKey: item.system.weaponType, flanking: flank.flanking,
        bonus: attackBonus, label: game.i18n.localize('SKSK.AttackRoll.Attack'),
        attributeKeys: getWeaponAttackAttributeKeys(item.system, distant), noCrit,
      }));
    }
    parts.push(formatFlankingBonusLine(flank, flankBonus));
    const requirementLine = further ? '' : renderUnmetRequirementsLine(actor, item.system);
    if (requirementLine) parts.push(requirementLine);
    if (distant && getDistantAttackAttributes(item.system).length) {
      parts.push(`<div class="sksk-roll-line">${game.i18n.localize('SKSK.WeaponProperty.DistantAttributes')}</div>`);
    }

    if (!skipUseFp) parts.push(formatSkillFpGrantLine(await grantSkillUsageFp(actor, item.system.weaponType, 'weaponAttack')));
    // Auslöser-Aktionen "attackMade", once per use.
    if (!further) parts.push(...await fireTriggerActions(actor, 'attackMade'));
    if (flank.flanking && !skipUseFp) parts.push(formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'tactic', 'flankAttack')));
  }

  let applyButtonIndex = -1;
  let spellPart = null;
  let damageBlockIndex = -1;
  let rerollSpec = null;
  const usedEffects = new Set();
  if (item.system.formula) {
    // Zweihandstil: the attribute bonus of the damage of a melee weapon held with two hands counts several times.
    const attributeBonus = actor
      ? damageAttributeBonus(computeWeaponAttributeBonus(actor, item.system, { distant }), actor.system.weaponDamageAttributeFactor, {
        twoHanded: !!weaponFlags.dice.twoHanded, melee: !RANGED_WEAPON_TYPES.includes(item.system.weaponType) && !hasEffectiveProperty(item.system, 'ranged'),
      })
      : 0;
    // Unmet Schwer/Fordernd/Zehrend: no skill-based bonuses either (see the attack roll).
    const requirementsUnmet = actor ? getUnmetRequirements(actor, item.system).length > 0 : false;
    const lehrenDamageBonus = actor && !requirementsUnmet
      ? computeLehrenTargetBonus(actor, 'damageBonus', { skillKey: item.system.weaponType, kind: 'weapon' })
      : 0;
    const damageTypeBonus = actor?.system.damageBonus?.[damageType] ?? 0;
    const melee = !distant && !RANGED_WEAPON_TYPES.includes(item.system.weaponType) && !hasEffectiveProperty(item.system, 'ranged');
    const allWeaponsDamageBonus = (actor?.system.damageBonusAll ?? 0)
      + (actor?.system.weaponDamageBonus?.[item.system.weaponType] ?? 0)
      + (melee ? actor?.system.meleeWeaponDamageBonus ?? 0 : 0);
    const patronDamageBonus = actor && !requirementsUnmet ? computePatronDamageBonus(actor, { skillKey: item.system.weaponType, damageType }) : 0;
    // The Elementarist ability's own Feuer-Ladungen bonus (helpers/
    // elementalChargeEffects.mjs) - general "extra damage", applies to
    // weapon damage the same as spell damage (see helpers/spells.mjs#
    // computeDamageBonus).
    const fireChargeBonus = actor ? getElementalFireDamageBonus(actor) : 0;
    const totalDamageBonus = attributeBonus + lehrenDamageBonus + damageTypeBonus + patronDamageBonus + allWeaponsDamageBonus + fireChargeBonus + (resourceUse?.damageBonus ?? 0) + damageBonus;
    const damageFormulaBase = (totalDamageBonus ? `${item.system.formula} + ${totalDamageBonus}` : item.system.formula)
      + (resourceUse?.extraDice ? ` + ${resourceUse.extraDice}` : '');
    const damageFormula = applyTwoHandedExtraDie(applyExtraDamageDice(applyTechniqueDiceIncrease(damageFormulaBase, technique), actor, damageType), actor, !!weaponFlags.dice.twoHanded);
    const rollTwice = actor ? hasRollTwiceWeapon(actor) : false;
    const { total: rollTotal, html: rendered, pickedRoll } = await rollPossiblyDoubledDamage(damageFormula, item.getRollData(), rollTwice, { maximize });
    const { total: techniqueTotal, line: techniqueLine } = await applyTechniqueBonusDamage(rollTotal, technique, item.getRollData(), { maximize, damageType });
    // Percent modifiers (Elementarstärkung) on the main damage.
    const percentResult = applyDamageFactor(actor, damageType, techniqueTotal, 'weapon');
    // Schwert-/Axt-/Lanzenstrahl: a target beyond the weapon's original reach takes half the damage.
    const reachHalving = getReachDamageHalving(actor, item.system);
    const total = reachHalving ? Math.floor(percentResult.amount / 2) : percentResult.amount;
    const line = techniqueLine + percentResult.line
      + (reachHalving ? `<div class="sksk-roll-line">${game.i18n.format('SKSK.WeaponProperty.ReachHalved', { name: foundry.utils.escapeHTML(item.name), distance: reachHalving.distance, base: reachHalving.base })}</div>` : '');
    const damageBlockId = foundry.utils.randomID();
    const rerollContext = actor ? buildAttackContext({
      attacker: actor, kind: classifyAttack({ comparisonType: 'armorClass', killSkillKey: item.system.weaponType, damageDice }), weapon: item,
      defender: resolveAttackDefender(actor), damageTypes: [damageType],
    }) : null;
    const rollPostAdjust = { type: 'delta', value: total - rollTotal };
    const rerollOnesIcon = actor ? renderDamageRerollOnesIcon(actor, damageType, pickedRoll, damageBlockId, rollPostAdjust, rerollContext) : '';
    damageBlockIndex = parts.length;
    parts.push(wrapDamageBlock(damageBlockId,
      `<div class="sksk-roll-damage"><strong>${game.i18n.localize('SKSK.Spell.Roll.Damage')}</strong>${wrapRerollIcons(rerollOnesIcon)}</div>${rendered}${line}`
    ));
    const mainEntry = { damageType, amount: total, ...barrierFlag, ...weaponFlags.entry };
    damageEntries.push(mainEntry);
    rerollSpec = { entry: mainEntry, damageType, roll: pickedRoll, postAdjust: rollPostAdjust, attackContext: rerollContext, blockId: damageBlockId };
    // A weapon spell on this weapon (helpers/weaponEnchant.mjs).
    const enchant = actor ? await rollEnchantDamage(actor, item.id, { entryFlags: { ...barrierFlag, ...weaponFlags.entry }, maximize }) : { html: '', entries: [] };
    if (enchant.html) parts.push(enchant.html);
    if (reachHalving) for (const entry of enchant.entries) entry.amount = Math.floor(entry.amount / 2);
    damageEntries.push(...enchant.entries);
    // Zusatzschaden from Active Effects (helpers/extraDamage.mjs) - its own
    // roll and entries, so defenses treat it separately.
    const extraDamage = await rollExtraDamage(actor, { kind: 'weapon', damageType, skillKey: item.system.weaponType, infusion: hasEffectiveProperty(item.system, 'infusion'), ranged: distant || RANGED_WEAPON_TYPES.includes(item.system.weaponType), spellStrike: !!spell }, { entryFlags: { ...barrierFlag, ...weaponFlags.entry }, used: usedEffects, attackContext: conditionalContext, maximize, without: spell?.without ?? [] });
    parts.push(extraDamage.html);
    if (reachHalving) for (const entry of extraDamage.entries) entry.amount = Math.floor(entry.amount / 2);
    damageEntries.push(...extraDamage.entries);
    // Klingentänzer: the elemental infusion of this weapon.
    const infusion = actor ? await rollBladeInfusion(actor, item, { ...barrierFlag, ...weaponFlags.entry }, { maximize }) : null;
    if (infusion) {
      parts.push(infusion.html);
      if (reachHalving) for (const entry of infusion.entries) entry.amount = Math.floor(entry.amount / 2);
      damageEntries.push(...infusion.entries);
    }
    // A multiplying Technique counts for what the spell does around the target too (Herkules).
    finishEntries(plan, [...damageEntries, ...(spellPart?.hit.area?.entries ?? [])], technique);
    const planDamage = await rollPlanDamage(actor, plan, total, damageType, { maximize, entryFlags: { ...barrierFlag, ...weaponFlags.entry } });
    parts.push(planDamage.html);
    damageEntries.push(...planDamage.entries);
    // Tödlicher Angriff: the target's save decides whether it dies.
    if (killSavePlan(plan)) {
      savePlan = killSavePlan(plan);
      addSaveDamage(plan, damageEntries);
    }
    // What the spell brings: further damage with the attack, and what a hit also does.
    if (spell) {
      spellPart = await spell.roll(damageType, { maximize });
      parts.push(spellPart.html);
      damageEntries.push(...spellPart.entries);
    }
    if (doubled) for (const entry of [...damageEntries, ...(spellPart?.hit.area?.entries ?? [])]) entry.doubled = true;
    if (fpGroup) for (const entry of damageEntries) entry.fpGroup = fpGroup;
    // The scythe of Tod's Sense: a kill with it gives Life and Mana back.
    const scythe = item.getFlag?.('sksk', 'scythe');
    if (scythe) for (const entry of damageEntries) entry.reaper = true;
    applyButtonIndex = parts.length;
    // With a saving throw (Herzschuss) the target's save decides what is applied.
    parts.push(savePlan
      ? renderWeaponSaveHTML(actor, savePlan.name, { ...savePlan, techniqueItemUuid: techniqueEffect?.itemUuid ?? null }, damageEntries, item.system.weaponType)
      : renderApplyDamageButton(actor, damageEntries, item.system.weaponType, techniqueEffect, 'armorClass', allWounds));
    parts.push(renderTechniqueSavingThrowHTML(technique));
  } else if (item.system.description) {
    const descriptionHTML = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
      item.system.description ?? '', { relativeTo: item, secrets: item.isOwner }
    );
    parts.push(`<div class="sksk-roll-description">${descriptionHTML}</div>`);
    applyButtonIndex = parts.length;
    parts.push(renderApplyDamageButton(actor, [], item.system.weaponType, techniqueEffect, null, allWounds));
    parts.push(renderTechniqueSavingThrowHTML(technique));
  }

  // The scythe: the target of a hit saves against the Qual of the spell behind it.
  const scytheSpell = item.getFlag?.('sksk', 'scythe') ? await fromUuid(item.getFlag('sksk', 'scythe').spellUuid) : null;
  if (scytheSpell) parts.push(await renderOnHitSaveButton(scytheSpell));

  if (targetSave) {
    const targets = [...(game.user.targets ?? [])].map(token => token.actor).filter(target => target && target !== actor);
    parts.push(renderOnHitSaveHTML(actor, targetSave, targets.length === 1 ? targets[0].uuid : null, 'SKSK.WeaponAttack.SprintSave'));
  }

  // Convenience: if the user has one or more OTHER tokens targeted, resolve
  // this attack against every one of them right away, no manual Evaluate/
  // Apply Damage click needed - see helpers/attackRolls.mjs#
  // autoResolveAttackForTargets. The manual buttons above stay in place
  // either way, just visually dimmed once this actually did something.
  // Fäuste Gottes: saves every hit with an Infusion weapon asks for.
  const hitSaves = actor && hasEffectiveProperty(item.system, 'infusion') ? effectOnHitSaves(actor, 'infusionWeapons') : [];
  let resolved = false;
  if (actor && (rolls || autoHit) && !savePlan) {
    const autoResolveHTML = await autoResolveAttackForTargets(rolls, 'armorClass', actor, {
      damageEntries, damageDice, killSkillKey: item.system.weaponType, flanking: flank.flanking,
      techniqueItemUuid: techniqueEffect?.itemUuid ?? null, wounds: allWounds, noCrit, rerolls: rerollSpec ? [rerollSpec] : [],
      autoHit, damageStep, coneAttack: true, onHit: hitSaves, hitExtra: spellPart?.hit ?? null, modeMemory: options.modeMemory,
    });
    resolved = !!autoResolveHTML;
    if (autoResolveHTML) {
      if (attackBlockIndex >= 0) parts[attackBlockIndex] = stripRerollButton(greyOutManualEvalButtons(parts[attackBlockIndex]));
      if (rerollSpec?.noteHTML) {
        // The damage was rerolled automatically: show it, and give the manual Apply button the new amount.
        parts[damageBlockIndex] = applyAutoRerollToBlock(parts[damageBlockIndex], rerollSpec);
        parts[applyButtonIndex] = renderApplyDamageButton(actor, damageEntries, item.system.weaponType, techniqueEffect, 'armorClass', allWounds);
      }
      if (applyButtonIndex >= 0) parts[applyButtonIndex] = greyOutManualEvalButtons(parts[applyButtonIndex]);
      parts.push(autoResolveHTML);
    }
  }

  if (!resolved) parts.push(...hitSaves.map(save => renderOnHitSaveHTML(actor, save)), renderStrikeButtons(spell?.item, spellPart, false));

  // Triggered abilities (Schlaghagel: more attacks), not after a Technique or a follow-up - Resonante Magie goes with
  // every weapon attack.
  if (actor && rolls && !further) {
    const kind = classifyAttack({ comparisonType: 'armorClass', killSkillKey: item.system.weaponType, damageDice });
    // At the end of the card of a series.
    (options.after ?? parts).push(renderTriggerButtons(actor, 'afterAttack', kind, {
      attack: 'weapon', itemUuid: item.uuid,
    }, buildAttackContext({
      attacker: actor, kind, weapon: item, defender: resolveAttackDefender(actor), damageTypes: damageDice.map(die => die.damageType),
    }), technique || followUp ? ['castSpell'] : null));
  }

  // "Bis Nutzung": an effect this attack used (see helpers/extraDamage.mjs)
  // is removed now.
  if (actor) {
    parts.push(await consumeUsedEffects(actor, {
      kind: 'weapon', damageType, damageTypes: damageEntries.map(entry => entry.damageType),
      skillKey: item.system.weaponType, infusion: hasEffectiveProperty(item.system, 'infusion'), ranged: distant || RANGED_WEAPON_TYPES.includes(item.system.weaponType), rolled: !!(rolls || item.system.formula), attackRolled: !!rolls,
    }, usedEffects));
  }

  // Haltbarkeit (Durability) - every actual shot/swing costs 1, regardless
  // of hit/miss; Nachladen's own reload click (above, an early return)
  // never reaches here, so reloading itself never costs durability. A
  // no-op entirely while the mechanic is switched off (see helpers/
  // materials.mjs#isDurabilityEnabled).
  const durabilityUpdate = isDurabilityEnabled()
    ? { 'system.durability.value': Math.max(0, item.system.durability.value - 1) }
    : {};
  if (magazine) {
    await item.update({ ...durabilityUpdate, 'flags.sksk.ammoRemaining': magazine.remaining - 1 });
  } else if (Object.keys(durabilityUpdate).length) {
    await item.update(durabilityUpdate);
  }
  if (ammunition) parts.push(await useAmmunition(ammunition));

  options.card.push(parts.join(''));
  return { plan, technique };
}

/**
 * Whether an actor currently has at least apCost Action Points - warns and
 * returns false otherwise, aborting the calling action before anything is
 * rolled or deducted. Always true outside of Combat (see helpers/
 * statusEffects.mjs#isCombatActive) - every AP-costing action can be freely
 * used without actually affording it while there's no active encounter.
 * @param {Actor} actor
 * @param {number} apCost
 * @return {boolean}
 */
export function hasEnoughActionPoints(actor, apCost) {
  if (!isCombatActive()) return true;
  if ((actor.system.actionPoints?.value ?? 0) >= apCost) return true;
  ui.notifications.warn(game.i18n.localize('SKSK.Action.NotEnoughAP'));
  return false;
}

/**
 * Deduct a flat AP cost from an actor - a plain object patch, not yet
 * applied; merge into whatever else the calling action also updates so
 * both land in a single actor.update() call. A no-op outside of Combat
 * (see helpers/statusEffects.mjs#isCombatActive) - AP is never actually
 * spent there, regardless of apCost.
 * @param {Actor} actor
 * @param {number} apCost
 * @return {object}
 */
export function spendActionPoints(actor, apCost) {
  if (!apCost || !isCombatActive()) return {};
  return { 'system.actionPoints.value': Math.max(0, (actor.system.actionPoints?.value ?? 0) - apCost) };
}

/**
 * Whether an actor currently has at least rpCost Reaction Points - warns
 * and returns false otherwise, aborting the calling action before anything
 * is rolled or deducted. Mirrors hasEnoughActionPoints above (including the
 * outside-of-Combat waiver); see helpers/statusEffects.mjs#isActorsOwnTurn
 * - callers only ever reach this off the actor's own turn, RP's only
 * spendable context.
 * @param {Actor} actor
 * @param {number} rpCost
 * @return {boolean}
 */
export function hasEnoughReactionPoints(actor, rpCost) {
  if (!isCombatActive()) return true;
  if ((actor.system.reactionPoints?.value ?? 0) >= rpCost) return true;
  ui.notifications.warn(game.i18n.localize('SKSK.Action.NotEnoughRP'));
  return false;
}

/**
 * Deduct a flat RP cost from an actor - a plain object patch, not yet
 * applied; merge into whatever else the calling action also updates so
 * both land in a single actor.update() call. Mirrors spendActionPoints
 * above, including the outside-of-Combat waiver.
 * @param {Actor} actor
 * @param {number} rpCost
 * @return {object}
 */
export function spendReactionPoints(actor, rpCost) {
  if (!rpCost || !isCombatActive()) return {};
  return { 'system.reactionPoints.value': Math.max(0, (actor.system.reactionPoints?.value ?? 0) - rpCost) };
}

/**
 * How a Martial Arts Attack's selected attribute switches combine into a
 * single modifier (CONFIG.SKSK.attributeUsageTypes) - mirrors the
 * Refined/Specialized/Masterful Model properties' wording, generalized to
 * any number of selected attributes:
 * - "highestSingle": only the single highest modifier counts once, even
 *   if others tie with it.
 * - "all": every selected attribute's modifier is summed.
 * - "highestMultiple": the highest modifier counts once per attribute
 *   that reaches it (so two attributes tied for highest both count).
 * @param {Actor} actor
 * @param {Object<string, boolean>} attributes   E.g. {str: true, dex: false}.
 * @param {string} attributeUsage
 * @return {number}
 */
function resolveMartialArtsAttributeBonus(actor, attributes, attributeUsage) {
  const selectedKeys = Object.entries(attributes ?? {}).filter(([, checked]) => checked).map(([key]) => key);
  const mods = selectedKeys.map(key => actor.system.attributes?.[key]?.mod ?? 0);
  if (!mods.length) return 0;
  if (attributeUsage === 'all') return mods.reduce((sum, mod) => sum + mod, 0);
  const highest = Math.max(...mods);
  if (attributeUsage === 'highestMultiple') return highest * mods.filter(mod => mod === highest).length;
  return highest;
}

/**
 * The flat damage bonus every Martial Arts attack of this damage type gets, on top of its attribute bonus.
 * @param {Actor} actor
 * @param {string} damageType
 * @return {number}
 */
export function computeMartialArtsDamageBonus(actor, damageType) {
  return computeLehrenTargetBonus(actor, 'damageBonus', { skillKey: 'martialArts', kind: 'weapon' })
    + (actor.system.damageBonus?.[damageType] ?? 0)
    + (actor.system.damageBonusAll ?? 0) + (actor.system.weaponDamageBonus?.martialArts ?? 0)
    + computePatronDamageBonus(actor, { skillKey: 'martialArts', damageType })
    // The Elementarist ability's own Feuer-Ladungen bonus - see the identical
    // comment above rollWeaponItem's own totalDamageBonus.
    + getElementalFireDamageBonus(actor);
}

/**
 * Roll one of the actor's GM-defined Martial Arts Attacks (see
 * data/actor-base.mjs#martialArtsAttacks): its Angriffswurf (attack roll -
 * two d20s plus computeMartialArtsAttackBonus, see helpers/attackRolls.mjs)
 * followed by its own dice formula plus the attribute bonus resolved per
 * its own attributeUsage (a separate rule from the attack roll's own
 * attribute bonus - attributeUsage only ever governed this damage roll),
 * deducting its own AP cost.
 * @param {Actor} actor
 * @param {number} index   Index into actor.system.martialArtsAttacks.
 * @param {{followUp?: string|null, free?: boolean, noCrit?: boolean}} [options]   followUp: the
 *   name of the ability this attack was added by (helpers/abilityTriggers.mjs) - it uses up no
 *   primed Technique and offers no further follow-ups; free: costs no AP/RP; noCrit: it cannot
 *   hit critically.
 * @return {Promise<ChatMessage|void>}
 */
export async function rollMartialArtsAttack(actor, index, options = {}) {
  // hitBonus/onOutcome: a series of attacks whose bonus grows with every hit (Kratz-Fu).
  const { followUp = null, free = false, hitBonus = 0, onOutcome = null } = options;
  // Several attacks of one use ask Vorteil/Nachteil once per target.
  const modeMemory = options.modeMemory ?? new Map();
  let noCrit = options.noCrit ?? false;
  const attack = getMartialArtsAttacks(actor)[index];
  if (!attack) return;
  if (attack.noReaction && !isActorsOwnTurn(actor)) {
    return ui.notifications.warn(game.i18n.format('SKSK.Action.NoReactionAttack', { name: attack.name }));
  }
  // An attack with a prepared Technique costs no AP of its own - the Technique has been paid.
  const prepared = !followUp && !!peekPrimedTechnique(actor, 'martialArts');
  const apCost = free || prepared ? 0 : attack.apCost;
  if (!canUseWeaponAttack(actor)) {
    return ui.notifications.warn(game.i18n.localize('SKSK.StatusEffect.AttackBlocked'));
  }
  if (isAttackForbidden(actor)) return;
  // Outside the actor's own turn, this attack is paid from RP instead of
  // AP - mirroring the attack's own apCost 1:1 (Martial Arts Attacks have
  // no separate RP-cost field, unlike Techniques/Items/Spells). Martial
  // Arts Attacks are always melee, so unlike weapon items (see useItem
  // below) there's no Ranged property to block here.
  const offTurn = !isActorsOwnTurn(actor);
  if (offTurn ? !hasEnoughReactionPoints(actor, apCost) : !hasEnoughActionPoints(actor, apCost)) return;

  // Hörner (system.unarmedCharge metres): after a run-up the attack rolls one more die and may knock the target over.
  const chargeMetres = Number(actor.system.unarmedCharge) || 0;
  let charge = !!options.charge;
  if (options.charge === undefined && !followUp && chargeMetres > 0) {
    const answer = await foundry.applications.api.DialogV2.confirm({
      window: { title: game.i18n.localize('SKSK.Action.Charge') },
      content: `<p>${game.i18n.format('SKSK.Action.ChargePrompt', { metres: chargeMetres })}</p>`,
      rejectClose: false,
    });
    if (answer === null || answer === undefined) return;
    charge = answer;
  }
  // A granted attack that strikes several times (Schwanz): one use, paid once, one attack roll per strike.
  // options.spell: the attack a Kampfkunst spell is cast with (helpers/martialSpells.mjs) - on the first strike only.
  const spell = options.spell ?? null;
  const strikes = options.strike ? 1 : Math.max(1, evaluateChargeFormula(attack.strikes || '1', actor));
  if (strikes > 1) {
    const card = options.card ?? [];
    for (let n = 0; n < strikes; n++) {
      const next = await rollMartialArtsAttack(actor, index, { ...options, card, modeMemory, strike: true, extraStrike: n > 0, free: free || n > 0, charge: n === 0 && charge, spell: n === 0 ? spell : null });
      if (!next) break;
    }
    if (options.card || !card.length) return card.length;
    return postWeaponCard(actor, attack.name || game.i18n.localize('SKSK.Action.MartialArtsAttack'), card);
  }

  // Resources that strengthen the attack (Mystiker: Yin/Yang), asked for with Shift held.
  const resourceUse = !followUp && wantsAttackResources(actor) ? await chooseAttackResources(actor) : null;
  if (resourceUse?.aborted) return;
  if (resourceUse?.noCrit) noCrit = resourceUse.noCrit;
  // Tavernenschläger: unarmed dice rise by a step.
  const unarmedFormula = stepDamageDice(attack.formula, actor.system.unarmedDieSteps);
  const chargeSize = charge ? getDamageDieSizes(unarmedFormula)[0] : 0;
  const chargeDie = chargeSize ? `1d${chargeSize}` : '';
  const damageDice = [{ damageType: attack.damageType, dieSizes: [...getDamageDieSizes(unarmedFormula), ...(chargeDie ? [chargeSize] : [])], melee: true }];
  if (attack.hitStatuses?.length) damageDice[0].hitStatuses = attack.hitStatuses;
  applyFaithStrike(damageDice, resourceUse, noCrit);
  // The attack of a spell takes a primed Technique too, if that works with this attack.
  const technique = options.technique ?? (followUp ? null : await consumePrimedTechnique(actor, 'martialArts'));
  const plan = technique?.plan ?? null;
  if (technique) damageDice[0].technique = technique.item.name;
  markAttackDice(plan, damageDice[0]);
  if (spell?.defense) damageDice[0].defense = { ...(damageDice[0].defense ?? {}), ...spell.defense };
  if (plan?.noCrit) noCrit = true;
  const flank = resolveAttackFlanking(actor);
  const flankBonus = flank.flanking ? getActorSkillLevel(actor, 'tactic') : 0;
  const conditionalContext = buildAttackContext({
    attacker: actor, kind: 'martialArts', defender: resolveAttackDefender(actor), damageTypes: [attack.damageType],
  });
  conditionalContext.markFactor = plan?.markFactor ?? null;
  const attackBonus = computeMartialArtsAttackBonus(actor, attack) + (technique?.styleAttackBonus ?? 0) + (technique?.hitBonusAmount ?? 0) + flankBonus
    + computeConditionalHitBonus(actor, conditionalContext) + (resourceUse?.attackBonus ?? 0) + hitBonus + enchantHitBonus(actor, null);
  // Schallender Schlag: a primed unarmed attack hits without a roll and deals more damage.
  const primed = followUp || options.extraStrike ? null : await consumePrimedAttack(actor, 'unarmed');
  const autoHit = !!primed?.autoHit || !!plan?.autoHit;
  const maximize = !!plan?.maximize;
  if (primed?.double) damageDice[0].doubled = true;
  if (!autoHit && !attack.granted && await takeFirstStrike(actor, null, index >= 1 ? 'off' : 'main')) damageDice[0].firstStrike = true;
  const rolls = autoHit ? null : await rollAttackPair(attackBonus, actor);
  await resourceUse?.afterRoll?.();
  if (autoHit) await noteStackAttack(actor, conditionalContext.kind);
  else await consumeTargetHitBonus(actor, conditionalContext);
  const rollHTML = autoHit
    ? `<div class="sksk-roll-line"><strong>${game.i18n.localize('SKSK.WeaponAttack.AutoHitLine')}</strong></div>`
    : await renderAttackPairHTML(rolls, 'armorClass', actor, {
      damageDice, killSkillKey: 'martialArts', flanking: flank.flanking,
      bonus: attackBonus, label: game.i18n.localize('SKSK.AttackRoll.Attack'),
      attributeKeys: getMartialArtsAttributeKeys(attack, actor), noCrit,
    });
  let attackHTML = `${(resourceUse?.lines ?? []).join('')}${primed?.line ?? ''}${rollHTML}${formatFlankingBonusLine(flank, flankBonus)}`;

  // Lebende Waffe on the body: the attack runs on the attribute of the spell.
  const spellKey = enchantAttributeKey(actor, null);
  const attributeBonus = resolveMartialArtsAttributeBonus(actor, spellKey ? { [spellKey]: true } : attack.attributes, attack.attributeUsage);
  const bonus = attributeBonus + computeMartialArtsDamageBonus(actor, attack.damageType) + (resourceUse?.damageBonus ?? 0) + (primed?.damageBonus ?? 0);
  const formulaBase = (bonus ? `${unarmedFormula} + ${bonus}` : unarmedFormula)
    + (chargeDie ? ` + ${chargeDie}` : '')
    + (resourceUse?.extraDice ? ` + ${resourceUse.extraDice}` : '');
  const formula = applyExtraDamageDice(applyTechniqueDiceIncrease(formulaBase, technique), actor, attack.damageType);
  const rollTwice = hasRollTwiceWeapon(actor);
  const { total: rollTotal, html: renderedRoll, pickedRoll } = await rollPossiblyDoubledDamage(formula, actor.getRollData(), rollTwice, { maximize });
  const { total: techniqueTotal, line: techniqueBonusLine } = await applyTechniqueBonusDamage(rollTotal, technique, actor.getRollData(), { maximize, damageType: attack.damageType });
  // Percent modifiers (Elementarstärkung) on the main damage.
  const percentResult = applyDamageFactor(actor, attack.damageType, techniqueTotal, 'martialArts');
  const damageTotal = percentResult.amount;
  const techniqueLine = techniqueBonusLine + percentResult.line;
  const mainEntry = { damageType: attack.damageType, amount: damageTotal, melee: true };
  const damageEntries = [mainEntry];
  // Zusatzschaden from Active Effects (helpers/extraDamage.mjs).
  const usedEffects = new Set();
  // A weapon spell on the body counts for every Kampfkunst attack (helpers/weaponEnchant.mjs).
  const enchant = actor ? await rollEnchantDamage(actor, null, { entryFlags: { melee: true }, maximize }) : { html: '', entries: [] };
  const extraDamage = await rollExtraDamage(actor, { kind: 'martialArts', damageType: attack.damageType }, { entryFlags: { melee: true }, used: usedEffects, attackContext: conditionalContext, maximize, without: spell?.without ?? [] });
  extraDamage.html += enchant.html;
  extraDamage.entries.push(...enchant.entries);
  damageEntries.push(...extraDamage.entries);
  // The further damage of a granted attack (Giftbiss: poison).
  const ownExtra = attack.extraFormula ? await evaluateExtraFormula(attack.extraFormula, actor.getRollData(), attack.damageType) : null;
  if (ownExtra) {
    const lines = [];
    for (const [damageType, amount] of ownExtra.amounts) {
      damageEntries.push({ damageType, amount: Math.max(0, amount), melee: true });
      lines.push(`<div class="sksk-roll-line">${game.i18n.localize(CONFIG.SKSK.damageTypes[damageType] ?? damageType)}: <strong>${Math.max(0, amount)}</strong></div>`);
    }
    extraDamage.html += `<div class="sksk-roll-damage sksk-roll-extra-damage"><strong>${foundry.utils.escapeHTML(attack.name)}</strong></div>${await ownExtra.roll.render()}${lines.join('')}`;
  }
  const damageBlockId = foundry.utils.randomID();
  const rerollContext = buildAttackContext({ attacker: actor, kind: 'martialArts', defender: resolveAttackDefender(actor), damageTypes: [attack.damageType] });
  const rollPostAdjust = { type: 'delta', value: damageTotal - rollTotal };
  const rerollOnesIcon = renderDamageRerollOnesIcon(actor, attack.damageType, pickedRoll, damageBlockId, rollPostAdjust, rerollContext);
  // What the spell brings: further damage with the attack, and what a hit also does.
  const spellPart = spell ? await spell.roll(attack.damageType, { maximize: !!plan?.maximize }) : null;
  if (spellPart) {
    damageEntries.push(...spellPart.entries);
    extraDamage.html += spellPart.html;
  }
  // What a hit with this attack also does: Wounds, and a saving throw against a status.
  // A multiplying Technique counts for the damage of the spell too (Herkules).
  finishEntries(plan, [...damageEntries, ...(spellPart?.hit.area?.entries ?? [])], technique);
  const planDamage = await rollPlanDamage(actor, plan, damageTotal, attack.damageType, { maximize, entryFlags: { melee: true } });
  damageEntries.push(...planDamage.entries);
  extraDamage.html += planDamage.html;
  const killSave = killSavePlan(plan);
  if (killSave) addSaveDamage(plan, damageEntries);
  const wounds = Math.max(0, Number(attack.wounds) || 0) + (plan?.wounds ?? 0);
  if (primed?.double) for (const entry of [...damageEntries, ...(spellPart?.hit.area?.entries ?? [])]) entry.doubled = true;
  const save = charge
    ? { status: 'prone', stacks: 1, attribute: 'str', dc: String(10 + (actor.system.attributes?.str?.mod ?? 0)) }
    : getAttackOnHitSave(attack);
  const onHit = [
    ...(save ? [{ ...save, tickStatus: charge ? '' : attack.tickStatus ?? '', name: charge ? game.i18n.localize('SKSK.Action.Charge') : attack.name || game.i18n.localize('SKSK.Action.MartialArtsAttack'), dc: evaluateChargeFormula(save.dc, actor) }] : []),
    // Fäuste Gottes, Giftige Klauen: saves every hit asks for.
    ...effectOnHitSaves(actor, 'martialArts'),
  ];
  const rerollSpec = { entry: mainEntry, damageType: attack.damageType, roll: pickedRoll, postAdjust: rollPostAdjust, attackContext: rerollContext, blockId: damageBlockId };
  let renderedDamage = wrapDamageBlock(damageBlockId,
    `<div class="sksk-roll-damage"><strong>${game.i18n.localize('SKSK.Spell.Roll.Damage')}</strong>${wrapRerollIcons(rerollOnesIcon)}</div>${renderedRoll}`
  );
  const techniqueEffect = getTechniqueEffectPayload(technique);
  const renderApplyHTML = () => (killSave
    ? renderWeaponSaveHTML(actor, killSave.name, { ...killSave, techniqueItemUuid: techniqueEffect?.itemUuid ?? null }, damageEntries, 'martialArts')
    : renderApplyDamageButton(actor, damageEntries, 'martialArts', techniqueEffect, null, wounds))
    + renderTechniqueSavingThrowHTML(technique);
  let applyDamageHTML = renderApplyHTML();

  // Convenience: if the user has one or more OTHER tokens targeted, resolve
  // this attack against every one of them right away, no manual Evaluate/
  // Apply Damage click needed - see helpers/attackRolls.mjs#
  // autoResolveAttackForTargets. The manual buttons above stay in place
  // either way, just visually dimmed once this actually did something.
  // With a saving throw against death the target's save decides what is applied.
  const autoResolveHTML = killSave ? '' : await autoResolveAttackForTargets(rolls, 'armorClass', actor, {
    damageEntries, damageDice, killSkillKey: 'martialArts', flanking: flank.flanking,
    techniqueItemUuid: techniqueEffect?.itemUuid ?? null, noCrit, rerolls: [rerollSpec], wounds, onHit, onOutcome, coneAttack: true, autoHit,
    hitExtra: spellPart?.hit ?? null, modeMemory,
  });
  // Without targets the save button sits on this card; a resolved hit brings its own for the target.
  const onHitHTML = (autoResolveHTML ? '' : onHit.map(entry => renderOnHitSaveHTML(actor, entry)).join(''))
    + renderStrikeButtons(spell?.item, spellPart, !!autoResolveHTML);
  if (autoResolveHTML) {
    attackHTML = stripRerollButton(greyOutManualEvalButtons(attackHTML));
    if (rerollSpec.noteHTML) {
      // The damage was rerolled automatically: show it, and give the manual Apply button the new amount.
      renderedDamage = applyAutoRerollToBlock(renderedDamage, rerollSpec);
      applyDamageHTML = renderApplyHTML();
    }
    applyDamageHTML = greyOutManualEvalButtons(applyDamageHTML);
  }

  await actor.update(offTurn ? spendReactionPoints(actor, apCost) : spendActionPoints(actor, apCost));
  // "Bis Nutzung": an effect this attack used is removed now.
  const consumedHTML = await consumeUsedEffects(actor, {
    kind: 'martialArts', damageType: attack.damageType, damageTypes: damageEntries.map(entry => entry.damageType), rolled: true, attackRolled: true,
  }, usedEffects);
  let fpHTML = formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'martialArts', 'weaponAttack'));
  if (flank.flanking) fpHTML += formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'tactic', 'flankAttack'));
  // Every attack beyond the first (see the default-seeded "Main Hand"/
  // "Off Hand" entries, though a GM may add more) counts as Ambidextrous'
  // own "Zweitwaffe" (second weapon) trigger.
  if (index >= 1 && !attack.granted) {
    fpHTML += formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'ambidextrous', 'offHandAttack'));
  }
  fpHTML += formatSkillFpGrantLine(await checkReflexActionTrigger(actor));
  // Auslöser-Aktionen "attackMade".
  fpHTML += (await fireTriggerActions(actor, 'attackMade')).join('');

  const apCostHTML = apCost
    ? `<div class="${offTurn ? 'sksk-roll-rp-cost' : 'sksk-roll-ap-cost'}"><strong>${game.i18n.localize(offTurn ? 'SKSK.Spell.RPCost' : 'SKSK.Spell.APCost')}:</strong> ${apCost}</div>`
    : (prepared ? `<div class="sksk-roll-line">${game.i18n.localize('SKSK.Technique.Auto.NoActionPoints')}</div>` : '');
  const baseTitle = (spell ? `${spell.name}: ` : '') + (attack.name || game.i18n.localize('SKSK.Action.MartialArtsAttack'));
  const title = followUp ? `${baseTitle} (${followUp})` : baseTitle;
  // Triggered abilities (Schlaghagel: more attacks), not after a Technique or a follow-up.
  const triggerHTML = !technique && !followUp && !options.extraStrike
    ? renderTriggerButtons(actor, 'afterAttack', 'martialArts', { attack: 'martialArts', index }, buildAttackContext({
      attacker: actor, kind: 'martialArts', defender: resolveAttackDefender(actor), damageTypes: damageDice.map(die => die.damageType),
    }))
    : '';
  const block = `${formatRollCardHeading(title)}${apCostHTML}${attackHTML}${renderedDamage}${extraDamage.html}${techniqueLine}${applyDamageHTML}${onHitHTML}${fpHTML}${autoResolveHTML}${triggerHTML}${consumedHTML}`;
  // options.card: the caller puts all its attacks on one card.
  const card = options.card ?? [];
  card.push(block);
  // The further attacks of a Technique (Trinität), on the same card.
  if (!followUp) {
    for (let n = 1; n < (plan?.attacks ?? 1); n++) {
      await rollMartialArtsAttack(actor, index, {
        followUp: `${plan.name} ${n + 1}`, free: true, noCrit: plan.noCrit, technique: technique.alone ?? technique,
        card, modeMemory,
      });
    }
  }
  return options.card ? card.length : postWeaponCard(actor, title, card);
}

/**
 * The die size(s) contributed by an actor's Class item(s) to a
 * Regeneration roll - its first Class's own life value, plus its second
 * Class's (once unlocked at the actor's level - same threshold as its
 * abilities/life value in helpers/life.mjs).
 * @param {Actor} actor
 * @return {number[]}
 */
export function getRegenerationDieSizes(actor) {
  const level = actor.system.resources?.level?.value ?? 1;
  const hasAdvancedClass = actorHasAdvancedClass(actor);
  const sizes = [];
  for (const item of actor.items) {
    const classLife = item.type === 'class' ? getEffectiveClassLife(actor, item) : 0;
    if (!classLife) continue;
    if (item.system.classType === 'first') {
      sizes.push(classLife);
    } else if (item.system.classType === 'second') {
      const [threshold] = getClassAbilityLevels('second', hasAdvancedClass);
      if (level >= threshold) sizes.push(classLife);
    }
  }
  return sizes;
}

/**
 * Roll a Regeneration die to restore Life: 1d[first Class's life value] +
 * 1d[second Class's life value, once unlocked] + Constitution modifier +
 * Health skill level - restoring the result (clamped to max Life), and
 * deducting system.regenerationApCost (which may be 0) and 1 Regeneration
 * charge (system.regenerationCharges - see helpers/generalResources.mjs#
 * computeMaxRegenerationCharges/helpers/rest.mjs#applyRest for how it's
 * capped/restored). The charge is a resource cost like Mana, not AP/RP, so
 * it's always consumed regardless of Combat state - mirrors helpers/
 * inspiration.mjs#payInspirationCost's own charge handling.
 * Shift+click on the action offers rolling several at once (see
 * promptMultiRoll below): one charge each unless "no charges" is set, and
 * apCost is then the TOTAL AP for the whole batch.
 * @param {Actor} actor
 * @param {{count?: number, noCharges?: boolean, apCost?: number|null}} [options]
 * @return {Promise<ChatMessage|void>}
 */
export async function rollRegeneration(actor, { count = 1, noCharges = false, apCost = null } = {}) {
  const totalAp = apCost ?? (actor.system.regenerationApCost ?? 0) * count;
  if (!hasEnoughActionPoints(actor, totalAp)) return;

  const charges = actor.system.regenerationCharges.value;
  if (!noCharges && charges < count) {
    return ui.notifications.warn(game.i18n.localize('SKSK.Action.NotEnoughRegenerationCharges'));
  }

  const conMod = actor.system.attributes?.con?.mod ?? 0;
  // Beständig: every die is at least the Constitution modifier (min. 2).
  const dieMinimum = actor.system.regenerationDieMinFromCon > 0 ? Math.max(2, conMod) : 0;
  const dice = getRegenerationDieSizes(actor).map(size => `1d${size}${dieMinimum > 0 ? `min${dieMinimum}` : ''}`);
  const healthLevel = getActorSkillLevel(actor, 'health');
  // Gut ausgeruht: every die also heals extra dice (system.regenerationExtraDice, "1d6").
  const extraDice = String(actor.system.regenerationExtraDice ?? '').trim();
  // Zäh: every die heals a flat amount more (system.regenerationHealBonus).
  const flatBonus = actor.system.regenerationHealBonus ?? 0;
  // Lied der Linderung (system.healExtraDice): the heal gets so many more dice of its largest size.
  const songDice = Number(actor.system.healExtraDice) || 0;
  const songPart = songDice > 0 && dice.length ? [`${songDice}d${Math.max(...getRegenerationDieSizes(actor))}`] : [];
  const formula = [...dice, ...songPart, ...(extraDice ? [`(${extraDice})`] : []), conMod, healthLevel, ...(flatBonus ? [flatBonus] : [])].join(' + ');
  const rolls = [];
  // Phönixhaut: every die heals its maximum (system.regenerationMaximized).
  const maximize = (Number(actor.system.regenerationMaximized) || 0) > 0;
  for (let i = 0; i < count; i++) rolls.push(await new Roll(formula, actor.getRollData()).evaluate({ maximize }));
  const total = rolls.reduce((sum, r) => sum + r.total, 0);

  const life = actor.system.life;
  const newValue = Math.min(life.max, life.value + reducedHealing(total, actor.system.healingReceivedReduction));
  await actor.update({
    ...spendActionPoints(actor, totalAp),
    'system.life.value': newValue,
    ...(noCharges ? {} : { 'system.regenerationCharges.value': charges - count }),
  });
  const fpGrant = await grantSkillUsageFp(actor, 'health', 'regenerationUsed', count);
  const descriptionHTML = `<div class="sksk-roll-description">${game.i18n.format('SKSK.Action.RegenerateLifeDescription', { name: actor.name })}</div>`;
  // Pestilenz: natural healing costs damage.
  const sickness = await sufferNaturalHealing(actor);
  const extraHTML = descriptionHTML + formatSkillFpGrantLine(fpGrant) + formatSkillFpGrantLine(await checkReflexActionTrigger(actor))
    + (sickness ? `<div class="sksk-roll-line">${sickness}</div>` : '');
  return postMultiRollCard(actor, game.i18n.localize('SKSK.Action.Regeneration'), rolls, totalAp, extraHTML, 'SKSK.Action.MultiRoll.TotalLife');
}

/**
 * Roll a Meditation die to restore Mana: 1d[Aura value] + Mana
 * Regeneration skill level + Source Bound skill level - restoring the
 * result (clamped to max Mana), and deducting system.meditationApCost
 * (which may be 0) and 1 Meditation charge (system.meditationCharges - see
 * helpers/generalResources.mjs#computeMaxMeditationCharges/helpers/
 * rest.mjs#applyRest for how it's capped/restored). The charge is a
 * resource cost like Mana, not AP/RP, so it's always consumed regardless
 * of Combat state - mirrors helpers/inspiration.mjs#payInspirationCost's
 * own charge handling. Shift+click on the action offers rolling several at
 * once, see rollRegeneration above (same options).
 * @param {Actor} actor
 * @param {{count?: number, noCharges?: boolean, apCost?: number|null}} [options]
 * @return {Promise<ChatMessage|void>}
 */
export async function rollMeditation(actor, { count = 1, noCharges = false, apCost = null, fromAbility = false, factor = 1 } = {}) {
  const totalAp = apCost ?? (actor.system.meditationApCost ?? 0) * count;
  if (!hasEnoughActionPoints(actor, totalAp)) return;

  const charges = actor.system.meditationCharges.value;
  if (!noCharges && charges < count) {
    return ui.notifications.warn(game.i18n.localize('SKSK.Action.NotEnoughMeditationCharges'));
  }

  const aura = actor.system.attributes?.aur?.value ?? 0;
  const skillBonus = getActorSkillLevel(actor, 'manaRegeneration') + getActorSkillLevel(actor, 'sourceBound');
  const formula = aura > 0 ? `1d${aura} + ${skillBonus}` : String(skillBonus);
  const rolls = [];
  for (let i = 0; i < count; i++) rolls.push(await new Roll(formula, actor.getRollData()).evaluate());
  // Arkane Quelle: the Mana of a Meditation times meditationManaMultiplier, then meditationManaExtra more per die.
  const manaFactor = Math.max(1, Number(actor.system.meditationManaMultiplier) || 1);
  const manaExtra = count * (Number(actor.system.meditationManaExtra) || 0);
  // factor: Überladene Meditation.
  const total = Math.floor(((rolls.reduce((sum, r) => sum + r.total, 0) + count * (Number(actor.system.meditationManaBonus) || 0)) * manaFactor + manaExtra) * factor);

  const mana = actor.system.mana;
  const newValue = cappedMana(mana, gainedMana(actor, total));
  const restored = newValue - mana.value;
  await actor.update({
    ...spendActionPoints(actor, totalAp),
    'system.mana.value': newValue,
    ...(noCharges ? {} : { 'system.meditationCharges.value': charges - count }),
    // Manaregeneration's own FP accumulator (see helpers/rest.mjs#
    // applyRest, which turns this into FP on the next Anpassungs-/
    // Genesungspause) - only the amount actually restored (post-cap), not
    // the raw roll total.
    'system.manaRegenerationAccumulator': (actor.system.manaRegenerationAccumulator ?? 0) + Math.max(0, restored),
  });
  // Dice an ability rolls (Einfache Quelle) are no use of the Meditation action: no points for that.
  const fpGrant = fromAbility ? null : await grantSkillUsageFp(actor, 'meditation', 'meditationUsed', count);
  // Seelenstärke's own extra trigger - only while a Combat is active, and
  // only if the GM has also flipped this actor's own GM-tab switch on top
  // of the usual GM-configured rate (see data/actor-base.mjs#
  // soulforceMeditationCombatFpEnabled).
  const soulforceGrant = (!fromAbility && game.combat && actor.system.soulforceMeditationCombatFpEnabled)
    ? await grantSkillUsageFp(actor, 'soulforce', 'meditationUsedInCombat', count)
    : null;
  const descriptionHTML = `<div class="sksk-roll-description">${game.i18n.format('SKSK.Action.RegenerateManaDescription', { name: actor.name })}</div>`;
  const bonusMana = count * (Number(actor.system.meditationManaBonus) || 0);
  let bonusHTML = bonusMana ? `<div class="sksk-roll-line">${game.i18n.format('SKSK.Action.MeditationManaBonus', { amount: bonusMana })}</div>` : '';
  if (manaFactor > 1 || manaExtra || factor !== 1) bonusHTML += `<div class="sksk-roll-line">${game.i18n.format('SKSK.Action.MeditationManaFactor', { factor: manaFactor * factor, extra: manaExtra, total })}</div>`;
  const extraHTML = descriptionHTML + bonusHTML + formatSkillFpGrantLine(fpGrant) + formatSkillFpGrantLine(soulforceGrant)
    + formatSkillFpGrantLine(await checkReflexActionTrigger(actor));
  return postMultiRollCard(actor, game.i18n.localize('SKSK.Action.Meditation'), rolls, totalAp, extraHTML, 'SKSK.Action.MultiRoll.TotalMana');
}

/**
 * Post the chat card of a (possibly multiple) Regeneration/Meditation roll:
 * a single roll goes through postActionChatCard unchanged, several are
 * listed one after the other under a "×N" heading with their summed total.
 * @param {Actor} actor
 * @param {string} title
 * @param {Roll[]} rolls
 * @param {number} apCost   Total AP of the whole batch.
 * @param {string} extraHTML
 * @param {string} totalKey   Localization key of the "Total: {total}" line.
 * @return {Promise<ChatMessage>}
 */
async function postMultiRollCard(actor, title, rolls, apCost, extraHTML, totalKey) {
  if (rolls.length === 1) return postActionChatCard(actor, title, rolls[0], apCost, extraHTML);
  let rollsHTML = '';
  for (const roll of rolls) rollsHTML += await roll.render();
  const total = rolls.reduce((sum, r) => sum + r.total, 0);
  const totalHTML = `<div class="sksk-roll-line"><strong>${game.i18n.format(totalKey, { total })}</strong></div>`;
  return postActionChatCard(actor, `${title} ×${rolls.length}`, null, apCost, rollsHTML + totalHTML + extraHTML);
}

/**
 * The Shift+click dialog of the Regeneration/Meditation action: how many to
 * roll at once, a "don't consume charges" switch, and the AP cost of the
 * whole batch (pre-filled with the normal cost per roll times the count,
 * until it is edited by hand).
 * @param {Actor} actor
 * @param {"regeneration"|"meditation"} kind
 * @return {Promise<{count: number, noCharges: boolean, apCost: number}|null>}   null if cancelled.
 */
export async function promptMultiRoll(actor, kind) {
  const perRoll = (kind === 'regeneration' ? actor.system.regenerationApCost : actor.system.meditationApCost) ?? 0;
  const charges = (kind === 'regeneration' ? actor.system.regenerationCharges : actor.system.meditationCharges)?.value ?? 0;
  const titleKey = kind === 'regeneration' ? 'SKSK.Action.Regeneration' : 'SKSK.Action.Meditation';
  const content = `
    <div class="form-group">
      <label>${game.i18n.localize('SKSK.Action.MultiRoll.Count')}</label>
      <input type="number" name="count" value="1" min="1" step="1" autofocus />
    </div>
    <div class="form-group">
      <label>${game.i18n.localize('SKSK.Action.MultiRoll.NoCharges')}</label>
      <input type="checkbox" name="noCharges" />
    </div>
    <p class="hint">${game.i18n.format('SKSK.Action.MultiRoll.ChargesLeft', { charges })}</p>
    <div class="form-group">
      <label>${game.i18n.localize('SKSK.Action.MultiRoll.ApCost')}</label>
      <input type="number" name="apCost" value="${perRoll}" min="0" step="1" />
    </div>`;
  return foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.localize(titleKey) },
    content,
    ok: {
      label: game.i18n.localize('SKSK.Action.MultiRoll.Roll'),
      callback: (event, button) => {
        const form = button.form.elements;
        return {
          count: Math.max(1, Math.floor(Number(form.count.value)) || 1),
          noCharges: !!form.noCharges.checked,
          apCost: Math.max(0, Math.floor(Number(form.apCost.value)) || 0),
        };
      },
    },
    render: (event, dialog) => {
      const form = dialog?.element?.querySelector('form') ?? dialog?.element;
      const count = form?.querySelector('input[name="count"]');
      const ap = form?.querySelector('input[name="apCost"]');
      if (!count || !ap) return;
      // Follow the count with the normal cost until the AP field is edited.
      let edited = false;
      ap.addEventListener('input', () => { edited = true; });
      count.addEventListener('input', () => {
        if (!edited) ap.value = perRoll * Math.max(1, Math.floor(Number(count.value)) || 1);
      });
    },
    rejectClose: false,
  });
}

/**
 * Use Adrenalin: costs no AP, but reduces the Adrenalin general resource
 * (system.adrenalinCharges) by 1 and restores 1 AP. Each use rolls
 * (this lifetime use count - 1)d4 damage, merged into its own dedicated
 * Adrenalin Damage status effect (see helpers/statusEffects.mjs#
 * applyAdrenalinDamage) rather than the general Schaden am maximalen
 * Leben status - kept separate so any qualifying Pause can reliably heal
 * exactly the damage Adrenalin itself caused (see helpers/rest.mjs#
 * applyRest). The first use accordingly costs no max Life yet (0d4).
 * @param {Actor} actor
 * @return {Promise<ChatMessage|void>}
 */
export async function rollAdrenalin(actor) {
  const charges = actor.system.adrenalinCharges?.value ?? 0;
  if (charges <= 0) {
    return ui.notifications.warn(game.i18n.localize('SKSK.Action.NotEnoughAdrenalin'));
  }

  if (isActionPointsFixed(actor)) return ui.notifications.warn(game.i18n.localize('SKSK.Zone.NoExtraAp'));

  const usedCount = (actor.system.adrenalinUsedCount ?? 0) + 1;
  const diceCount = usedCount - 1;
  const roll = await new Roll(diceCount > 0 ? `${diceCount}d4` : '0', actor.getRollData()).evaluate();

  const ap = actor.system.actionPoints;
  await actor.update({
    'system.adrenalinCharges.value': charges - 1,
    'system.adrenalinUsedCount': usedCount,
    'system.actionPoints.value': Math.min(ap.max, ap.value + 1),
  });

  if (roll.total > 0) await applyAdrenalinDamage(actor, roll.total);

  const fpGrant = await grantSkillUsageFp(actor, 'adrenalin', 'adrenalinUsed');
  const descriptionHTML = `<div class="sksk-roll-description">${game.i18n.format('SKSK.Action.AdrenalinDescription', { name: actor.name })}</div>`;
  const extraHTML = descriptionHTML + formatSkillFpGrantLine(fpGrant);
  return postActionChatCard(actor, game.i18n.localize('SKSK.Action.Adrenalin'), roll, 0, extraHTML);
}

/**
 * Move the actor by one of its movement speeds - free on the first use of
 * a given Combat round, 1 AP for every further use that round. Outside of
 * (or before) any active Combat, there's no "round" to track, so it's
 * always free.
 * @param {Actor} actor
 * @param {string} movementType   A CONFIG.SKSK.movementTypes key.
 * @return {Promise<ChatMessage|void>}
 */
export async function useMove(actor, movementType) {
  if (!canMove(actor)) {
    return ui.notifications.warn(game.i18n.localize('SKSK.StatusEffect.MoveBlocked'));
  }

  // Outside the actor's own turn, moving is a flat 2 RP reaction - the
  // on-turn "first use per round is free, then 1 AP" logic below is purely
  // an own-turn concept and doesn't apply.
  const offTurn = !isActorsOwnTurn(actor);
  const round = game.combat?.round ?? null;
  const combatId = game.combat?.id ?? null;
  const isFree = !offTurn && (round === null
    || actor.system.lastFreeMoveRound !== round
    || actor.system.lastFreeMoveCombatId !== combatId);
  const apCost = offTurn ? 0 : (isFree ? 0 : 1);
  const rpCost = offTurn ? 2 : 0;
  if (offTurn ? !hasEnoughReactionPoints(actor, rpCost) : !hasEnoughActionPoints(actor, apCost)) return;

  const speed = computeMovementSpeeds(actor)[movementType] ?? 0;
  const updates = offTurn ? spendReactionPoints(actor, rpCost) : spendActionPoints(actor, apCost);
  if (!offTurn && isFree && round !== null) {
    updates['system.lastFreeMoveRound'] = round;
    updates['system.lastFreeMoveCombatId'] = combatId;
  }
  if (Object.keys(updates).length) await actor.update(updates);

  // Stamina's own "distance moved in combat" FP trigger - only while an
  // actual Combat is tracking rounds, per the design spreadsheet's
  // "im Kampf" wording; not for free exploration movement outside Combat.
  // Scaled per meter (not per 20m band) of the move's own speed.
  const fpGrant = round !== null
    ? await grantSkillUsageFp(actor, 'stamina', 'combatMovement', speed)
    : null;

  const label = game.i18n.localize(CONFIG.SKSK.movementTypes[movementType] ?? movementType);
  const extraHTML = `<div class="sksk-roll-description">${game.i18n.format('SKSK.Action.MoveDistance', { label, speed })}</div>`
    + formatSkillFpGrantLine(fpGrant) + formatSkillFpGrantLine(await checkReflexActionTrigger(actor));
  return postActionChatCard(actor, game.i18n.localize('SKSK.Action.Move'), null, apCost, extraHTML, null, rpCost);
}

/** AP cost of using Formwandelnd (Shapeshifting). */
export const SHAPESHIFTING_AP_COST = 3;

/**
 * Formwandelnd (Shapeshifting): the Actions tab's "Nutze Formwandelnd" - costs
 * 3 AP and tells the table the item changes its form; the GM then switches
 * the item itself.
 * @param {Actor} actor
 * @param {Item} item   An equipped weapon/armor with the property.
 * @return {Promise<ChatMessage|void>}
 */
export async function useShapeshifting(actor, item) {
  if (!hasEnoughActionPoints(actor, SHAPESHIFTING_AP_COST)) return;
  await actor.update(spendActionPoints(actor, SHAPESHIFTING_AP_COST));
  const description = `<div class="sksk-roll-description">${game.i18n.format('SKSK.WeaponProperty.ShapeshiftingUsed', { actor: actor.name, item: item.name })}</div>`;
  return postActionChatCard(actor, game.i18n.localize('SKSK.ModelProperty.Shapeshifting.Name'), null, SHAPESHIFTING_AP_COST, description);
}

/**
 * "Use" an equipped Weapon from the Actions tab: rolls it (posts its own
 * description, if any - Weapons carry no formula of their own), deducting
 * its own configured AP cost (system.useApCost). A generic Item's own
 * "Use" button calls this too, but item.type 'item' just delegates
 * straight to item.roll() - see rollItemUsage below, which now handles
 * everything (AP cost, Charges/quantity consumption, Reflexe's own FP
 * trigger, and the Roll-Card itself) in one self-contained place, the same
 * way rollWeaponItem/rollSpellItem already do for their own types.
 * @param {Actor} actor
 * @param {Item} item   A Weapon or Item, owned by actor.
 * @return {Promise<void>}
 */
export async function useItem(actor, item) {
  if (item.type === 'item') return item.roll();

  if (item.type === 'weapon' && !canUseWeaponAttack(actor)) {
    return ui.notifications.warn(game.i18n.localize('SKSK.StatusEffect.AttackBlocked'));
  }
  // Checked here too: the AP are spent below whether or not the roll went through.
  if (item.type === 'weapon' && isAttackForbidden(actor)) return;

  // Outside the actor's own turn, this attack is paid from RP instead of
  // AP - mirroring the weapon's own useApCost 1:1 (weapons have no
  // separate RP-cost field). Ranged weapons can't be used this way at all
  // (per design, only melee attacks work as an off-turn reaction).
  const offTurn = item.type === 'weapon' && !isActorsOwnTurn(actor);
  if (offTurn && (item.system.effectiveProperties ?? []).some(p => p.property === 'ranged')) {
    return ui.notifications.warn(game.i18n.localize('SKSK.Action.RangedReactionBlocked'));
  }

  // Zweiwaffenstil: an attack with the second weapon of a pair costs at most system.secondWeaponApCostMax AP.
  const cost = item.type === 'weapon'
    ? secondWeaponCost(item.system.useApCost ?? 0, actor.system.secondWeaponApCostMax, isDualWielding(actor) && isSecondWeapon(actor, item))
    : (item.system.useApCost ?? 0);
  // A reload pays its own AP (rollWeaponReload), not those of the attack.
  const reloading = item.type === 'weapon' && magazineState(item)?.remaining <= 0;
  if (!reloading && (offTurn ? !hasEnoughReactionPoints(actor, cost) : !hasEnoughActionPoints(actor, cost))) return;

  const result = await item.roll();
  if (item.type === 'weapon' && (!result || result.reloaded)) return;
  await actor.update(offTurn ? spendReactionPoints(actor, cost) : spendActionPoints(actor, cost));
  if (offTurn && cost) {
    ui.notifications.info(game.i18n.format('SKSK.Action.ReactionRpSpent', { cost }));
  }

  // item.roll() (above) already posted its own chat card before AP/RP was
  // spent, so Reflexe's own FP trigger (which can only be checked once
  // it's actually deducted) gets a small chat card of its own instead,
  // only when it actually fires.
  const reflexGrant = await checkReflexActionTrigger(actor);
  if (reflexGrant) await postActionChatCard(actor, game.i18n.localize('SKSK.Action.Use'), null, 0, formatSkillFpGrantLine(reflexGrant));
}

/**
 * Roll a generic Item's own "Use" action - see documents/item.mjs#roll,
 * which routes every item.type "item" roll here (whether triggered via
 * the Actions tab's "Use" button - see useItem above - or by clicking the
 * item directly, e.g. in the Items tab).
 *
 * A non-Usable item (see data/item.mjs#prepareDerivedData's own isUsable -
 * Consumable, or Equippable+Equipped+Enchanted; an equipped item with no
 * enchantment has only passive Active Effects, nothing to actively Use)
 * just posts its own description (plus its own enchantment description,
 * if enchanted) with no further consequence - AP cost, Charges, Manakern's
 * own FP grant, and the optional roll below are all Usable-only.
 *
 * A Usable item pays its own useApCost (if any); consumes one charge if
 * Charges are enabled (computed together with the Consumable quantity
 * consequence in ONE combined update - a Consumable item's charges
 * reaching 0 also consumes one unit of its own quantity and resets charges
 * back to max, mirroring the separate updateItem hook in sksk.mjs, but
 * computed eagerly here instead of relying on that hook's own subsequent,
 * un-awaitable update, so the Roll-Card below can correctly report the
 * resulting quantity/charges without racing it) or, without Charges
 * enabled, consumes one unit of quantity directly if Consumable; then
 * rolls its own optional dice roll, if enabled.
 * @param {Item} item
 * @return {Promise<ChatMessage>}
 */
export async function rollItemUsage(item) {
  const actor = item.actor;
  const system = item.system;
  // A talisman casts its stored spell instead (helpers/talismans.mjs).
  if (actor && item.getFlag('sksk', 'talisman')) {
    const { useTalisman } = await import('./talismans.mjs');
    return useTalisman(item);
  }
  const parts = [formatRollCardHeading(item.name)];

  const descriptionHTML = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
    system.description ?? '', { relativeTo: item, secrets: item.isOwner }
  );
  const enchantmentHTML = system.enchanted
    ? await foundry.applications.ux.TextEditor.implementation.enrichHTML(
        system.enchantmentDescription ?? '', { relativeTo: item, secrets: item.isOwner }
      )
    : '';

  if (!system.isUsable) {
    parts.push(`<div class="sksk-roll-description">${descriptionHTML}</div>`);
    if (enchantmentHTML) parts.push(`<div class="sksk-roll-description">${enchantmentHTML}</div>`);
    return postItemUsageCard(actor, item, parts);
  }

  // Outside the actor's own turn, Using this item is paid from RP instead
  // of AP - system.useRpCost if explicitly set (0 = "not set"), otherwise
  // mirroring useApCost 1:1.
  const offTurn = actor && !isActorsOwnTurn(actor);
  // Inventarmeister (system.itemUseFree): using an item costs no AP/RP.
  const itemUseFree = (actor?.system?.itemUseFree ?? 0) > 0;
  const apCost = itemUseFree ? 0 : (system.useApCost ?? 0);
  const rpCost = offTurn ? (itemUseFree ? 0 : ((system.useRpCost ?? 0) > 0 ? system.useRpCost : apCost)) : 0;
  if (actor && (offTurn ? !hasEnoughReactionPoints(actor, rpCost) : !hasEnoughActionPoints(actor, apCost))) return;

  // Using food eats it and using a water container drinks from it - neither is simply used up.
  const food = !!actor && isSurvivalEnabled() && isFood(item);
  const water = !food && isWaterContainer(item);
  const provision = food || water;

  const usesCharges = system.charges?.enabled;
  const updates = {};
  let chargesAfterUse = null;
  let quantityDecreased = false;
  let remainingQuantity = system.quantity;

  if (usesCharges) {
    chargesAfterUse = Math.max(0, system.charges.value - 1);
    updates['system.charges.value'] = chargesAfterUse;
    if (chargesAfterUse === 0 && system.consumable && !provision) {
      remainingQuantity = Math.max(0, system.quantity - 1);
      updates['system.quantity'] = remainingQuantity;
      updates['system.charges.value'] = remainingQuantity > 0 ? system.charges.max : 0;
      quantityDecreased = true;
    }
  } else if (system.consumable && !provision) {
    remainingQuantity = Math.max(0, system.quantity - 1);
    updates['system.quantity'] = remainingQuantity;
    quantityDecreased = true;
  }
  // Haltbarkeit (Durability) - Consumable items are exempt entirely (per
  // design; see data/item.mjs#durability), and the whole mechanic is a
  // no-op while switched off (see helpers/materials.mjs#isDurabilityEnabled).
  if (!system.consumable && isDurabilityEnabled()) {
    updates['system.durability.value'] = Math.max(0, system.durability.value - 1);
  }
  if (Object.keys(updates).length) await item.update(updates);
  if (food) await eatFromItem(actor, item);
  else if (water && actor && isSurvivalEnabled()) await drinkFromItem(actor, item);
  // Gutbeeren (helpers/survival.mjs).
  if (actor && item.getFlag('sksk', 'berry')) await eatBerry(actor);

  if (actor) {
    if (offTurn) { if (rpCost) await actor.update(spendReactionPoints(actor, rpCost)); }
    else if (apCost) await actor.update(spendActionPoints(actor, apCost));
  }

  // 2. Status line - what's happening to the item itself.
  let statusText;
  if (system.consumable) {
    if (quantityDecreased) {
      statusText = remainingQuantity > 0
        ? game.i18n.format('SKSK.ItemSheet.UseStatusConsumedWithRemaining', { quantity: remainingQuantity })
        : game.i18n.localize('SKSK.ItemSheet.UseStatusConsumed');
    } else {
      statusText = game.i18n.localize('SKSK.ItemSheet.UseStatusUsed');
    }
  } else {
    statusText = game.i18n.localize('SKSK.ItemSheet.UseStatusEnchantmentActivated');
  }
  parts.push(`<div class="sksk-item-use-status-line">${statusText}</div>`);

  // 3. AP/RP cost, only when non-zero.
  if (offTurn && rpCost > 0) {
    parts.push(`<div class="sksk-roll-rp-cost"><strong>${game.i18n.localize('SKSK.Spell.RPCost')}:</strong> ${rpCost}</div>`);
  } else if (!offTurn && apCost > 0) {
    parts.push(`<div class="sksk-roll-ap-cost"><strong>${game.i18n.localize('SKSK.Spell.APCost')}:</strong> ${apCost}</div>`);
  }

  // 4. Charges, only when enabled.
  if (usesCharges && actor) {
    const key = chargesAfterUse > 0 ? 'SKSK.ItemSheet.ChargesRemaining' : 'SKSK.ItemSheet.ChargesDepleted';
    parts.push(`<div class="sksk-item-use-status-line">${game.i18n.format(key, { actor: actor.name, value: chargesAfterUse })}</div>`);
  }

  if (actor) {
    // Manakern's own flat FP grant (system.manaCoreFpGrant) - only for an
    // actual Use, matching its own hint text ("granted on each use").
    parts.push(formatSkillFpGrantLine(await grantFlatSkillFp(actor, 'manaCore', system.manaCoreFpGrant)));
    parts.push(formatSkillFpGrantLine(await checkReflexActionTrigger(actor)));
  }

  // 5-6. Description, then the enchantment's own description (if any).
  parts.push(`<div class="sksk-roll-description">${descriptionHTML}</div>`);
  if (enchantmentHTML) parts.push(`<div class="sksk-roll-description">${enchantmentHTML}</div>`);

  // 7. The optional roll.
  let roll = null;
  if (system.roll.enabled && system.formula) {
    const rollData = item.getRollData();
    roll = await new Roll(rollData.formula, rollData).evaluate();
    parts.push(await roll.render());
  }

  // 8. Barrier the item grants (data/item.mjs#barrierGrant): rolled here, the
  // "Barriere gewähren" button gives it to the target chosen on click.
  const barrier = await rollBarrierEntry(actor, system.barrierGrant, { name: item.name, origin: item.uuid });
  if (barrier) parts.push(barrier.html, renderApplyDamageButton(actor, [barrier.entry]));

  return postItemUsageCard(actor, item, parts, roll);
}

/**
 * Post a generic Item's own Roll-Card - own helper (rather than
 * postActionChatCard, which always builds its own heading from a plain
 * title string) since rollItemUsage already builds its full parts array,
 * heading included, itself.
 * @param {Actor|null} actor
 * @param {Item} item
 * @param {string[]} parts
 * @param {Roll|null} [roll]
 * @return {Promise<ChatMessage>}
 */
async function postItemUsageCard(actor, item, parts, roll = null) {
  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: item.name,
    content: `<div class="sksk-chat-card sksk-action-card">${parts.join('')}</div>`,
    rolls: roll ? [roll] : [],
  };
  ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
  return ChatMessage.create(messageData);
}

/**
 * Use Dodge: grants disadvantage on (1 + Reflexes skill level) attacks
 * against the actor until its next turn - a chat announcement only (no
 * automated attack-roll system exists yet to enforce it against). Costs a
 * flat 1 AP.
 * @param {Actor} actor
 * @return {Promise<ChatMessage|void>}
 */
export async function useDodge(actor) {
  // Outside the actor's own turn, Dodge is a flat 2 RP reaction instead of
  // its usual 1 AP.
  const offTurn = !isActorsOwnTurn(actor);
  const apCost = offTurn ? 0 : 1;
  const rpCost = offTurn ? 2 : 0;
  if (offTurn ? !hasEnoughReactionPoints(actor, rpCost) : !hasEnoughActionPoints(actor, apCost)) return;

  const count = 1 + getActorSkillLevel(actor, 'reflexes');
  await actor.update(offTurn ? spendReactionPoints(actor, rpCost) : spendActionPoints(actor, apCost));
  // The state the attacks against the actor are measured by (helpers/dodge.mjs): Nachteil for that many attacks, until its next turn.
  await placeDodgeEffect(actor, count);
  const fpGrant = await grantSkillUsageFp(actor, 'reflexes', 'dodgeUsed');

  const extraHTML = `<div class="sksk-roll-description">${game.i18n.format('SKSK.Action.DodgeCount', { count })}</div>`
    + formatSkillFpGrantLine(fpGrant) + formatSkillFpGrantLine(await checkReflexActionTrigger(actor));
  return postActionChatCard(actor, game.i18n.localize('SKSK.Action.Dodge'), null, apCost, extraHTML, null, rpCost);
}
