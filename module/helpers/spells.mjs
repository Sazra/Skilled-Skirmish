import { attributeDc } from './divinationRules.mjs';
import { manaCostWith } from './deathRules.mjs';
import { findSpellPrice } from './variantRules.mjs';
import { evaluateBonusFormula, evaluateSkillFormula, getActorSkillLevel, getSkillLabel, isActorSkillUnlocked, resolveBonusSkill } from './skills.mjs';
import { computeLehrenTargetBonus } from './lehren.mjs';
import { evaluateCondition } from './conditions.mjs';
import { chantlessPossible, chantlessSavedAp, chantlessSurchargePercent, isChantlessFree } from './chantlessRules.mjs';
import { findQuickCast } from './fateRules.mjs';
import { holdsAbilityList, isAbilityAvailable } from './abilityChoice.mjs';
import { hasEffect as hasBloodlineEffect } from './bloodlines.mjs';
import { COMBINED_SCHOOL_RULES, combinedShare, SCHOOL_ELEMENTS } from './spellLinkRules.mjs';
import { bestDualPair, ELEMENT_SCHOOLS, tableOrder } from './chaosRules.mjs';
import { combinedScaling } from './stormRules.mjs';
import { parseRangeGrowth } from './earthRules.mjs';
import { halvingFactor } from './spellActionRules.mjs';
import { tierFormula } from './spellRules.mjs';
import { singingDurationFactor } from './songRules.mjs';
import { getPatronElements, getFaithDeities } from './patronEnemies.mjs';
import { evaluateResourceFormula } from './resourceDefinitions.mjs';
import { computePatronCombinedBonus, computePatronDamageBonus, getActivePatronCombinedSchoolLevel, getActorPatron, getActorPatrons, isPatronSkill } from './religion.mjs';
import { getElementalFireDamageBonus, getElementalDarkSaveDcBonus } from './elementalChargeEffects.mjs';

/**
 * Sum a set of attribute- and skill-based bonuses for a given caster, each
 * independently scaled by its own formula (where "@value" is the chosen
 * attribute's value/modifier, or the chosen skill's current level). Shared
 * by saving throws (added to a flat base) and damage (added to a rolled
 * formula) - the bonus shape and scaling rules are identical either way.
 * @param {Array<object>} attributeBonuses
 * @param {Array<object>} skillBonuses
 * @param {Actor} actor
 * @return {number}
 */
function sumBonuses(attributeBonuses, skillBonuses, actor) {
  let total = 0;

  for (const entry of attributeBonuses ?? []) {
    const attribute = actor.system.attributes?.[entry.attribute];
    if (!attribute) continue;
    const raw = entry.useModifier ? attribute.mod : attribute.value;
    total += evaluateBonusFormula(entry.formula, raw, actor);
  }

  for (const entry of skillBonuses ?? []) {
    const { level } = resolveBonusSkill(entry, actor);
    total += evaluateBonusFormula(entry.formula, level, actor);
  }

  return total;
}

/**
 * Compute a spell saving throw's total value for a given caster: its flat
 * base, plus 1 per Überladung (Überladen/Overcharge - see
 * computeMaxOverchargeCount) if the cast was overcharged, plus every
 * attribute- and skill-based bonus, plus the Elementarist ability's own
 * Dunkle-Magie-Ladungen bonus (helpers/elementalChargeEffects.mjs#
 * getElementalDarkSaveDcBonus) - applies to every saving throw this actor
 * causes, not just spells cast from the Dunkel school itself.
 * @param {object} savingThrow   An entry from SKSKSpell#savingThrows.
 * @param {Actor} actor          The actor casting the spell.
 * @param {number} [overchargeCount=0]
 * @param {number} [extraDcBonus=0]   DC change from paid extra-cost steps
 *   (see computeExtraCostEffects).
 * @return {number}
 */
export function computeSavingThrowValue(savingThrow, actor, overchargeCount = 0, extraDcBonus = 0, spellSystem = null) {
  // Tod: rolled against the value of an attribute of the caster.
  // Several ("per,wil") add up, times rules.dcFactor, rounded up (Analyse, Erkenne Gedanken).
  const keys = String(spellSystem?.rules?.dcAttributeValue ?? '').split(',').map(key => key.trim()).filter(Boolean);
  const base = keys.length
    ? attributeDc(keys.map(key => actor?.system.attributes?.[key]?.value ?? 0), spellSystem.rules.dcFactor || 1)
    : savingThrow.baseValue ?? 0;
  return base + overchargeCount + extraDcBonus
    + sumBonuses(savingThrow.attributeBonuses, savingThrow.skillBonuses, actor)
    + (actor ? getElementalDarkSaveDcBonus(actor) : 0)
    + computeSaveDcBonusFor(actor, spellSystem);
}

/**
 * The extra saving-throw DC the caster's Active Effects give a spell (system.saveDcBonus.schools.<school> and
 * system.saveDcBonus.elements.<damageType>, e.g. Elementarstärkung): the better of the spell's school and the
 * best element among its damages.
 * @param {Actor|null} actor
 * @param {object|null} spellSystem   The spell's system data (null: no bonus).
 * @return {number}
 */
export function computeSaveDcBonusFor(actor, spellSystem) {
  const bonus = actor?.system?.saveDcBonus;
  if (!bonus || !spellSystem) return 0;
  let school = null;
  if (spellSystem.spellType === 'simple' || spellSystem.spellType === 'advanced') school = spellSystem.magicSchool;
  else if (spellSystem.spellType === 'combined') school = spellSystem.combinedSchool;
  const schoolValue = school ? (bonus.schools?.[school] ?? 0) : 0;
  const elementValue = Math.max(0, ...(spellSystem.damages ?? []).map(damage => bonus.elements?.[damage.damageType] ?? 0));
  return Math.max(schoolValue, elementValue);
}

/**
 * Sum just a saving throw's own attribute-/skill-bonuses for a given
 * caster, with no flat base and no Überladen (Overcharge) bump - the
 * caster's own d20 roll bonus for a "Wettstreit" (contest) saving throw
 * (see data/spell.mjs#savingThrows.contest), where there is no fixed DC to
 * add a base/Overcharge to.
 * @param {object} savingThrow   An entry from SKSKSpell#savingThrows.
 * @param {Actor} actor          The actor casting the spell.
 * @return {number}
 */
export function computeSavingThrowBonusSum(savingThrow, actor) {
  return sumBonuses(savingThrow.attributeBonuses, savingThrow.skillBonuses, actor)
    + (actor ? getElementalDarkSaveDcBonus(actor) : 0);
}

/**
 * Compute a damage entry's total scaling bonus for a given caster - the
 * flat number to add to the damage formula's own roll once actual damage
 * rolling is implemented.
 * @param {object} damage   An entry from SKSKSpell#damages.
 * @param {Actor} actor     The actor casting the spell.
 * @param {object|null} [spellSystem]   The casting spell's own system data,
 *   for a Lehre damage bonus scoped to its magic school - null skips it
 *   entirely (only ever passed when actor is also present).
 * @return {number}
 */
export function computeDamageBonus(damage, actor, spellSystem = null) {
  // Ladung (Longinuus): damage without scaling of its own scales like a spell of its school.
  if (spellSystem?.rules?.regularScaling && !isScaled(damage)) {
    damage = {
      ...damage,
      attributeBonuses: [{ attribute: 'wil', useModifier: true, formula: '@value' }],
      skillBonuses: [{ skill: 'magicControl', formula: '@value' }],
    };
  }
  // Barrier is scaled only by its own entry's attribute/skill bonuses - the
  // general damage bonuses (damage type, school, Elementarist, ...) are for damage.
  if ([SPELL_BARRIER, SPELL_MANA_RESTORE, SPELL_MANA_LOSS].includes(damage.damageType)) {
    // Gunst counts into the scaling here as well.
    const gunst = actor && spellSystem && isScaled(damage) ? computeSpellPatronDamageBonus(spellSystem, actor, damage) : 0;
    return sumBonuses(damage.attributeBonuses, damage.skillBonuses, actor) + gunst;
  }
  // "Profitiert nicht von Schadensboni": only what the entry itself scales with.
  if (spellSystem?.rules?.noDamageBonus) return sumBonuses(damage.attributeBonuses, damage.skillBonuses, actor);
  const lehrenBonus = spellSystem
    ? computeLehrenTargetBonus(actor, 'damageBonus', { skillKey: spellSystem.magicSchool ?? null, kind: 'spell' })
    : 0;
  const damageTypeBonus = actor?.system.damageBonus?.[damage.damageType] ?? 0;
  // Unlike lehrenBonus (which needs spellSystem's own magicSchool to scope
  // against), this function is only ever called for a Spell's own damages
  // array (see the @param doc above), so the "all spells" accumulator
  // applies unconditionally whenever an actor is present - no spellSystem
  // needed.
  const allSpellsDamageBonus = actor?.system.spellDamageBonusAll ?? 0;
  // Per-magic-school damage bonus (Active Effect target), keyed like the
  // school's attack bonus: Simple/Advanced by magicSchool, Combined by
  // combinedSchool; Systemless spells have none.
  let schoolDamageBonus = 0;
  if (actor && spellSystem) {
    if (spellSystem.spellType === 'simple' || spellSystem.spellType === 'advanced') {
      schoolDamageBonus = actor.system.magicSchoolDamageBonus?.[spellSystem.magicSchool] ?? 0;
    } else if (spellSystem.spellType === 'combined') {
      schoolDamageBonus = actor.system.combinedMagicSchoolDamageBonus?.[spellSystem.combinedSchool] ?? 0;
    }
  }
  const patronBonus = actor && spellSystem
    ? computeSpellPatronDamageBonus(spellSystem, actor, damage)
    : 0;
  // The Elementarist ability's own Feuer-Ladungen bonus (helpers/
  // elementalChargeEffects.mjs) - general "extra damage", not scoped to
  // fire-type damage specifically, so it applies to any spell's damage.
  const fireChargeBonus = actor ? getElementalFireDamageBonus(actor) : 0;
  // Himmlische Projektile: the smaller ones get only a share of what the skills (and Gunst) add.
  const share = spellSystem?.rules?.skillBonusPercent || 0;
  const skills = share
    ? Math.floor((sumBonuses([], damage.skillBonuses, actor) + patronBonus) * share / 100) - sumBonuses([], damage.skillBonuses, actor) - patronBonus
    : 0;
  return sumBonuses(damage.attributeBonuses, damage.skillBonuses, actor) + skills + lehrenBonus + damageTypeBonus + patronBonus + allSpellsDamageBonus + schoolDamageBonus + fireChargeBonus
    + (actor && isScaled(damage) ? computeCombinedShareBonus(spellSystem, actor, damage) : 0);
}

