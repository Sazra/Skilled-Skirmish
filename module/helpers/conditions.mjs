/**
 * Conditions of abilities (data/conditions.mjs): a list of checks, each
 * comparing a value of the actor or of an attack with a number. An ability's
 * conditions all have to hold (AND) for
 *
 * - the Active Effects of the ability (isEffectOfUnmetConditions - an effect
 *   of an ability whose conditions fail is suppressed, like one of an unchosen
 *   option),
 * - its triggered use (helpers/abilityTriggers.mjs#findTriggerAbilities),
 * - its manual use (helpers/abilityRolls.mjs).
 *
 * A check has a scope:
 * - "actor": a state of the actor (equipment, level, resources, ...);
 * - "attack": something about the attack at hand (its kind, the weapon, the
 *   target, ...). Such a check is only judged where an attack is known (a
 *   `ctx.attack`, see buildAttackContext); elsewhere - e.g. for the effects of
 *   a passive ability - it is skipped (counts as met). Same for an attack
 *   detail that is not known at that moment (a null value).
 *
 * To add a check, add an entry to CHECKS (and its label to lang
 * "SKSK.Condition.Check.<key>").
 */

import { isTalentReplaced, isReplacementActive } from './talentReplacement.mjs';
import { RANGED_WEAPON_TYPES } from '../data/weapon.mjs';
import { getEffectiveProperty, hasEffectiveProperty, isHeldOneHanded, isHeldTwoHanded, getActorCreatureCategories } from './weaponProperties.mjs';
import { getActorSkillLevel, getSkillBonusChoices, findSkillDefinition } from './skills.mjs';
import { getFaithDeities } from './patronEnemies.mjs';
import { getStatusStacks, getStatusEffectDefinitions, isCombatActive, isActorsOwnTurn } from './statusEffects.mjs';
import { getResourceDefinitions, resourceRollKey } from './resourceDefinitions.mjs';
import { getMaterials } from './materials.mjs';
import { checkFlanking } from './flanking.mjs';
import { isAbilityAvailable, isOptionEntry, holdsAbilityList } from './abilityChoice.mjs';
import { isSelfEffectRunning } from './selfEffect.mjs';

/** The kinds of attack (same as helpers/abilityTriggers.mjs#ATTACK_KINDS). */
const KINDS = ['martialArts', 'meleeWeapon', 'rangedWeapon', 'spell'];

/** The Beidhändigkeit (ambidextrous) level a second weapon needs, by the highest attribute requirement it has. */
const SECOND_WEAPON_TIERS = [{ max: 0, level: 1 }, { max: 13, level: 2 }, { max: 16, level: 3 }, { max: 20, level: 4 }];

const equippedWeapons = actor => actor.items
  .filter(item => item.type === 'weapon' && item.system.equipped)
  .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
const equippedArmor = actor => actor.items.filter(item => item.type === 'armor' && item.system.equipped);
const isRangedType = weapon => RANGED_WEAPON_TYPES.includes(weapon.system.weaponType);
const percent = (value, max) => (max > 0 ? Math.round((value / max) * 100) : 0);

/**
 * The Beidhändigkeit level a weapon needs when it is the second weapon.
 * @param {object} system   A Weapon's system data.
 * @return {number}
 */
function requiredAmbidextrousLevel(system) {
  const requirement = Math.max(0, ...['heavy', 'demanding', 'draining'].map(key => getEffectiveProperty(system, key)?.value ?? 0));
  return SECOND_WEAPON_TIERS.find(tier => requirement <= tier.max)?.level ?? 99;
}

/**
 * Whether the actor holds a weapon in each hand: exactly two equipped weapons, none of them a bow or held with both hands
 * (Zweiwaffenkämpfer).
 * @param {Actor} actor
 * @return {boolean}
 */
export function isDualWielding(actor) {
  const list = equippedWeapons(actor);
  return list.length === 2 && list.every(weapon => weapon.system.weaponType !== 'bow' && !isHeldTwoHanded(actor, weapon.system));
}

/**
 * Whether a weapon is a second weapon of the actor: not the first of its
 * equipped weapons (the first one, in item order, is the main weapon).
 * @param {Actor} actor
 * @param {Item} weapon
 * @return {boolean}
 */
