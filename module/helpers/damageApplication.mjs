import { applyTimeEffect, timeImmuneLine, timeEffectButtons, queueForCage, isTimeImmune } from './timeSpells.mjs';
import { cauterize, cauterWounds, shieldSwallows, noteFireTaken } from './fireSpells.mjs';
import { addEffectChanges } from './waterRules.mjs';
import { wallBetween } from './walls.mjs';
import { adjustHealing, entriesForCreature } from './deathRules.mjs';
import { isPainImmune, hexDice, recurseButtons } from './curses.mjs';
import { getActorCreatureCategories } from './weaponProperties.mjs';
import { cappedMana, gainedMana } from './deathRules.mjs';
import { offerProtection, rewardProtection, hasForeignGuardian, splitGuardable } from './guardAlly.mjs';
import { applyElementalDefense, getDurabilityAffectedArmor, getWornArmor, computeWeaponDamageReduction, computeMagicDamageReduction, computeSpellArmorClassBonus } from './defense.mjs';
import { offerManaBlock } from './martialSpells.mjs';
import { bloodDamage, offerBloodWard, bloodAfterDamage, prepareBloodEffect, isBloodless, gainBlood } from './bloodSpells.mjs';
import { isDurabilityEnabled } from './materials.mjs';
import {
  applyLifeChange, postCurseLine, negativeLifeOverflowHTML, getStatusStacks, setStatusStacks, increaseStatusStacks, getStatusEffectDefinitions, setRestrainedConfig,
  checkConcentration, damageDealtFrom, getStatusInstancesTotal, getAttackBlockingStatus, getStatusEffectName, isCycleInverted, isStatusBlocked,
} from './statusEffects.mjs';
import { grantSkillUsageFp, formatSkillFpGrantLine } from './skillFp.mjs';
import {
  resolveSpellStatusStacks, isSpellFoundryEffectActive, replaceElementPlaceholders, getSpellDurationMultiplier, getSpellSchool,
  computeDamageBonus,
} from './spells.mjs';
import { createVariantItem } from './spellVariants.mjs';
import { isSpellImmune, linkSpellEffects, endCharmLinks } from './spellLinks.mjs';
import { needsSpellLink } from './spellLinkRules.mjs';
import { casterValue, wakeSleeper } from './spellSpecials.mjs';
import { evaluateResourceFormula } from './resourceDefinitions.mjs';
import { MAGIC_HOLD_STATUSES, applyMinimumDuration, reducedHealing } from './package11Rules.mjs';
import {
  ENTRY_FLAG_KEYS, pickFlags, getGiantSlayerFactor, isRendingTarget, isSiegeTarget, isSilverWeak, getEquippedArmorWithProperty, getEffectiveProperty,
} from './weaponProperties.mjs';
import { applyWounds, applyLightWound } from './wounds.mjs';
import { recordMark } from './marks.mjs';
import { applyTargetPlan } from './techniqueActions.mjs';
import { getElementalDeathChargeHeal } from './elementalChargeEffects.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { shareOf } from './ongoingRules.mjs';
import { getBarrierShields, setShieldAmounts, grantBarrier, rollAndGrantBarrier } from './barrier.mjs';
import { soakLayers, parseStatusBonus } from './lightRules.mjs';
import { offerDamageMitigation, classifyDamageKind } from './damageMitigation.mjs';
import { triggerResources } from './resourceTriggers.mjs';
import { runWoundBurst } from './woundBurst.mjs';
import { getRegenerationDieSizes } from './actions.mjs';
import { rollRetaliation, retaliationSaves, retaliationKeysFor } from './retaliation.mjs';
import { scaleChanges, parseOverchargeChanges } from './earthRules.mjs';
import { investitureThorns } from './earthSpells.mjs';
import { renderOnHitSaveHTML } from './weaponAttack.mjs';
import { spreadPestilence } from './pestilence.mjs';
import { tryLifeSave, offerLifeSaveAbility } from './lifeSave.mjs';
import { getFateBattleFactor } from './fateBattle.mjs';
import { isPatronEnemy, getPatronElements } from './patronEnemies.mjs';
import { isSpellNegated } from './spellNegation.mjs';
import { getSkillStacks, getActorSkillLevel, isActorSkillUnlocked, isElementImmune } from './skills.mjs';
import { POISON_CHAIN } from './natureRules.mjs';
import { applyPoison, applyCoats, wasPoisoned, hitMana } from './natureSpells.mjs';
import { getActorSizeCategory, computeMovementSpeeds } from './movement.mjs';
import { getEquippedArmorSkillKeys } from './defense.mjs';
import { exceedsSize } from './spellActionRules.mjs';
import { getActorToken, measureTokenDistance } from './tokenDistance.mjs';
import { sendSpellEvent } from './spellEvents.mjs';
import { armorWardEffect } from './darkSpells.mjs';
import { immuneReplacement, parseSpec } from './stormRules.mjs';
import { applyTargetTraits } from './targetTraits.mjs';
import { stormKeyOf, stormShieldFilter, stormShieldTakes } from './stormShield.mjs';
import { isHarmfulSpell } from './stormRules.mjs';
import { parseSizeFactors } from './darkRules.mjs';
import { absorbBiteWithResource, applyBiteHit, recordHurtTypes } from './bloodAbilities.mjs';
import { rollAttackStatuses, applyStatusGains } from './attackStatus.mjs';
import { restoreConcealmentOnKill, isAssassinationKill } from './rogueAbilities.mjs';

/** Whether a kill-skill key is a weapon skill (not Kampfkunst) - the hit comes from a weapon attack. */
const isWeaponAttackSkill = key => !!key && key !== 'martialArts' && Object.hasOwn(CONFIG.SKSK.skills.weapons ?? {}, key);

/**
 * NPC-facing chat line per helpers/defense.mjs#applyElementalDefense
 * outcome - see applyResolvedDamageEntries below.
 */
const NPC_DAMAGE_OUTCOME_KEYS = {
  normal: 'SKSK.AttackRoll.NpcDamageNormal',
  resisted: 'SKSK.AttackRoll.NpcDamageResisted',
  weakened: 'SKSK.AttackRoll.NpcDamageWeakened',
  immune: 'SKSK.AttackRoll.NpcDamageImmune',
  absorbed: 'SKSK.AttackRoll.NpcDamageAbsorbed',
};

/**
 * Resolve the "defender" for an Angriffswurf-related chat-button click
 * (Evaluate Hit - see helpers/attackRolls.mjs#resolveHitEvaluationFromChat;
 * Apply Damage - see applyDamageFromChat below): the clicking user's first
 * target; a GM or Assistant GM with no target set can instead just have a
 * token selected on the canvas (of anyone's, not only their own), without
 * needing to formally target it; anyone else without a target falls back
 * to their own assigned character. Defined here (rather than in
 * attackRolls.mjs) purely to avoid a circular import - this module has no
 * dependency on attackRolls.mjs otherwise, and attackRolls.mjs imports this
 * function back from here.
 *
 * With the attack's own attacker given, a non-GM user who doesn't own that
 * attacker (an enemy's/another player's attack, not their own) is the one
 * the attack is being applied TO - so their own selected token / assigned
 * character wins over whatever they happen to have targeted (typically the
 * NEXT enemy they plan to hit), which only remains the fallback.
 * @param {Actor|null} [attacker]
 * @return {Actor|null}
 */
export function resolveClickDefender(attacker = null) {
  const targets = Array.from(game.user.targets ?? []);
  if (attacker && !game.user.isGM && !attacker.isOwner) {
    const controlled = canvas.tokens?.controlled ?? [];
    const own = controlled.find(token => token.actor?.isOwner)?.actor ?? game.user.character;
    if (own) return own;
  }
  const controlled = game.user.isGM ? (canvas.tokens?.controlled ?? []) : [];
  return targets[0]?.actor ?? controlled[0]?.actor ?? game.user.character ?? null;
}

/**
 * Resolve the actor that rolls for itself on a self-service chat button
 * (a saving throw - see helpers/spell-rolls.mjs#rollSavingThrowFromChat/
 * rollSpellEffectSaveFromChat): unlike resolveClickDefender above, the
 * user's own TARGET is never the answer here (a player targeting an enemy
 * must not roll the enemy's save). Preference: the user's currently
 * selected token's actor (what a GM without any assigned character relies
 * on), then their own assigned character, then - a GM only - their first
 * target, as a last resort.
 * @return {Actor|null}
 */
export function resolveClickRoller() {
  const controlled = canvas.tokens?.controlled ?? [];
  const selected = controlled.find(token => token.actor?.isOwner)?.actor;
  if (selected) return selected;
  if (game.user.character) return game.user.character;
  return game.user.isGM ? (Array.from(game.user.targets ?? [])[0]?.actor ?? null) : null;
}

/**
 * Sum a list of {damageType, amount} entries sharing the same damageType
 * into one - e.g. a weapon's base damage plus its own Brutality bonus
 * damage (same type) become a single Apply-Damage entry, while a spell's
 * Fire+Cold damage stay separate. Entries with a non-positive amount are
 * dropped entirely. An entry flagged ignoresBarrier (a Weapon/Spell with its
 * own "ignores Barrier" switch - see applyResolvedDamageEntries) only merges
 * with others carrying the same flag, so the flag survives the merge.
 * @param {Array<{damageType: string, amount: number, ignoresBarrier?: boolean}>} entries
 * @return {Array<{damageType: string, amount: number, ignoresBarrier?: boolean}>}
 */
export function mergeDamageEntries(entries) {
  const totals = new Map();
  for (const entry of entries) {
    const { damageType, amount, ignoresBarrier, barrier, school, drainPercent, fpGroup, negativeLifeShare, manaShare, drainMana, concentration, near, healCut, undeadHeal, weaknessPerStack, targetAcShare, statusBonus, traits, stormKey } = entry;
    // Dark magic: hits that inflict Wounds, only some creatures, size factors, what a kill brings.
    const dark = Object.fromEntries(['inflict', 'onlyCategories', 'sizeFactors', 'killFp', 'fireKey', 'pureHeal', 'coat', 'vsPoisoned', 'manaGain',
      // Bard songs and spells: the die of a heal, what a creature under another spell takes on top, dearer revival.
      'healDie', 'consume', 'reviveSurcharge',
      // Rüstungsschlag: the share of the AC without what magic adds.
      'acShareWithoutMagic',
      // Blutmagie (helpers/bloodSpells.mjs#bloodDamage).
      'needsBlood', 'onlyWounded', 'woundSteps', 'woundBonus',
      // Longinuus (rules.immuneSwap).
      'immuneSwap',
      // Zerspringen: more against inorganic creatures.
      'inorganicFactor',
      // Dämonische Magie: maximum Life taken with the damage, the weakest of several Resistances, double against undead.
      'maxLifeCurse', 'resistTypes', 'undeadDouble']
      .filter(name => entry[name]).map(name => [name, entry[name]]));
    if (!(amount > 0)) continue;
    // Weapon property flags (see helpers/weaponProperties.mjs) only merge with
    // entries carrying the same ones.
    const flags = pickFlags(entry);
    // A Barrier grant (damageType "barrier", see helpers/barrier.mjs) only
    // merges with another one of the same kind and duration.
    const { biteResource } = entry;
    const key = `${damageType}|${ignoresBarrier ? 1 : 0}|${barrier ? JSON.stringify(barrier) : ''}|${ENTRY_FLAG_KEYS.filter(k => flags[k]).join(',')}|${school ?? ''}|${drainPercent ?? 0}|${fpGroup ?? ''}|${biteResource ?? ''}|${negativeLifeShare ?? 0}|${manaShare ?? 0}|${drainMana ? 1 : 0}|${concentration ? JSON.stringify(concentration) : ''}|${near ? JSON.stringify(near) : ''}|${healCut ?? 0}|${undeadHeal ?? 0}|${weaknessPerStack ?? 0}|${targetAcShare ?? 0}|${statusBonus ?? ''}|${JSON.stringify(dark)}|${traits?.name ?? ''}|${stormKey ?? ''}`;
    const existing = totals.get(key) ?? { damageType, amount: 0, ...(ignoresBarrier ? { ignoresBarrier: true } : {}), ...(barrier ? { barrier } : {}), ...(school ? { school } : {}), ...(drainPercent ? { drainPercent } : {}), ...(fpGroup ? { fpGroup } : {}), ...(biteResource ? { biteResource } : {}), ...(negativeLifeShare ? { negativeLifeShare } : {}), ...(manaShare ? { manaShare } : {}), ...(drainMana ? { drainMana: true } : {}), ...(concentration ? { concentration } : {}), ...(near ? { near } : {}), ...(healCut ? { healCut } : {}), ...(undeadHeal ? { undeadHeal } : {}), ...(weaknessPerStack ? { weaknessPerStack } : {}), ...(targetAcShare ? { targetAcShare } : {}), ...(statusBonus ? { statusBonus } : {}), ...(traits ? { traits } : {}), ...(stormKey ? { stormKey } : {}), ...dark, ...flags };
    existing.amount += amount;
    totals.set(key, existing);
  }
  return [...totals.values()];
}

/**
 * Copy a consumed "effect"/"attackTarget" Technique's own linked
 * ActiveEffect (see data/technique.mjs#effectId, created via helpers/
 * technique-rolls.mjs#ensureLinkedEffect) - which stays on the granting
 * actor, always disabled, purely as a template - onto the resolved
 * defender as a fresh, enabled ActiveEffect, leaving that template
 * untouched for the next time this Technique gets primed. A no-op
 * (returns "") if the granting Item or its own template effect can no
 * longer be found.
 * @param {string} itemUuid
 * @param {string} effectId
 * @param {Actor} defender
 * @return {Promise<string>}
 */
async function applyTechniqueEffectToTarget(itemUuid, effectId, defender) {
  const item = itemUuid ? await fromUuid(itemUuid) : null;
  const template = item?.actor?.effects.get(effectId);
  if (!template) return '';

  const effectData = template.toObject();
  delete effectData._id;
  effectData.disabled = false;
  effectData.origin = item.uuid;
  // Nothing is created for an immune defender.
  const created = await defender.createEmbeddedDocuments('ActiveEffect', [effectData]);
  const key = created?.length ? 'SKSK.Technique.EffectApplied' : 'SKSK.Spell.EffectImmune';

  return `<div class="sksk-roll-line">${game.i18n.format(key, { name: item.name, target: defender.name })}</div>`;
}

/**
 * Apply every effect an "effect"-category Technique carries (see
 * data/technique.mjs#effectId/effectStatusEffects, both may be set at
 * once) to a resolved defender - the freeform linked ActiveEffect (if any,
 * see applyTechniqueEffectToTarget above) and every predefined status
 * effect entry (via helpers/statusEffects.mjs#increaseStatusStacks). Shared
 * by both delivery paths: the plain "Apply Damage"/"Apply Effect" button
 * below (no saving throw configured) and helpers/technique-rolls.mjs#
 * rollTechniqueEffectSaveFromChat (saving throw configured, only called
 * here on a failed save). A no-op (returns "") if the Item can no longer
 * be found.
 * @param {string} itemUuid
 * @param {Actor} defender
 * @return {Promise<string>}
 */