/**
 * What the skills a combined spell asks for add to its scaled damage (only the schools of COMBINED_SCHOOL_RULES).
 * @param {object|null} spellSystem
 * @param {Actor} actor
 * @return {number}
 */
export function computeCombinedSchoolScaling(spellSystem, actor) {
  const rule = spellSystem?.spellType === 'combined' ? COMBINED_SCHOOL_RULES[spellSystem.combinedSchool] : null;
  if (!rule || rule.addSkills === false) return 0;
  const fixed = spellSystem.rules?.schoolLevelOverride || 0;
  return combinedScaling((spellSystem.combinedSkills ?? []).map(entry => fixed || getActorSkillLevel(actor, entry.skill)));
}

/** What the schools of a combined spell add to one of its scaled damage entries (helpers/spellLinkRules.mjs#combinedShare). */
function computeCombinedShareBonus(spellSystem, actor, damage) {
  if (spellSystem?.spellType !== 'combined') return 0;
  const share = combinedShare(COMBINED_SCHOOL_RULES[spellSystem.combinedSchool], spellSystem.damages, damage);
  const school = ELEMENT_SCHOOLS[damage.damageType];
  const element = (share === 'element' || share === 'both') && school
    ? (spellSystem.rules?.schoolLevelOverride || getActorSkillLevel(actor, school)) : 0;
  return element + (share === 'skills' || share === 'both' ? computeCombinedSchoolScaling(spellSystem, actor) : 0);
}

/**
 * The level a caster has in a combined spell, for its tiers: the best pair of opposed schools, else the weakest skill it
 * asks for - or what something else grants the school up to, if that is higher.
 * @param {object} spellSystem
 * @param {Actor} actor
 * @return {number}
 */
export function combinedCastLevel(spellSystem, actor) {
  if (!actor) return 0;
  const own = spellSystem.rules?.dualSchools > 0
    ? bestDualPair(skill => getActorSkillLevel(actor, skill)).level
    : Math.min(...(spellSystem.combinedSkills ?? []).map(entry => getActorSkillLevel(actor, entry.skill)), Infinity);
  const granted = getCombinedSchoolOverrideLevel(actor, spellSystem.combinedSchool) ?? 0;
  return Math.max(Number.isFinite(own) ? own : 0, granted);
}

/**
 * The Patron damage bonus (see helpers/religion.mjs#computePatronDamageBonus)
 * for one of a spell's own damage entries - checked against whichever
 * individual skill(s) the spell's own attack roll bonus is computed from
 * (helpers/attackRolls.mjs#computeSpellAttackBonus): magicSchool for
 * Simple/Advanced, each required combinedSkills entry for Combined (any one
 * matching applies the bonus once - computePatronDamageBonus's own result is
 * either 0 or a fixed value, so Math.max never double-counts), Magiekontrolle
 * for Systemless. An entry that scales also counts a Patron of the school's own element (Trickkunst: Mental/Dunkel).
 * The bonus counts once.
 * @param {object} spellSystem
 * @param {Actor} actor
 * @param {object} damage   The damage entry.
 * @return {number}
 */
function computeSpellPatronDamageBonus(spellSystem, actor, damage) {
  // Wunsch: only a Patron of Chaos magic itself.
  if (spellSystem.rules?.patronSchool) return computePatronCombinedBonus(actor, spellSystem.rules.patronSchool, []);
  const combined = spellSystem.spellType === 'combined' ? COMBINED_SCHOOL_RULES[spellSystem.combinedSchool] : null;
  if (combined) return computePatronCombinedBonus(actor, spellSystem.combinedSchool, combined.elements ?? [damage.damageType]);
  const own = computeSpellPatronSkillBonus(spellSystem, actor, damage.damageType);
  const school = spellSystem.spellType === 'simple' || spellSystem.spellType === 'advanced' ? spellSystem.magicSchool : null;
  if (!school || !isScaled(damage)) return own;
  return Math.max(own, ...(SCHOOL_ELEMENTS[school] ?? []).map(element => computePatronDamageBonus(actor, { damageType: element })));
}

const isScaled = damage => !!(damage.attributeBonuses?.length || damage.skillBonuses?.length);

function computeSpellPatronSkillBonus(spellSystem, actor, damageType) {
  if (spellSystem.spellType === 'simple' || spellSystem.spellType === 'advanced') {
    return computePatronDamageBonus(actor, { skillKey: spellSystem.magicSchool, damageType });
  }
  if (spellSystem.spellType === 'combined') {
    const perSkill = (spellSystem.combinedSkills ?? []).map(entry =>
      computePatronDamageBonus(actor, { skillKey: entry.skill, damageType })
    );
    return Math.max(0, ...perSkill, computePatronDamageBonus(actor, { damageType }));
  }
  return computePatronDamageBonus(actor, { skillKey: 'magicControl', damageType });
}

/**
 * Item types whose combinedSchoolOverrides entries can grant an actor
 * casting access to a combined magic school.
 */
const COMBINED_SCHOOL_OVERRIDE_ITEM_TYPES = ['class', 'species', 'talent', 'bloodline'];

/**
 * Compute a single combinedSchoolOverride entry's granted max level for a
 * given caster: its base (baseFormula, where "L" stands for the actor's
 * level) plus every attribute- and skill-based bonus, scaled the same way
 * a saving throw's bonuses are. Only this one entry's value - see
 * getCombinedSchoolOverrideLevel for the actor-wide max across every item.
 * @param {object} override   An entry from a Class/Species/Talent's
 *                             combinedSchoolOverrides.
 * @param {Actor} actor        The actor this override belongs to.
 * @return {number}
 */
export function computeCombinedSchoolOverrideLevel(override, actor) {
  const base = evaluateSkillFormula(override.baseFormula, actor.getRollData());
  return base + sumBonuses(override.attributeBonuses, override.skillBonuses, actor);
}

/**
 * Find the single BEST-granting source (one combinedSchoolOverrides entry,
 * or a Patron) for a given actor+combinedSchool, across every Class/
 * Species/Talent item plus any active Patron (see helpers/religion.mjs#
 * getActivePatronCombinedSchoolLevel - the actor's own Religion choice, or
 * any Glaubensklasse's own effective Patron, granting up to their Glaube
 * (Faith) skill level). Shared by getCombinedSchoolOverrideLevel (just the
 * level) and getCombinedSchoolOverrideTarget (which skill this cast's own
 * FP should be credited to) so the two always agree on which single source
 * "won" - see helpers/spell-rolls.mjs#rollSpellItem.
 * @param {Actor} actor
 * @param {string} combinedSchool
 * @return {{level: number, source: object|'patron'}|null}
 */
function findBestCombinedSchoolOverride(actor, combinedSchool) {
  let best = null;
  for (const item of actor.items) {
    if (!COMBINED_SCHOOL_OVERRIDE_ITEM_TYPES.includes(item.type)) continue;
    // A Blutlinie only grants this from 20% share.
    if (item.type === 'bloodline' && !hasBloodlineEffect(item.system.share)) continue;
    for (const override of item.system.combinedSchoolOverrides ?? []) {
      if (override.combinedSchool !== combinedSchool) continue;
      // Only while the named option of the class is chosen (Elementar: Sturm).
      if (override.requiresOption && !evaluateCondition(actor, { check: 'abilityChosen', param: override.requiresOption, operator: 'eq', value: 1 })) continue;
      const level = computeCombinedSchoolOverrideLevel(override, actor);
      if (!best || level > best.level) best = { level, source: override };
    }
  }
  const patronLevel = getActivePatronCombinedSchoolLevel(actor, combinedSchool);
  if (patronLevel !== null && (!best || patronLevel > best.level)) {
    best = { level: patronLevel, source: 'patron' };
  }
  return best;
}

/**
 * The highest spell level an actor is granted permission to cast in a given
 * combined magic school, bypassing that school's spells' own combinedSkills
 * prerequisite entirely - e.g. a Priest of Light casting Miracles up to
 * their Light skill's level, regardless of what any individual Miracle
 * spell's own combinedSkills demands.
 * @param {Actor} actor
 * @param {string} combinedSchool   A key from CONFIG.SKSK.combinedMagicSchools.
 * @return {number|null}   The granted max level, or null if nothing grants one.
 */
export function getCombinedSchoolOverrideLevel(actor, combinedSchool) {
  return findBestCombinedSchoolOverride(actor, combinedSchool)?.level ?? null;
}

/**
 * Which single skill a Combined spell's own "cast" FP (see helpers/spell-
 * rolls.mjs#rollSpellItem) should be credited to, when an override (rather
 * than the spell's own combinedSkills requirement) is what makes it
 * castable at its own spellLevel - the actor-wide BEST override for this
 * school (see findBestCombinedSchoolOverride, so this always agrees with
 * what checkCombinedSpellPrerequisite already allowed), then within that
 * ONE winning entry, whichever single skill- or attribute-bonus
 * contributed the MOST to its own granted level - never split across
 * several, unlike the combinedSkills fallback (see
 * computeCombinedSpellFpTargets). Ties broken by the lowest current skill
 * level among the tied contributors, then by declaration order. A winning
 * Patron grant (source "patron") has no item-level bonus breakdown at all -
 * it's always credited to Glaube (Faith) itself, the skill its own granted
 * level is directly equal to.
 *
 * Returns null when no override reaches this spellLevel at all, OR when
 * the winning entry has no skill-/attribute-bonus whatsoever (a pure flat
 * baseFormula, e.g. "L", granting a level with nothing underneath it) - in
 * the latter case the caller should fall back to the spell's own
 * combinedSkills exactly as if no override applied, since there's no real
 * skill here to credit despite the override making the cast possible.
 * @param {Actor} actor
 * @param {string} combinedSchool
 * @param {number} spellLevel
 * @return {string|null}
 */