export function isSecondWeapon(actor, weapon) {
  const list = equippedWeapons(actor);
  const index = list.findIndex(item => item.id === weapon.id);
  return index > 0;
}

/**
 * @typedef {object} ConditionCheck
 * @property {"equipment"|"creature"|"attack"} group   Where the check is listed.
 * @property {"actor"|"attack"} scope
 * @property {string|null} param   The kind of choice the check needs (a key of paramChoices), or null.
 * @property {boolean} [bool]   A yes/no check (1/0).
 * @property {function(Actor, string, object): (number|null)} value   The value to compare; null = not known here.
 */

/** @type {Object<string, ConditionCheck>} */
export const CHECKS = {
  // --- Equipment -----------------------------------------------------------
  weaponCount: { group: 'equipment', scope: 'actor', param: null, value: actor => equippedWeapons(actor).length },
  weaponTypeCount: {
    group: 'equipment', scope: 'actor', param: 'weaponType',
    value: (actor, param) => equippedWeapons(actor).filter(weapon => weapon.system.weaponType === param).length,
  },
  meleeWeaponCount: { group: 'equipment', scope: 'actor', param: null, value: actor => equippedWeapons(actor).filter(weapon => !isRangedType(weapon)).length },
  rangedWeaponCount: { group: 'equipment', scope: 'actor', param: null, value: actor => equippedWeapons(actor).filter(isRangedType).length },
  twoHandedCount: {
    group: 'equipment', scope: 'actor', param: null,
    value: actor => equippedWeapons(actor).filter(weapon => isHeldTwoHanded(actor, weapon.system)).length,
  },
  oneHandedCount: {
    group: 'equipment', scope: 'actor', param: null,
    value: actor => equippedWeapons(actor).filter(weapon => weapon.system.weaponType !== 'bow' && !isHeldTwoHanded(actor, weapon.system)).length,
  },
  weaponPropertyCount: {
    group: 'equipment', scope: 'actor', param: 'property',
    value: (actor, param) => equippedWeapons(actor).filter(weapon => hasEffectiveProperty(weapon.system, param)).length,
  },
  armorCount: {
    group: 'equipment', scope: 'actor', param: 'armorType',
    value: (actor, param) => equippedArmor(actor).filter(armor => armor.system.armorType === param).length,
  },
  armorPropertyCount: {
    group: 'equipment', scope: 'actor', param: 'property',
    value: (actor, param) => equippedArmor(actor).filter(armor => hasEffectiveProperty(armor.system, param)).length,
  },
  armorMaterialCount: {
    group: 'equipment', scope: 'actor', param: 'material',
    value: (actor, param) => equippedArmor(actor).filter(armor => armor.system.material === param).length,
  },
  // Duellant: the main weapon (the first equipped one) is held with one hand, and the other hand is free or holds a dagger.
  mainHandOneHanded: {
    group: 'equipment', scope: 'actor', param: null, bool: true,
    value: actor => {
      const main = equippedWeapons(actor)[0];
      return main && main.system.weaponType !== 'bow' && !isHeldTwoHanded(actor, main.system) ? 1 : 0;
    },
  },
  offHandFreeOrDagger: {
    group: 'equipment', scope: 'actor', param: null, bool: true,
    value: actor => {
      const list = equippedWeapons(actor);
      if (list.length <= 1) return 1;
      return list.length === 2 && list[1].system.weaponType === 'dagger' && !isHeldTwoHanded(actor, list[1].system) ? 1 : 0;
    },
  },
  secondWeaponUsable: {
    group: 'equipment', scope: 'actor', param: null, bool: true,
    value: (actor) => {
      const seconds = equippedWeapons(actor).slice(1);
      if (!seconds.length) return 0;
      const level = getActorSkillLevel(actor, 'ambidextrous');
      return seconds.every(weapon => level >= requiredAmbidextrousLevel(weapon.system)) ? 1 : 0;
    },
  },

  // --- Creature ------------------------------------------------------------
  level: { group: 'creature', scope: 'actor', param: null, value: actor => actor.system.resources?.level?.value ?? 1 },
  // The factor Geerbte Macht (3) / Meister der Blutlinien (5) put on Blutlinie charges; 1 without either.
  bloodlineFactor: { group: 'creature', scope: 'actor', param: null, value: actor => actor.system.bloodlineBoost?.chargeFactor ?? 1 },
  lifePercent: { group: 'creature', scope: 'actor', param: null, value: actor => percent(actor.system.life?.value ?? 0, actor.system.life?.max ?? 0) },
  manaPercent: { group: 'creature', scope: 'actor', param: null, value: actor => percent(actor.system.mana?.value ?? 0, actor.system.mana?.max ?? 0) },
  barrier: { group: 'creature', scope: 'actor', param: null, value: actor => actor.system.barrier?.value ?? 0 },
  negativeLife: { group: 'creature', scope: 'actor', param: null, bool: true, value: actor => ((actor.system.negativeLife?.value ?? 0) > 0 ? 1 : 0) },
  status: { group: 'creature', scope: 'actor', param: 'status', value: (actor, param) => getStatusStacks(actor, param) },
  resource: {
    group: 'creature', scope: 'actor', param: 'resource',
    value: (actor, param) => {
      const definition = getResourceDefinitions().find(def => def.id === param);
      return definition ? Number(actor.getRollData()[resourceRollKey(definition.abbreviation)]) || 0 : 0;
    },
  },
  hasResource: {
    group: 'creature', scope: 'actor', param: 'resource', bool: true,
    value: (actor, param) => ((actor.system.customResources ?? []).some(entry => entry.definitionId === param) ? 1 : 0),
  },
  selfEffectActive: {
    group: 'creature', scope: 'actor', param: 'selfEffect', bool: true,
    value: (actor, param) => (isSelfEffectRunning(actor, param) ? 1 : 0),
  },
  // A Class/Species option the actor has chosen (a Bard's school): its own abilities count only then.
  abilityChosen: {
    group: 'creature', scope: 'actor', param: 'optionAbility', bool: true,
    value: (actor, param) => {
      for (const item of actor.items) {
        if (item.type !== 'class' && item.type !== 'species') continue;
        const index = (item.system.abilities ?? []).findIndex(entry => isOptionEntry(entry) && (entry.name || item.name) === param);
        if (index >= 0 && isAbilityAvailable(actor, item, index)) return 1;
      }
      return 0;
    },
  },
  skillLevel: { group: 'creature', scope: 'actor', param: 'skill', value: (actor, param) => getActorSkillLevel(actor, param) },
  // The most skills of one Patron that are at their highest level (Kardinal: four).
  patronSkillsMaxed: {
    group: 'creature', scope: 'actor', param: null,
    value: actor => Math.max(0, ...getFaithDeities(actor).map(deity => (deity.skills ?? [])
      .filter(skill => [5, 10].includes(findSkillDefinition(skill)?.maxLevel) && getActorSkillLevel(actor, skill) >= findSkillDefinition(skill).maxLevel).length)),
  },
  talentCount: {
    group: 'creature', scope: 'actor', param: 'talentType',
    value: (actor, param) => actor.items.filter(item => item.type === 'talent' && item.system.talentType === param).length,
  },
  attributeValue: { group: 'creature', scope: 'actor', param: 'attribute', value: (actor, param) => actor.system.attributes?.[param]?.value ?? 0 },
  attributeMod: { group: 'creature', scope: 'actor', param: 'attribute', value: (actor, param) => actor.system.attributes?.[param]?.mod ?? 0 },
  inspirationCharges: { group: 'creature', scope: 'actor', param: null, value: actor => actor.system.inspirationCharges?.value ?? 0 },
  inCombat: { group: 'creature', scope: 'actor', param: null, bool: true, value: () => (isCombatActive() ? 1 : 0) },
  ownTurn: { group: 'creature', scope: 'actor', param: null, bool: true, value: actor => (isCombatActive() && isActorsOwnTurn(actor) ? 1 : 0) },
  summonCount: { group: 'creature', scope: 'actor', param: null, value: actor => (actor.system.summons ?? []).filter(summon => summon.summoned).length },
  totemCount: { group: 'creature', scope: 'actor', param: null, value: actor => (actor.system.totems ?? []).filter(totem => totem.active).length },

  // --- Attack (only where an attack is known) ------------------------------
  attackKind: { group: 'attack', scope: 'attack', param: 'attackKind', bool: true, value: (actor, param, ctx) => (ctx.kind ? Number(ctx.kind === param) : null) },
  attackWeaponType: {
    group: 'attack', scope: 'attack', param: 'weaponType', bool: true,
    value: (actor, param, ctx) => (ctx.weaponType ? Number(ctx.weaponType === param) : null),
  },
  // An attack without a weapon (Martial Arts, a spell) is not held two-handed / not with a second weapon.
  attackTwoHanded: { group: 'attack', scope: 'attack', param: null, bool: true, value: (actor, param, ctx) => (ctx.weaponKnown === false ? null : Number(!!(ctx.weapon && ctx.twoHanded))) },
  attackSecondWeapon: { group: 'attack', scope: 'attack', param: null, bool: true, value: (actor, param, ctx) => (ctx.weaponKnown === false ? null : Number(!!(ctx.weapon && ctx.secondWeapon))) },
  targetCategory: {
    group: 'attack', scope: 'attack', param: 'creatureCategory', bool: true,
    value: (actor, param, ctx) => (ctx.defender ? Number(getActorCreatureCategories(ctx.defender).has(param)) : null),
  },
  targetStatus: { group: 'attack', scope: 'attack', param: 'status', value: (actor, param, ctx) => (ctx.defender ? getStatusStacks(ctx.defender, param) : null) },
  targetMarked: {
    group: 'attack', scope: 'attack', param: null, bool: true,
    value: (actor, param, ctx) => (ctx.defender ? Number((ctx.defender.system.hitBonusAgainstAll ?? 0) > 0) : null),
  },
  // The target belongs to a creature category the actor tracks (system.trackedCategories, Erlegen).
  targetTracked: {
    group: 'attack', scope: 'attack', param: null, bool: true,
    value: (actor, param, ctx) => (ctx.defender
      ? Number([...getActorCreatureCategories(ctx.defender)].some(category => (actor.system.trackedCategories?.[category] ?? 0) > 0))
      : null),
  },
  targetFlanked: { group: 'attack', scope: 'attack', param: null, bool: true, value: (actor, param, ctx) => (ctx.defender ? Number(!!ctx.flanked) : null) },
  // The magic school of a spell attack (a spell of the school Kampfkunst, ...); weapon attacks have none.
  attackSchool: {
    group: 'attack', scope: 'attack', param: 'school', bool: true,
    value: (actor, param, ctx) => (ctx.kind === 'spell' ? Number(ctx.school === param) : null),
  },
  damageType: {
    group: 'attack', scope: 'attack', param: 'damageType', bool: true,
    value: (actor, param, ctx) => (ctx.damageTypes?.length ? Number(ctx.damageTypes.includes(param)) : null),
  },
  attackHit: { group: 'attack', scope: 'attack', param: null, bool: true, value: (actor, param, ctx) => (ctx.hit === null || ctx.hit === undefined ? null : Number(!!ctx.hit)) },
  attackCrit: {
    group: 'attack', scope: 'attack', param: 'critKind', bool: true,
    value: (actor, param, ctx) => (ctx.crit === undefined ? null : Number(ctx.crit === param)),
  },
  naturalRoll: { group: 'attack', scope: 'attack', param: null, value: (actor, param, ctx) => (Number.isFinite(ctx.natural) ? ctx.natural : null) },
};

