import { isAbilityAvailable, holdsAbilityList } from './abilityChoice.mjs';
import { REACTION_DEFAULTS } from '../data/abilityOnce.mjs';
import { MANA_BOOST_DEFAULTS } from '../data/manaBoost.mjs';
import { RESOURCE_USE_DEFAULTS, RESOURCE_COST_DEFAULTS } from '../data/resourceUse.mjs';
import { WEAPON_ATTACK_DEFAULTS } from '../data/weaponAttack.mjs';
import { SELF_EFFECT_DEFAULTS } from '../data/selfEffect.mjs';
import { getEffectiveClassPatron } from './religion.mjs';
import { hasEffect as hasBloodlineEffect, lineTier, bloodGrade } from './bloodlines.mjs';
import { getReplacedTalentIds } from './talentReplacement.mjs';
import { activeCuts, chargeMaximum, recoveryCounts } from './chargeRules.mjs';
import { changeResource } from './resourceUse.mjs';

/**
 * Charges of a Class/Species/Talent ability of the type "once" ("Aktiv,
 * einmaliger Effekt", see helpers/abilityRolls.mjs#useOnceAbility) and how
 * they come back.
 *
 * Every number here is a formula - the maximum (data/abilityOnce.mjs#
 * chargesFormula) and the amount of each recovery. In a formula "L" is the
 * actor's level, "@attributes.<attr>.mod" / ".value" an attribute's modifier
 * / value and "@skills.<skill>" a skill's level; + - * / ( ) and functions
 * like floor(), ceil(), round(), min(), max() work (e.g. "floor(L / 2)",
 * "@attributes.str.mod * L", "@skills.adrenalin * @attributes.con.mod").
 * The result is rounded down and never below 0.
 *
 * An ability is addressed by an "ability descriptor" (see readAbility) so
 * the Class/Species array entries and the Talent's own root fields can be
 * handled alike.
 */

const UNIT_SECONDS = { minutes: 60, hours: 3600, days: 86400 };

/**
 * Evaluate a charge formula for an actor.
 * @param {string} formula
 * @param {Actor} actor
 * @param {string|null} [abilityName]   The ability the formula belongs to - enables "@copies".
 * @param {Item|null} [item]            The item of the ability - a Blutlinie enables "@tier" (its tier, 1-5).
 * @return {number}   Rounded down, at least 0 (0 for a blank/invalid formula).
 */
export function evaluateChargeFormula(formula, actor, abilityName = null, item = null) {
  const text = String(formula ?? '').trim();
  if (!text) return 0;
  try {
    const expression = text.replace(/\bL\b/g, '@lvl').replace(/\^/g, '**');
    const data = actor.getRollData();
    // "@copies": how often the actor has the ability of that name (an ability that is learned twice, e.g. from two Classes).
    if (abilityName) data.copies = countAbilityCopies(actor, abilityName);
    if (item?.type === 'bloodline') data.tier = lineTier(item, actor.items, actor.system.bloodlineBoost?.tier);
    const total = new Roll(expression, data).evaluateSync({ strict: false }).total;
    return Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  } catch (error) {
    return 0;
  }
}

/**
 * Whether the actor has a Class/Species ability of that name (unlocked, an option only if chosen).
 * @param {Actor} actor
 * @param {string} name
 * @return {boolean}
 */
export function hasAbilityNamed(actor, name) {
  return actor.items.some(item => holdsAbilityList(item)
    && (item.system.abilities ?? []).some((entry, index) => (entry.name || item.name) === name && isAbilityAvailable(actor, item, index)));
}

/**
 * Whether another ability of the actor replaces the abilities of that name (supersedes). One of the same name only
 * replaces those of other items (a Blutlinie's Baumverteidiger replaces the Species').
 * @param {Actor} actor
 * @param {string} name
 * @param {Item|null} [owner]   The item of the ability in question.
 * @return {boolean}
 */
export function isAbilitySuperseded(actor, name, owner = null) {
  if (owner && isLaterCopy(actor, name, owner)) return true;
  return actor.items.some(item => holdsAbilityList(item)
    && (item.system.abilities ?? []).some((entry, index) => entry.supersedes?.ability === name
      && ((entry.name || item.name) !== name || (!!owner && item.id !== owner.id)) && isAbilityAvailable(actor, item, index)));
}