export async function applyTechniqueEffectBundle(itemUuid, defender) {
  // Several Techniques can have gone into one attack (helpers/technique-rolls.mjs#getTechniqueEffectPayload).
  const uuids = String(itemUuid ?? '').split(',').filter(Boolean);
  if (uuids.length > 1) {
    let html = '';
    for (const uuid of uuids) html += await applyTechniqueEffectBundle(uuid, defender);
    return html;
  }
  const item = itemUuid ? await fromUuid(itemUuid) : null;
  if (!item) return '';

  const lines = [];
  if (item.system.effectId) {
    const line = await applyTechniqueEffectToTarget(itemUuid, item.system.effectId, defender);
    if (line) lines.push(line);
  }
  for (const entry of item.system.effectStatusEffects ?? []) {
    if (!entry.statusId) continue;
    // A Wound rolls its own damage (helpers/wounds.mjs) instead of stacking.
    if (entry.statusId === 'wound') {
      lines.push(await applyWounds(defender, entry.stacks ?? 1));
      continue;
    }
    const def = getStatusEffectDefinitions().find(d => d.id === entry.statusId);
    if (isStatusBlocked(defender, entry.statusId)) {
      lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.StatusEffect.StatusImmune', { name: defender.name, status: def?.name ?? entry.statusId })}</div>`);
      continue;
    }
    await increaseStatusStacks(defender, entry.statusId, entry.stacks ?? 1);
    lines.push(`<div class="sksk-roll-line sksk-roll-status-effect">${game.i18n.format('SKSK.Technique.StatusEffectApplied', { name: def?.name ?? entry.statusId, target: defender.name })}</div>`);
  }
  await recordMark(item, defender);
  lines.push(...await applyTargetPlan(item, defender));
  // Barrier the Technique grants whoever its effect(s) land on.
  if (item.system.barrierGrant?.formula) {
    lines.push(await rollAndGrantBarrier(defender, item.actor, item.system.barrierGrant, { name: item.name, origin: item.uuid }));
  }
  return lines.join('');
}

/** Springender Ton: the armor protects less for a while (adds up, the newest cast sets the time) and wears down. */
async function applyArmorMalus(item, caster, defender) {
  const rules = item.system.rules;
  const old = defender.effects.filter(effect => effect.getFlag('sksk', 'armorMalus') === item.name);
  const total = rules.armorMalus + old.reduce((sum, effect) => sum + (Number(effect.getFlag('sksk', 'armorMalusValue')) || 0), 0);
  if (old.length) await defender.deleteEmbeddedDocuments('ActiveEffect', old.map(effect => effect.id));
  const factor = (item.system.metaDurationMultiplier ?? 1) * getSpellDurationMultiplier(caster, getSpellSchool(item.system));
  const rounds = Math.max(1, Math.floor((rules.armorMalusRounds || 1) * factor + 1e-9));
  await defender.createEmbeddedDocuments('ActiveEffect', [{
    name: game.i18n.format('SKSK.Song.ArmorMalusName', { name: item.name, total }), img: item.img, origin: item.uuid,
    duration: { value: rounds, units: 'rounds' }, flags: { sksk: { armorMalus: item.name, armorMalusValue: total } },
    system: { changes: [{ key: 'system.armorAcMalus', type: 'add', value: String(total), phase: 'initial', priority: 20 }] },
  }]);
  const lines = [`<div class="sksk-roll-line">${game.i18n.format('SKSK.Song.ArmorMalus', { name: foundry.utils.escapeHTML(defender.name), total, rounds })}</div>`];
  const armor = rules.durabilityByScaling && caster && isDurabilityEnabled() ? getWornArmor(defender) : null;
  const scaling = armor && item.system.damages?.[0] ? computeDamageBonus(item.system.damages[0], caster, item.system) : 0;
  if (scaling > 0) {
    await armor.update({ 'system.durability.value': Math.max(0, armor.system.durability.value - scaling) });
    lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Song.ArmorDamaged', { armor: foundry.utils.escapeHTML(armor.name), amount: scaling })}</div>`);
  }
  return lines;
}

/**
 * Apply every "attack"/"save"/"unconditional"-triggered status/Foundry
 * effect entry a Spell carries (see data/spell.mjs#statusEffects/
 * foundryEffects) that matches the given group to a resolved defender -
 * predefined status effects via helpers/statusEffects.mjs#
 * increaseStatusStacks, freeform Active Effects by copying each entry's own
 * linked template (see helpers/spell-rolls.mjs#ensureLinkedSpellEffect,
 * same bind-then-copy pattern as applyTechniqueEffectToTarget above) onto
 * the defender. Shared by helpers/spell-rolls.mjs#applySpellEffectFromChat
 * (group "attack"/"unconditional", its own dedicated "Effekt anwenden"
 * button) and #rollSpellEffectSaveFromChat (group "save", keyed additionally
 * by savingThrowIndex - only called there on a failed save). A no-op
 * (returns "") if the Item can no longer be found.
 * @param {string} itemUuid
 * @param {"attack"|"save"|"unconditional"} group
 * @param {number|null} savingThrowIndex   Only meaningful for group "save" -
 *   which specific saving throw's own effect entries to apply (entries for
 *   any OTHER saving throw index are left alone).
 * @param {Actor} defender
 * @param {number} [extraCostTier=0]   The extra-cost tier paid at cast time
 *   - gates entries bound to a step and adds step-granted stacks (see
 *   helpers/spells.mjs#resolveSpellStatusStacks).
 * @param {number[]} [extraCostCounts=[]]
 * @param {number[]} [variants=[]]   The active variant indexes of the cast.
 * @param {string|null} [element=null]   The element of the cast (see
 *   data/spell.mjs#elementChoice): "{element}"/"{elementLabel}" in a Foundry
 *   effect's name and in the key/value of each of its changes are replaced
 *   by it on the copy that lands on the defender.
 * @return {Promise<string>}
 */
export async function applySpellEffectGroup(itemUuid, group, savingThrowIndex, defender, extraCostTier = 0, extraCostCounts = [], element = null, variants = [], { casterUuid = null, cauter = null, song = null } = {}) {
  const realItem = itemUuid ? await fromUuid(itemUuid) : null;
  if (!realItem) return '';
  // The cast's active Varianten (helpers/spellVariants.mjs) may have added
  // status effects - read the spell as it was cast.
  const item = createVariantItem(realItem, variants);

  // A blank/null savingThrowIndex on the entry itself defaults to 0 - see
  // helpers/spell-rolls.mjs#renderSpellEffectParts's own identical fallback
  // (and its comment) for why: a <select> with only one saving throw shows
  // it pre-selected via plain browser default, which never fires a "change"
  // event on its own, so the field can stay unset in storage.
  const matches = (entry) => entry.trigger === group && (!['save', 'saveSuccess'].includes(group) || (entry.savingThrowIndex ?? 0) === savingThrowIndex);
  const lines = [];
  const rules = item.system.rules ?? {};
  if (isSpellImmune(defender, item.name)
    || (rules.immuneElement && isElementImmune(defender, rules.immuneElement))) {
    return `<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.EffectImmune', { name: item.name, target: defender.name })}</div>`;
  }
  // Zeitmagie: an immune creature, and one in a Zeitkäfig, where everything waits (helpers/timeSpells.mjs).
  const untouched = timeImmuneLine(item, defender);
  if (untouched) return untouched;
  // Sturmschild: the effects of a harmful fire, air or storm spell do not reach its wearer.
  // (What casters put on themselves with a spell of their own passes.)
  if (realItem.actor?.uuid !== defender.uuid && isHarmfulSpell(item.system) && [...(item.system.statusEffects ?? []), ...(item.system.foundryEffects ?? [])].some(matches)) {
    const taken = await stormShieldTakes(defender, stormKeyOf(item));
    if (taken.swallowed) return taken.line;
  }
  if (rules.needsBlood && isBloodless(defender)) {
    // Only where this group had something to put on - the ongoing effects say it themselves (helpers/ongoing.mjs).
    if (![...(item.system.statusEffects ?? []), ...(item.system.foundryEffects ?? [])].some(matches)) return '';
    return `<div class="sksk-roll-line">${game.i18n.format('SKSK.Blood.NoEffect', { name: foundry.utils.escapeHTML(defender.name) })}</div>`;
  }
  const lifeMaxBefore = defender.system.life?.max ?? 0;
  const kept = await queueForCage(defender, { kind: 'spell', args: [itemUuid, group, savingThrowIndex, extraCostTier, extraCostCounts, element, variants, { casterUuid, song }] });
  if (kept) return kept;
  // What the spell put on the creature, to take it back later (helpers/spellLinks.mjs).
  const linked = { effects: [], statuses: [], casterUuid };
  for (const [index, entry] of (item.system.statusEffects ?? []).entries()) {
    if (!matches(entry) || !entry.statusId) continue;
    let stacks = resolveSpellStatusStacks(item.system, index, extraCostTier, extraCostCounts);
    // Drachenbrecher: as many Wounds as the caster's skill level.
    if (stacks !== null && entry.stacksFormula && realItem.actor) {
      const factor = parseSizeFactors(rules.sizeFactors)[getActorSizeCategory(defender)] ?? 1;
      stacks = Math.max(0, Math.floor(evaluateResourceFormula(entry.stacksFormula, realItem.actor) * factor));
    }
    if (stacks === null || stacks <= 0) continue;
    // Too big to be knocked prone and the like.
    if (entry.maxSize && exceedsSize(getActorSizeCategory(defender), entry.maxSize, realItem.actor ? getActorSizeCategory(realItem.actor) : 'medium')) {
      lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.TooBig', { name: defender.name, status: getStatusEffectDefinitions().find(d => d.id === entry.statusId)?.name ?? entry.statusId })}</div>`);
      continue;
    }
    // A Wound rolls its own damage (helpers/wounds.mjs) instead of stacking.
    if (entry.statusId === 'wound') {
      lines.push(await applyWounds(defender, stacks));
      // Blutdorn, Innblutstachel: Blutpunkte for the caster per Wound.
      if (rules.bpPerWound > 0) lines.push(await gainBlood(realItem.actor, rules.bpPerWound * stacks));
      continue;
    }
    // A cauterized Wound takes half the fire damage of this cast (helpers/fireSpells.mjs).
    if (entry.statusId === 'cauterization') {
      const type = (item.system.damages ?? []).some(damage => damage.damageType === 'acid') ? 'acid' : 'fire';
      lines.push(await cauterize(defender, { key: cauter ? `${itemUuid}|${cauter.cast}` : '', rolled: cauter?.rolled ?? 0, type, wounds: stacks * cauterWounds(item) }));
      continue;
    }
    // Dominante Immunität: magic cannot hold the creature.
    if ((defender.system.magicHoldImmunity && MAGIC_HOLD_STATUSES.includes(entry.statusId)) || isStatusBlocked(defender, entry.statusId)) {
      const held = getStatusEffectDefinitions().find(d => d.id === entry.statusId)?.name ?? entry.statusId;
      lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.StatusEffect.StatusImmune', { name: defender.name, status: held })}</div>`);
      continue;
    }
    // A poison of a spell (Naturmagie) moves weaker ones up; a cloud has to be breathed (helpers/natureSpells.mjs).
    if (rules.poison && POISON_CHAIN.includes(entry.statusId)) {
      lines.push(...await applyPoison(defender, entry.statusId, stacks, { cloud: true, key: String(cauter?.cast ?? '').split('-')[0] }));
      continue;
    }
    await increaseStatusStacks(defender, entry.statusId, stacks);
    linked.statuses.push({ id: entry.statusId, stacks });
    // Festhalten: the DC to get free comes from the spell, worked out for its caster.
    if (entry.statusId === 'restrained' && item.system.restrainedEscapeDc) {
      const dc = evaluateResourceFormula(item.system.restrainedEscapeDc, realItem.actor);
      if (dc > 0) await setRestrainedConfig(defender, restraintOf(item, realItem, dc));
    }
    const def = getStatusEffectDefinitions().find(d => d.id === entry.statusId);
    lines.push(`<div class="sksk-roll-line sksk-roll-status-effect">${game.i18n.format('SKSK.Spell.StatusEffectApplied', { name: def?.name ?? entry.statusId, target: defender.name })}${stacks > 1 ? ` (×${stacks})` : ''}</div>`);
  }
  // The effects picked at the cast (helpers/martialSpells.mjs#chooseSpellEffects), and what they push out: an effect of an
  // exclusive group takes the place of any other one of it (one fist, one shape).
  const chosenEffects = realItem.getFlag?.('sksk', 'effectChoice') ?? [];
  const puts = (entry, index) => matches(entry) && !!entry.effectId && isSpellFoundryEffectActive(item.system, index, extraCostTier)
    && (!(entry.choiceGroup > 0) || chosenEffects.includes(index));
  const groups = new Set((item.system.foundryEffects ?? []).map((entry, index) => (puts(entry, index)
    ? item.effects.get(entry.effectId)?.flags?.sksk?.exclusive : null)).filter(Boolean));
  if (groups.size) {
    const old = defender.effects.filter(effect => groups.has(effect.flags?.sksk?.exclusive)).map(effect => effect.id);
    if (old.length) await defender.deleteEmbeddedDocuments('ActiveEffect', old);
  }
  for (const [index, entry] of (item.system.foundryEffects ?? []).entries()) {
    if (!puts(entry, index)) continue;
    const template = item.effects.get(entry.effectId) ?? item.actor?.effects.get(entry.effectId);
    if (!template) continue;
    // Schwere and Gravitationsreduktion: two effects that end each other.
    const cancels = template.flags?.sksk?.cancels;
    if (cancels) {
      const old = defender.effects.filter(effect => effect.flags?.sksk?.gravity === cancels).map(effect => effect.id);
      if (old.length) {
        await defender.deleteEmbeddedDocuments('ActiveEffect', old);
        lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Space.Cancelled', { name: defender.name })}</div>`);
        continue;
      }
    }
    const effectData = template.toObject();
    delete effectData._id;
    effectData.disabled = false;
    effectData.origin = item.uuid;
    // An effect of a song is taken back by it (helpers/songs.mjs).
    if (song) foundry.utils.setProperty(effectData, 'flags.sksk.song', song);
    // Gesang der Schnelligkeit: no new ways of movement.
    if (rules.ownSpeedsOnly && effectData.system?.changes) {
      const speeds = computeMovementSpeeds(defender);
      effectData.system.changes = effectData.system.changes.filter(change => {
        const key = /^system\.movementBonus\.(\w+)$/.exec(change.key)?.[1];
        return !key || (speeds[key] ?? 0) > 0;
      });
    }
    // "{formula}" in a value is worked out for the caster at the moment the effect is put on (Kriegsschrei: "{ceil(@lvl / 4)}").
    for (const change of effectData.system?.changes ?? []) {
      if (realItem.actor && typeof change.value === 'string' && change.value.includes('{')) {
        change.value = change.value.replace(/\{([^}]+)\}/g, (match, formula) => String(evaluateResourceFormula(formula, realItem.actor)));
      }
    }
    // Verlängere/Transzendiere (helpers/metamagic.mjs): a longer duration.
    // ... and the caster's own duration factor (Active Effect keys
    // system.spellDurationMultiplier...) for this spell's school.
    const durationFactor = (item.system.metaDurationMultiplier ?? 1)
      * getSpellDurationMultiplier(realItem.actor, getSpellSchool(item.system));
    if (durationFactor !== 1 && effectData.duration?.value) {
      effectData.duration.value = Math.max(1, Math.floor(effectData.duration.value * durationFactor + 1e-9));
    }
    if (element) {
      effectData.name = replaceElementPlaceholders(effectData.name, element);
      for (const change of effectData.changes ?? []) {
        change.key = replaceElementPlaceholders(change.key, element);
        change.value = replaceElementPlaceholders(change.value, element);
      }
    }
    // Nachhallende Stimme: an effect with a duration lasts at least that many rounds.
    effectData.duration = applyMinimumDuration(effectData.duration, realItem.actor?.system?.spellMinDurationRounds?.[getSpellSchool(item.system)]);
    // Dominante Immunität: a mental effect, or a spell's restraint/petrification, does not reach an immune creature.
    if ((item.system.mentalEffect && defender.system.mentalImmunity)
      || (defender.system.magicHoldImmunity && (effectData.statuses ?? []).some(status => MAGIC_HOLD_STATUSES.includes(status)))) {
      lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.EffectImmune', { name: entry.name || item.name, target: defender.name })}</div>`);
      continue;
    }
    // A spell's effect the caster puts on itself is magical (its weapon attacks count as magical for Körperlos etc.);
    // effects on others carry system.magicalAttacks by hand (a curse must not make the target's attacks magical).
    // A mere marker (it only offers an action, Erhitze Metall) is not such an effect.
    if (defender === realItem.actor && effectData.system?.changes && !effectData.flags?.sksk?.marker) {
      effectData.system.changes = [...effectData.system.changes, { key: 'system.magicalAttacks', type: 'add', value: 'true', phase: 'initial', priority: 20 }];
    }
    // Luftimmunität on a creature that has it already becomes absorption.
    if (rules.upgradeImmunity) {
      for (const change of effectData.system?.changes ?? []) {
        const element = /^system\.skillLevelBonus\.(\w+)Immunity$/.exec(change.key)?.[1];
        if (element && isActorSkillUnlocked(defender, `${element}Immunity`)) change.key = `system.skillLevelBonus.${element}Absorption`;
      }
    }
    // Schwächendes Licht: so many d20 of the creature have Nachteil (helpers/lightSpells.mjs counts them).
    // Only on what the save puts on, not on the marker of the caster.
    if (rules.d20Charges && entry.trigger === 'save') {
      const cap = realItem.getFlag('sksk', 'chargeCap') || Infinity;
      const charges = Math.min(cap, Math.floor(evaluateResourceFormula(rules.d20Charges, realItem.actor)));
      if (charges > 0) {
        effectData.name = `${effectData.name} (${charges})`;
        foundry.utils.setProperty(effectData, 'flags.sksk.d20Charges', charges);
      }
    }
    // "Wasser sammeln": further values the cast adds to the effect.
    const extraChanges = parseOverchargeChanges(rules.effectChanges);
    if (extraChanges.length) {
      effectData.system ??= {};
      effectData.system.changes = addEffectChanges(effectData.system.changes, extraChanges);
    }
    // Windschild, Felsschild: the protection is double on a creature in simple clothing or none; Überladungen raise it.
    const perOvercharge = parseOverchargeChanges(rules.overchargeChanges);
    const double = !!rules.doubleUnarmored && !getEquippedArmorSkillKeys(defender).some(key => key !== 'shield');
    if ((perOvercharge.length || double) && effectData.system?.changes) {
      effectData.system.changes = scaleChanges(effectData.system.changes, { overcharge: cauter?.overcharge ?? 0, perOvercharge, double });
    }
    // Spells of one group do not stack (the element shields): the new one takes the place of the others.
    if (rules.shieldGroup) {
      const old = defender.effects.filter(effect => {
        if (!effect.origin) return false;
        try {
          return fromUuidSync(effect.origin)?.system?.rules?.shieldGroup === rules.shieldGroup;
        } catch {
          return false;
        }
      }).map(effect => effect.id);
      if (old.length) await defender.deleteEmbeddedDocuments('ActiveEffect', old);
    }
    // Unheilige Rüstung: what it gives depends on the armor of the creature.
    if (rules.armorWard) armorWardEffect(effectData, defender);
    // Spiegelbild: the duplicates and their AC/MR, worked out for the caster.
    if (rules.mirrorCount > 0) {
      const value = casterValue(rules.mirrorValue, realItem.actor) + rules.mirrorBonus;
      foundry.utils.setProperty(effectData, 'flags.sksk.mirror', { count: rules.mirrorCount, ac: value, mr: value });
      const old = defender.effects.filter(effect => effect.getFlag('sksk', 'mirror')).map(effect => effect.id);
      if (old.length) await defender.deleteEmbeddedDocuments('ActiveEffect', old);
    }
    // Nickerchen: who still sleeps after the minutes gets a Pause.
    if (rules.napMinutes > 0) {
      foundry.utils.setProperty(effectData, 'flags.sksk.nap', { itemUuid: item.uuid, name: item.name, at: game.time.worldTime, minutes: rules.napMinutes, uses: rules.napUses });
    }
    // Haste and slow end or exclude each other and may wait for the next turn.
    if (effectData.flags?.sksk?.time) {
      const speed = await applyTimeEffect(item, defender, effectData);
      lines.push(...speed.lines);
      if (!speed.create) continue;
    }
    prepareBloodEffect(item, defender, effectData);
    const created = await defender.createEmbeddedDocuments('ActiveEffect', [effectData]);
    if (created?.length) {
      linked.effects.push(...created.map(effect => effect.id));
      lines.push(timeEffectButtons(defender, effectData));
    }
    if (!created?.length) {
      lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.EffectImmune', { name: entry.name || item.name, target: defender.name })}</div>`);
      continue;
    }
    // A restraint carried by the effect itself gets the spell's escape DC as well.
    if ((effectData.statuses ?? []).includes('restrained') && item.system.restrainedEscapeDc) {
      const dc = evaluateResourceFormula(item.system.restrainedEscapeDc, realItem.actor);
      if (dc > 0) await setRestrainedConfig(defender, restraintOf(item, realItem, dc));
    }
    lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.EffectApplied', { name: entry.name || item.name, target: defender.name })}</div>`);
  }
  if (group === 'save' && rules.armorMalus > 0) lines.push(...await applyArmorMalus(item, realItem.actor, defender));
  // Starkes Blut: the current Life rises with the maximum.
  const lifeRise = (defender.system.life?.max ?? 0) - lifeMaxBefore;
  if (rules.lifeWithMax && lifeRise > 0) await applyLifeChange(defender, lifeRise, { cost: true });
  if (needsSpellLink(item.system)) await linkSpellEffects(item, defender, linked);
  return lines.join('');
}