const COMPARE = {
  eq: (a, b) => a === b,
  gt: (a, b) => a > b,
  lt: (a, b) => a < b,
  ge: (a, b) => a >= b,
  le: (a, b) => a <= b,
};

/**
 * Whether one condition holds. A check that cannot be judged here (an attack
 * check without attack, an unknown check, a detail that is not known) counts as
 * met.
 * @param {Actor} actor
 * @param {{check: string, param?: string, operator: string, value: number}} condition
 * @param {{attack?: object}} [ctx]
 * @return {boolean}
 */
export function evaluateCondition(actor, condition, ctx = {}) {
  const check = CHECKS[condition.check];
  if (!check) return true;
  if (check.scope === 'attack' && !ctx.attack) return true;
  const value = check.value(actor, condition.param ?? '', ctx.attack ?? {});
  if (value === null || value === undefined) return true;
  // A yes/no check is only ever compared for equality.
  const compare = check.bool ? COMPARE.eq : (COMPARE[condition.operator] ?? COMPARE.eq);
  return compare(value, Number(condition.value));
}

/**
 * Whether all conditions hold (no conditions: yes).
 * @param {Actor} actor
 * @param {Array<{check: string, param?: string, operator: string, value: number}>} conditions
 * @param {{attack?: object}} [ctx]   attack: see buildAttackContext.
 * @return {boolean}
 */