/**
 * Whether the owner's ability of that name is a further copy of one that counts only once (mergeCopies): another item
 * before it already has it.
 * @param {Actor} actor
 * @param {string} name
 * @param {Item} owner
 * @return {boolean}
 */
function isLaterCopy(actor, name, owner) {
  const has = item => holdsAbilityList(item) && (item.system.abilities ?? [])
    .some((entry, index) => entry.mergeCopies && (entry.name || item.name) === name && isAbilityAvailable(actor, item, index));
  if (!has(owner)) return false;
  for (const item of actor.items) {
    if (item.id === owner.id) return false;
    if (has(item)) return true;
  }
  return false;
}

/**
 * How many times the actor has the ability of that name: every available Class/Species entry of that name (an option only if
 * chosen) and every Talent of that name.
 * @param {Actor} actor
 * @param {string} name
 * @return {number}
 */
export function countAbilityCopies(actor, name) {
  let count = 0;
  for (const item of actor.items) {
    if (item.type === 'talent') {
      if (item.name === name) count++;
    } else if (holdsAbilityList(item)) {
      (item.system.abilities ?? []).forEach((entry, index) => {
        if ((entry.name || item.name) === name && isAbilityAvailable(actor, item, index)) count++;
      });
    }
  }
  return count;
}

/**
 * Whether a Talent of the actor (Erleuchtet) doubles the uses of the ability of that name.
 * @param {Actor} actor
 * @param {string} name
 * @return {boolean}
 */
export function isChargeDoubled(actor, name) {
  return actor.items.some(item => item.type === 'talent' && item.system.chargeDoubling?.enabled && item.system.chargeDoubling.chosen === name);
}

/**
 * @typedef {object} AbilityDescriptor
 * @property {Item} item
 * @property {number|null} index   Index into item.system.abilities (Class/
 *   Species), null for a Talent's single ability.
 * @property {string} name
 * @property {string} type   "passive" | "active" | "once".
 * @property {number} apCost
 * @property {number} rpCost
 * @property {number} manaCost
 * @property {number} cooldownRounds
 * @property {number} roundsRemaining
 * @property {string} description
 * @property {string} effectSpellUuid
 * @property {string} chargesFormula
 * @property {number} chargesUsed
 * @property {object[]} chargeRecovery
 * @property {object} reaction   The triggered use (data/abilityOnce.mjs#reaction, helpers/abilityTriggers.mjs).
 * @property {object} manaBoost   The Mana-Verstärkung (data/manaBoost.mjs, helpers/manaBoost.mjs).
 * @property {object} resourceUse   The use of a custom resource (data/resourceUse.mjs).
 * @property {object} resourceCost   A custom resource as a price of the ability (data/resourceUse.mjs).
 * @property {object} weaponAttack   The weapon attack rules (data/weaponAttack.mjs).
 * @property {object} selfEffect   The timed effect on the user (data/selfEffect.mjs).
 * @property {object[]} conditions   Checks that must hold (data/conditions.mjs, helpers/conditions.mjs).
 */

/**
 * The weapon spell of the Patron of the actor holding the item (a deity's weaponSpellUuid), '' if there is none.
 * @param {Item} item
 * @return {string}
 */
export function getPatronWeaponSpell(item) {
  const actor = item.actor;
  if (!actor) return '';
  const patron = getEffectiveClassPatron(actor, item.type === 'class' ? item : null);
  return patron?.weaponSpellUuid ?? '';
}

/**
 * Read one ability of a Class/Species/Talent item in a uniform shape.
 * @param {Item} item
 * @param {number|null} [index=null]
 * @return {AbilityDescriptor|null}
 */