export function getCombinedSchoolOverrideTarget(actor, combinedSchool, spellLevel) {
  const best = findBestCombinedSchoolOverride(actor, combinedSchool);
  if (!best || spellLevel > best.level) return null;
  if (best.source === 'patron') return 'faith';

  const candidates = [];
  for (const entry of best.source.attributeBonuses ?? []) {
    const attribute = actor.system.attributes?.[entry.attribute];
    if (!attribute) continue;
    const raw = entry.useModifier ? attribute.mod : attribute.value;
    const skill = CONFIG.SKSK.unlimitedAttributeSkills[entry.attribute];
    if (skill) candidates.push({ skill, contribution: evaluateBonusFormula(entry.formula, raw), level: getActorSkillLevel(actor, skill) });
  }
  for (const entry of best.source.skillBonuses ?? []) {
    const { skill, level } = resolveBonusSkill(entry, actor);
    if (skill) candidates.push({ skill, contribution: evaluateBonusFormula(entry.formula, level), level });
  }
  if (!candidates.length) return null;

  candidates.sort((a, b) => b.contribution - a.contribution || a.level - b.level);
  return candidates[0].skill;
}

/**
 * Split totalAmount across whichever of the given skills currently sit at
 * the LOWEST level (only those, not every skill) - as evenly as whole
 * numbers allow: floor(totalAmount / recipientCount) each, with the
 * remainder (totalAmount % recipientCount) going one at a time to the
 * first that many recipients in their own declaration order. E.g. three
 * skills all at level 3 splitting 10 FP: 4/3/3; splitting 11: 4/4/3.
 * @param {Actor} actor
 * @param {string[]} skills   May contain duplicates; each entry gets its own share.
 * @param {number} totalAmount
 * @return {Array<{skill: string, amount: number}>}
 */
function splitAmountAcrossLowestSkills(actor, skills, totalAmount) {
  const levels = skills.map(skill => getActorSkillLevel(actor, skill));
  const minLevel = Math.min(...levels);
  const recipients = skills.filter((_, i) => levels[i] === minLevel);

  const base = Math.floor(totalAmount / recipients.length);
  const remainder = totalAmount % recipients.length;
  return recipients.map((skill, i) => ({ skill, amount: base + (i < remainder ? 1 : 0) }));
}

/**
 * Which skill(s) a Combined spell's own "cast" FP should be credited to,
 * and how much of totalAmount each gets - see helpers/spell-rolls.mjs#
 * rollSpellItem, which computes totalAmount from the "combinedMagic"
 * skillUsageFp rate (see apps/skill-usage-fp-config.mjs's Magieschulen tab)
 * times the spell's own level, then grants each entry here via
 * helpers/skillFp.mjs#grantFlatSkillFp.
 *
 * If an override makes this cast possible at its own level (see
 * getCombinedSchoolOverrideTarget), the WHOLE amount goes to that one
 * skill. Otherwise (no override, or one with nothing to credit), it's
 * split across the spell's own combinedSkills requirement instead - see
 * splitAmountAcrossLowestSkills. A spell with no combinedSkills entries at
 * all (and no override either) has nothing to credit, so this grants
 * nothing.
 * @param {object} spellSystem   A combined spell's system data.
 * @param {Actor} actor
 * @param {number} totalAmount
 * @return {Array<{skill: string, amount: number}>}
 */
export function computeCombinedSpellFpTargets(spellSystem, actor, totalAmount) {
  if (totalAmount <= 0) return [];

  const overrideTarget = getCombinedSchoolOverrideTarget(actor, spellSystem.combinedSchool, spellSystem.spellLevel);
  if (overrideTarget) return [{ skill: overrideTarget, amount: totalAmount }];

  const skills = (spellSystem.combinedSkills ?? []).map(entry => entry.skill).filter(Boolean);
  if (spellSystem.rules?.dualSchools > 0) {
    const { pair } = bestDualPair(skill => getActorSkillLevel(actor, skill));
    skills.push(...pair.filter(skill => !skills.includes(skill)));
  }
  if (!skills.length) return [];
  return splitAmountAcrossLowestSkills(actor, skills, totalAmount);
}

/**
 * Whether an actor can currently cast a given combined spell: a Mastered
 * spell bypasses every prerequisite outright; otherwise either some
 * override grants that school's casting up to (at least) the spell's own
 * level, or the spell's own combinedSkills requirement is fully met (every
 * listed skill at least at its required level). A spell with no
 * combinedSkills entries at all has no prerequisite either way.
 * @param {object} spellSystem   A combined spell's system data.
 * @param {Actor} actor
 * @return {{castable: boolean, overrideLevel: number|null, missingLabel: string}}
 */
export function checkCombinedSpellPrerequisite(spellSystem, actor) {
  if (spellSystem.mastered) {
    return { castable: true, overrideLevel: null, missingLabel: '' };
  }

  const overrideLevel = getCombinedSchoolOverrideLevel(actor, spellSystem.combinedSchool);
  if (overrideLevel !== null && spellSystem.spellLevel <= overrideLevel) {
    return { castable: true, overrideLevel, missingLabel: '' };
  }

  const missing = (spellSystem.combinedSkills ?? []).filter(
    entry => getActorSkillLevel(actor, entry.skill) < entry.level
  );
  const labels = missing.map(entry => `${game.i18n.localize(getSkillLabel(entry.skill))} ${entry.level}`);
  const dual = spellSystem.rules?.dualSchools ?? 0;
  if (dual > 0 && bestDualPair(skill => getActorSkillLevel(actor, skill)).level < dual) {
    labels.unshift(game.i18n.format('SKSK.Chaos.DualSchools', { level: dual }));
  }
  return { castable: labels.length === 0, overrideLevel, missingLabel: labels.join(', ') };
}

/**
 * Whether an actor can currently cast a given Simple or Advanced spell.
 * Mastered bypasses the check outright (treated as no shortfall at all).
 * Otherwise, if the actor's level in the spell's magic school falls short
 * of the spell's own level, the spell is still castable as long as the
 * shortfall is at most 3 - except for Advanced spells, which additionally
 * require the actor to have at least level 1 in that school to begin with
 * (a level 3 Space spell can't be attempted on Space 0, even though the
 * shortfall would otherwise be within the leeway).
 * @param {object} spellSystem   A simple/advanced spell's system data.
 * @param {Actor} actor
 * @return {{castable: boolean, diff: number, missingLabel: string}}
 */
export function checkSimpleOrAdvancedSpellPrerequisite(spellSystem, actor) {
  if (spellSystem.mastered) {
    return { castable: true, diff: 0, missingLabel: '' };
  }

  const required = spellSystem.spellLevel;
  const actual = getActorSkillLevel(actor, spellSystem.magicSchool);
  const diff = Math.max(0, required - actual);
  const missingLabel = diff > 0
    ? `${game.i18n.localize(getSkillLabel(spellSystem.magicSchool))} ${required}`
    : '';

  if (diff === 0) return { castable: true, diff, missingLabel };
  if (diff > 3) return { castable: false, diff, missingLabel };
  if (spellSystem.spellType === 'advanced' && actual < 1) return { castable: false, diff, missingLabel };
  return { castable: true, diff, missingLabel };
}

/** Ursprüngliche Magie: spells up to this many levels above the own skill can be cast as a Ritual. */
export const PRIMAL_RITUAL_LEVELS = 5;

/**
 * Whether the actor can cast this spell as a Ritual (it is not one itself): with Ritualmagier (system.ritualCasting) every
 * spell, with Ursprüngliche Magie (system.primalRitualApCost) every spell up to PRIMAL_RITUAL_LEVELS above the own skill.
 * @param {object} spellSystem
 * @param {Actor|null} actor
 * @return {boolean}
 */
export function canCastAsRitual(spellSystem, actor) {
  if (!actor || spellSystem.castingMethods?.ritual) return false;
  if ((Number(actor.system.ritualCasting) || 0) > 0) return true;
  if ((Number(actor.system.primalRitualApCost) || 0) <= 0) return false;
  if (spellSystem.spellType !== 'simple' && spellSystem.spellType !== 'advanced') return true;
  return checkSimpleOrAdvancedSpellPrerequisite(spellSystem, actor).diff <= PRIMAL_RITUAL_LEVELS;
}

/**
 * Item types whose manaCostReductions/apCostReductions entries can
 * discount an actor's mana/AP cost for a specific magic school.
 */
const COST_REDUCTION_ITEM_TYPES = ['talent', 'class', 'species', 'item', 'armor', 'weapon'];

/**
 * The magicSchool/combinedSchool/systemlessCategory key that identifies a
 * spell's "school" regardless of its spellType, for cost-reduction lookups.
 * @param {object} spellSystem
 * @return {string}
 */
export function getSpellSchool(spellSystem) {
  if (spellSystem.spellType === 'simple' || spellSystem.spellType === 'advanced') return spellSystem.magicSchool;
  if (spellSystem.spellType === 'combined') return spellSystem.combinedSchool;
  return spellSystem.systemlessCategory;
}

/**
 * The magic school keys a spell counts for (resource triggers of the event "spellCast"): its magic school (simple and
 * advanced), or its combined school and the schools its prerequisite skills name (combined), or its category (systemless).
 * @param {object} spellSystem
 * @return {string[]}
 */
export function getSpellSchoolKeys(spellSystem) {
  if (spellSystem.spellType === 'simple' || spellSystem.spellType === 'advanced') return [spellSystem.magicSchool].filter(Boolean);
  if (spellSystem.spellType === 'combined') {
    return [...new Set([spellSystem.combinedSchool, ...(spellSystem.combinedSkills ?? []).map(entry => entry.skill)].filter(Boolean))];
  }
  return [spellSystem.systemlessCategory].filter(Boolean);
}

/**
 * Whether a spell currently qualifies for the "prerequisites met" discount
 * bucket (as opposed to being uncastable, or - Simple/Advanced only -
 * castable purely via the level-shortfall leeway, which gets a surcharge
 * instead of a discount - see computeSpellManaCost). Mastered spells and
 * Systemless spells (which have no prerequisite at all) always qualify.
 * @param {object} spellSystem
 * @param {Actor} actor
 * @return {boolean}
 */