export function evaluateConditions(actor, conditions, ctx = {}) {
  if (!actor || !conditions?.length) return true;
  return conditions.every(condition => evaluateCondition(actor, condition, ctx));
}

/**
 * What a check about an attack looks at.
 * @param {object} data
 * @param {Actor} data.attacker
 * @param {string} data.kind   One of the attack kinds.
 * @param {Item|null} [data.weapon]   The weapon item (null for Martial Arts and spells).
 * @param {Actor|null} [data.defender]
 * @param {string[]} [data.damageTypes]
 * @param {boolean|null} [data.hit]   null = not decided yet.
 * @param {"success"|"failure"|null} [data.crit]   undefined = not known.
 * @param {number|null} [data.natural]   The natural d20 of the attack roll, if known.
 * @param {boolean} [data.weaponKnown=true]   false if the weapon of the attack is not known here (an incoming attack).
 * @return {object}
 */
export function buildAttackContext({ attacker, kind, weapon = null, defender = null, damageTypes = [], hit = null, crit, natural = null, weaponKnown = true, school = null }) {
  let flanked = false;
  try {
    flanked = !!(attacker && defender && defender !== attacker && checkFlanking(attacker, defender).flanking);
  } catch (error) {
    flanked = false;
  }
  return {
    kind,
    weapon,
    weaponType: weapon ? weapon.system.weaponType : (kind === 'martialArts' ? 'martialArts' : null),
    twoHanded: weapon ? isHeldTwoHanded(attacker, weapon.system) : false,
    secondWeapon: weapon && attacker ? isSecondWeapon(attacker, weapon) : false,
    defender, flanked, damageTypes, hit, crit, natural, weaponKnown, school,
  };
}