/** How a spell's restraint is escaped: the DC, for AP or at the start of the turn, and what holds. */
function restraintOf(item, realItem, dc) {
  const rules = item.system.rules ?? {};
  // "@damage" (Dornengestrüpp): the damage of the spell again, with what its caster adds to it now.
  let failFormula = rules.escapeFailDamage ?? '';
  const [first] = item.system.damages ?? [];
  if (failFormula.includes('@damage') && first) {
    const bonus = realItem.actor ? computeDamageBonus(first, realItem.actor, item.system) : 0;
    const again = bonus ? `${first.formula} + ${bonus}` : first.formula;
    failFormula = Roll.replaceFormulaData(failFormula.replace('@damage', again), realItem.actor?.getRollData() ?? {}, { missing: '0' });
  }
  return {
    dc, timing: rules.escapeApCost > 0 ? 'apCost' : 'start', apCost: rules.escapeApCost ?? 0,
    source: {
      itemUuid: realItem.uuid, casterUuid: realItem.actor?.uuid ?? null,
      failFormula, failType: rules.escapeFailType ?? '', endsConstruct: !!rules.escapeEndsConstruct,
    },
  };
}

/**
 * Render a "Schaden anwenden" (Apply Damage) button for one or more
 * already-rolled damage amounts (see rollWeaponItem/rollMartialArtsAttack/
 * renderDamageRoll/rollCriticalBonusDamage) - clicking it (see
 * applyDamageFromChat) resolves a defender the same way Evaluate Hit does
 * (helpers/attackRolls.mjs#resolveClickDefender), applies each entry
 * through Resistance/Weakness/Immunity/Absorption (see helpers/
 * defense.mjs#applyElementalDefense), nets them into one Life/Negative
 * Life update, and grants Kill FP to killSkillKey (if given and the
 * defender dies) - kept separate from Evaluate Hit so the GM can check the
 * hit/crit outcome first and only commit the Life change when ready. A
 * no-op (renders nothing) if every entry is non-positive.
 * @param {Actor|null} attacker
 * @param {Array<{damageType: string, amount: number}>} damageEntries
 * @param {string|null} [killSkillKey]   The attacker's own skill to credit
 *   a Kill to, if this ends up being the killing blow - null for sources
 *   with no configured "kill" rate (currently only weapon-category skills
 *   have one - see apps/skill-usage-fp-config.mjs).
 * @param {{itemUuid: string}|null} [techniqueEffect]   A consumed "effect"/
 *   "attackTarget" Technique's own payload (see helpers/technique-rolls.mjs#
 *   getTechniqueEffectPayload) - null whenever that Technique's own saving
 *   throw is enabled instead (see helpers/technique-rolls.mjs#
 *   renderTechniqueSavingThrowHTML, rendered as its own separate button in
 *   that case). When given, this button still renders (labelled "Apply
 *   Effect" instead) even if every damage entry is non-positive, so a
 *   damage-less target-effect Technique still gets a button to hang its own
 *   application off of; applyDamageFromChat then applies that Technique's
 *   own effect(s) unconditionally via applyTechniqueEffectBundle above.
 * @param {"armorClass"|"magicResistance"|null} [attackComparison]   Marks
 *   these entries as an Angriffswurf's OWN damage (as opposed to a saving-
 *   throw/unconditional one) - applyDamageFromChat then looks up whether
 *   that attack was already manually evaluated against the resolved
 *   defender as a miss, to deal a spell's half damage instead (see
 *   helpers/attackRolls.mjs#recordHitEvaluation).
 * @param {number} [wounds=0]   How many Wounds a hit with this attack also
 *   inflicts (a weapon with the "Verwundend" property - see helpers/actions.mjs
 *   #rollWeaponItem and helpers/wounds.mjs#applyWounds): applied together with
 *   the damage, i.e. only for a hit.
 * @return {string}
 */
export function renderApplyDamageButton(attacker, damageEntries, killSkillKey = null, techniqueEffect = null, attackComparison = null, wounds = 0, saveIndex = null, defenderUuid = null) {
  const entries = mergeDamageEntries(damageEntries);
  if (!entries.length && !techniqueEffect && !wounds) return '';
  const payload = encodeURIComponent(JSON.stringify(entries));
  const techniqueAttrs = (techniqueEffect ? ` data-technique-item-uuid="${techniqueEffect.itemUuid}"` : '')
    + (attackComparison ? ` data-attack-comparison="${attackComparison}"` : '')
    + (wounds ? ` data-wounds="${wounds}"` : '')
    + (saveIndex !== null ? ` data-save-index="${saveIndex}"` : '')
    + (defenderUuid ? ` data-defender-uuid="${defenderUuid}"` : '');
  const label = entries.length && entries.every(entry => entry.damageType === 'kill')
    ? game.i18n.localize('SKSK.WeaponAttack.KillButton')
    : entries.length && entries.every(entry => entry.damageType === 'barrier')
    ? game.i18n.localize('SKSK.Barrier.ApplyButton')
    : entries.length && entries.every(entry => entry.damageType === 'manaRestore')
    ? game.i18n.localize('SKSK.ManaRestore.ApplyButton')
    : entries.length && entries.every(entry => entry.pureHeal)
    ? game.i18n.localize('SKSK.Nature.HealButton')
    : entries.length
    ? game.i18n.localize('SKSK.AttackRoll.ApplyDamage')
    : game.i18n.localize('SKSK.Technique.ApplyEffect');
  return `<button type="button" class="sksk-apply-damage" data-action="applyDamage"
    data-attacker-uuid="${attacker?.uuid ?? ''}" data-damage-entries="${payload}" data-kill-skill="${killSkillKey ?? ''}"${techniqueAttrs}>
    ${label}
  </button>`;
}

/**
 * The shared core of "Apply Damage"/"Apply Effect" (see
 * renderApplyDamageButton above and applyDamageFromChat below): runs each
 * carried {damageType, amount} entry through helpers/defense.mjs#
 * applyElementalDefense, drains the defender's Barrier with the resulting
 * damage first (unless an entry is flagged ignoresBarrier - see the Barrier
 * block inside), nets what is left (damage negative, healing
 * positive) into one applyLifeChange call, applies a linked Technique
 * effect bundle if any (applyTechniqueEffectBundle above), and grants
 * every FP trigger a real click of the button would - "<type>Resistance"'s
 * "damageTaken" per entry that actually dealt damage, Healer's own
 * "healedCreature" to the ATTACKER for any entry Absorption converted into
 * healing instead, and - if this leaves the defender's Life AND Negative
 * Life both at their own floor (Life 0, Negative Life 0, "true death" - see
 * helpers/statusEffects.mjs#applyLifeChange) and it wasn't ALREADY true
 * beforehand (so re-applying damage to an already-dead target, e.g.
 * overkill, never grants Kill FP a second time) - a Kill FP to the
 * attacker for killSkillKey, plus (if the attacker is currently Concealed -
 * Attentat/Assassination) an additional "assassinationKill" FP to their
 * Attentat skill. Also wears down the defender's own Durability, same as
 * ever (see helpers/materials.mjs#isDurabilityEnabled) - once per call,
 * regardless of how many entries it carries (a single hit, not one tick
 * per entry), uniformly for every damage source that funnels through here
 * (weapon/Martial Arts attacks, spells, techniques).
 *
 * Doesn't post any chat message itself, nor resolve the defender - the
 * caller (a manual "Apply Damage" button click below, or
 * helpers/attackRolls.mjs#autoResolveAttackForTargets) decides both.
 * @param {Actor} defender
 * @param {Actor|null} attacker
 * @param {Array<{damageType: string, amount: number}>} entries
 * @param {string|null} killSkillKey   The attacker's own skill to credit a
 *   Kill to, if this ends up being the killing blow - null for sources with
 *   no configured "kill" rate.
 * @param {string|null} [techniqueItemUuid]   A consumed "effect"/
 *   "attackTarget" Technique's own payload (see renderApplyDamageButton's
 *   own techniqueEffect param) - applied unconditionally alongside the
 *   damage entries above, same as a real button click always has.
 * @param {number} [wounds=0]   Wounds the hit also inflicts (see
 *   renderApplyDamageButton's own wounds param).
 * @param {{noSpecials?: boolean, noMitigation?: boolean, attackKind?: string}} [options]
 *   noSpecials: skip the armor properties that hit back at the attacker
 *   (Stachlig, Reflektierend) - set for that retaliation damage itself.
 *   noMitigation: don't offer the defender's damage mitigation (retaliation,
 *   manual damage that is no attack). attackKind: the kind of attack (see
 *   helpers/abilityTriggers.mjs#ATTACK_KINDS) if the caller knows it, else it is
 *   derived from the entries and killSkillKey (helpers/damageMitigation.mjs).
 * @return {Promise<{lines: string[]}>}
 */
/** The metres between the tokens of two actors, or null without both on the scene. */
export function actorDistance(actorA, actorB) {
  const tokenA = actorA ? getActorToken(actorA) : null;
  const tokenB = actorB ? getActorToken(actorB) : null;
  return tokenA && tokenB ? measureTokenDistance(tokenA, tokenB) : null;
}

/** An entry with what depends on the target worked out: close to the caster, its Armor Class, a status it has. */
function nearEntry(entry, defender) {
  const { near, targetAcShare, statusBonus, sizeFactors, inorganicFactor, ...rest } = entry;
  if (!near && !targetAcShare && !statusBonus && !sizeFactors && !inorganicFactor) return entry;
  // Zerspringen: stone, crystal and metal are hurt more.
  if (inorganicFactor && (defender.system.inorganic ?? 0) > 0) rest.amount = Math.floor(rest.amount * inorganicFactor);
  // Dunkelspeerregen, Drachenbrecher: large targets are hit more than once.
  const size = sizeFactors?.[getActorSizeCategory(defender)];
  if (size) rest.amount = Math.floor(rest.amount * size);
  if (near) {
    const metres = actorDistance(fromUuidSync(near.casterUuid), defender);
    if (metres !== null && metres <= near.metres) rest.amount += near.bonus;
  }
  if (targetAcShare) {
    const magic = rest.acShareWithoutMagic ? computeSpellArmorClassBonus(defender) : 0;
    rest.amount += Math.floor(Math.max(0, (defender.system.armorClass ?? 0) - magic) * targetAcShare / 100);
  }
  const status = parseStatusBonus(statusBonus);
  // Has the status at all: getStatusInstancesTotal only sums values (Wounds) and is 0 for "restrained".
  if (status && defender.statuses?.has(status.status)) rest.amount = Math.floor(rest.amount * (100 + status.percent) / 100);
  return rest;
}