function isSpellDiscountEligible(spellSystem, actor) {
  if (spellSystem.spellType === 'simple' || spellSystem.spellType === 'advanced') {
    return checkSimpleOrAdvancedSpellPrerequisite(spellSystem, actor).diff === 0;
  }
  if (spellSystem.spellType === 'combined') {
    return checkCombinedSpellPrerequisite(spellSystem, actor).castable;
  }
  return true;
}

/**
 * The quick casting one of the actor's abilities offers for a spell (ability.quickCast), or null.
 * @param {Actor|null} actor
 * @param {string} spellName
 * @return {{apCost: number, rounds: number}|null}
 */
export function getQuickCastOption(actor, spellName) {
  if (!actor) return null;
  const offers = [];
  for (const item of actor.items.filter(holdsAbilityList)) {
    (item.system.abilities ?? []).forEach((ability, index) => {
      if (String(ability.quickCast?.spells ?? '').trim() && isAbilityAvailable(actor, item, index)) offers.push(ability.quickCast);
    });
  }
  return findQuickCast(offers, spellName);
}

/**
 * How this actor would cast the spell with the skill Spruchlose Magie (helpers/chantlessRules.mjs), or null if it cannot.
 * @param {object} spellSystem
 * @param {Actor|null} actor
 * @param {{variableAp?: number|null, offTurn?: boolean, ritualCast?: boolean}} [context]
 * @return {{savedAp: number, free: boolean, percent: number}|null}
 */
export function getChantlessOption(spellSystem, actor, { variableAp = null, offTurn = false, ritualCast = false } = {}) {
  if (!actor) return null;
  const school = getSpellSchool(spellSystem);
  const possible = chantlessPossible(spellSystem, {
    // A yes/no skill (maxLevel 1): getActorSkillLevel only knows the levelled ones.
    level: isActorSkillUnlocked(actor, 'chantless') ? 1 : 0, school, eligible: isSpellDiscountEligible(spellSystem, actor), ritualCast,
  });
  if (!possible) return null;
  const savedAp = chantlessSavedAp(spellSystem, { variableAp, offTurn });
  const free = isChantlessFree(actor.system, school);
  return { savedAp, free, percent: chantlessSurchargePercent(savedAp, free) };
}

/**
 * Sum every manaCostReductions entry across the actor's Talent/Class/
 * Species/Item/Armor/Weapon items that match a specific spellType+school
 * (e.g. combined/necromancy) - percent reductions add together, as do flat
 * ones (each flat entry's formula supports "L" for the actor's level).
 * allowBelowOne is true if ANY matching entry has that switch enabled.
 * @param {Actor} actor
 * @param {string} spellType   "simple" | "advanced" | "combined" | "systemless".
 * @param {string} school      The matching magicSchool/combinedSchool/systemlessCategory key.
 * @return {{percent: number, flat: number, allowBelowOne: boolean}}
 */
function getManaCostReduction(actor, spellType, school) {
  let percent = 0;
  let flat = 0;
  let allowBelowOne = false;
  const rollData = actor.getRollData();

  for (const item of actor.items) {
    if (!COST_REDUCTION_ITEM_TYPES.includes(item.type)) continue;
    for (const entry of item.system.manaCostReductions ?? []) {
      if (entry.spellType !== spellType || entry.school !== school) continue;
      percent += entry.percent ?? 0;
      flat += evaluateSkillFormula(entry.flatFormula, rollData);
      if (entry.allowBelowOne) allowBelowOne = true;
    }
  }

  // The Active-Effect counterparts of those entries (see data/actor-base.mjs).
  percent += actor.system.manaCostReductionPercentBySchool?.[school] ?? 0;
  flat += actor.system.manaCostReductionFlatBySchool?.[school] ?? 0;
  if (actor.system.manaCostAllowBelowOne) allowBelowOne = true;

  return { percent, flat, allowBelowOne };
}

/**
 * Sum every apCostReductions entry across the actor's Talent/Class/
 * Species/Item/Armor/Weapon items that match a specific spellType+school -
 * each entry's flatFormula supports "L" for the actor's level.
 * @param {Actor} actor
 * @param {string} spellType
 * @param {string} school
 * @return {number}
 */
function getApCostReduction(actor, spellType, school) {
  let flat = 0;
  const rollData = actor.getRollData();

  for (const item of actor.items) {
    if (!COST_REDUCTION_ITEM_TYPES.includes(item.type)) continue;
    for (const entry of item.system.apCostReductions ?? []) {
      if (entry.spellType !== spellType || entry.school !== school) continue;
      flat += evaluateSkillFormula(entry.flatFormula, rollData);
    }
  }

  // The Active-Effect counterparts of those entries (see data/actor-base.mjs).
  flat += (actor.system.apCostReductionBySchool?.[school] ?? 0) + (actor.system.apCostReductionFlat ?? 0);

  return flat;
}

/**
 * The percentage mana discount from a caster's Magic Control (non-Ritual
 * spells) or Ritualism (Ritual spells) skill level - 5% per level, capped
 * at 50% (Magic Control's max level 10) or 25% (Ritualism's max level 5).
 * Ritual spells additionally get the Magic Control discount while the
 * actor's ritualsUseMagicControl switch is on.
 * @param {object} spellSystem
 * @param {Actor} actor
 * @return {number}
 */
function computeMagicControlOrRitualismDiscountPercent(spellSystem, actor, ritualCast = false) {
  const isRitual = !!spellSystem.castingMethods?.ritual || ritualCast;
  if (!isRitual) return Math.min(50, getActorSkillLevel(actor, 'magicControl') * 5);
  // Ritualmagier: the Ritualist discount counts double.
  const factor = Math.max(1, Number(actor.system.ritualismMultiplier) || 1);
  const ritualism = Math.min(25 * factor, getActorSkillLevel(actor, 'ritualism') * 5 * factor);
  // With the actor's "rituals use Magic Control" switch, a Ritual spell is
  // discounted by Magic Control as well - multiplied with the Ritualist discount, not added.
  if (actor.system.ritualsUseMagicControl) {
    const magicControl = Math.min(50, getActorSkillLevel(actor, 'magicControl') * 5);
    return 100 * (1 - (1 - ritualism / 100) * (1 - magicControl / 100));
  }
  return ritualism;
}

/**
 * How many hours a "Ritual" casting-method spell counts as having taken,
 * for Ritualism's own "hours spent" FP (see helpers/skillFp.mjs -
 * grantSkillUsageFp(actor, 'ritualism', 'ritualHour', ...), called once the
 * spell actually resolves - see helpers/spell-rolls.mjs#
 * renderSpellEffectParts). Always at least 1 hour, even for the plain "ap"
 * unit (no explicit time at all) or a "minutes" value under 60 - per the
 * design, a Ritual is never worth less than an hour's FP. Chant Shortening/
 * apCostReductions never apply here - those are flat AP discounts, not
 * meaningful against a time unit.
 * @param {object} spellSystem
 * @return {number}
 */
export function computeRitualHours(spellSystem) {
  const value = spellSystem.apCost ?? 1;
  switch (spellSystem.apCostUnit) {
    case 'minutes': return Math.max(1, Math.ceil(value / 60));
    case 'hours': return Math.max(1, value);
    case 'days': return Math.max(1, value * 24);
    default: return 1; // 'ap' - no explicit time, always the 1-hour floor.
  }
}

/**
 * Sum a spell's own "Es kann mehr Mana gezahlt werden" extra-cost tiers up
 * through the paid tier (1-based, cumulative - tier 2 includes tier 1's own
 * cost too, same as its damages entries - see data/spell.mjs#extraManaCosts).
 * 0 (or below) means no extra tier paid at all.
 * @param {object} spellSystem
 * @param {number} tier
 * @return {number}
 */
export function computeExtraManaCostSum(spellSystem, tier, counts = []) {
  if (tier <= 0) return 0;
  const tiers = spellSystem.extraManaCosts ?? [];
  const used = normalizeExtraCostCounts(spellSystem, counts);
  return tiers.slice(0, tier).reduce((sum, entry, index) => sum + (entry.manaCost ?? 0) * used[index], 0);
}

/**
 * Everything the paid "Es kann mehr Mana gezahlt werden" steps change about
 * a cast besides its cost (see data/spell.mjs#extraManaCosts): additional
 * attack rolls, range distance/indicator changes and saving-throw DC
 * changes. Cumulative like the cost (steps 1..tier), and each step counts
 * once per time it was chosen (its repeat count).
 * @param {object} spellSystem
 * @param {number} tier
 * @param {number[]} [counts]
 * @return {{extraAttacks: number, dcBonus: Object<number, number>,
 *   rangeDistanceBonus: Object<number, number>, rangeIndicator: Object<number, string>,
 *   statusStacks: Object<number, number>}}
 */
export function computeExtraCostEffects(spellSystem, tier, counts = []) {
  const fx = { extraAttacks: 0, dcBonus: {}, rangeDistanceBonus: {}, rangeIndicator: {}, statusStacks: {} };
  if (tier <= 0) return fx;
  const used = normalizeExtraCostCounts(spellSystem, counts);
  (spellSystem.extraManaCosts ?? []).slice(0, tier).forEach((entry, index) => {
    const times = used[index];
    fx.extraAttacks += (entry.extraAttacks ?? 0) * times;
    for (const change of entry.rangeChanges ?? []) {
      const key = change.rangeIndex ?? 0;
      fx.rangeDistanceBonus[key] = (fx.rangeDistanceBonus[key] ?? 0) + (change.distanceBonus ?? 0) * times;
      if (change.indicator) fx.rangeIndicator[key] = change.indicator;
    }
    for (const change of entry.saveDcChanges ?? []) {
      const key = change.savingThrowIndex ?? 0;
      fx.dcBonus[key] = (fx.dcBonus[key] ?? 0) + (change.dcBonus ?? 0) * times;
    }
    for (const change of entry.statusStackBonuses ?? []) {
      const key = change.statusIndex ?? 0;
      fx.statusStacks[key] = (fx.statusStacks[key] ?? 0) + (change.stacks ?? 0) * times;
    }
  });
  return fx;
}