/**
 * The kind of an attack, from what the attack resolution knows of it.
 * @param {{comparisonType?: string, killSkillKey?: string|null, damageDice?: Array<{melee?: boolean}>}} attack
 * @return {"martialArts"|"meleeWeapon"|"rangedWeapon"|"spell"}
 */
export function classifyAttack({ comparisonType = 'armorClass', killSkillKey = null, damageDice = [] } = {}) {
  if (comparisonType === 'magicResistance') return 'spell';
  if (killSkillKey === 'martialArts') return 'martialArts';
  return damageDice.some(die => die.melee) ? 'meleeWeapon' : 'rangedWeapon';
}

/**
 * The attack context (buildAttackContext) of an attack from what attack
 * resolution carries: its comparison type, weapon skill and damage dice.
 * @param {Actor} attacker
 * @param {{comparisonType?: string, killSkillKey?: string|null, damageDice?: object[]}} attack
 * @param {Actor|null} [defender]
 * @return {object}
 */
export function attackContextOf(attacker, { comparisonType = 'armorClass', killSkillKey = null, damageDice = [] } = {}, defender = null) {
  const weaponUuid = damageDice.find(die => die.weaponUuid)?.weaponUuid;
  let weapon = null;
  try { weapon = weaponUuid ? fromUuidSync(weaponUuid) : null; } catch (error) { weapon = null; }
  return buildAttackContext({
    attacker, kind: classifyAttack({ comparisonType, killSkillKey, damageDice }), weapon, defender,
    damageTypes: damageDice.map(die => die.damageType),
  });
}