export function readAbility(item, index = null) {
  // An ability that replaces one the owner has (supersedes, data/abilityResources.mjs) counts more charges and dice.
  if (item.type === 'talent') {
    const s = item.system;
    return {
      item, index: null, name: item.name, type: s.abilityType, description: s.ability ?? '',
      apCost: s.abilityApCost, rpCost: s.abilityRpCost, manaCost: s.abilityManaCost,
      cooldownRounds: s.abilityCooldownRounds, roundsRemaining: s.abilityRoundsRemaining,
      effectSpellUuid: s.abilityEffectSpellUuid, chargesFormula: s.abilityChargesFormula,
      chargesUsed: s.abilityChargesUsed, chargeRecovery: foundry.utils.deepClone(s.abilityChargeRecovery ?? []),
      reaction: foundry.utils.deepClone(s.abilityReaction ?? REACTION_DEFAULTS),
      conditions: foundry.utils.deepClone(s.abilityConditions ?? []),
      manaBoost: foundry.utils.deepClone(s.abilityManaBoost ?? MANA_BOOST_DEFAULTS),
      resourceUse: foundry.utils.deepClone(s.abilityResourceUse ?? RESOURCE_USE_DEFAULTS),
      resourceCost: foundry.utils.deepClone(s.abilityResourceCost ?? RESOURCE_COST_DEFAULTS),
      weaponAttack: foundry.utils.deepClone(s.abilityWeaponAttack ?? WEAPON_ATTACK_DEFAULTS),
      selfEffect: foundry.utils.deepClone(s.abilitySelfEffect ?? SELF_EFFECT_DEFAULTS),
    };
  }
  const entry = item.system.abilities?.[index];
  if (!entry) return null;
  const upgrade = entry.supersedes?.ability && item.actor && hasAbilityNamed(item.actor, entry.supersedes.ability) ? entry.supersedes : null;
  const chargesFormula = upgrade && entry.chargesFormula?.trim() ? `(${entry.chargesFormula}) * ${upgrade.chargeFactor}` : entry.chargesFormula;
  const resourceUse = foundry.utils.deepClone(entry.resourceUse ?? RESOURCE_USE_DEFAULTS);
  if (upgrade?.rate) resourceUse.rate = upgrade.rate;
  return {
    item, index, name: entry.name || item.name, type: entry.type, description: entry.description ?? '',
    apCost: item.type === 'bloodline' && entry.apCostFormula?.trim() && item.actor ? evaluateChargeFormula(entry.apCostFormula, item.actor, entry.name || item.name, item) : entry.apCost, rpCost: entry.rpCost, manaCost: entry.manaCost,
    cooldownRounds: entry.cooldownRounds, roundsRemaining: entry.roundsRemaining,
    effectSpellUuid: entry.effectSpellFromPatron ? getPatronWeaponSpell(item) : entry.effectSpellUuid, chargesFormula,
    chargesUsed: entry.chargesUsed, chargeRecovery: foundry.utils.deepClone(entry.chargeRecovery ?? []),
    reaction: foundry.utils.deepClone(entry.reaction ?? REACTION_DEFAULTS),
    conditions: foundry.utils.deepClone(entry.conditions ?? []),
    manaBoost: foundry.utils.deepClone(entry.manaBoost ?? MANA_BOOST_DEFAULTS),
    resourceUse,
    resourceCost: foundry.utils.deepClone(entry.resourceCost ?? RESOURCE_COST_DEFAULTS),
    weaponAttack: foundry.utils.deepClone(entry.weaponAttack ?? WEAPON_ATTACK_DEFAULTS),
    selfEffect: foundry.utils.deepClone(entry.selfEffect ?? SELF_EFFECT_DEFAULTS),
  };
}

/**
 * Write runtime values (roundsRemaining, chargesUsed, chargeRecovery) of an
 * ability back to its item. Updates the descriptor itself too.
 * @param {AbilityDescriptor} ability
 * @param {{roundsRemaining?: number, chargesUsed?: number, chargeRecovery?: object[]}} patch
 * @return {Promise<void>}
 */
export async function updateAbility(ability, patch) {
  const { item, index } = ability;
  if (item.type === 'talent') {
    const update = {};
    if ('roundsRemaining' in patch) update['system.abilityRoundsRemaining'] = patch.roundsRemaining;
    if ('chargesUsed' in patch) update['system.abilityChargesUsed'] = patch.chargesUsed;
    if ('chargeRecovery' in patch) update['system.abilityChargeRecovery'] = patch.chargeRecovery;
    await item.update(update);
  } else {
    const abilities = foundry.utils.deepClone(item.system.abilities);
    abilities[index] = { ...abilities[index], ...patch };
    await item.update({ 'system.abilities': abilities });
  }
  Object.assign(ability, patch);
}

/**
 * Whether a Class ability's unlock level is reached (Species and Talent
 * abilities are always unlocked) - same rule as the Abilities tab's list.
 * @param {Actor} actor
 * @param {Item} item
 * @param {number|null} index
 * @return {boolean}
 */
function isAbilityUnlocked(actor, item, index) {
  if (!holdsAbilityList(item)) return true;
  return isAbilityAvailable(actor, item, index);
}

/**
 * Every "once" ability of the actor (a Class/Species option only once chosen
 * and unlocked).
 * @param {Actor} actor
 * @return {AbilityDescriptor[]}
 */