export async function applyResolvedDamageEntries(defender, attacker, entries, killSkillKey, techniqueItemUuid = null, wounds = 0, options = {}) {
  // Temporalimmunität: nothing of time magic. Zeitkäfig: what would happen waits (helpers/timeSpells.mjs).
  if (isTimeImmune(defender)) entries = entries.filter(entry => entry.school !== 'time');
  const kept = await queueForCage(defender, { kind: 'damage', attackerUuid: attacker?.uuid ?? null, entries, killSkillKey, technique: techniqueItemUuid, wounds, options });
  if (kept) return { lines: [kept], damageDealt: 0 };
  // Dualfokus: nobody else can heal the creature - what would heal or refill it from outside is dropped.
  const outsideHealShut = (Number(defender.system.selfHealOnly) || 0) > 0 && !!attacker && attacker !== defender;
  if (outsideHealShut) entries = entries.filter(entry => !['negativeLife', 'hitDice'].includes(entry.damageType));
  // Whether the defender already suffered Wounds before this hit (the Blutvortex burst asks).
  const woundedBefore = getStatusInstancesTotal(defender, 'wound') > 0;
  const woundingHit = wounds > 0;
  // A "hitDice" entry (a heal of hit dice, e.g. Seelenenergie): the defender's own Regeneration dice are rolled.
  const hitDiceLines = [];
  // Lied der Linderung (system.healExtraDice): a heal rolled with dice gets so many more of them.
  const extraHealDice = Number(defender.system.healExtraDice) || 0;
  if (extraHealDice > 0 && entries.some(entry => entry.healDie)) {
    const healed = [];
    for (const entry of entries) {
      if (!entry.healDie) {
        healed.push(entry);
        continue;
      }
      const roll = await new Roll(`${extraHealDice}d${entry.healDie}`).evaluate();
      hitDiceLines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Song.ExtraHealDice', { formula: roll.formula, total: roll.total })}</div>`);
      healed.push({ ...entry, amount: entry.amount + roll.total });
    }
    entries = healed;
  }
  // Überhitzte Vorstellung: a creature under the named spell takes more, that spell ends and the caster heals.
  for (const [index, entry] of entries.entries()) {
    if (!entry.consume) continue;
    const found = defender.effects.filter(effect => effect.getFlag('sksk', 'ongoing')?.name === entry.consume.spell);
    if (!found.length) continue;
    const roll = await new Roll(entry.consume.dice).evaluate();
    entries = entries.map((other, at) => (at === index ? { ...other, amount: other.amount + roll.total } : other));
    await defender.deleteEmbeddedDocuments('ActiveEffect', found.map(effect => effect.id));
    hitDiceLines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Song.Consumed', { name: entry.consume.spell, total: roll.total })}</div>`);
    if (entry.consume.heal > 0 && attacker?.isOwner) {
      const { lifeDelta } = await applyLifeChange(attacker, entry.consume.heal);
      hitDiceLines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Song.CasterHealed', { name: foundry.utils.escapeHTML(attacker.name), amount: lifeDelta })}</div>`);
    }
  }
  // A heal of an element (Naturmagie) is no damage: nothing that answers damage sees it (handled below).
  const pureHeals = entries.filter(entry => entry.pureHeal);
  // A coating without damage of its own only marks the hit; extra damage against the poisoned counts for those only.
  const coatMarks = entries.filter(entry => entry.damageType === 'coat');
  entries = entries.filter(entry => !entry.pureHeal && entry.damageType !== 'coat'
    && (!entry.vsPoisoned || wasPoisoned(defender, entry.vsPoisoned)));
  // Lufthammer: more damage on a target close to the caster.
  entries = entries.map(entry => nearEntry(entry, defender));
  // Granitwaffe: its extra blunt damage counts only against heavy armour.
  const heavy = getEquippedArmorSkillKeys(defender).includes('heavyArmor');
  entries = entries.filter(entry => !entry.heavyOnly || heavy);
  // Blutmagie: the blood of the creature, its Wounds so far, what a Blood-rage adds to a weapon hit.
  const blood = bloodDamage(defender, attacker, entries, {
    woundValue: getStatusInstancesTotal(defender, 'wound'),
    weaponHit: !options.noSpecials && !options.noMitigation && (options.attackKind ?? classifyDamageKind(entries, killSkillKey)) !== 'spell' && (killSkillKey === 'martialArts' || isWeaponAttackSkill(killSkillKey)),
  });
  entries = blood.entries;
  wounds += blood.wounds;
  // Death spells (helpers/deathRules.mjs): what the creature is decides what reaches it.
  const deathLines = [];
  const creature = getActorCreatureCategories(defender);
  const reached = entriesForCreature(entries, { categories: creature, painImmune: isPainImmune(defender), waterBeing: isActorSkillUnlocked(defender, 'waterAbsorption') });
  entries = reached.entries;
  if (reached.spared) {
    deathLines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.DeathSpell.Unaffected', { name: foundry.utils.escapeHTML(defender.name) })}</div>`);
  }
  // Nekrotischer Puls: the undead are healed by a multiple instead.
  let undeadHealing = 0;
  if (creature.has('undead')) {
    for (const entry of entries.filter(entry => entry.undeadHeal > 0)) undeadHealing += entry.amount * entry.undeadHeal;
    entries = entries.filter(entry => !(entry.undeadHeal > 0));
  }
  // Hexfluch: extra necrotic damage on a hit of the curser or a Death spell.
  const hex = !options.noSpecials && (entries.length || !pureHeals.length) ? hexDice(defender, attacker, entries, killSkillKey) : '';
  if (hex) {
    const roll = await new Roll(hex).evaluate();
    entries = [...entries, { damageType: 'death', amount: roll.total, school: 'death' }];
    deathLines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Curse.HexDamage', { dice: hex })}</div>`, await roll.render());
  }
  if (entries.some(entry => entry.damageType === 'hitDice' || entry.damageType === 'negativeLife')) {
    const resolved = [];
    for (const entry of entries) {
      if (entry.damageType === 'negativeLife') {
        // A heal of Negative Life: it refills the buffer up to its maximum.
        const buffer = defender.system.negativeLife;
        // Heilungsreduzierung and Verfall also reach the healing of Negative Life.
        const healing = adjustHealing(defender.system, entry.amount);
        if (healing.harms && healing.amount) {
          await applyLifeChange(defender, -healing.amount, { cost: true });
          await postCurseLine(defender, 'HealingHarms', { amount: healing.amount });
          continue;
        }
        const healed = Math.max(0, Math.min(buffer.max, buffer.value + healing.amount) - buffer.value);
        if (healed > 0) await defender.update({ 'system.negativeLife.value': buffer.value + healed });
        hitDiceLines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.ResourceUse.NegativeLifeHealed', { name: defender.name, amount: healed })}</div>`);
        continue;
      }
      if (entry.damageType !== 'hitDice') {
        resolved.push(entry);
        continue;
      }
      const sizes = getRegenerationDieSizes(defender);
      const formula = (sizes.length ? sizes : [6]).map(size => `${entry.amount}d${size}`).join(' + ');
      const roll = await new Roll(formula).evaluate();
      hitDiceLines.push(await roll.render());
      resolved.push({ damageType: 'life', amount: roll.total });
    }
    entries = resolved;
  }
  // Melodie des Friedens: who is under it harms nobody (itself aside), whatever the damage comes from.
  const pacifiedLines = [];
  if (attacker && attacker !== defender && getAttackBlockingStatus(attacker)) {
    const { damage, rest } = splitGuardable(entries);
    if (damage.length || wounds) {
      entries = rest;
      wounds = 0;
      techniqueItemUuid = null;
      pacifiedLines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.AreaStatus.NoDamage', {
        name: foundry.utils.escapeHTML(attacker.name), status: getStatusEffectName(getAttackBlockingStatus(attacker)),
      })}</div>`);
    }
  }
  // Mana burn (Magiebrecher): a weapon / Martial Arts hit burns Mana of the target and adds that much Aether damage.
  const burnLines = [];
  if (!options.noSpecials && attacker && attacker !== defender && killSkillKey && (attacker.system.manaBurnLevelDivisor ?? 0) > 0
    && (options.attackKind ?? classifyDamageKind(entries, killSkillKey)) !== 'spell'
    && entries.some(entry => !['barrier', 'manaRestore', 'manaLoss', 'kill', 'hitDice', 'negativeLife', 'life'].includes(entry.damageType) && entry.amount > 0)) {
    const burned = Math.min(Math.ceil((attacker.system.resources?.level?.value ?? 0) / attacker.system.manaBurnLevelDivisor), Math.max(0, defender.system.mana?.value ?? 0));
    if (burned > 0) {
      await defender.update({ 'system.mana.value': defender.system.mana.value - burned });
      entries = [...entries, { damageType: 'aether', amount: burned, manaBurn: true }];
      burnLines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.ManaBurn.Burned', { name: foundry.utils.escapeHTML(defender.name), amount: burned })}</div>`);
    }
  }
  // Damage mitigation (a "mitigate" ability of the defender): reduces the raw
  // entries before durability, Resistance and Barrier. Damage averted
  // completely also averts the wounds and the technique effect of that hit.
  const mitigationLines = [];
  // Pff, Reaktionen: no reactions (also no Schaden blocken) against this attacker.
  const reactionsAllowed = !options.noMitigation && !(Number(attacker?.system?.noReactionsTriggered) > 0);
  // Beschützer (helpers/guardAlly.mjs): an ally takes the damage and the Wounds of this hit instead.
  const protectionLines = [];
  let protection = null;
  if (reactionsAllowed && !options.guarded) {
    protection = await offerProtection({ defender, attacker, entries, kind: options.attackKind ?? classifyDamageKind(entries, killSkillKey) });
  }
  if (protection) {
    protectionLines.push(`<div class="sksk-roll-line"><strong>${game.i18n.format('SKSK.Protect.Taken', {
      guardian: foundry.utils.escapeHTML(protection.guardian.name), ally: foundry.utils.escapeHTML(defender.name),
      name: foundry.utils.escapeHTML(protection.ability.name), amount: protection.amount,
    })}</strong></div>`, ...protection.paid);
    const taken = await applyResolvedDamageEntries(protection.guardian, attacker, protection.damage, killSkillKey, null, wounds, { ...options, guarded: true });
    protectionLines.push(...taken.lines, ...await rewardProtection(protection, defender, attacker));
    entries = protection.rest;
    wounds = 0;
  }
  if (reactionsAllowed && !protection) {
    const mitigated = await offerDamageMitigation({
      defender, attacker, entries, kind: options.attackKind ?? classifyDamageKind(entries, killSkillKey),
    });
    if (mitigated.lines.length) {
      entries = mitigated.entries;
      mitigationLines.push(...mitigated.lines);
      if (mitigated.negatedAll) {
        wounds = 0;
        techniqueItemUuid = null;
      }
    }
  }

  // Antikes Blut: what would arrive heals instead, and nothing else of the hit happens.
  if (reactionsAllowed && !protection && attacker !== defender) {
    const ward = await offerBloodWard(defender, entries);
    if (ward) return { lines: [...pacifiedLines, ...burnLines, ...mitigationLines, ward], damageDealt: 0 };
  }

  // A pure Barrier grant is not a hit - armor durability only suffers from damage.
  // Zerschmetternd (Shattering): such a weapon deals five times the durability
  // damage to the armor/shield of its target.
  const durabilityLoss = entries.some(entry => entry.shattering) ? 5 : 1;
  if (isDurabilityEnabled() && entries.some(entry => !['barrier', 'manaRestore', 'manaLoss', 'kill'].includes(entry.damageType))) {
    for (const armorItem of getDurabilityAffectedArmor(defender)) {
      await armorItem.update({ 'system.durability.value': Math.max(0, armorItem.system.durability.value - durabilityLoss) });
    }
  }

  // Barrier shields Life: every damage entry runs into the defender's Barrier first
  // (with the Barrier's own Resistance/Weakness/Immunity), only what it couldn't
  // absorb reaches the creature's defenses and Life - unless the entry is flagged
  // ignoresBarrier (a Weapon/Spell with that switch on), which skips it. The ATTACKER's own barrierDamageBonus (percent, Active-Effect
  // target) makes its damage drain Barrier faster: each point of damage
  // costs (1 + bonus/100) Barrier points, rounded up per entry.
  // barrierDamageBonusByType adds to it for entries of that damage type.
  const barrierFactorFor = (damageType) => 1 + Math.max(0, (attacker?.system.barrierDamageBonus ?? 0) + (attacker?.system.barrierDamageBonusByType?.[damageType] ?? 0)) / 100;
  // Schlacht des Schicksals: a critical hit between the two parties of it counts this many times, after everything else.
  const fateFactor = options.critical ? getFateBattleFactor(attacker, defender) : 1;
  // Zyklus umkehren: damage heals and healing harms - no Barrier in the way, no statuses or Wounds from the hit.
  const inverted = isCycleInverted(defender);
  // A Barrier has the defenses of whoever granted it and stands in front of the creature's own.
  const shields = inverted ? [] : await getBarrierShields(defender);
  const shieldStart = shields.reduce((sum, layer) => sum + layer.amount, 0);
  let shieldBlocked = false;
  let barrierAbsorbed = 0;
  let healTotal = 0;
  let drained = 0;
  let lifeDamage = 0;
  // Damage that also takes maximum Life (helpers/demonSpells.mjs), noted until the Life is written.
  const lifeCurses = [];
  const lines = [...pacifiedLines, ...protectionLines, ...deathLines, ...hitDiceLines, ...burnLines, ...mitigationLines];
  const barrierGrants = entries.filter(entry => entry.damageType === 'barrier');
  const manaRestores = entries.filter(entry => entry.damageType === 'manaRestore');
  // What else the damage takes: Negative Life and Mana, as shares of what reaches the Life, or Mana loss of its own.
  let negativeLifeLoss = 0;
  let manaLoss = 0;
  let manaDrained = 0;
  // Profane / Ätzende Waffe: what a hit inflicts besides its damage.
  const inflicted = [];
  const takeMana = (amount, drain) => {
    manaLoss += amount;
    if (drain) manaDrained += amount;
  };
  for (const entry of entries.filter(entry => entry.damageType === 'manaLoss')) takeMana(entry.amount, entry.drainMana);
  // It never harms: an immunity to its element and a Barrier stop it, resistances and weaknesses do not change it.
  for (const entry of pureHeals.filter(entry => entry.amount > 0)) {
    const type = game.i18n.localize(CONFIG.SKSK.damageTypes[entry.damageType] ?? entry.damageType);
    const name = foundry.utils.escapeHTML(defender.name);
    if (applyElementalDefense(defender, entry.damageType, entry.amount).outcome === 'immune') {
      lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Nature.HealImmune', { name, type })}</div>`);
      continue;
    }
    let amount = entry.amount;
    if (!entry.ignoresBarrier && shields.some(layer => layer.amount > 0)) {
      const soaked = soakLayers(shields, entry.damageType, amount, 1, 1, false);
      barrierAbsorbed += soaked.absorbed;
      shieldBlocked ||= soaked.blocked;
      amount = Math.ceil(soaked.left);
    }
    if (amount <= 0) continue;
    healTotal += amount;
    lines.push(`<div class="sksk-roll-line">${game.i18n.format(defender.type === 'npc' ? 'SKSK.Nature.NpcHealed' : 'SKSK.Nature.Healed', { name, type, amount })}</div>`);
    if (attacker) lines.push(formatSkillFpGrantLine(await grantSkillUsageFp(attacker, 'healer', 'healedCreature', amount)));
  }
  // A "kill" entry (Herzschuss): the target dies - Life and Negative Life are set to 0.
  // Instant death does nothing to a creature immune to it (Untoter), except from Life magic.
  // Dem Tod trotzen: an instant death can be answered with the ability - the creature then falls to 1 Life.
  // Undead and constructs do not die instantly to a Death spell.
  const lifeless = creature.has('undead') || creature.has('construct');
  if (!defender.system.instantDeathImmunity && entries.some(entry => entry.damageType === 'kill' && !(entry.school === 'death' && lifeless))) {
    await offerLifeSaveAbility(defender);
    if (defender.system.instantDeathImmunity && defender.system.life.value > 1) await defender.update({ 'system.life.value': 1 });
  }
  const instantDeathImmune = !!defender.system.instantDeathImmunity;
  const unharmed = entry => (instantDeathImmune && entry.school !== 'life') || (entry.school === 'death' && lifeless);
  const kills = entries.filter(entry => entry.damageType === 'kill' && !unharmed(entry));
  // Tod: who dies takes no damage on top.
  if (kills.length) entries = entries.filter(entry => !entry.skipIfKilled);
  if (entries.some(entry => entry.damageType === 'kill' && unharmed(entry))) {
    lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.WeaponAttack.KillImmune', { name: defender.name })}</div>`);
  }
  // Weapon property notes (Riesenfäller, Abreißend) and the damage a
  // Reflektierend item reflects back - see helpers/weaponProperties.mjs.
  const propertyNotes = new Set();
  const reflectEntries = [];
  // The flat reduction of the defender's armor skills (weapon / Kampfkunst damage) and of magic (spells, magical weapons): one pool
  // each per call, i.e. once per attack - the first damage entry takes it first, what is left goes to the next. Manual damage and
  // retaliation (noMitigation) are never reduced. It comes off before Resistance (helpers/defense.mjs#applyElementalDefense).
  const reductionBudgets = options.noMitigation
    ? { weapon: { remaining: 0, total: 0 }, magic: { remaining: 0, total: 0 } }
    : (() => {
      const weapon = computeWeaponDamageReduction(defender);
      const magic = computeMagicDamageReduction(defender);
      return { weapon: { remaining: weapon, total: weapon }, magic: { remaining: magic, total: magic } };
    })();
  // The damage types a spell actually dealt, for attackStatus rules of the kind "spellDamage".
  const spellDamageTypes = new Set();
  // The damage types that got through (they can stop a regeneration).
  const hurtTypes = new Set();
  // Feuerschild: the fire of a weaker spell does nothing and feeds the shield.
  const weakFire = entries.find(entry => entry.damageType === 'fire' && entry.spellLevel > 0);
  if (weakFire && await shieldSwallows(defender, weakFire.spellLevel)) {
    entries = entries.filter(entry => !(entry.damageType === 'fire' && entry.spellLevel > 0));
    lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Fire.ShieldSwallowed', { name: foundry.utils.escapeHTML(defender.name) })}</div>`);
  }
  // Sturmschild: what fire, air and storm spells do to the wearer is swallowed and feeds the shield.
  const swallowed = await stormShieldFilter(defender, entries);
  entries = swallowed.entries;
  lines.push(...swallowed.lines);
  // Metal armour and good grounding (helpers/targetTraits.mjs).
  const traits = await applyTargetTraits(defender, entries);
  entries = traits.entries;
  lines.push(...traits.lines);
  // Longinuus: immune to some of its elements, the others deal other dice instead of their own.
  const swapping = entries.filter(entry => entry.immuneSwap);
  if (swapping.length) {
    const immune = type => ['immune', 'absorbed'].includes(applyElementalDefense(defender, type, 1000, attacker).outcome);
    const { entries: left, swapped } = immuneReplacement(swapping, immune, parseSpec(swapping[0].immuneSwap));
    if (swapped) {
      const amounts = new Map();
      for (const entry of left) amounts.set(entry, (await new Roll(swapped).evaluate()).total);
      entries = entries.filter(entry => !entry.immuneSwap || left.includes(entry))
        .map(entry => (amounts.has(entry) ? { ...entry, amount: amounts.get(entry) } : entry));
      lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Storm.ImmuneSwap', { formula: swapped })}</div>`);
    }
  }
  // Wasserwand: fire that passes through it is halved (not the ticks of after-effects).
  if (attacker && !options.noMitigation && entries.some(entry => entry.damageType === 'fire') && wallBetween(attacker, defender)) {
    entries = entries.map(entry => (entry.damageType === 'fire' ? { ...entry, amount: Math.ceil(entry.amount / 2) } : entry));
    lines.push(`<div class="sksk-roll-line">${game.i18n.localize('SKSK.Water.WallFire')}</div>`);
  }
  // What the fire of each cast did here (cauterized Wounds are measured by it).
  const fireTaken = new Map();
  // Patronsfeinde: Kampf der Ketzerei (double damage, Patron element damage on a weakness becomes aether) and Inquisition.
  const enemyOfAttacker = !!attacker && isPatronEnemy(attacker, defender);
  const heresyElements = (attacker?.system?.patronWeaknessToAether ?? 0) > 0 ? getPatronElements(attacker) : [];
  const heresyNotes = new Set();
  for (const entry of entries.filter(entry => !['barrier', 'manaRestore', 'manaLoss', 'kill'].includes(entry.damageType))) {
    const { damageType, ignoresBarrier } = entry;
    const lifeBefore = lifeDamage;
    let amount = entry.amount;
    // A bite takes the resource of a bitten vampire first (helpers/bloodAbilities.mjs).
    if (entry.bite) {
      const absorbed = await absorbBiteWithResource(defender, entry);
      amount = absorbed.amount;
      lines.push(...absorbed.lines);
    }
    // Riesenfäller (Giant Slayer): extra damage by the target's size category.
    if (entry.giantSlayer) {
      const factor = getGiantSlayerFactor(defender);
      if (factor > 1) {
        amount = Math.floor(amount * factor);
        propertyNotes.add(game.i18n.format('SKSK.WeaponProperty.GiantSlayerBonus', { percent: Math.round((factor - 1) * 100) }));
      }
    }
    // Abreißend (Rending): double damage to constructs, undead and objects.
    if (entry.rending && isRendingTarget(defender)) {
      amount *= 2;
      propertyNotes.add(game.i18n.localize('SKSK.WeaponProperty.RendingDouble'));
    }
    // Festungsbrecher: constructs and objects; on top of Abreißend.
    if (attacker?.system?.siegeBreaker?.factor > 0 && isSiegeTarget(defender)) {
      const siege = attacker.system.siegeBreaker;
      const boosted = siege.boostedFactor > 0 && (killSkillKey === 'martialArts' || (!!siege.school && entry.school === siege.school));
      const factor = boosted ? siege.boostedFactor : siege.factor;
      amount = Math.floor(amount * factor);
      propertyNotes.add(game.i18n.format('SKSK.WeaponProperty.SiegeBreaker', { factor }));
    }
    // Versilbert (Silvered): +100% damage to creatures weak to silver.
    if (entry.silvered && isSilverWeak(defender)) {
      // Tagläufer: the resistance of a skill lowers the extra damage of silver (10% per level).
      const silverSkill = defender.system.silverResistanceSkill;
      const silverResistance = silverSkill ? Math.min(10, getActorSkillLevel(defender, silverSkill)) : 0;
      amount = Math.floor(amount * (2 - silverResistance / 10));
      propertyNotes.add(game.i18n.localize('SKSK.WeaponProperty.SilveredDouble'));
    }
    if (enemyOfAttacker && entry.enemyDouble) {
      amount *= 2;
      heresyNotes.add(game.i18n.localize('SKSK.Patron.InquisitionDouble'));
    }
    const enemyFactor = enemyOfAttacker ? (attacker.system.patronEnemyDamageMultiplier ?? 1) : 1;
    if (enemyFactor !== 1) {
      amount = Math.floor(amount * enemyFactor);
      heresyNotes.add(game.i18n.format('SKSK.Patron.EnemyDamage', { factor: enemyFactor }));
    }
    // After every bonus: the Patron element on a creature weak to it turns into aether damage, the weakness included.
    const weakness = heresyElements.includes(damageType) && !defender.system.ignoreWeaknesses && !(defender.system.weaknessIgnored?.[damageType] > 0)
      ? getSkillStacks(defender, `${damageType}Weakness`) : 0;
    // Magiestörend (Antimagic): double damage to Barrier.
    const entryBarrierFactor = barrierFactorFor(damageType) * (entry.antimagic ? 2 : 1);
    // A weapon or Martial Arts hit is non-magical unless the attacker has a magical effect on it (system.magicalAttacks);
    // spells (reflectable entries) and manual damage (no weapon skill) are magical.
    const nonMagical = !!killSkillKey && !entry.reflectable && !entry.magical && !attacker?.system?.magicalAttacks;
    let budget = nonMagical ? reductionBudgets.weapon : reductionBudgets.magic;
    // What the damage did counts for drain, reflection, statuses and FP - also the part a Barrier took.
    const countDamage = (dealt) => {
      if (entry.drainPercent > 0) drained += Math.floor(dealt * entry.drainPercent / 100);
      if (entry.reflectable && !inverted) reflectEntries.push({ damageType, amount: dealt });
      if (!killSkillKey && (entry.reflectable || entry.school)) spellDamageTypes.add(damageType);
      hurtTypes.add(damageType);
      if (entry.silvered) hurtTypes.add('silvered');
    };
    const grantResistanceFp = async (dealt) => {
      if (inverted) return;
      lines.push(formatSkillFpGrantLine(await grantSkillUsageFp(defender, `${damageType}Resistance`, 'damageTaken', dealt)));
    };
    let soakedDamage = 0;
    // A Barrier takes every damage type it is not immune to - also what would heal the creature behind it, which
    // gets no healing while the Barrier holds. Only what gets through is measured by the creature's own defenses.
    if (!ignoresBarrier && shields.some(layer => layer.amount > 0) && amount > 0) {
      // The flat reduction of armor / magic comes off first, as without such a Barrier (what would heal is not reduced).
      const heals = applyElementalDefense(defender, damageType, amount, attacker, { nonMagical }).healing;
      if (!heals && damageType !== 'aether' && budget.remaining > 0) {
        const used = Math.min(budget.remaining, amount);
        budget.remaining -= used;
        amount -= used;
      }
      budget = null;
      // Schlacht des Schicksals counts against the Barrier too.
      const factor = heals ? 1 : fateFactor;
      const soaked = soakLayers(shields, damageType, amount * factor, entryBarrierFactor, entry.weaknessPerStack, nonMagical);
      barrierAbsorbed += soaked.absorbed;
      shieldBlocked ||= soaked.blocked;
      soakedDamage = heals ? 0 : soaked.absorbed;
      amount = Math.ceil(soaked.left / factor);
      if (amount <= 0) {
        if (soakedDamage > 0) {
          countDamage(soakedDamage);
          await grantResistanceFp(soakedDamage);
        }
        continue;
      }
    }
    // Beißender Nebel: the undead take it twice, whatever they resist or are immune to.
    const pierces = !!entry.undeadDouble && getActorCreatureCategories(defender).has('undead');
    if (pierces) amount *= 2;
    const defended = weakness > 0
      ? { amount: Math.floor(amount * (1 + weakness)), healing: false, outcome: 'weakened' }
      : applyElementalDefense(defender, damageType, amount, attacker, { nonMagical, reductionBudget: budget, weaknessPerStack: entry.weaknessPerStack, unresisted: !!entry.unresisted || pierces, ignoreImmunity: pierces, resistTypes: entry.resistTypes });
    // Longinuus: what would heal the creature does nothing.
    if (defended.healing && entry.noHeal) Object.assign(defended, { amount: 0, healing: false, outcome: 'immune' });
    if (weakness > 0) heresyNotes.add(game.i18n.localize('SKSK.Patron.WeaknessToAether'));
    const { healing, outcome } = defended;
    // Herkuläische Stärke: the damage of this attack counts twice.
    const adjusted = healing ? defended.amount : defended.amount * fateFactor * (entry.doubled ? 2 : 1);
    // Fire and acid with cauterized Wounds are noted per cast.
    if (entry.fireKey) fireTaken.set(entry.fireKey, (fireTaken.get(entry.fireKey) ?? 0) + (healing ? 0 : adjusted));
    const dealt = soakedDamage + (healing ? 0 : adjusted);
    if (dealt > 0) countDamage(dealt);
    if (entry.maxLifeCurse && !healing && adjusted > 0) lifeCurses.push({ curse: entry.maxLifeCurse, amount: adjusted });
    if (healing) healTotal += adjusted;
    else lifeDamage += adjusted;
    const reached = lifeDamage - lifeBefore;
    if (entry.inflict && reached > 0) inflicted.push({ kind: entry.inflict, reached });
    negativeLifeLoss += shareOf(reached, entry.negativeLifeShare);
    takeMana(shareOf(reached, entry.manaShare), entry.drainMana);
    const typeLabel = game.i18n.localize(CONFIG.SKSK.damageTypes[weakness > 0 ? 'aether' : damageType] ?? damageType);
    // NPCs report only the qualitative outcome (never the real amount), so
    // players can't reverse-engineer an NPC's exact Life/Resistance/
    // Weakness from the chat log - see helpers/defense.mjs#
    // applyElementalDefense's own outcome doc comment. Characters (the
    // party's own sheets, already fully visible to their players anyway)
    // keep the exact number.
    if (defender.type === 'npc') {
      const outcomeKey = NPC_DAMAGE_OUTCOME_KEYS[outcome];
      lines.push(`<div class="sksk-roll-line">${game.i18n.format(outcomeKey, { type: typeLabel })}</div>`);
    } else {
      const outcomeKey = healing ? 'SKSK.AttackRoll.DamageAbsorbedIntoHealing' : 'SKSK.AttackRoll.DamageApplied';
      lines.push(`<div class="sksk-roll-line">${game.i18n.format(outcomeKey, { type: typeLabel, amount: adjusted })}</div>`);
    }
    if (dealt > 0) await grantResistanceFp(dealt);
    if (healing && adjusted > 0 && attacker) {
      // Healer's own "healedCreature" FP trigger: the defender's Absorption
      // turned this entry into healing instead of damage - credited to
      // whoever caused it (the attacker), not the defender, scaled by the
      // healed amount.
      lines.push(formatSkillFpGrantLine(await grantSkillUsageFp(attacker, 'healer', 'healedCreature', adjusted)));
    }
  }

  for (const [key, amount] of fireTaken) await noteFireTaken(defender, key, amount);

  // What the armor / magic reduction took off (not shown for NPCs: it would reveal their defenses).
  if (defender.type !== 'npc') {
    for (const [kind, key] of [['weapon', 'SKSK.AttackRoll.WeaponReduction'], ['magic', 'SKSK.AttackRoll.MagicReduction']]) {
      const budget = reductionBudgets[kind];
      const used = budget.total - budget.remaining;
      if (used > 0) lines.push(`<div class="sksk-roll-line">${game.i18n.format(key, { amount: used })}</div>`);
    }
  }

  if (inverted) lines.push(`<div class="sksk-roll-line">${game.i18n.localize('SKSK.Cycle.Inverted')}</div>`);
  if (fateFactor > 1) lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Fate.BattleDamage', { factor: fateFactor })}</div>`);
  for (const note of propertyNotes) lines.push(`<div class="sksk-roll-line">${note}</div>`);
  // Not for NPC defenders: the lines would reveal their weaknesses.
  if (defender.type !== 'npc') for (const note of heresyNotes) lines.push(`<div class="sksk-roll-line">${note}</div>`);

  const shieldLeft = shields.reduce((sum, layer) => sum + layer.amount, 0);
  if (shieldBlocked) lines.push(`<div class="sksk-roll-line">${game.i18n.localize('SKSK.Light.BarrierBlocked')}</div>`);
  if (shieldLeft !== shieldStart) {
    await setShieldAmounts(defender, shields);
    // NPCs again report only the qualitative outcome, never the real amounts.
    lines.push(defender.type === 'npc'
      ? `<div class="sksk-roll-line">${game.i18n.localize('SKSK.AttackRoll.NpcBarrierAbsorbed')}</div>`
      : `<div class="sksk-roll-line">${game.i18n.format('SKSK.AttackRoll.BarrierAbsorbed', { amount: barrierAbsorbed, remaining: shieldLeft })}</div>`);
    if (shieldLeft === 0) {
      lines.push(`<div class="sksk-roll-line">${game.i18n.localize('SKSK.AttackRoll.BarrierBroken')}</div>`);
    }
  }

  // Barrier granted by the same source (a spell's/technique's Barrier entry).
  for (const grant of barrierGrants) {
    const { line } = await grantBarrier(defender, {
      amount: grant.amount, stackable: !!grant.barrier?.stackable, duration: grant.barrier ?? null,
      name: grant.barrier?.name ?? '', origin: grant.barrier?.origin ?? null, profile: grant.barrier?.profile ?? null,
    });
    if (line) lines.push(line);
  }

  // Mana restored by the same source (a spell's/ability's Mana restore entry).
  if (manaRestores.length) {
    const total = manaRestores.reduce((sum, restore) => sum + restore.amount, 0);
    const mana = defender.system.mana;
    const restored = Math.max(0, Math.min(mana.max, mana.value + gainedMana(defender, total)) - mana.value);
    if (restored > 0) await defender.update({ 'system.mana.value': mana.value + restored });
    lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.ManaRestore.Applied', { name: defender.name, amount: restored })}</div>`);
  }

  // Härten: as much Mana as damage gets through negates it; what is blocked whole brings nothing else with it.
  if (lifeDamage > 0 && attacker && !options.noMitigation && !inverted) {
    const block = await offerManaBlock(defender, Math.ceil(lifeDamage));
    if (block.blocked > 0) {
      lifeDamage = Math.max(0, lifeDamage - block.blocked);
      lines.push(block.html);
      if (!lifeDamage) {
        wounds = 0;
        techniqueItemUuid = null;
        inflicted.splice(0);
        spellDamageTypes.clear();
      }
    }
  }

  if (techniqueItemUuid && !inverted) {
    lines.push(await applyTechniqueEffectBundle(techniqueItemUuid, defender));
  }

  // Erschütterungen and the like: a spell's damage gives the target stacks of a status.
  if (spellDamageTypes.size && !inverted && attacker && attacker !== defender && !options.noSpecials && !options.noMitigation) {
    const statusResult = await rollAttackStatuses(attacker, defender, 'spellDamage', { damageTypes: [...spellDamageTypes] });
    lines.push(...statusResult.lines);
    for (const { status, stacks } of statusResult.applications) await increaseStatusStacks(defender, status, stacks);
    lines.push(await applyStatusGains(attacker, statusResult.applications.map(application => application.status)));
  }

  // A weapon with the "Verwundend" property: the hit inflicts Wounds too.
  if (wounds > 0 && !inverted) lines.push(await applyWounds(defender, wounds));
  for (const { kind, reached } of inverted ? [] : inflicted) {
    lines.push(kind === 'cauterization' ? await cauterize(defender, { taken: reached }) : await applyWounds(defender, 1));
  }
  // A bite: the attacker's gain and the Wounds it tears.
  if (attacker && attacker !== defender && !inverted) {
    for (const entry of entries.filter(entry => entry.bite && entry.amount > 0)) lines.push(...await applyBiteHit(defender, attacker, entry));
  }
  await recordHurtTypes(defender, hurtTypes);
  // Tod durch eintausend Schnitte: every weapon hit also inflicts a light Wound (not the retaliation/manual damage).
  // Reißzähne: unarmed hits only (system.unarmedLightWoundDamage).
  const lightWound = (isWeaponAttackSkill(killSkillKey) ? attacker?.system?.lightWoundDamage ?? 0 : 0)
    + (killSkillKey === 'martialArts' ? attacker?.system?.unarmedLightWoundDamage ?? 0 : 0);
  if (lightWound > 0 && !inverted && !options.noSpecials && !options.noMitigation
    && entries.some(entry => entry.damageType !== 'kill' && entry.amount > 0)) {
    lines.push(await applyLightWound(defender, lightWound));
  }

  // Silbertalisman: received healing is lowered.
  healTotal = outsideHealShut ? 0 : reducedHealing(healTotal + undeadHealing, defender.system.healingReceivedReduction);
  const netDelta = healTotal - lifeDamage;
  // Unsterbliche Wut: damage of an attack that would take the Life to 0 lets the defender roll a life save first.
  if (netDelta < 0 && !inverted && !options.noSpecials && !options.noMitigation && !(defender.system.deathWard > 0)) lines.push(...await tryLifeSave(defender, netDelta));
  const wasAlreadyDead = defender.system.life.value === 0 && defender.system.negativeLife.value <= 0;
  const { lifeDelta, negativeLifeDelta } = await applyLifeChange(defender, netDelta, {
    lifeSaveOffered: netDelta < 0 && !inverted && !options.noSpecials && !options.noMitigation,
    noBond: !!options.noBond,
  });
  lines.push(negativeLifeOverflowHTML(defender, negativeLifeDelta));
  // Negative Life and Mana the damage takes on top of the Life.
  if (negativeLifeLoss > 0 && !inverted) {
    const buffer = defender.system.negativeLife;
    const taken = Math.min(Math.max(0, buffer.value), negativeLifeLoss);
    if (taken > 0) await defender.update({ 'system.negativeLife.value': buffer.value - taken });
    lines.push(`<div class="sksk-roll-line">${defender.type === 'npc'
      ? game.i18n.format('SKSK.Ongoing.NpcNegativeLife', { name: foundry.utils.escapeHTML(defender.name) })
      : game.i18n.format('SKSK.Ongoing.NegativeLife', { name: foundry.utils.escapeHTML(defender.name), amount: taken })}</div>`);
  }
  if (manaLoss > 0 && !inverted) {
    const mana = defender.system.mana;
    const taken = Math.min(Math.max(0, mana?.value ?? 0), manaLoss);
    if (taken > 0) await defender.update({ 'system.mana.value': mana.value - taken });
    lines.push(`<div class="sksk-roll-line">${defender.type === 'npc'
      ? game.i18n.format('SKSK.Ongoing.NpcMana', { name: foundry.utils.escapeHTML(defender.name) })
      : game.i18n.format('SKSK.Ongoing.Mana', { name: foundry.utils.escapeHTML(defender.name), amount: taken })}</div>`);
    const gained = Math.min(taken, manaDrained);
    if (gained > 0 && attacker?.isOwner && attacker !== defender) {
      const pool = attacker.system.mana;
      await attacker.update({ 'system.mana.value': cappedMana(pool, gainedMana(attacker, gained)) });
      lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Ongoing.ManaDrained', { name: foundry.utils.escapeHTML(attacker.name), amount: gained })}</div>`);
    }
  }
  if (kills.length) {
    await defender.update({ 'system.life.value': 0, 'system.negativeLife.value': 0 });
    lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.WeaponAttack.KillApplied', { name: defender.name })}</div>`);
  }
  const damageDealt = damageDealtFrom({ lifeDelta, negativeLifeDelta });
  // A coated weapon that got through (not only into a Barrier): the creature saves against the coating.
  const coats = [...coatMarks, ...entries.filter(entry => entry.coat)].map(entry => entry.coat);
  if (coats.length && damageDealt > 0 && !inverted && attacker !== defender) lines.push(...await applyCoats(defender, coats));
  if (attacker !== defender) for (const entry of entries.filter(entry => entry.manaGain)) lines.push(await hitMana(entry.manaGain));
  // Rache: what the creature last lost to an attack or spell.
  if (damageDealt > 0 && attacker && attacker !== defender && defender.isOwner) await defender.setFlag('sksk', 'lastDamage', damageDealt);
  // Schützender Angriff/Hieb: the attacker gets a Barrier as large as the damage dealt.
  const guarded = entries.find(entry => entry.barrierRounds > 0);
  if (guarded && damageDealt > 0 && attacker?.isOwner) {
    const { line } = await grantBarrier(attacker, { amount: damageDealt, duration: { value: guarded.barrierRounds, units: 'rounds' } });
    if (line) lines.push(line);
  }
  // Grüntalisman: the attacker gets back a share of what was taken (never more than the damage that arrived).
  const returned = reducedHealing(Math.min(drained, damageDealt), attacker?.system?.healingReceivedReduction);
  if (returned > 0 && attacker?.isOwner && attacker !== defender) {
    const { lifeDelta: gotBack } = await applyLifeChange(attacker, returned);
    lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Talisman.Drained', { name: attacker.name, amount: Math.max(0, gotBack) })}</div>`);
    // Dunkler Strom: what the caster cannot use comes off the Negative Life of the damaged.
    const excess = returned - Math.max(0, gotBack);
    if (excess > 0 && gotBack >= 0 && entries.some(entry => entry.drainOverflow) && !(attacker.system.healingHarms > 0)) {
      const buffer = defender.system.negativeLife;
      const taken = Math.min(Math.max(0, buffer.value), excess);
      if (taken > 0) await defender.update({ 'system.negativeLife.value': buffer.value - taken });
      lines.push(`<div class="sksk-roll-line">${defender.type === 'npc'
        ? game.i18n.format('SKSK.Ongoing.NpcNegativeLife', { name: foundry.utils.escapeHTML(defender.name) })
        : game.i18n.format('SKSK.Ongoing.NegativeLife', { name: foundry.utils.escapeHTML(defender.name), amount: taken })}</div>`);
    }
  }
  // Verwesende Waffe: the hit takes something off the healing for a round (every hit stacks).
  const healCut = entries.reduce((sum, entry) => sum + (entry.amount > 0 ? entry.healCut ?? 0 : 0), 0);
  if (healCut > 0 && !inverted) {
    await defender.createEmbeddedDocuments('ActiveEffect', [{
      name: game.i18n.format('SKSK.Curse.HealCut', { amount: healCut }), img: 'icons/svg/degen.svg', duration: { value: 1, units: 'rounds' },
      system: { changes: [{ key: 'system.healingReductionFlat', type: 'add', value: String(healCut), phase: 'initial', priority: 20 }] },
    }]);
    lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Curse.HealCutApplied', { name: foundry.utils.escapeHTML(defender.name), amount: healCut })}</div>`);
  }
  lines.push(...await bloodAfterDamage(defender, attacker, damageDealt, { wasDead: wasAlreadyDead }));
  // Resource triggers (data/abilityResources.mjs): the defender took damage, the attacker dealt it.
  if (damageDealt > 0) {
    const schools = [...new Set(entries.map(entry => entry.school).filter(Boolean))];
    const attackKind = options.attackKind ?? classifyDamageKind(entries, killSkillKey);
    const kinds = [attackKind, ...(entries.some(entry => entry.infusion) ? ['infusion'] : [])];
    lines.push(...await triggerResources(defender, 'damageTaken', damageDealt, { defender: attacker, schools, kinds }));
    if (attacker && attacker !== defender) {
      const noEnemyGain = entries.some(entry => entry.noEnemyGain);
      lines.push(...await triggerResources(attacker, attackKind === 'spell' ? 'damageDealt' : 'weaponDamageDealt', damageDealt, { defender, schools, kinds, noEnemyGain }));
      if (woundedBefore && attackKind !== 'spell' && !options.noSpecials) lines.push(...await runWoundBurst(attacker, defender));
    }
  }
  // The Elementarist ability's own Todesmagie-Ladungen bonus (helpers/
  // elementalChargeEffects.mjs) - the attacker heals whenever it deals real
  // damage (not a pure heal, and not if it merely tickled an already-0
  // Life/Negative Life target for 0 actual damage) to ANY defender, not
  // just one this attack happened to kill.
  if (attacker && damageDealt > 0) {
    const deathChargeHeal = getElementalDeathChargeHeal(attacker);
    if (deathChargeHeal > 0) await applyLifeChange(attacker, deathChargeHeal);
  }
  // Concentration's own damage-response check (see helpers/statusEffects.mjs#
  // checkConcentration) - a no-op unless the defender is actually
  // Concentrating and this call's own net Life change was real damage (not
  // a pure heal). Posts its own separate chat card. Deliberately NOT wired
  // into Adrenalinschaden/Kauterisierung (helpers/statusEffects.mjs#
  // applyAdrenalinDamage/applyCauterization) - those reduce max Life via a
  // standing ActiveEffect rather than ever landing here, so they're
  // naturally excluded without any extra guard.
  // Magiestörend (Antimagic): the attacked creature has disadvantage on its
  // Concentration check.
  // A spell may make the check harder or fail it outright, and punish a failed one (Mentaler Stoß).
  const mental = entries.map(entry => entry.concentration).find(Boolean) ?? {};
  // Gedankenstachel: a concentrating target loses the Concentration and takes more.
  if (mental.breakFormula && getStatusStacks(defender, 'concentration') > 0 && defender.isOwner) {
    await setStatusStacks(defender, 'concentration', 0);
    if (defender.system.pendingSpell?.apCost || defender.system.pendingSpell?.roundsRemaining) {
      await defender.update({ 'system.pendingSpell': { itemId: '', apCost: 0, roundsRemaining: 0 } });
    }
    const roll = await new Roll(mental.breakFormula).evaluate();
    const more = await applyResolvedDamageEntries(defender, attacker, [{ damageType: 'mental', amount: roll.total }], killSkillKey, null, 0, { noSpecials: true, noMitigation: true, attackKind: 'spell' });
    lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.SpellLink.ConcentrationBroken', { total: roll.total })}</div>`, ...more.lines);
  }
  const broken = await checkConcentration(defender, damageDealt, {
    disadvantage: !!mental.disadvantage || entries.some(entry => entry.antimagic) || (attacker?.system?.concentrationDisadvantageOnHit ?? 0) > 0,
    autoFail: !!mental.autoFail,
  });
  if (broken && mental.formula) {
    const roll = await new Roll(mental.formula).evaluate();
    const more = await applyResolvedDamageEntries(defender, attacker, [{ damageType: mental.type, amount: roll.total }], killSkillKey, null, 0, { noSpecials: true, noMitigation: true, attackKind: 'spell' });
    lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.SpellLink.ConcentrationDamage', { formula: mental.formula, total: roll.total })}</div>`, ...more.lines);
  }
  if (damageDealt > 0 && defender.isOwner) {
    await endCharmLinks(attacker, defender);
    await wakeSleeper(defender);
  }

  const isDead = defender.system.life.value === 0 && defender.system.negativeLife.value <= 0;
  // Schneidender Ton: who dies of it is dearer to revive (helpers/spellTreatment.mjs).
  const surcharge = Math.max(0, ...entries.map(entry => entry.reviveSurcharge ?? 0));
  if (isDead && !wasAlreadyDead && surcharge > 0 && defender.isOwner) {
    await defender.setFlag('sksk', 'reviveSurcharge', surcharge);
    lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Song.DearRevival', { name: foundry.utils.escapeHTML(defender.name), percent: surcharge })}</div>`);
  }
  if (isDead && !wasAlreadyDead) {
    // Kill FP only for sources with a configured "kill" rate (weapon/Martial
    // Arts attacks - killSkillKey); a spell kill has none but is still
    // announced in the chat.
    // A shot through several creatures gives its kill points only once (weaponAttack.fpOnce).
    const fpGroup = entries.find(entry => entry.fpGroup)?.fpGroup;
    const fpDone = !!fpGroup && attacker?.getFlag('sksk', 'killFpGroup') === fpGroup;
    if (fpGroup && attacker?.isOwner && killSkillKey) await attacker.setFlag('sksk', 'killFpGroup', fpGroup);
    const assassination = !!attacker && attacker !== defender && !!killSkillKey && isAssassinationKill(attacker, defender);
    if (attacker && killSkillKey && !fpDone) {
      lines.push(formatSkillFpGrantLine(await grantSkillUsageFp(attacker, killSkillKey, 'kill')));
    }
    lines.push(`<div class="sksk-roll-line"><strong>${game.i18n.format('SKSK.AttackRoll.KillConfirmed', { defender: defender.name })}</strong></div>`);
    // Tötungsfluch: what its kill brings the caster (helpers/darkSpells.mjs).
    if (attacker && attacker !== defender) await sendSpellEvent('killed', { attacker, defender, entries, lines });
    // Tod's Sense: a kill with the scythe gives Life and Mana back.
    if (entries.some(entry => entry.reaper) && attacker?.isOwner && attacker !== defender) {
      const gain = Math.max(0, (defender.system.resources?.level?.value ?? 0) * (attacker.system.attributes?.wil?.mod ?? 0));
      if (gain) {
        const mana = attacker.system.mana;
        await attacker.update({ 'system.mana.value': cappedMana(mana, gainedMana(attacker, gain)) });
        await applyLifeChange(attacker, gain);
        lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.DeathSpell.Reaped', { name: foundry.utils.escapeHTML(attacker.name), amount: gain })}</div>`);
      }
    }
    // Hexfluch: another one may be cursed.
    const recurse = recurseButtons(defender);
    if (recurse) lines.push(recurse);
    if (attacker && attacker !== defender) lines.push(await restoreConcealmentOnKill(attacker, defender));
    // Resource triggers: the killed creature's level (a level 0 creature gives nothing).
    if (attacker && attacker !== defender) lines.push(...await triggerResources(attacker, 'kill', defender.system.resources?.level?.value ?? 0));
    if (assassination) {
      if (!fpDone) lines.push(formatSkillFpGrantLine(await grantSkillUsageFp(attacker, 'assassination', 'assassinationKill')));
      lines.push(...await triggerResources(attacker, 'assassinationKill', 1, { defender }));
    }
  }

  if (attacker && !options.noSpecials) {
    // Seuchenfluch: poison or acid damage may carry Pestilenz.
    if (damageDealt > 0) lines.push(...await spreadPestilence(attacker, defender, entries));
    lines.push(...await applyHitBackDamage(defender, attacker, entries, reflectEntries, { wounded: woundingHit }));
  }

  // Heated armour and Benommenheit of metal come with the damage.
  lines.push(...await traits.after());
  for (const { curse, amount } of lifeCurses) await sendSpellEvent('maxLifeTaken', { defender, curse, amount, lines });
  // Dämonische Domäne: what hurt its creator comes back.
  if (attacker && attacker !== defender && damageDealt > 0) await sendSpellEvent('damaged', { defender, attacker, amount: damageDealt, lines });
  return { lines, damageDealt };
}