/**
 * The Vorteil/Nachteil an actor's abilities recommend for an attack: the sum of
 * the "attackAdvantage" (+1/-1) of every available ability whose conditions
 * hold for that attack (data/abilityOnce.mjs#attackAdvantage).
 * @param {Actor|null} actor
 * @param {object} attackContext   See buildAttackContext.
 * @return {number}
 */
export function getAbilityAttackAdvantage(actor, attackContext) {
  if (!actor) return 0;
  let score = 0;
  for (const item of actor.items) {
    if (item.type === 'talent') {
      const value = item.system.abilityAttackAdvantage ?? 0;
      if (value && evaluateConditions(actor, item.system.abilityConditions, { attack: attackContext })) score += value;
    } else if (holdsAbilityList(item)) {
      (item.system.abilities ?? []).forEach((entry, index) => {
        // 2 = "kein Nachteil" (abilitiesBlockDisadvantage), not a score.
        if (!entry.attackAdvantage || entry.attackAdvantage === 2 || !isAbilityAvailable(actor, item, index)) return;
        if (evaluateConditions(actor, entry.conditions, { attack: attackContext })) score += entry.attackAdvantage;
      });
    }
  }
  return score;
}

/**
 * Whether an ability of the actor rules out Nachteil for this attack (the attackAdvantage "Kein Nachteil", Erlegen).
 * @param {Actor|null} actor
 * @param {object} attackContext   See buildAttackContext.
 * @return {boolean}
 */
