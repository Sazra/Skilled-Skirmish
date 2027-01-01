/**
 * Vorteil/Nachteil EMPFEHLUNGEN for the roll dialogs. Nothing here ever forces
 * or preselects a mode: the dialogs only mark the recommended button
 * "(empfohlen)", the player can always still choose Vorteil/Neutral/Nachteil.
 *
 * Every Active Effect key (system.attributeRollAdvantage.<attr>,
 * system.skillRollAdvantage.<skill>, system.weaponAttackAdvantage.<weapon>,
 * system.allRollsAdvantage, system.attackAdvantageAll,
 * system.weaponAttackAdvantageAll, system.spellAttackAdvantageAll) adds +1
 * (Vorteil) or -1 (Nachteil) to a score; flanking adds +1. The sign of the
 * summed score is the recommendation - stacked sources outweigh each other,
 * a tie (score 0) recommends nothing.
 */

import { attackContextOf, getAbilityAttackAdvantage, abilitiesBlockDisadvantage } from './conditions.mjs';
import { wallBetween } from './walls.mjs';
import { hasCompanionNear, packLeaderScore } from './companions.mjs';
import { getAllyTokens } from './tokenDistance.mjs';

/**
 * The recommendation a score stands for.
 * @param {number} score
 * @return {"advantage"|"disadvantage"|null}
 */
export function recommendationFromScore(score) {
  if (score > 0) return 'advantage';
  if (score < 0) return 'disadvantage';
  return null;
}

/**
 * Combined score of several recommendation sources.
 * @param {...number} parts
 * @return {number}
 */
function sum(...parts) {
  return parts.reduce((total, part) => total + (Number(part) || 0), 0);
}

/**
 * At 0 Life every d20 roll gets a Nachteil recommendation (-1), unless the creature ignores it
 * (system.zeroLifeDisadvantageIgnored, Untote Konstitution).
 * @param {Actor|null} actor
 * @return {number}
 */
export function zeroLifeScore(actor) {
  return weakenedScore(actor) + noLifeScore(actor);
}

function noLifeScore(actor) {
  const system = actor?.system;
  if (!system || system.zeroLifeDisadvantageIgnored) return 0;
  return system.life && system.life.value <= 0 && system.life.max > 0 ? -1 : 0;
}

/** Schwächendes Licht: while charges are left, every d20 roll has Nachteil (helpers/lightSpells.mjs uses them up). */
function weakenedScore(actor) {
  return [...(actor?.effects ?? [])].some(effect => (effect.flags?.sksk?.d20Charges ?? 0) > 0 && !effect.disabled && !effect.duration?.expired) ? -1 : 0;
}

/**
 * Score for a plain (non-attack) D20 roll.
 * @param {Actor} actor
 * @param {{attributes?: string[], skillKey?: string|null}} [options]
 *   attributes: the attribute(s) the roll uses (each one's key counts);
 *   skillKey: the skill the roll is a check of.
 * @return {number}
 */
export function getRollScore(actor, { attributes = [], skillKey = null, variant = null, extra = 0 } = {}) {
  const system = actor?.system;
  if (!system) return 0;
  return sum(
    zeroLifeScore(actor),
    system.allRollsAdvantage,
    system.nonAttackRollsAdvantage,
    ...attributes.map(key => system.attributeRollAdvantage?.[key]),
    skillKey ? system.skillRollAdvantage?.[skillKey] : 0,
    variant ? system.skillVariantAdvantage?.[variant] : 0,
    extra,
  );
}

/**
 * Recommended mode for a plain D20 roll (attribute check, skill check).
 * @param {Actor} actor
 * @param {{attributes?: string[], skillKey?: string|null}} [options]
 * @return {"advantage"|"disadvantage"|null}
 */
export function recommendRollMode(actor, options = {}) {
  return recommendationFromScore(getRollScore(actor, options));
}

/**
 * The Vorteil/Nachteil of saves against a status (system.statusSaveAdvantage.<status>). Statuses of the world (not built
 * into the system) have no data field, so their key is read from the effects themselves.
 * @param {Actor|null} actor
 * @param {string} id
 * @return {number}
 */
export function statusSaveScore(actor, id) {
  if (CONFIG.SKSK.predefinedStatusEffects.some(def => def.id === id)) return Number(actor?.system?.statusSaveAdvantage?.[id]) || 0;
  const key = `system.statusSaveAdvantage.${id}`;
  return sum(...(actor?.appliedEffects ?? []).flatMap(effect => (effect.system?.changes ?? effect.changes ?? [])
    .filter(change => change.key === key).map(change => change.value)));
}