/**
 * Armor properties that hit back at the attacker:
 * - Stachlig (Spiky): a melee attack against the wearer costs the attacker
 *   the damage of the item's own formula (default 1d6, Stich) - once per
 *   spiky item worn.
 * - Reflektierend (Reflective): 10% of the magical damage the wearer suffers
 *   from a real spell (not an ability's) is dealt back to the caster, rounded
 *   down, per reflective item worn.
 * The damage itself goes through the normal application (so the attacker's
 * own defenses count) - relayed to the GM if the current user may not write
 * to the attacker.
 * @param {Actor} defender   The wearer.
 * @param {Actor} attacker
 * @param {Array<object>} entries   The damage entries just applied.
 * @param {Array<{damageType: string, amount: number}>} reflectEntries   The
 *   damage of their reflectable entries after the wearer's defenses.
 * @return {Promise<string[]>}   Chat lines.
 */
async function applyHitBackDamage(defender, attacker, entries, reflectEntries, { wounded = false } = {}) {
  const chatLines = [];
  const hitBack = [];
  // Pff, Reaktionen: the attacker takes no damage from hit-back effects.
  if (Number(attacker?.system?.retaliationImmune) > 0) return chatLines;

  if (entries.some(entry => entry.melee)) {
    for (const item of getEquippedArmorWithProperty(defender, 'spiky')) {
      const formula = getEffectiveProperty(item.system, 'spiky')?.formula || '1d6';
      let roll;
      try {
        roll = await new Roll(formula, defender.getRollData()).evaluate();
      } catch (error) {
        roll = await new Roll('1d6').evaluate();
      }
      chatLines.push(await roll.render(), `<div class="sksk-roll-line">${game.i18n.format('SKSK.WeaponProperty.SpikyApplied', { attacker: attacker.name, amount: roll.total, item: item.name })}</div>`);
      hitBack.push({ damageType: 'piercing', amount: roll.total });
    }
  }

  // Retaliation effects (Active Effect keys system.retaliation.*): the attacker suffers damage when it hits the owner.
  if (attacker !== defender) {
    const retaliation = await rollRetaliation(defender, entries, { wounded });
    hitBack.push(...retaliation.hitBack);
    chatLines.push(...retaliation.lines);
    const thorns = retaliationKeysFor(entries).length ? investitureThorns(defender) : null;
    if (thorns) {
      hitBack.push(thorns);
      chatLines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Earth.Thorns', { attacker: attacker.name, amount: thorns.amount, defender: defender.name })}</div>`);
    }
    // Gifthaut: the attacker also rolls against the status.
    chatLines.push(...retaliationSaves(defender, entries)
      .map(save => renderOnHitSaveHTML(defender, save, attacker.uuid, 'SKSK.Retaliation.Save')));
  }

  if (reflectEntries.length) {
    const reflectiveItems = getEquippedArmorWithProperty(defender, 'reflective').length;
    for (const { damageType, amount } of reflectEntries) {
      const reflected = Math.floor(amount * 0.1 * reflectiveItems);
      if (reflected <= 0) continue;
      hitBack.push({ damageType, amount: reflected });
      chatLines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.WeaponProperty.ReflectApplied', { attacker: attacker.name, amount: reflected, type: game.i18n.localize(CONFIG.SKSK.damageTypes[damageType] ?? damageType) })}</div>`);
    }
  }

  if (!hitBack.length) return chatLines;
  const merged = mergeDamageEntries(hitBack);
  if (attacker.isOwner) {
    const result = await applyResolvedDamageEntries(attacker, defender, merged, null, null, 0, { noSpecials: true, noMitigation: true });
    chatLines.push(...result.lines);
  } else if (!requestGmAction('applyDamage', { defenderUuid: attacker.uuid, attackerUuid: defender.uuid, entries: merged, killSkillKey: null, techniqueItemUuid: null, noteHTML: '', wounds: 0 })) {
    chatLines.push(`<div class="sksk-roll-line">${game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply')}</div>`);
  }
  return chatLines;
}