export function abilitiesBlockDisadvantage(actor, attackContext) {
  if (!actor) return false;
  for (const item of actor.items) {
    if (!holdsAbilityList(item)) continue;
    const abilities = item.system.abilities ?? [];
    for (let index = 0; index < abilities.length; index++) {
      const entry = abilities[index];
      if (entry.attackAdvantage !== 2 || !isAbilityAvailable(actor, item, index)) continue;
      if (evaluateConditions(actor, entry.conditions, { attack: attackContext })) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------

/**
 * Whether the conditions of an ability hold for using it by hand; if not, a
 * warning names the ability.
 * @param {Actor} actor
 * @param {string} name
 * @param {Array} conditions
 * @return {boolean}
 */
export function conditionsMetOrWarn(actor, name, conditions) {
  if (evaluateConditions(actor, conditions)) return true;
  ui.notifications.warn(game.i18n.format('SKSK.Condition.NotMet', { name }));
  return false;
}

let evaluatingSuppression = false;

/**
 * Whether an Active Effect belongs to an ability whose conditions do not hold
 * (so it is suppressed): an effect of a Class/Species ability (flag
 * sksk.abilityIndex), or any effect of a Talent with conditions. An effect with
 * a flag sksk.conditions has those instead (an empty list = none: it always
 * counts). Only the conditions that can be judged without an attack count.
 * Never throws.
 * @param {ActiveEffect} effect
 * @return {boolean}
 */
export function isEffectOfUnmetConditions(effect) {
  if (evaluatingSuppression) return false;
  // Mythic talents: the effects of a replaced talent rest; effects flagged sksk.requiresReplacement only count while the talent replaces.
  const owner = effect.parent;
  if (owner?.documentName === 'Item' && owner.type === 'talent') {
    try {
      if (isTalentReplaced(owner)) return true;
      if (effect.getFlag?.('sksk', 'requiresReplacement') && !isReplacementActive(owner)) return true;
    } catch (error) { /* items not ready yet */ }
  }
  // The managed effects of a talent's skill/element choices are the player's choice, not part of the gated ability.
  if (effect.getFlag?.('sksk', 'skillChoiceEffect') || effect.getFlag?.('sksk', 'elementChoiceEffect')) return false;
  const item = effect.parent;
  if (item?.documentName !== 'Item') return false;
  const actor = item.parent;
  if (actor?.documentName !== 'Actor') return false;
  let conditions = null;
  const ownConditions = effect.getFlag?.('sksk', 'conditions');
  if (Array.isArray(ownConditions)) {
    conditions = ownConditions;
  } else if (item.type === 'talent') {
    conditions = item.system.abilityConditions;
  } else if (holdsAbilityList(item)) {
    const index = effect.getFlag?.('sksk', 'abilityIndex');
    if (Number.isInteger(index)) conditions = item.system.abilities?.[index]?.conditions;
  }
  if (!conditions?.length) return false;
  evaluatingSuppression = true;
  try {
    return !evaluateConditions(actor, conditions);
  } catch (error) {
    return false;
  } finally {
    evaluatingSuppression = false;
  }
}

// ---------------------------------------------------------------------------
// Choices for the item sheet
// ---------------------------------------------------------------------------

/**
 * The names of the abilities that are self effects (data/selfEffect.mjs) - Classes, Species and Talents.
 * @return {Object<string, string>}
 */
function selfEffectAbilityNames() {
  const names = new Set();
  for (const item of game.items) {
    if (item.type === 'talent') {
      if (item.system.abilitySelfEffect?.enabled) names.add(item.name);
    } else if (holdsAbilityList(item)) {
      for (const entry of item.system.abilities ?? []) if (entry.selfEffect?.enabled) names.add(entry.name || item.name);
    }
  }
  return Object.fromEntries([...names].sort().map(name => [name, name]));
}

/**
 * The names of the options of Class/Species abilities (the schools, paths, ... one chooses).
 * @return {Object<string, string>}
 */
function optionAbilityNames() {
  const names = new Set();
  for (const item of game.items) {
    if (item.type !== 'class' && item.type !== 'species') continue;
    for (const entry of item.system.abilities ?? []) if (isOptionEntry(entry)) names.add(entry.name || item.name);
  }
  return Object.fromEntries([...names].sort().map(name => [name, name]));
}

/**
 * The lists the condition rows of the item sheet choose from.
 * @return {{checks: Array, operators: object, params: Object<string, object|Array>, paramOf: Object<string, string>, bool: Object<string, boolean>}}
 */
export function getConditionChoices() {
  const groupKey = group => `SKSK.Condition.Group.${group}`;
  const checks = Object.entries(CHECKS).map(([key, check]) => ({ value: key, label: `SKSK.Condition.Check.${key}`, group: groupKey(check.group) }));
  const named = (list, nameOf) => Object.fromEntries(list.map(entry => [nameOf.id(entry), nameOf.name(entry)]));
  return {
    checks,
    operators: { eq: '=', gt: '>', lt: '<', ge: '≥', le: '≤' },
    params: {
      weaponType: Object.fromEntries(Object.entries(CONFIG.SKSK.skills.weapons).map(([key, def]) => [key, def.label])),
      armorType: CONFIG.SKSK.armorTypes,
      property: Object.fromEntries(Object.entries(CONFIG.SKSK.modelProperties).map(([key, def]) => [key, def.label])),
      material: Object.fromEntries(getMaterials().map(material => [material.name, material.name])),
      status: named(getStatusEffectDefinitions(), { id: def => def.id, name: def => def.name }),
      resource: named(getResourceDefinitions(), { id: def => def.id, name: def => def.name || def.abbreviation }),
      selfEffect: selfEffectAbilityNames(),
      optionAbility: optionAbilityNames(),
      skill: getSkillBonusChoices(),
      talentType: CONFIG.SKSK.talentTypes,
      attribute: CONFIG.SKSK.attributes,
      creatureCategory: CONFIG.SKSK.creatureCategories,
      damageType: CONFIG.SKSK.damageTypes,
      school: Object.fromEntries(Object.entries({ ...CONFIG.SKSK.skills.magicSchools, ...CONFIG.SKSK.combinedMagicSchools }).map(([key, def]) => [key, def?.label ?? def])),
      attackKind: Object.fromEntries(KINDS.map(kind => [kind, `SKSK.Ability.Reaction.Kind.${kind}`])),
      critKind: { success: 'SKSK.Condition.Crit.success', failure: 'SKSK.Condition.Crit.failure' },
    },
    paramOf: Object.fromEntries(Object.entries(CHECKS).filter(([, check]) => check.param).map(([key, check]) => [key, check.param])),
    bool: Object.fromEntries(Object.entries(CHECKS).filter(([, check]) => check.bool).map(([key]) => [key, true])),
  };
}