/**
 * How many stacks one of a spell's statusEffects entries applies for a cast
 * that paid the given extra-cost tier: null if the entry is gated on a step
 * that was not paid; otherwise its own stacks (times the number of times
 * its gating step was chosen, if gated) plus any extra stacks the paid
 * steps add to it (data/spell.mjs#extraManaCosts.statusStackBonuses).
 * @param {object} spellSystem
 * @param {number} index   Index into statusEffects.
 * @param {number} [tier=0]
 * @param {number[]} [counts=[]]
 * @return {number|null}
 */
export function resolveSpellStatusStacks(spellSystem, index, tier = 0, counts = []) {
  const entry = spellSystem.statusEffects?.[index];
  if (!entry) return null;
  const gate = entry.extraCostIndex;
  const gated = gate !== null && gate !== undefined;
  if (gated && tier < gate + 1) return null;
  const used = normalizeExtraCostCounts(spellSystem, counts);
  const fx = computeExtraCostEffects(spellSystem, tier, counts);
  return (entry.stacks ?? 1) * (gated ? (used[gate] ?? 1) : 1) + (fx.statusStacks[index] ?? 0);
}

/**
 * Whether one of a spell's foundryEffects entries applies to a cast that
 * paid the given extra-cost tier (see data/spell.mjs#foundryEffects.
 * extraCostIndex).
 * @param {object} spellSystem
 * @param {number} index   Index into foundryEffects.
 * @param {number} [tier=0]
 * @return {boolean}
 */
export function isSpellFoundryEffectActive(spellSystem, index, tier = 0) {
  const gate = spellSystem.foundryEffects?.[index]?.extraCostIndex;
  return gate === null || gate === undefined || tier >= gate + 1;
}

/**
 * Whether a saving throw applies to this cast: always, unless it is bound
 * to an extra-cost step (data/spell.mjs#savingThrows.extraCostIndex) that
 * was not paid.
 * @param {object} spellSystem
 * @param {number} saveIndex
 * @param {number} tier   The extra-cost tier paid.
 * @return {boolean}
 */
export function isSavingThrowActive(spellSystem, saveIndex, tier) {
  const gate = spellSystem.savingThrows?.[saveIndex]?.extraCostIndex;
  return gate === null || gate === undefined || tier >= gate + 1;
}

/**
 * A spell's ranges as they apply to one cast: the stored distance, plus
 * (for a "?" Mana cost spell) distancePerMana × the chosen base Mana, plus
 * the distance bonus / indicator replacement of paid extra-cost steps.
 * Überladen and the Luft-Ladungen bonus are applied by the caller.
 * @param {object} spellSystem
 * @param {number} [tier=0]
 * @param {number[]} [counts=[]]
 * @param {number|null} [variableMana=null]
 * @return {Array<{distance: number, indicator: string}>}
 */
export function computeEffectiveRanges(spellSystem, tier = 0, counts = [], variableMana = null, actor = null) {
  // Tötungsfluch: the reach grows with the skill (0 m = only by touch).
  const rules = spellSystem.rules ?? {};
  if (rules.rangeTiers && actor) {
    const reach = Number(tierFormula(rules.rangeTiers, getActorSkillLevel(actor, rules.tierSkill))) || 0;
    spellSystem = { ...spellSystem, ranges: (spellSystem.ranges ?? []).map((range, index) => (index ? range
      : { ...range, distance: reach, indicator: reach > 0 ? 'targeted' : range.indicator })) };
  }
  const fx = computeExtraCostEffects(spellSystem, tier, counts);
  const mana = Number(variableMana ?? spellSystem.variableManaPaid ?? 0) || 0;
  // Magischer Scharfschütze: the first range of a damage or heal spell is multiplied (not self or touch).
  const factor = Math.max(1, Number(actor?.system?.spellRangeMultiplier) || 1);
  const multiplies = factor > 1 && (spellSystem.damages ?? []).length > 0;
  return (spellSystem.ranges ?? []).map((range, index) => {
    const perMana = spellSystem.manaCostVariable
      ? floorRangeValue((range.distancePerMana ?? 0) * mana, range.distancePerMana ?? 0) : 0;
    const indicator = fx.rangeIndicator[index] ?? range.indicator;
    let distance = Math.max(0, (range.distance ?? 0) + perMana + (fx.rangeDistanceBonus[index] ?? 0));
    if (multiplies && index === 0 && indicator !== 'self' && indicator !== 'touch') distance *= factor;
    return { ...range, distance: roundRangeValue(distance), indicator };
  });
}

/**
 * Round a computed range value down: to whole metres when the value it was
 * derived from is a whole number (the long-standing rule), else down to 2
 * decimals - a spell with a fractional range (e.g. 2.5 m or 0.5 m³) must not
 * lose its fraction when it is scaled.
 * @param {number} value
 * @param {number} base   The value it was scaled from.
 * @return {number}
 */
function floorRangeValue(value, base) {
  return Number.isInteger(base) ? Math.floor(value) : Math.floor(value * 100 + 1e-9) / 100;
}

/** Strip floating-point noise (0.1 + 0.2) from a range value - 2 decimals. */
function roundRangeValue(value) {
  return Math.round(value * 100) / 100;
}

/**
 * A range's own value as text: "12 m Projektil", "2,5 m Kugel" or
 * "0,5 m³ Quader" - a cuboid's value is a volume in m³, and the Luft-
 * Ladungen bonus (metres) never applies to it.
 * @param {{distance: number, indicator: string}} range
 * @param {number} [airChargeBonus=0]   Extra metres (Elementarist Luft).
 * @return {string}
 */
export function formatRangeLabel(range, airChargeBonus = 0) {
  const indicator = game.i18n.localize(CONFIG.SKSK.rangeIndicators[range.indicator] ?? range.indicator);
  return `${formatRangeShort(range, airChargeBonus)} ${indicator}`;
}

/**
 * Just a range's number with its unit ("12m", "0,5m³"), for compact lists.
 * @param {{distance: number, indicator: string}} range
 * @param {number} [airChargeBonus=0]
 * @return {string}
 */
export function formatRangeShort(range, airChargeBonus = 0) {
  const cuboid = range.indicator === 'cuboid';
  const value = roundRangeValue((range.distance ?? 0) + (cuboid ? 0 : airChargeBonus));
  const text = new Intl.NumberFormat(game.i18n.lang, { maximumFractionDigits: 2 }).format(value);
  return `${text}${cuboid ? 'm³' : 'm'}`;
}

/**
 * The Unterhalt (maximum-Mana reduction) a spell currently counts for while
 * sustaining: its own fixed upkeep, or - for a "?" Unterhalt - the amount
 * entered when it was last switched on; plus upkeepPerMana × the Mana
 * chosen at the last cast (rounded up, "?" Mana cost spells only) and the
 * Unterhalt of the extra-cost steps paid at the last cast.
 * @param {object} spellSystem
 * @return {number}
 */
export function getSpellUpkeep(spellSystem) {
  const base = spellSystem.upkeepVariable ? (spellSystem.variableUpkeepPaid ?? 0) : (spellSystem.upkeep ?? 0);
  const perMana = spellSystem.manaCostVariable
    ? Math.ceil((spellSystem.upkeepPerMana ?? 0) * (spellSystem.variableManaPaid ?? 0) - 1e-9) : 0;
  return base + perMana + (spellSystem.extraUpkeepPaid ?? 0);
}

/**
 * The Unterhalt the extra-cost steps of one cast add (steps 1..tier, each
 * counted once per time it was chosen) - see data/spell.mjs#extraManaCosts.
 * upkeepBonus.
 * @param {object} spellSystem
 * @param {number} tier
 * @param {number[]} [counts]
 * @return {number}
 */
export function computeExtraUpkeep(spellSystem, tier, counts = []) {
  if (tier <= 0) return 0;
  const used = normalizeExtraCostCounts(spellSystem, counts);
  return (spellSystem.extraManaCosts ?? []).slice(0, tier)
    .reduce((sum, entry, index) => sum + (entry.upkeepBonus ?? 0) * used[index], 0);
}

/**
 * Clamp the per-step repeat counts of a cast to what the spell allows: a
 * step that is not flagged "kann mehrfach gewählt werden" always counts
 * once, a repeatable one between 1 and its maxRepeats.
 * @param {object} spellSystem
 * @param {number[]} [counts]   Index = extra-cost step (0-based).
 * @return {number[]}   One count per extra-cost step.
 */
export function normalizeExtraCostCounts(spellSystem, counts = []) {
  return (spellSystem.extraManaCosts ?? []).map((entry, index) => {
    if (!entry.repeatable) return 1;
    const wanted = Math.floor(Number(counts?.[index] ?? 1)) || 1;
    return Math.max(1, Math.min(wanted, Math.max(1, entry.maxRepeats ?? 1)));
  });
}

/**
 * The highest "Es kann mehr Mana gezahlt werden" tier a spell defines -
 * just its extraManaCosts array length, since tiers are 1-based and
 * cumulative (see computeExtraManaCostSum). 0 if the spell has none.
 * @param {object} spellSystem
 * @return {number}
 */
export function computeMaxExtraCostTier(spellSystem) {
  return spellSystem.extraManaCosts?.length ?? 0;
}

/**
 * The most times a caster may Überladen (Overcharge) a single spell cast -
 * 1, plus their Überladen skill level, plus overchargeMaxBonus (an
 * Active-Effect-only actor field - see data/actor-base.mjs). See helpers/
 * spell-rolls.mjs#chooseSpellCastOptions, which offers exactly this many
 * Überladen buttons (plus one more for "cast without Überladen").
 * @param {Actor} actor
 * @return {number}
 */
export function computeMaxOverchargeCount(actor) {
  return 1 + getActorSkillLevel(actor, 'overcharge') + (actor.system.overchargeMaxBonus ?? 0);
}

/**
 * A spell's own ranges, scaled by Überladen (Overcharge)'s +20%/Überladung
 * rule (cumulative-additive, e.g. 3 Überladungen = +60%, not ×1.2³),
 * rounded down - a no-op (returns the same array) when overchargeCount is
 * 0. Gated by the spell's own overchargeAutoEffects switch by the caller
 * (see helpers/spell-rolls.mjs#renderSpellEffectParts), not here.
 * @param {Array<{distance: number, indicator: string}>} ranges
 * @param {number} overchargeCount
 * @return {Array<{distance: number, indicator: string}>}
 */