/**
 * The "Manueller Schaden" (Manual Damage) window's own confirm button (see
 * apps/manual-damage-dialog.mjs) - rolls each freeform {formula,
 * damageType} entry the GM/player typed in (a plain flat number and a dice
 * formula both evaluate the same way through Roll, so neither needs its
 * own special-casing), resolves a defender exactly like a chat "Apply
 * Damage" button does (resolveClickDefender - the user's own current
 * target, else a GM's own controlled token, else their assigned
 * character), and applies the results through the exact same
 * applyResolvedDamageEntries pipeline (Resistance/Weakness/Immunity/
 * Absorption, Life/Negative Life netting) - with no attacker (this damage
 * has no in-fiction source of its own) and no killSkillKey (nothing to
 * credit a Kill to). Posts one chat card with every entry's own roll
 * alongside the usual application summary; a no-op (just a warning, no
 * chat message) if there's no resolvable defender, no entry has both a
 * non-blank formula and a chosen damage type, or any formula fails to
 * parse/evaluate.
 *
 * Rolling stays local to the calling client either way (so a typo'd
 * formula surfaces its error right where it was typed) - only actually
 * APPLYING the already-rolled entries (postManualDamageResult below) is
 * relayed to the currently active GM (helpers/gmRelay.mjs) when the
 * resolved defender isn't owned by the current user (the ordinary case: a
 * player rolling manual damage against a GM-owned NPC) - see
 * applyDamageFromChat's own identical guard for why: the server would
 * otherwise reject that Life change outright. Falls back to a plain
 * warning if no GM is connected to relay to at all.
 * @param {Array<{formula: string, damageType: string}>} rawEntries
 * @return {Promise<ChatMessage|void>}
 */