export function listOnceAbilities(actor) {
  const result = [];
  const replaced = getReplacedTalentIds(actor);
  for (const item of actor.items) {
    if (item.type === 'talent') {
      if (replaced.has(item.id)) continue;
      const ability = readAbility(item);
      if (ability.type === 'once') result.push(ability);
    } else if (holdsAbilityList(item)) {
      for (const index of (item.system.abilities ?? []).keys()) {
        const ability = readAbility(item, index);
        if (ability?.type !== 'once') continue;
        if (!isAbilityUnlocked(actor, item, index) || isAbilitySuperseded(actor, ability.name, item)) continue;
        result.push(ability);
      }
    }
  }
  return result;
}

/**
 * Every "once" ability of the actor that has charges.
 * @param {Actor} actor
 * @return {AbilityDescriptor[]}
 */
export function listChargeAbilities(actor) {
  const result = listOnceAbilities(actor).filter(ability => ability.chargesFormula.trim());
  // The abilities of a Blutlinie (from 20% share) that have charges, active ones as well as "once" ones.
  for (const item of actor.items) {
    if (item.type !== 'bloodline' || !hasBloodlineEffect(item.system.share)) continue;
    for (const index of (item.system.abilities ?? []).keys()) {
      const ability = readAbility(item, index);
      if (ability?.type === 'active' && ability.chargesFormula?.trim()) result.push(ability);
    }
  }
  return result;
}

/**
 * The charge state of an ability.
 * @param {Actor} actor
 * @param {AbilityDescriptor} ability
 * @return {{has: boolean, max: number, used: number, current: number}}
 */
export function getChargeState(actor, ability) {
  if (!ability.chargesFormula?.trim()) return { has: false, max: 0, used: 0, current: 0 };
  // Starkes Blut: more uses for the abilities of a Blutlinie (system.bloodlineExtraCharges).
  // Geerbte Macht / Meister der Blutlinien: a factor on the charges and on those extra uses (system.bloodlineBoost).
  const boost = ability.item?.type === 'bloodline' ? actor.system.bloodlineBoost : null;
  const extra = ability.item?.type === 'bloodline' ? (actor.system.bloodlineExtraCharges ?? 0) * (boost?.extraScale ?? 1) : 0;
  const max = chargeMaximum({
    base: evaluateChargeFormula(ability.chargesFormula, actor, ability.name, ability.item),
    factor: boost?.chargeFactor ?? 1,
    extra,
    doubled: isChargeDoubled(actor, ability.name),
    // Perfekte Wiedergeburt: once is once, however strong the blood is.
    fixed: ability.item?.system?.abilities?.[ability.index]?.onDeath?.mode === 'perfect',
    cuts: activeCuts(ability.item?.flags?.sksk?.chargeCuts?.[ability.index], game.time.worldTime).length,
  });
  const used = Math.max(0, Math.min(ability.chargesUsed ?? 0, max));
  return { has: true, max, used, current: max - used };
}

/**
 * Spend (negative) or restore (positive) charges of an ability, kept within
 * 0..max. Returns the amount that actually changed.
 * @param {Actor} actor
 * @param {AbilityDescriptor} ability
 * @param {number} delta   Positive restores, negative spends.
 * @return {Promise<number>}
 */
export async function changeCharges(actor, ability, delta) {
  const state = getChargeState(actor, ability);
  if (!state.has) return 0;
  // This use is paid with a resource instead of a charge (Hexenmeister, see abilityRolls.mjs#chooseChargeSource).
  if (delta < 0 && ability.substitute) {
    await changeResource(actor, ability.substitute.resource, -ability.substitute.cost * -delta);
    return delta;
  }
  const used = Math.max(0, Math.min(state.max, state.used - delta));
  if (used === ability.chargesUsed) return 0;
  const changed = state.used - used;
  await updateAbility(ability, { chargesUsed: used });
  return changed;
}

/**
 * Start the clocks of an ability's "time" recoveries (called when its
 * charges drop from full - the timers only run while some are missing).
 * @param {AbilityDescriptor} ability
 * @return {Promise<void>}
 */
export async function startChargeClocks(ability) {
  const now = game.time.worldTime;
  if (!ability.chargeRecovery.some(entry => entry.mode === 'time')) return;
  const chargeRecovery = ability.chargeRecovery.map(entry => (entry.mode === 'time' ? { ...entry, clock: now } : entry));
  await updateAbility(ability, { chargeRecovery });
}