export function computeOverchargedRanges(ranges, overchargeCount, settings = OVERCHARGE_DEFAULTS) {
  if (overchargeCount <= 0) return ranges;
  const percent = settings.rangePercent ?? OVERCHARGE_DEFAULTS.rangePercent;
  const flat = settings.rangeFlat ?? 0;
  return ranges.map((r, index) => ({
    ...r,
    distance: roundRangeValue(Math.max(0, floorRangeValue(r.distance * (100 + percent * overchargeCount) / 100, r.distance)
      + (settings.rangeGrowth?.[index] ?? flat) * overchargeCount)),
  }));
}

/**
 * The general Überladen (Overcharge) rules, which a spell's own
 * data/spell.mjs#overcharge settings default to: +20% Mana, +1 AP, +1 DC,
 * +20% range and +50% damage per Überladung.
 */
export const OVERCHARGE_DEFAULTS = {
  effect: 'scaling', manaPercent: 20, manaFlat: 0, apCost: 1, dcBonus: 1,
  rangePercent: 20, rangeFlat: 0, damagePercent: 50, durationText: '', bonusFormula: '',
};

/**
 * A spell's Überladen settings with every missing value filled from the
 * general rules.
 * @param {object} spellSystem
 * @return {typeof OVERCHARGE_DEFAULTS}
 */
export function getOverchargeSettings(spellSystem) {
  const rangeGrowth = parseRangeGrowth(spellSystem?.rules?.rangeGrowth);
  return { ...OVERCHARGE_DEFAULTS, ...(spellSystem?.overcharge ?? {}), ...(rangeGrowth ? { rangeGrowth } : {}) };
}

/**
 * The Überladen settings of one cast: Ritualmagier (system.ritualOverchargeBoost) scales the Überladung of a Ritual stronger -
 * damage +100%, saving throw DC +3 and range +50% per level (never less than the spell's own values).
 * @param {object} spellSystem
 * @param {Actor|null} actor
 * @param {boolean} ritual   The cast is a Ritual (the spell is one, or was cast as one).
 * @return {typeof OVERCHARGE_DEFAULTS}
 */
export function getCastOverchargeSettings(spellSystem, actor, ritual) {
  const oc = getOverchargeSettings(spellSystem);
  if (!ritual || (Number(actor?.system?.ritualOverchargeBoost) || 0) <= 0 || oc.effect !== 'scaling') return oc;
  return { ...oc, damagePercent: Math.max(oc.damagePercent, 100), dcBonus: Math.max(oc.dcBonus, 3), rangePercent: Math.max(oc.rangePercent, 50) };
}

/**
 * The per-Überladung cost surcharge for a spell cast by an actor: the
 * spell's own Überladen settings (getOverchargeSettings) plus the caster's
 * Active-Effect adjustments (overchargeManaPercentBonus/
 * overchargeManaFlatBonus/overchargeApCostBonus), each floored at 0.
 * @param {object} spellSystem
 * @param {Actor} actor
 * @return {{manaPercent: number, manaFlat: number, apCost: number}}
 */
export function getOverchargeSurcharges(spellSystem, actor) {
  const oc = getOverchargeSettings(spellSystem);
  const sys = actor?.system ?? {};
  return {
    manaPercent: Math.max(0, oc.manaPercent + (sys.overchargeManaPercentBonus ?? 0)),
    manaFlat: Math.max(0, oc.manaFlat + (sys.overchargeManaFlatBonus ?? 0)),
    apCost: Math.max(0, oc.apCost + (sys.overchargeApCostBonus ?? 0)),
  };
}

/**
 * Fill a spell's "durationText" (data/spell.mjs#overcharge): "{n}" and any
 * "{formula in n}" are replaced by the evaluated number.
 * @param {string} text
 * @param {number} n   Number of Überladungen.
 * @return {string}
 */
export function formatOverchargeDuration(text, n) {
  return String(text ?? '').replace(/\{([^{}]+)\}/g, (match, expr) => {
    try {
      const total = new Roll(expr.replace(/\bn\b/g, String(n))).evaluateSync({ strict: false }).total;
      return Number.isFinite(total) ? String(total) : match;
    } catch (e) {
      return match;
    }
  });
}

/**
 * Flat Mana reduction of the Priester (Stimme des Glaubens, system.patronSchoolManaReduction): spells of a magic school the
 * Patron favors cost that much less (the caller keeps the minimum of 1).
 * @param {Actor} actor
 * @param {object} spellSystem
 * @return {number}
 */
function computePatronSchoolManaReduction(actor, spellSystem) {
  const reduction = Number(actor.system.patronSchoolManaReduction) || 0;
  if (reduction <= 0) return 0;
  const schools = getSpellSchoolKeys(spellSystem);
  const patron = getActorPatron(actor);
  if (patron && schools.some(key => isPatronSkill(patron, key))) return reduction;
  // Niedere Gunst: a Zusatzpatron counts too, at half strength.
  if ((Number(actor.system.extraPatronClassEffects) || 0) > 0
    && getActorPatrons(actor).some(({ kind, deity }) => kind === 'extraPatron' && schools.some(key => isPatronSkill(deity, key)))) {
    return Math.floor(reduction / 2);
  }
  return 0;
}

/** Das schwarze Buch, Flüstern: an effect lets some spells cost no Mana and a fixed number of AP (flag sksk.spellPrice). */
function effectSpellPrice(actor, spellSystem) {
  const name = spellSystem?.parent?.name ?? spellSystem?.spellName;
  if (!name || !actor?.effects) return null;
  const prices = [...actor.effects].filter(effect => !effect.disabled).flatMap(effect => effect.getFlag?.('sksk', 'spellPrice') ?? []);
  return findSpellPrice(prices, name);
}

/** What casting the spell again added to its cost since the last Pause (Abschaum, helpers/darkSpells.mjs). */
export const repeatSurcharge = (actor, spellSystem) => spellSystem.rules?.repeatCostStep > 0
  ? Number(actor?.flags?.sksk?.repeatCost?.[spellSystem.rules.repeatCostKey]) || 0 : 0;

/**
 * Compute the actual mana cost an actor pays to cast a spell, factoring in:
 * - Its base manaCost, plus any "Es kann mehr Mana gezahlt werden" extra
 *   cost tier paid (see computeExtraManaCostSum) - folded in FIRST, so
 *   everything below (the Magic Control/Ritualism discount, and Überladen's
 *   own surcharge) is computed against the combined base+extra amount, per
 *   the design ("die erhöhten Manakosten (Basis-Kosten + Mehrkosten) gelten
 *   als Grundlage").
 * - Simple/Advanced spells cast short of their magic school's required
 *   level (see checkSimpleOrAdvancedSpellPrerequisite) cost +100% per
 *   level of shortfall instead of getting any discount below.
 * - Otherwise (Simple/Advanced met, or Combined actually castable, or any
 *   Systemless spell - which has no prerequisite at all) the cost is
 *   discounted by the caster's Magic Control/Ritualism skill (see above).
 * - On top of either, every matching Talent/Class/Species/Item/Armor/
 *   Weapon manaCostReductions grant for that school, plus the actor's own
 *   manaCostReductionPercent/manaCostReductionFlat (GM tab/Active Effects,
 *   any spell), always applies - flat
 *   first, then percent (e.g. a base cost of 10 with a flat -4 and a 50%
 *   discount becomes (10-4)*0.5 = 3, not (10*0.5)-4 = 1).
 * The result is always rounded down and floored at 1 - unless a flat
 * reduction that actually applied has its allowBelowOne switch on, in
 * which case it can go as low as 0 (never negative).
 * Only meaningful once the spell is owned by an actor - a template item
 * has no caster to derive skill levels from.
 *
 * Überladen (Overcharge) then surcharges the result by +20%/Überladung,
 * cumulative-additive (3 Überladungen = +60%, not ×1.2³) and applied last,
 * on top of everything above - unconditional on overchargeAutoEffects
 * (that switch only gates the saving throw/range/damage scaling, not the
 * cost itself - see helpers/spell-rolls.mjs#renderSpellEffectParts).
 * @param {object} spellSystem   A spell's system data.
 * @param {Actor} actor          The would-be caster.
 * @param {number} [overchargeCount=0]
 * @param {number} [extraCostTier=0]   Which "Es kann mehr Mana gezahlt
 *   werden" tier was paid (1-based, cumulative) - see
 *   computeExtraManaCostSum/computeMaxExtraCostTier.
 * @param {number[]} [extraCostCounts=[]]   How often each repeatable
 *   extra-cost step was chosen (see normalizeExtraCostCounts).
 * @param {number|null} [variableMana=null]   The base Mana amount chosen
 *   for a spell with a "?" Mana cost (data/spell.mjs#manaCostVariable);
 *   replaces manaCost as the base. Ignored for a fixed-cost spell.
 * @return {{cost: number, increased: boolean}}   increased is true only
 *   when the level-shortfall surcharge applied (regardless of whether
 *   other discounts brought the final number back below the base cost) -
 *   the UI uses it to flag the cost in red.
 */