export async function rollAndApplyManualDamage(rawEntries) {
  const defender = resolveClickDefender();
  if (!defender) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoDefender'));

  const rollData = defender.getRollData();
  const resolvedEntries = [];
  const rollLines = [];
  for (const { formula, damageType } of rawEntries) {
    if (!formula?.trim() || !damageType) continue;
    let roll;
    try {
      roll = await new Roll(formula, rollData).evaluate();
    } catch (error) {
      return ui.notifications.error(game.i18n.format('SKSK.ManualDamage.InvalidFormula', { formula }));
    }
    resolvedEntries.push({ damageType, amount: roll.total });
    const typeLabel = game.i18n.localize(CONFIG.SKSK.damageTypes[damageType] ?? damageType);
    rollLines.push(
      `<div class="sksk-roll-line">${game.i18n.format('SKSK.ManualDamage.RolledEntry', { type: typeLabel, formula })}</div>${await roll.render()}`
    );
  }
  if (!resolvedEntries.length) return ui.notifications.warn(game.i18n.localize('SKSK.ManualDamage.NoEntries'));

  const merged = mergeDamageEntries(resolvedEntries);
  const rollLinesHTML = rollLines.join('');
  if (!defender.isOwner) {
    if (requestGmAction('applyManualDamage', { defenderUuid: defender.uuid, entries: merged, rollLinesHTML })) return;
    return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  }

  return postManualDamageResult(defender, merged, rollLinesHTML);
}

/**
 * The shared "apply already-rolled entries and post the summary" core of
 * rollAndApplyManualDamage above - also reused, unchanged, by
 * handleApplyManualDamageRelay below when a GM runs this on a player's
 * behalf for a defender that player doesn't own.
 * @param {Actor} defender
 * @param {Array<{damageType: string, amount: number}>} entries
 * @param {string} rollLinesHTML
 * @return {Promise<ChatMessage>}
 */
async function postManualDamageResult(defender, entries, rollLinesHTML) {
  const { lines } = await applyResolvedDamageEntries(defender, null, entries, null, null, 0, { noMitigation: true });
  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor: defender }),
    flavor: game.i18n.format('SKSK.ManualDamage.ChatTitle', { defender: defender.name }),
    content: `<div class="sksk-chat-card sksk-action-card">${rollLinesHTML}${lines.join('')}</div>`,
  };
  ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
  return ChatMessage.create(messageData);
}

/**
 * GM-side handler (helpers/gmRelay.mjs#registerGmRelayAction) for the
 * "applyManualDamage" action - see rollAndApplyManualDamage's own relay
 * call for this payload's shape.
 * @param {{defenderUuid: string, entries: Array<{damageType: string, amount: number}>, rollLinesHTML: string}} data
 * @return {Promise<void>}
 */
async function handleApplyManualDamageRelay(data) {
  const defender = await fromUuid(data.defenderUuid);
  if (!defender) return;
  return postManualDamageResult(defender, data.entries, data.rollLinesHTML);
}
registerGmRelayAction('applyManualDamage', handleApplyManualDamageRelay);

/**
 * Handle a click on an "Apply Damage" button (see renderApplyDamageButton):
 * resolves the defender (helpers/attackRolls.mjs#resolveClickDefender),
 * applies the button's own carried entries/Technique payload through
 * applyResolvedDamageEntries above, and posts a chat summary either way.
 *
 * With NO resolvable defender at all (pure Theater of Mind play - no
 * token/Actor ever stood in for whatever was actually hit, so there is
 * nothing here to reduce to 0 Life the normal way) and a killSkillKey
 * (weapon/Martial Arts attacks only - see renderApplyDamageButton's own
 * doc comment), this also offers a manual Kill confirmation instead of
 * just warning and giving up entirely - see postManualKillOfferCard/
 * handleManualKillFromChat below.
 *
 * With a resolved defender the CLICKING USER doesn't actually own (the
 * ordinary case: a player clicking their own attack's Apply Damage button
 * against a GM-owned NPC they only targeted, never granted Owner on) - the
 * write below (an uncaught permission error, same root cause as helpers/
 * attackRolls.mjs#getOtherTargetedActors' own identical situation for the
 * automatic post-roll resolution) is instead relayed to the currently
 * active GM (helpers/gmRelay.mjs#requestGmAction), who applies it with
 * their own full permissions and posts the resulting card themselves - see
 * applyDamageAndPost/handleApplyDamageRelay below, shared by both paths.
 * Only if no GM is connected at all does this fall back to a plain
 * warning, leaving the button right there in the card for whenever a GM
 * IS available to click it themselves instead (or, if the defender itself
 * is the user's own and only the ATTACKER isn't, to simply applying the
 * damage without any attacker-side credit/heal).
 * @param {HTMLElement} button
 * @return {Promise<ChatMessage|void>}
 */