/**
 * The mode of a roll nobody is asked about: the actor's own preset (GM tab) and the Vorteil/Nachteil keys count together.
 * @param {Actor} actor
 * @param {number} score   See saveScore / getRollScore.
 * @return {"advantage"|"neutral"|"disadvantage"}
 */
export function automaticRollMode(actor, score) {
  const preset = actor?.system?.genericCriticalRollMode;
  return recommendationFromScore(score + (preset === 'advantage' ? 1 : preset === 'disadvantage' ? -1 : 0)) ?? 'neutral';
}

/**
 * Recommended mode for a saving throw / check that uses the best of several
 * tested attributes and skills - the same one the roll itself picks (highest
 * attribute modifier or skill level, the first of equals), so the
 * recommendation belongs to the option that is actually rolled.
 * @param {Actor} actor
 * @param {{testAttributes?: object, testSkills?: string[], modField?: string,
 *   getSkillLevel?: function(string): number}} options
 *   testAttributes: {attributeKey: boolean}; getSkillLevel resolves a skill's level; fromSpell: the save is caused by a spell.
 * @return {"advantage"|"disadvantage"|null}
 */
export function recommendSaveMode(actor, options = {}) {
  return recommendationFromScore(saveScore(actor, options));
}

/** The score behind recommendSaveMode. */
export function saveScore(actor, { testAttributes = {}, testSkills = [], modField = 'mod', getSkillLevel = () => 0, fromSpell = false, statuses = [], spellName = '', disadvantageStatuses = '', damageTypes = [] } = {}) {
  let best = null;
  for (const [attributeKey, enabled] of Object.entries(testAttributes ?? {})) {
    if (!enabled) continue;
    const value = actor?.system?.attributes?.[attributeKey]?.[modField] ?? 0;
    if (!best || value > best.value) best = { value, attributes: [attributeKey], skillKey: null };
  }
  for (const skillKey of testSkills ?? []) {
    const value = getSkillLevel(skillKey);
    if (!best || value > best.value) best = { value, attributes: [], skillKey };
  }
  // The saves a spell causes: system.spellSaveAdvantage.<attribute> counts on top (Gefühl für Gefahren).
  const spellScore = fromSpell && best?.attributes?.length ? sum(actor?.system?.spellSaveAdvantage?.[best.attributes[0]]) : 0;
  // Skill checks that are saves against a spell (Mystische Sinne: Beobachtung): system.spellSkillSaveAdvantage.<skill>.
  const spellSkillScore = fromSpell && best?.skillKey ? sum(actor?.system?.spellSkillSaveAdvantage?.[best.skillKey]) : 0;
  // Saves against the effects of a status (Körperkontrolle: Umgeworfen, Festgehalten, ...): system.statusSaveAdvantage.<status>.
  const statusScore = sum(...[...new Set(statuses ?? [])].map(id => statusSaveScore(actor, id)));
  // Perfektes Gedächtnis: a spell saved against before.
  const memoryScore = fromSpell && remembersSpell(actor, spellName) ? 1 : 0;
  // Sturm, Niederdrücken: creatures in the air are at Nachteil.
  const airborne = String(disadvantageStatuses ?? '').split(',').map(id => id.trim()).some(id => id && actor?.statuses?.has(id)) ? -1 : 0;
  // Saves against spells of a damage type (Dunkler Strahl): system.spellDamageSaveAdvantage.<type>.
  const typeScore = fromSpell ? sum(...[...new Set(damageTypes)].map(type => actor?.system?.spellDamageSaveAdvantage?.[type])) : 0;
  // Lied der Macht: saves against mental effects and against instant death.
  const mind = damageTypes.includes('mental') || (statuses ?? []).some(id => id === 'charmed' || id === 'feared')
    ? sum(actor?.system?.mentalSaveAdvantage) : 0;
  const death = damageTypes.includes('kill') ? sum(actor?.system?.deathSaveAdvantage) : 0;
  return getRollScore(actor, best ?? {}) + spellScore + spellSkillScore + statusScore + memoryScore + airborne + typeScore + mind + death;
}

/**
 * Whether an actor with system.spellMemory already made a saving throw against the spell of this name.
 * @param {Actor} actor
 * @param {string} spellName
 */