export function computeSpellManaCost(spellSystem, actor, overchargeCount = 0, extraCostTier = 0, extraCostCounts = [], variableMana = null, ritualCast = false) {
  if (effectSpellPrice(actor, spellSystem)) return { cost: 0, increased: false };
  // Raumzerrung: so much more for every level of its school.
  const perLevel = actor && spellSystem.rules?.manaPerSchoolLevel > 0 && spellSystem.magicSchool
    ? spellSystem.rules.manaPerSchoolLevel * getActorSkillLevel(actor, spellSystem.magicSchool) : 0;
  const baseCost = spellSystem.manaCostVariable
    ? Math.max(0, Number(variableMana ?? spellSystem.variableManaPaid ?? 0) || 0)
    : (spellSystem.manaCost ?? 0) + perLevel;
  // Manatransferton: what is given away is paid in full, nothing makes it cheaper.
  if (spellSystem.rules?.manaGift) {
    const paid = manaCostWith(actor?.system, baseCost);
    return { cost: paid, increased: paid > baseCost };
  }
  let cost = baseCost + computeExtraManaCostSum(spellSystem, extraCostTier, extraCostCounts);
  // Dunkle Magie: cheaper with a skill ("-20 * min(1, @skills.death)"), dearer after casting it again (Abschaum).
  const modifier = spellSystem.rules?.manaModifier;
  if (modifier && actor) cost = Math.max(0, cost + evaluateResourceFormula(modifier, actor));
  cost += repeatSurcharge(actor, spellSystem);
  // Windwaffe: halved once for the skill and once for a Patron of the element, before all other reductions.
  const halving = spellSystem.rules ?? {};
  cost *= halvingFactor(
    !!halving.halveManaSkill && !!actor && getActorSkillLevel(actor, halving.halveManaSkill) >= 1,
    (!!halving.halveManaElement && !!actor && getPatronElements(actor).includes(halving.halveManaElement))
      // Dämonische Waffe: the worship of a deity with this in its name (a Dämonenkönig).
      || (!!halving.halveManaDeity && !!actor && getFaithDeities(actor).some(deity => deity.name?.includes(halving.halveManaDeity)))
      // Blutreißerwaffe: a Patron with this Patronsfertigkeit.
      || (!!halving.halveManaPatronSkill && !!actor && getFaithDeities(actor).some(deity => deity.skills?.includes(halving.halveManaPatronSkill))),
  );
  // A spell declared free (Mana cost 0, e.g. Hasserfüllte Macht, which costs Life
  // instead) stays free - the minimum of 1 below is for reduced costs only.
  const freeSpell = cost <= 0;
  // Metamagie (helpers/metamagic.mjs) surcharges, present on the stand-in data
  // of a changed cast only.
  cost = cost * (1 + (spellSystem.manaSurchargePercent ?? 0) / 100) + (spellSystem.manaSurchargeFlat ?? 0);
  let discountPercent = 0;
  let increased = false;

  if (spellSystem.spellType === 'simple' || spellSystem.spellType === 'advanced') {
    const { diff } = checkSimpleOrAdvancedSpellPrerequisite(spellSystem, actor);
    if (diff > 0) {
      // Magisches Genie (wilde Magie): up to the Magiekontrolle level the shortfall costs nothing extra.
      const wildMagicFree = (actor?.system?.wildMagicFreeByMagicControl ?? 0) > 0
        && (spellSystem.spellLevel ?? 0) <= getActorSkillLevel(actor, 'magicControl');
      // Ritualmagier: cast as a Ritual, the shortfall costs no extra Mana (it costs 5 AP more instead, see computeSpellApCost).
      if (!wildMagicFree && !ritualCast) {
        cost *= 1 + diff;
        increased = true;
      }
      // Wilder Magier: spells above the own school level cost that percent less Mana.
      const abovePercent = Number(actor?.system?.aboveLevelSpellManaPercent) || 0;
      if (abovePercent > 0) cost *= 1 - abovePercent / 100;
    }
  }
  if (!increased && isSpellDiscountEligible(spellSystem, actor)) {
    discountPercent = computeMagicControlOrRitualismDiscountPercent(spellSystem, actor, ritualCast);
  }

  const school = getSpellSchool(spellSystem);
  const { percent: itemPercent, flat: itemFlat, allowBelowOne } =
    getManaCostReduction(actor, spellSystem.spellType, school);
  // The actor-wide GM-tab/Active-Effect reduction stacks on top of the
  // Item-based entries for this spell's own school.
  // Percent reduction for spells that deal damage of certain types (Pestilenzdoktor: Gift/Säure) - the best matching type counts.
  const typePercent = Math.max(0, ...(spellSystem.damages ?? []).map(damage => Number(actor.system.manaCostReductionPercentByDamageType?.[damage.damageType]) || 0));
  // Elementare Affinität: the best percent among the elements the spell matches (damage type or school of the same name);
  // spells matching no exempt element cost more (manaAffinityOtherPercent).
  const matchedElements = new Set((spellSystem.damages ?? []).map(damage => damage.damageType).filter(Boolean));
  if (school) matchedElements.add(school);
  const affinityPercent = Math.max(0, ...[...matchedElements].map(element => Number(actor.system.manaAffinityPercent?.[element]) || 0));
  const affinityExtra = (Number(actor.system.manaAffinityOtherPercent) || 0) > 0
    && ![...matchedElements].some(element => (actor.system.manaAffinityExempt?.[element] ?? 0) > 0)
    ? Number(actor.system.manaAffinityOtherPercent) : 0;
  const grantedPercent = itemPercent + (actor.system.manaCostReductionPercent ?? 0) + typePercent + affinityPercent;
  const grantedFlat = itemFlat + (actor.system.manaCostReductionFlat ?? 0)
    + (actor.system.manaCostReductionPerSpellLevelBySchool?.[school] ?? 0) * (spellSystem.spellLevel ?? 0)
    + computePatronSchoolManaReduction(actor, spellSystem);
  const totalPercent = Math.min(100, discountPercent + grantedPercent) - affinityExtra;

  // Flat reductions apply first, then percentage ones.
  cost = (cost - grantedFlat) * (1 - totalPercent / 100);
  cost = Math.floor(cost);
  cost = (allowBelowOne || (freeSpell && cost <= 0)) ? Math.max(0, cost) : Math.max(1, cost);

  if (overchargeCount > 0) {
    const oc = getOverchargeSurcharges(spellSystem, actor);
    cost = Math.floor(cost * (100 + oc.manaPercent * overchargeCount) / 100) + oc.manaFlat * overchargeCount;
  }

  // Fluch der Manaverschwendung: everything that costs Mana costs more, after every other change of the price.
  const raised = manaCostWith(actor?.system, cost);
  return { cost: raised, increased: increased || raised > cost };
}

/**
 * Compute the actual AP cost an actor pays to cast a spell. AP costs can
 * only ever be reduced (never increased): a spell must be Mastered or have
 * its prerequisites met/overridden (see isSpellDiscountEligible - the same
 * condition gating the Magic Control/Ritualism mana discount) for any
 * reduction to apply at all. When it does:
 * - Every matching Talent/Class/Species/Item/Armor/Weapon apCostReductions
 *   grant for that school applies first (flat, "L" supported).
 * - The caster's Chant Shortening skill level then reduces it further, but
 *   only while the cost is still above 2 - Chant Shortening alone can never
 *   push it below 2 (so it can only ever reach 1 if the earlier flat
 *   reductions already got it there first).
 * AP cost is never allowed below 1, from any combination of sources -
 * UNLESS the spell also has its own independent rpCost set (see data/
 * spell.mjs#rpCost), in which case it may drop all the way to 0, signaling
 * this spell has no real AP payment path of its own and is meant to only
 * ever actually be cast via that RP cost.
 *
 * Überladen (Overcharge) forgoes Chant Shortening's own reduction step
 * entirely (the increased cost is the point) and adds +1 AP per
 * Überladung flat on top of the otherwise-final cost.
 * @param {object} spellSystem
 * @param {Actor} actor
 * @param {number} [overchargeCount=0]
 * @param {number|null} [variableAp=null]   The AP amount chosen for a spell
 *   with a "?" AP cost (data/spell.mjs#apCostVariable); defaults to the
 *   amount of the last cast. Never below the spell's own apCostMin.
 * @return {number}
 */
export function computeSpellApCost(spellSystem, actor, overchargeCount = 0, variableAp = null, ritualCast = false) {
  const price = effectSpellPrice(actor, spellSystem);
  if (price && (spellSystem.apCostUnit ?? 'ap') === 'ap') {
    return price.ap + getOverchargeSurcharges(spellSystem, actor).apCost * Math.max(0, overchargeCount);
  }
  let apCost = spellSystem.apCost ?? 1;
  if (spellSystem.apCostVariable && (spellSystem.apCostUnit ?? 'ap') === 'ap') {
    apCost = Math.max(spellSystem.apCostMin ?? 0, Number(variableAp ?? spellSystem.variableApPaid ?? 0) || 0);
  }
  const eligible = isSpellDiscountEligible(spellSystem, actor);

  // A spell with "AP-Kosten nicht reduzierbar" skips every AP reduction
  // (school/Active-Effect reductions and Chant Shortening alike).
  // Spruchlose Magie (helpers/chantlessRules.mjs, data.chantless on the stand-in of the cast): 1 AP, no other reduction.
  const chantless = !!spellSystem.chantless && (spellSystem.apCostUnit ?? 'ap') === 'ap' && !spellSystem.apCostFixed;
  if (chantless) apCost = 1;

  if (!chantless && !spellSystem.apCostFixed && eligible) {
    const school = getSpellSchool(spellSystem);
    apCost -= getApCostReduction(actor, spellSystem.spellType, school);

    if (apCost > 2 && overchargeCount <= 0) {
      const chantShorteningLevel = getActorSkillLevel(actor, 'chantShortening');
      apCost = Math.max(2, apCost - chantShorteningLevel);
    }
  }

  // The Active Effect factors (e.g. "halved casting time"), rounded up, come
  // last: a factor below 1 is a reduction (same rules as the ones above), a
  // factor above 1 always applies.
  const apFactor = getApCostMultiplier(actor, getSpellSchool(spellSystem));
  if (apFactor > 1 || (apFactor < 1 && !chantless && !spellSystem.apCostFixed && eligible)) {
    apCost = Math.ceil(apCost * apFactor - 1e-9);
  }

  // Meister der Anfängermagie: level 1 spells cost at most levelOneSpellApCost AP (not the exceptions, not space/time magic).
  const levelOneCap = Number(actor?.system?.levelOneSpellApCost) || 0;
  if (levelOneCap > 0 && (spellSystem.spellLevel ?? 0) === 1 && (spellSystem.apCostUnit ?? 'ap') === 'ap' && !spellSystem.levelOneApExempt
    && !['space', 'time'].includes(getSpellSchool(spellSystem))) {
    apCost = Math.min(apCost, levelOneCap);
  }

  // Fire in the heat (rules.apCutFinal): taken off after everything else, never below 1.
  const cut = Number(spellSystem.rules?.apCutFinal) || 0;
  if (cut > 0 && apCost > 1) apCost = Math.max(1, apCost - cut);
  // Lied der dreifachen Zeit: vocal spells are faster, again after everything else and never below 1.
  const vocalCut = spellSystem.castingMethods?.vocal && !chantless && !spellSystem.apCostFixed && (spellSystem.apCostUnit ?? 'ap') === 'ap'
    ? Number(actor?.system?.vocalSpellApCut) || 0 : 0;
  if (vocalCut > 0 && apCost > 1) apCost = Math.max(1, apCost - vocalCut);
  // Teleports: a casting time nothing shortens below so many AP.
  if (spellSystem.rules?.apFloor > 0 && (spellSystem.apCostUnit ?? 'ap') === 'ap') apCost = Math.max(spellSystem.rules.apFloor, apCost);

  const floor = (spellSystem.rpCost ?? 0) > 0 ? 0 : 1;
  // Ritualmagier and Ursprüngliche Magie (Ritualmeister) together: a spell cast as a Ritual takes no longer at all.
  const talentRitual = (Number(actor.system.ritualCasting) || 0) > 0;
  const primalAp = Math.max(0, Number(actor.system.primalRitualApCost) || 0);
  const complemented = ritualCast && talentRitual && primalAp > 0;
  // Größere Überladung: the first overchargeFreeApCount Überladungen cost no extra AP.
  const paidOvercharges = complemented ? 0 : Math.max(0, overchargeCount - (actor.system.overchargeFreeApCount ?? 0));
  // Ritualmagier: a Ritual cast above the school level takes 5 AP longer (on top of the Überladung's AP).
  const ritualShortfallAp = ritualCast && talentRitual && !complemented && (spellSystem.spellType === 'simple' || spellSystem.spellType === 'advanced')
    && checkSimpleOrAdvancedSpellPrerequisite(spellSystem, actor).diff > 0 ? 5 : 0;
  // Ursprüngliche Magie alone: casting as a Ritual takes that many AP longer.
  const primalRitualAp = ritualCast && !talentRitual ? primalAp : 0;
  return Math.max(floor, Math.floor(apCost)) + getOverchargeSurcharges(spellSystem, actor).apCost * paidOvercharges + ritualShortfallAp + primalRitualAp;
}