export async function applyDamageFromChat(button) {
  const attacker = button.dataset.attackerUuid ? await fromUuid(button.dataset.attackerUuid) : null;
  const defender = button.dataset.defenderUuid ? await fromUuid(button.dataset.defenderUuid) : resolveClickDefender(attacker);
  const killSkillKey = button.dataset.killSkill || null;
  if (!defender) {
    ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoDefender'));
    if (attacker && killSkillKey) return postManualKillOfferCard(attacker, killSkillKey);
    return;
  }

  let entries = JSON.parse(decodeURIComponent(button.dataset.damageEntries || '[]'));
  let techniqueItemUuid = button.dataset.techniqueItemUuid || null;
  const wounds = Number(button.dataset.wounds) || 0;
  let noteHTML = '';

  // Magiebann: the save-triggered damage of a spell whose save the defender passed does nothing.
  if (button.dataset.saveIndex !== undefined
    && isSpellNegated(defender, button.closest('[data-message-id]')?.dataset.messageId, Number(button.dataset.saveIndex))) {
    const negatedMessage = {
      speaker: ChatMessage.getSpeaker({ actor: defender }),
      flavor: game.i18n.format('SKSK.AttackRoll.DamageAppliedTitle', { defender: defender.name }),
      content: `<div class="sksk-chat-card sksk-action-card"><div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.Roll.Negated', { name: foundry.utils.escapeHTML(defender.name) })}</div></div>`,
    };
    ChatMessage.applyRollMode(negatedMessage, game.settings.get('core', 'rollMode'));
    return ChatMessage.create(negatedMessage);
  }

  // A spell's own Angriffswurf damage that was already manually evaluated
  // against THIS defender as a miss: it still deals half damage (rounded
  // up) - or nothing at all with Verbesserte Magieresistenz - exactly like
  // the automatic resolution at roll time (helpers/attackRolls.mjs#
  // resolveAndApplyOneAttack). A linked Technique effect only ever applies
  // on a hit, so it's dropped here too.
  if (button.dataset.attackComparison === 'magicResistance') {
    const evaluation = getRecordedHitEvaluation(button.closest('[data-message-id]')?.dataset.messageId, defender.uuid);
    if (evaluation?.comparisonType === 'magicResistance' && !evaluation.hit) {
      techniqueItemUuid = null;
      if (defender.system.improvedMagicResistance) {
        const resistedMessage = {
          speaker: ChatMessage.getSpeaker({ actor: defender }),
          flavor: game.i18n.format('SKSK.AttackRoll.DamageAppliedTitle', { defender: defender.name }),
          content: `<div class="sksk-chat-card sksk-action-card"><div class="sksk-roll-line">${game.i18n.localize('SKSK.AttackRoll.SpellMissResisted')}</div></div>`,
        };
        ChatMessage.applyRollMode(resistedMessage, game.settings.get('core', 'rollMode'));
        return ChatMessage.create(resistedMessage);
      }
      // A mark (Ionisierender Funken) does nothing on a miss.
      entries = halveDamageEntries(entries.filter(entry => !entry.hitOnly));
      noteHTML = `<div class="sksk-roll-line">${game.i18n.localize('SKSK.AttackRoll.SpellMissHalfDamage')}</div>`;
    }
  }

  // A critical hit that was manually evaluated against THIS defender: the damage of the attack counts the critical damage factor
  // (Perfekt Kritisch, Scharf schießen) - like the automatic resolution (helpers/attackRolls.mjs#resolveAndApplyOneAttack).
  let critical = false;
  if (button.dataset.attackComparison) {
    const evaluation = getRecordedHitEvaluation(button.closest('[data-message-id]')?.dataset.messageId, defender.uuid);
    critical = !!(evaluation?.hit && evaluation.critical);
    if (critical) {
      const rule = getCritDamageRule(attacker, button.dataset.attackComparison, classifyDamageKind(entries, killSkillKey), killSkillKey);
      if (Math.max(rule.physical, rule.other) > 1) {
        entries = multiplyCritDamage(entries, rule);
        noteHTML += critDamageNote(rule);
      }
    }
  }

  // A card whose damage was applied can no longer have its rolls changed (helpers/fateRolls.mjs).
  await markDamageApplied(game.messages.get(button.closest('[data-message-id]')?.dataset.messageId));

  // The application writes to the ATTACKER too (Healer FP for an Absorption-
  // turned-healing entry, Kill/Assassination FP, the Elementarist's Todes-
  // magie heal) - so a defender this user owns (e.g. their own character,
  // absorbing a fire attack) still needs the GM relay whenever the attacker
  // is someone else's Character (another player's), or the server rejects
  // that write with "lacks permission".
  const attackerNotOwned = !!attacker && !attacker.isOwner;
  // A guardian of someone else (Beschützer) is asked by the GM.
  const askGm = !game.user.isGM && !!game.users.activeGM
    && hasForeignGuardian(defender, attacker, classifyDamageKind(entries, killSkillKey), entries);
  if (!defender.isOwner || attackerNotOwned || askGm) {
    if (requestGmAction('applyDamage', {
      defenderUuid: defender.uuid, attackerUuid: attacker?.uuid ?? null, entries, killSkillKey, techniqueItemUuid, noteHTML, wounds, critical,
    })) return;
    if (!defender.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
    // No GM connected, but the defender itself is writable: still apply the
    // damage here, just without anything credited to/healed on the attacker.
    return applyDamageAndPost(defender, null, entries, killSkillKey, techniqueItemUuid, noteHTML, wounds, critical);
  }

  return applyDamageAndPost(defender, attacker, entries, killSkillKey, techniqueItemUuid, noteHTML, wounds, critical);
}

/** @param {ChatMessage|undefined} message */
async function markDamageApplied(message) {
  if (!message || message.flags?.sksk?.damageApplied) return;
  if (message.canUserModify(game.user, 'update')) await message.setFlag('sksk', 'damageApplied', true);
  else requestGmAction('markDamageApplied', { messageId: message.id });
}
registerGmRelayAction('markDamageApplied', async (data) => {
  await game.messages.get(data.messageId)?.setFlag('sksk', 'damageApplied', true);
});

/**
 * The shared "apply already-resolved damage entries and post the
 * summary" core of applyDamageFromChat above - also reused, unchanged,
 * by handleApplyDamageRelay below when a GM runs this on a player's
 * behalf for a defender that player doesn't own.
 * @param {Actor} defender
 * @param {Actor|null} attacker
 * @param {Array<{damageType: string, amount: number}>} entries
 * @param {string|null} killSkillKey
 * @param {string|null} techniqueItemUuid
 * @param {string} [noteHTML]   An extra line rendered above the results (a
 *   spell miss's "still deals half damage" note).
 * @param {number} [wounds=0]   Wounds the hit also inflicts.
 * @return {Promise<ChatMessage>}
 */
async function applyDamageAndPost(defender, attacker, entries, killSkillKey, techniqueItemUuid, noteHTML = '', wounds = 0, critical = false) {
  const { lines } = await applyResolvedDamageEntries(defender, attacker, entries, killSkillKey, techniqueItemUuid, wounds, { critical });

  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor: defender }),
    flavor: game.i18n.format('SKSK.AttackRoll.DamageAppliedTitle', { defender: defender.name }),
    content: `<div class="sksk-chat-card sksk-action-card">${noteHTML}${lines.join('')}</div>`,
  };
  ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
  return ChatMessage.create(messageData);
}

/**
 * GM-side handler (helpers/gmRelay.mjs#registerGmRelayAction) for the
 * "applyDamage" action - see applyDamageFromChat's own relay call for
 * this payload's shape.
 * @param {{defenderUuid: string, attackerUuid: string|null, entries: Array<{damageType: string, amount: number}>, killSkillKey: string|null, techniqueItemUuid: string|null, noteHTML?: string}} data
 * @return {Promise<void>}
 */
async function handleApplyDamageRelay(data) {
  const defender = await fromUuid(data.defenderUuid);
  if (!defender) return;
  const attacker = data.attackerUuid ? await fromUuid(data.attackerUuid) : null;
  return applyDamageAndPost(defender, attacker, data.entries, data.killSkillKey, data.techniqueItemUuid, data.noteHTML ?? '', data.wounds ?? 0, !!data.critical);
}
registerGmRelayAction('applyDamage', handleApplyDamageRelay);

/**
 * Halves a set of already-rolled {damageType, amount} entries, rounded UP,
 * keeping every other property (e.g. ignoresBarrier) - Spells' own "still
 * deals half damage on a miss, unless Verbesserte Magieresistenz" rule (see
 * helpers/attackRolls.mjs#resolveAndApplyOneAttack and applyDamageFromChat
 * above).
 * @param {Array<{damageType: string, amount: number}>} entries
 * @return {Array<{damageType: string, amount: number}>}
 */
export function halveDamageEntries(entries) {
  // A Barrier grant is not damage - it is never halved.
  return entries
    .map(entry => (entry.damageType === 'barrier' || entry.damageType === 'manaRestore' || entry.damageType === 'kill' ? entry : {
      ...entry, amount: Math.ceil(entry.amount / 2),
      ...(entry.near ? { near: { ...entry.near, bonus: Math.ceil(entry.near.bonus / 2) } } : {}),
      // Lichtschlag: the share of the Armor Class is halved with the rest.
      ...(entry.targetAcShare ? { targetAcShare: entry.targetAcShare / 2 } : {}),
    }))
    .filter(entry => entry.amount > 0);
}

/** A message flag key can't contain dots (it would nest) - a uuid does. */
const hitEvaluationKey = (defenderUuid) => defenderUuid.replaceAll('.', '_');

/**
 * Remember on an Angriffswurf's chat message that it was manually evaluated
 * (Evaluate button) against one specific defender, and whether it hit - so a
 * later click on that message's own Apply Damage button can tell a spell
 * that missed (half damage) from one that hit. A user who can't edit the
 * message (not its author, not a GM) hands the write to the active GM.
 * @param {ChatMessage|null} message
 * @param {string} defenderUuid
 * @param {"armorClass"|"magicResistance"} comparisonType
 * @param {boolean} hit
 * @param {boolean} [critical=false]   The hit was a critical one whose critical effects count (the damage factor of
 *   critDamageMultiplier / weaponCritDamageMultiplier then applies to the damage buttons, see getCritDamageFactor).
 * @return {Promise<void>}
 */
export async function recordHitEvaluation(message, defenderUuid, comparisonType, hit, critical = false) {
  if (!message || !defenderUuid) return;
  if (!message.isOwner) {
    requestGmAction('recordHitEvaluation', { messageId: message.id, defenderUuid, comparisonType, hit, critical });
    return;
  }
  const evaluations = { ...(message.getFlag('sksk', 'hitEvaluations') ?? {}) };
  evaluations[hitEvaluationKey(defenderUuid)] = { comparisonType, hit, critical: !!critical };
  await message.setFlag('sksk', 'hitEvaluations', evaluations);
}
registerGmRelayAction('recordHitEvaluation', async (data) => {
  await recordHitEvaluation(game.messages.get(data.messageId), data.defenderUuid, data.comparisonType, data.hit, data.critical);
});

const PHYSICAL_CRIT_TYPES = ['blunt', 'sharp', 'piercing'];

/**
 * What a critical hit multiplies the damage of an attack by: system.critDamageMultiplier (Perfekt Kritisch, every attack),
 * system.weaponCritDamageMultiplier (Scharf schießen, ranged weapons only) and system.critDamageMultiplierWeapon.<weaponType> (Axt-,
 * Keulen-, Lanzenmeister) - the highest one. A weapon-skill factor with system.critDamagePhysicalOnlyWeapon.<weaponType> above 0 (Spaltaxt)
 * only counts for physical damage (blunt, sharp, piercing).
 * @param {Actor|null} attacker
 * @param {"armorClass"|"magicResistance"} comparisonType
 * @param {"martialArts"|"meleeWeapon"|"rangedWeapon"|"spell"} kind
 * @param {string|null} [weaponType]   The weapon skill of a weapon attack.
 * @return {{physical: number, other: number}}   Each 1 or more.
 */
export function getCritDamageRule(attacker, comparisonType, kind, weaponType = null) {
  const all = Number(attacker?.system?.critDamageMultiplier) || 1;
  const ranged = comparisonType === 'armorClass' && kind === 'rangedWeapon' ? (Number(attacker?.system?.weaponCritDamageMultiplier) || 1) : 1;
  const base = Math.max(1, all, ranged);
  const skill = comparisonType === 'armorClass' && weaponType ? (Number(attacker?.system?.critDamageMultiplierWeapon?.[weaponType]) || 1) : 1;
  const physicalOnly = comparisonType === 'armorClass' && weaponType && (Number(attacker?.system?.critDamagePhysicalOnlyWeapon?.[weaponType]) || 0) > 0;
  return { physical: Math.max(base, skill), other: physicalOnly ? base : Math.max(base, skill) };
}

/**
 * The highest factor of getCritDamageRule.
 * @param {Actor|null} attacker
 * @param {"armorClass"|"magicResistance"} comparisonType
 * @param {"martialArts"|"meleeWeapon"|"rangedWeapon"|"spell"} kind
 * @param {string|null} [weaponType]
 * @return {number}   1 or more.
 */
export function getCritDamageFactor(attacker, comparisonType, kind, weaponType = null) {
  const rule = getCritDamageRule(attacker, comparisonType, kind, weaponType);
  return Math.max(rule.physical, rule.other);
}

/**
 * Multiply the damage entries of a critical hit (Barrier grants, Mana and kills stay as they are).
 * @param {Array<{damageType: string, amount: number}>} entries
 * @param {number|{physical: number, other: number}} factor   One factor, or the rule of getCritDamageRule (physical damage and the rest).
 * @return {Array<{damageType: string, amount: number}>}
 */
export function multiplyCritDamage(entries, factor) {
  return entries.map(entry => {
    if (['kill', 'barrier', 'manaRestore', 'manaLoss'].includes(entry.damageType)) return entry;
    const own = typeof factor === 'number' ? factor : (PHYSICAL_CRIT_TYPES.includes(entry.damageType) ? factor.physical : factor.other);
    return { ...entry, amount: Math.floor(entry.amount * own) };
  });
}

/**
 * The chat lines saying how a critical hit multiplied the damage.
 * @param {number|{physical: number, other: number}} factor
 * @return {string}
 */
export function critDamageNote(factor) {
  const line = (key, value) => `<div class="sksk-roll-line">${game.i18n.format(key, { factor: value })}</div>`;
  if (typeof factor === 'number') return line('SKSK.AttackRoll.CritDamageMultiplied', factor);
  if (factor.physical === factor.other) return line('SKSK.AttackRoll.CritDamageMultiplied', factor.physical);
  return line('SKSK.AttackRoll.CritDamageMultipliedPhysical', factor.physical) + (factor.other > 1 ? line('SKSK.AttackRoll.CritDamageMultiplied', factor.other) : '');
}

/**
 * @param {string|null|undefined} messageId
 * @param {string} defenderUuid
 * @return {{comparisonType: string, hit: boolean, critical?: boolean}|null}
 */
export function getRecordedHitEvaluation(messageId, defenderUuid) {
  const message = messageId ? game.messages.get(messageId) : null;
  return message?.getFlag('sksk', 'hitEvaluations')?.[hitEvaluationKey(defenderUuid)] ?? null;
}

/**
 * Post a small fallback chat card offering to manually confirm a Kill -
 * see applyDamageFromChat above, which calls this only for a weapon/
 * Martial Arts attack (killSkillKey given) whose "Apply Damage" click
 * resolved no defender at all: pure Theater of Mind play, with no token/
 * Actor ever standing in for whatever was actually hit, so
 * applyResolvedDamageEntries' own Life-based Kill detection (see its own
 * doc comment) has nothing to check against. See handleManualKillFromChat
 * below for the actual grant.
 * @param {Actor} attacker
 * @param {string} killSkillKey
 * @return {Promise<ChatMessage>}
 */
async function postManualKillOfferCard(attacker, killSkillKey) {
  const content = `<div class="sksk-chat-card sksk-action-card">`
    + `<div class="sksk-roll-line">${game.i18n.localize('SKSK.AttackRoll.NoDefenderKillHint')}</div>`
    + `<button type="button" class="sksk-confirm-kill" data-action="confirmManualKill"
        data-attacker-uuid="${attacker.uuid}" data-kill-skill="${killSkillKey}">
        ${game.i18n.localize('SKSK.AttackRoll.ConfirmKill')}
      </button>`
    + `</div>`;
  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor: attacker }),
    flavor: attacker.name,
    content,
  };
  ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
  return ChatMessage.create(messageData);
}

/**
 * Handle a click on the manual Kill confirmation button (see
 * postManualKillOfferCard above): grants killSkillKey's own "kill" FP,
 * plus Attentat's "assassinationKill" if the attacker is currently
 * Concealed - the exact same grants applyResolvedDamageEntries' own Life-
 * based Kill detection would make, just without any Life change at all -
 * to the attacker, then replaces the button in place with a confirmation
 * line. One-shot, same convention as Elementexperte's own Reroll-Ones
 * icon (helpers/damageReroll.mjs), so re-clicking (or a second player
 * clicking) can't grant the same Kill twice.
 * @param {HTMLElement} button
 * @return {Promise<void>}
 */
export async function handleManualKillFromChat(button) {
  const attacker = button.dataset.attackerUuid ? await fromUuid(button.dataset.attackerUuid) : null;
  if (!attacker) return;
  if (!attacker.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.ConfirmKillNotOwner'));
  const killSkillKey = button.dataset.killSkill;

  let lines = formatSkillFpGrantLine(await grantSkillUsageFp(attacker, killSkillKey, 'kill'));
  lines += `<div class="sksk-roll-line"><strong>${game.i18n.localize('SKSK.AttackRoll.ManualKillConfirmed')}</strong></div>`;
  lines += await restoreConcealmentOnKill(attacker, null);
  if (getStatusStacks(attacker, 'concealed') > 0) {
    lines += formatSkillFpGrantLine(await grantSkillUsageFp(attacker, 'assassination', 'assassinationKill'));
  }

  const message = button.closest('[data-message-id]');
  const messageId = message?.dataset.messageId ?? null;
  const messageDoc = messageId ? game.messages.get(messageId) : null;
  if (!messageDoc) return;
  const newContent = messageDoc.content.replace(/<button[^>]*data-action="confirmManualKill"[\s\S]*?<\/button>/, lines);
  await messageDoc.update({ content: newContent });
}