/**
 * A short localized description of one recovery rule (for tooltips).
 * @param {object} entry
 * @return {string}
 */
export function describeRecovery(entry) {
  const amount = entry.amountFormula || '1';
  const unit = game.i18n.localize(`SKSK.Ability.Charges.Unit.${entry.unit}`);
  const key = {
    turnStart: 'SKSK.Ability.Charges.DescribeTurnStart',
    segments: 'SKSK.Ability.Charges.DescribeSegments',
    day: 'SKSK.Ability.Charges.DescribeDay',
    rest: 'SKSK.Ability.Charges.DescribeRest',
    genesung: 'SKSK.Ability.Charges.DescribeGenesung',
    time: 'SKSK.Ability.Charges.DescribeTime',
  }[entry.mode];
  return game.i18n.format(key, { amount, interval: entry.interval, unit });
}

/**
 * The chat line announcing restored charges.
 * @param {AbilityDescriptor} ability
 * @param {number} restored
 * @param {{current: number, max: number}} state
 * @return {string}
 */
function restoredLine(ability, restored, state) {
  return game.i18n.format('SKSK.Ability.Charges.Restored', {
    name: ability.name, amount: restored, current: Math.min(state.max, state.current + restored), max: state.max,
  });
}

/**
 * Restore the charges of one ability by the sum of the given recovery
 * amounts; returns the chat line (or "" if nothing changed).
 * @param {Actor} actor
 * @param {AbilityDescriptor} ability
 * @param {number} amount
 * @return {Promise<string>}
 */
async function restoreAndDescribe(actor, ability, amount) {
  if (amount <= 0) return '';
  const before = getChargeState(actor, ability);
  const restored = await changeCharges(actor, ability, amount);
  return restored > 0 ? restoredLine(ability, restored, before) : '';
}

const bloodGradeOf = actor => bloodGrade(actor.system.bloodlineExtraCharges, actor.system.bloodlineBoost);

/** The recovery rules of an ability that count for the owner's blood grade. */
const gradedRecovery = (actor, ability) => ability.chargeRecovery.filter(entry => recoveryCounts(entry, bloodGradeOf(actor)));

/**
 * Turn start of the ability owner's Combat turn: "turnStart" recoveries.
 * @param {Actor} actor
 * @return {Promise<string[]>}   Lines for the combined turn-start card.
 */
export async function recoverChargesOnTurnStart(actor) {
  const lines = [];
  for (const ability of listChargeAbilities(actor)) {
    if (getChargeState(actor, ability).used <= 0) continue;
    const amount = gradedRecovery(actor, ability)
      .filter(entry => entry.mode === 'turnStart')
      .reduce((sum, entry) => sum + evaluateChargeFormula(entry.amountFormula, actor), 0);
    const line = await restoreAndDescribe(actor, ability, amount);
    if (line) lines.push(line);
  }
  return lines;
}

/**
 * A Pause: "segments" recoveries (every Abschnitt of a Pause counts) and -
 * without Calendaria - "day" recoveries after an Anpassungspause or better.
 * @param {Actor} actor
 * @param {{segments: number, isBreak: boolean, tier: string|null, calendariaActive: boolean}} rest
 * @return {Promise<string[]>}
 */
export async function recoverChargesOnRest(actor, { segments, isBreak, tier, calendariaActive }) {
  const lines = [];
  for (const ability of listChargeAbilities(actor)) {
    if (getChargeState(actor, ability).used <= 0) continue;
    let amount = 0;
    let carryChanged = false;
    const grade = bloodGradeOf(actor);
    const chargeRecovery = ability.chargeRecovery.map(entry => {
      if (!recoveryCounts(entry, grade)) return entry;
      if (entry.mode === 'genesung' && tier === 'genesung') amount += evaluateChargeFormula(entry.amountFormula, actor);
      if (entry.mode === 'segments' && isBreak) {
        const total = (entry.carry ?? 0) + segments;
        const times = Math.floor(total / entry.interval);
        amount += times * evaluateChargeFormula(entry.amountFormula, actor);
        const carry = total - times * entry.interval;
        if (carry !== entry.carry) carryChanged = true;
        return { ...entry, carry };
      }
      if (entry.mode === 'day' && !calendariaActive && (tier === 'anpassung' || tier === 'genesung')) {
        amount += evaluateChargeFormula(entry.amountFormula, actor);
      }
      if (entry.mode === 'rest' && (tier === 'anpassung' || tier === 'genesung')) {
        amount += evaluateChargeFormula(entry.amountFormula, actor);
      }
      return entry;
    });
    if (carryChanged) await updateAbility(ability, { chargeRecovery });
    const line = await restoreAndDescribe(actor, ability, amount);
    if (line) lines.push(line);
  }
  return lines;
}