/**
 * Mana the caster regains for casting this spell: system.manaGainOnCastBySchool
 * (flat) plus system.manaGainOnCastPerSpellLevelBySchool times the spell's
 * level above 1, for the spell's school.
 * @param {Actor} actor
 * @param {object} spellSystem
 * @return {number}
 */
export function computeManaGainOnCast(actor, spellSystem) {
  const system = actor?.system;
  if (!system) return 0;
  const school = getSpellSchool(spellSystem);
  const flat = system.manaGainOnCastBySchool?.[school] ?? 0;
  const perLevel = system.manaGainOnCastPerSpellLevelBySchool?.[school] ?? 0;
  return Math.max(0, flat + perLevel * Math.max(0, (spellSystem.spellLevel ?? 1) - 1));
}

/**
 * Life and Mana the caster regains for casting this spell, per FULL spell level
 * (system.lifeGainOnCastPerSpellLevelBySchool / manaGainOnCastPerFullSpellLevelBySchool, e.g. Teknomant).
 * @param {Actor} actor
 * @param {object} spellSystem
 * @return {{life: number, mana: number}}
 */
export function computeCastRegeneration(actor, spellSystem) {
  const system = actor?.system;
  if (!system) return { life: 0, mana: 0 };
  const school = getSpellSchool(spellSystem);
  const level = Math.max(0, spellSystem.spellLevel ?? 1);
  return {
    life: Math.max(0, (system.lifeGainOnCastPerSpellLevelBySchool?.[school] ?? 0) * level),
    mana: Math.max(0, (system.manaGainOnCastPerFullSpellLevelBySchool?.[school] ?? 0) * level),
  };
}

/**
 * The caster's Active Effect factor on the AP cost of the spells of one school
 * (system.apCostMultiplierBySchool.<school> times system.apCostMultiplierAll).
 * @param {Actor} actor
 * @param {string} school
 * @return {number}
 */
export function getApCostMultiplier(actor, school) {
  const system = actor?.system;
  if (!system) return 1;
  return (system.apCostMultiplierBySchool?.[school] ?? 1) * (system.apCostMultiplierAll ?? 1);
}

/**
 * The caster's Active Effect factor on the duration of the effects of the
 * spells of one school (system.spellDurationMultiplierBySchool.<school> times
 * system.spellDurationMultiplierAll).
 * @param {Actor} actor
 * @param {string} school
 * @return {number}
 */
export function getSpellDurationMultiplier(actor, school) {
  const system = actor?.system;
  if (!system) return 1;
  // Singing 5: bard spells last twice as long (helpers/songRules.mjs).
  const singing = school === 'bardic' ? singingDurationFactor(getActorSkillLevel(actor, 'singing')) : 1;
  return (system.spellDurationMultiplierBySchool?.[school] ?? 1) * (system.spellDurationMultiplierAll ?? 1) * singing;
}

/**
 * The marker a Spell's Damage entry carries as its damage type to mean "the
 * element chosen/rolled for this cast" (see data/spell.mjs#elementChoice).
 */
export const SPELL_ELEMENT = '@element';

/**
 * The marker a Spell's Damage entry carries as its damage type to mean
 * "Barrier granted instead of damage" (see helpers/barrier.mjs): it is rolled
 * and scaled like damage, but its "Apply" button grants the amount as Barrier.
 */
export const SPELL_BARRIER = '@barrier';

/**
 * The marker a Spell's Damage entry carries as its damage type to mean "Mana
 * restored instead of damage": rolled and scaled like damage, but its "Apply"
 * button gives the amount to the target as Mana (up to its maximum).
 */
export const SPELL_MANA_RESTORE = '@manaRestore';

/** The marker a Spell's Damage entry carries for "Mana the target loses": rolled like damage, taken from its Mana. */
export const SPELL_MANA_LOSS = '@manaLoss';

/**
 * The elements a spell with an element choice (data/spell.mjs#elementChoice)
 * may use, in the order of CONFIG.SKSK.damageTypes (that order is also the
 * table a "random" roll indexes into). Empty if the spell has no element
 * choice at all.
 * @param {object} spellSystem
 * @return {string[]}
 */
export function getSpellElementOptions(spellSystem) {
  const choice = spellSystem.elementChoice;
  if (!choice || choice.mode === 'none') return [];
  const options = Object.keys(CONFIG.SKSK.damageTypes).filter(key => choice.allowed?.[key] !== false);
  // Chaosbolzen: in the order of its D20 table.
  return spellSystem.rules?.elementCheck ? tableOrder(options) : options;
}

/**
 * A copy of a spell's Damage entries with every "chosen element" type
 * replaced by the element of this cast (see SPELL_ELEMENT). A spell cast
 * without any element falls back to the first allowed one (or Fire) so a
 * misconfigured spell still rolls something sensible.
 * @param {object[]} damages
 * @param {string|null} element
 * @param {object} [spellSystem]
 * @return {object[]}
 */
export function resolveSpellDamages(damages, element, spellSystem = null) {
  const fallback = element || (spellSystem ? getSpellElementOptions(spellSystem)[0] : null) || 'fire';
  return (damages ?? []).map(damage => (damage.damageType === SPELL_ELEMENT ? { ...damage, damageType: fallback } : damage));
}

/**
 * Replace the "{element}" placeholder (the element's key, e.g. "fire") and
 * "{elementLabel}" (its localized name) in a string - used for the keys,
 * values and name of a Foundry effect a spell applies (see helpers/
 * damageApplication.mjs#applySpellEffectGroup).
 * @param {string} text
 * @param {string|null} element
 * @return {string}
 */
export function replaceElementPlaceholders(text, element) {
  if (typeof text !== 'string' || !element) return text;
  const label = game.i18n.localize(CONFIG.SKSK.damageTypes[element] ?? element);
  return text.replaceAll('{elementLabel}', label).replaceAll('{element}', element);
}

/**
 * Attach what a spell list needs to show a spell directly on its (throwaway
 * context) item: the real mana/AP cost, whether the actor can cast it at all,
 * the cost colouring flags, whether it has a sustaining toggle and the short
 * range text. Used by the sheet's Spells tab and the Actions window's favorites.
 * @param {Item} item
 * @param {Actor} actor
 */
export function decorateSpellForDisplay(item, actor) {
  const { cost, increased } = computeSpellManaCost(item.system, actor);
  item.effectiveManaCost = item.system.manaCostVariable ? '?' : cost;
  item.manaCostIncreased = increased;
  item.effectiveApCost = (item.system.apCostVariable && item.system.apCostUnit === 'ap')
    ? `${computeSpellApCost(item.system, actor, 0, item.system.apCostMin ?? 0)}+`
    : computeSpellApCost(item.system, actor);
  if (item.system.spellType === 'simple' || item.system.spellType === 'advanced') {
    const { castable, missingLabel } = checkSimpleOrAdvancedSpellPrerequisite(item.system, actor);
    item.castable = castable;
    item.missingLabel = missingLabel;
  } else if (item.system.spellType === 'combined') {
    const { castable, missingLabel } = checkCombinedSpellPrerequisite(item.system, actor);
    item.castable = castable;
    item.missingLabel = missingLabel;
  } else {
    // Systemless spells have no prerequisite at all.
    item.castable = true;
  }
  // Whether the spell can be cast without the mana shortfall surcharge - mana
  // cost turns blue and AP cost green in this case; mana cost turns red
  // instead whenever the surcharge does apply (manaCostIncreased).
  item.costGood = item.castable && !item.manaCostIncreased;
  // Only a spell with a real ongoing cost to start/stop shows a sustaining toggle.
  item.canSustain = !!(item.system.manaCostPerRound || item.system.upkeep || item.system.upkeepVariable
    || (item.system.manaCostVariable && item.system.upkeepPerMana)
    || item.system.extraManaCosts?.some(tier => tier.upkeepBonus));
  // The ranges as short text ("30m/6m", "0,5m³") for the spell list.
  item.rangeSummary = (item.system.ranges ?? []).map(range => formatRangeShort(range)).join('/');
}