export function remembersSpell(actor, spellName) {
  return (actor?.system?.spellMemory ?? 0) > 0 && !!spellName && (actor.flags?.sksk?.spellsSeen ?? []).includes(spellName);
}

/**
 * Recommended mode for an Angriffswurf's evaluation.
 * @param {Actor|null} attacker
 * @param {{comparisonType?: string, killSkillKey?: string|null, flanking?: boolean, defender?: Actor|null, damageDice?: object[]}} [options]
 *   comparisonType "armorClass" = weapon/Martial Arts attack (killSkillKey is
 *   the weapon skill), "magicResistance" = spell attack; defender: the one
 *   attacked, if known (its attackedAdvantageAll counts too); damageDice: the
 *   attack's dice (the weapon used), for the abilities that recommend an
 *   advantage for certain attacks only (conditions, "attackAdvantage").
 * @return {"advantage"|"disadvantage"|null}
 */
/** Genauer Schlag (effect flags.sksk.attackMark, its origin is the caster's spell): the next attack against this creature. */
function attackMarkScore(attacker, defender) {
  if (!attacker || !defender) return 0;
  const marked = defender.effects?.some(effect => !effect.disabled && effect.flags?.sksk?.attackMark && effect.origin
    && fromUuidSync(effect.origin)?.actor === attacker);
  return marked ? 1 : 0;
}

export function recommendAttackMode(attacker, { comparisonType = 'armorClass', killSkillKey = null, flanking = false, defender = null, damageDice = [], lineProjectile = false } = {}) {
  const system = attacker?.system;
  let score = (flanking ? 1 : 0) + sum(defender?.system?.attackedAdvantageAll);
  // Heilige Waffe: the first attack of the round with the blessed weapon.
  if (damageDice.some(die => die.firstStrike)) score += 1;
  // Companions: Vorteil while a companion is near (Tierpartner), Nachteil for attacks against a pack leader's side (Rudelführer).
  if (attacker?.system?.companionNearAdvantage > 0 && hasCompanionNear(attacker)) score += 1;
  score += packLeaderScore(defender);
  score += attackMarkScore(attacker, defender);
  // Horde: a marked subordinate with an ally close by has Vorteil on its weapon (and Martial Arts) attacks.
  const allyRange = attacker?.system?.allyNearAttackAdvantage ?? 0;
  if (allyRange > 0 && comparisonType === 'armorClass' && getAllyTokens(attacker, allyRange).length) score += 1;
  if (attacker) {
    try {
      score += getAbilityAttackAdvantage(attacker, attackContextOf(attacker, { comparisonType, killSkillKey, damageDice }, defender));
    } catch (error) {
      console.warn('sksk | ability attack advantage failed', error);
    }
  }
  if (system) {
    score += sum(zeroLifeScore(attacker), system.allRollsAdvantage, system.attackAdvantageAll);
    if (comparisonType === 'magicResistance') {
      score += sum(system.spellAttackAdvantageAll);
    } else {
      score += sum(system.weaponAttackAdvantageAll, killSkillKey ? system.weaponAttackAdvantage?.[killSkillKey] : 0);
    }
  }
  // Erlegen: an ability rules out Nachteil for this attack.
  if (score < 0 && attacker) {
    try {
      if (abilitiesBlockDisadvantage(attacker, attackContextOf(attacker, { comparisonType, killSkillKey, damageDice }, defender))) score = 0;
    } catch (error) {
      console.warn('sksk | ability no-disadvantage failed', error);
    }
  }
  // Ranged attacks (Windböen, Investitur des Windes): weapons, and spells with a line or projectile.
  const rangedWeapon = damageDice.some(die => die.ranged);
  if (rangedWeapon || lineProjectile) score += sum(system?.rangedAttackAdvantage, defender?.system?.attackedAdvantageRanged);
  // Wasserwand: a ranged attack through it has Nachteil.
  if ((rangedWeapon || lineProjectile) && wallBetween(attacker, defender)) score -= 1;
  if (rangedWeapon) score += sum(system?.rangedWeaponAttackAdvantage, defender?.system?.attackedAdvantageRangedWeapons);
  // Nebel der Pestilenz: aimed spells against who stands in it.
  if (damageDice.some(die => die.targetedSpell)) score += sum(defender?.system?.attackedAdvantageTargetedSpells);
  // Unglaubliche Gewandheit: no Vorteil against the defender - what would give one counts for nothing.
  if (defender?.system?.attackedNoAdvantage > 0 && score > 0) score = 0;
  return recommendationFromScore(score);
}