/**
 * A change of day (Calendaria): "day" recoveries, once per elapsed day.
 * @param {Actor} actor
 * @param {number} days
 * @return {Promise<string[]>}
 */
export async function recoverChargesOnDayChange(actor, days) {
  const lines = [];
  for (const ability of listChargeAbilities(actor)) {
    if (getChargeState(actor, ability).used <= 0) continue;
    const amount = gradedRecovery(actor, ability)
      .filter(entry => entry.mode === 'day')
      .reduce((sum, entry) => sum + days * evaluateChargeFormula(entry.amountFormula, actor), 0);
    const line = await restoreAndDescribe(actor, ability, amount);
    if (line) lines.push(line);
  }
  return lines;
}

/**
 * World time passed: "time" recoveries (every interval of minutes/hours/days
 * since the clock last ticked). A recovery only runs while charges are
 * missing - its clock is (re)started when they first drop (see
 * startChargeClocks) and by this function if it never was.
 * @param {Actor} actor
 * @return {Promise<string[]>}
 */
export async function tickChargeTimers(actor) {
  const now = game.time.worldTime;
  const lines = [];
  for (const ability of listChargeAbilities(actor)) {
    if (!ability.chargeRecovery.some(entry => entry.mode === 'time')) continue;
    if (getChargeState(actor, ability).used <= 0) continue;

    let amount = 0;
    let changed = false;
    const grade = bloodGradeOf(actor);
    const chargeRecovery = ability.chargeRecovery.map(entry => {
      if (entry.mode !== 'time' || !recoveryCounts(entry, grade)) return entry;
      const period = entry.interval * (UNIT_SECONDS[entry.unit] ?? 3600);
      // Never started (or the clock was turned back): start counting now.
      if (!(entry.clock > 0) || entry.clock > now) {
        changed = true;
        return { ...entry, clock: now };
      }
      const periods = Math.floor((now - entry.clock) / period);
      if (periods < 1) return entry;
      amount += periods * evaluateChargeFormula(entry.amountFormula, actor);
      changed = true;
      return { ...entry, clock: entry.clock + periods * period };
    });
    if (changed) await updateAbility(ability, { chargeRecovery });
    const line = await restoreAndDescribe(actor, ability, amount);
    if (line) lines.push(line);
  }
  return lines;
}

/**
 * Every actor whose abilities a world-time tick should check: all world
 * actors plus the synthetic actors of the active Scene's unlinked tokens.
 * @return {Actor[]}
 */
function getTickActors() {
  const actors = new Map(game.actors.map(actor => [actor.uuid, actor]));
  for (const token of canvas.scene?.tokens ?? []) {
    if (token.actor && !token.actorLink) actors.set(token.actor.uuid, token.actor);
  }
  return [...actors.values()];
}

/**
 * Post the restored-charge lines of one actor (whispered to the GM and the
 * actor's owners).
 * @param {Actor} actor
 * @param {string[]} lines
 * @return {Promise<void>}
 */
export async function postChargeLines(actor, lines) {
  if (!lines.length) return;
  const owners = game.users.filter(user => !user.isGM && actor.testUserPermission(user, 'OWNER')).map(user => user.id);
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="sksk-chat-card sksk-action-card">${lines.map(line => `<div class="sksk-roll-line">${line}</div>`).join('')}</div>`,
    whisper: [...ChatMessage.getWhisperRecipients('GM').map(user => user.id), ...owners],
  });
}

/**
 * Wire up the world-time based charge recovery - safe to call once from the
 * 'ready' hook. Only the table's active GM ever writes.
 */
export function registerAbilityChargeHooks() {
  Hooks.on('updateWorldTime', async (worldTime, dt) => {
    if (game.user.id !== game.users.activeGM?.id || !(dt > 0)) return;
    for (const actor of getTickActors()) {
      if (!actor.items.some(item => holdsAbilityList(item) || item.type === 'talent')) continue;
      await postChargeLines(actor, await tickChargeTimers(actor));
    }
  });
}
