import { getActorSkillLevel, evaluateSkillFormula } from './skills.mjs';
import { getClassAbilityLevels, actorHasAdvancedClass } from './abilities.mjs';
import { isAbilityChosen, getAbilityUnlockLevel } from './abilityChoice.mjs';
import { computeLehrenTargetBonus } from './lehren.mjs';
import { getEffectiveClassLife } from './religion.mjs';
import { getReplacedTalentIds } from './talentReplacement.mjs';
import { isShapeItem } from './shapeRules.mjs';
import { bloodlineLifeFactors, bloodGrade } from './bloodlines.mjs';

/**
 * The shared building blocks behind computeMaxLife, computeMaxNegativeLife
 * and getLifeBreakdown (the tooltip shown over the Life/Negative Life
 * labels on the actor sheet) - the single source of truth for all three,
 * so the tooltip can never drift out of sync with the actual numbers.
 * Per level, a creature gains:
 * 1. The first Class's flat life value (system.life on the Class item).
 * 2. The second Class's flat life value, but only once the actor's level
 *    reaches the level its own first ability would unlock at (13, or 14
 *    with an Advanced Class - see getClassAbilityLevels).
 * 3. Its Constitution modifier.
 * 4. Its Health skill level.
 * 5. Every unlocked Class/Species/Talent ability's own scaling life bonus
 *    (lifeBonusFormula, "L" = the actor's level) - these already scale on
 *    their own, but (like 1-4) still get multiplied by Tenacity below,
 *    since they're part of the same per-level rate.
 * 6. +20, once the actor's level reaches 13 AND it holds an Advanced Class.
 *
 * @param {Actor} actor
 * @return {{
 *   rows: Array<{label: string, perLevel: (number|null), value: number}>,
 *   subtotal: number,
 *   toughnessMultiplier: number,
 *   flatBonus: number
 * }} rows are components 1-6 above, individually - perLevel is the raw
 *   per-level rate (null for ability bonuses, which already scale on their
 *   own via their own formula) and value is that row's contribution to
 *   subtotal (components 1-4/6 multiplied by level; ability bonuses as-is).
 *   subtotal is max life before Tenacity's multiplier and the flat bonus.
 */
function computeLifeComponents(actor) {
  const level = actor.system.resources?.level?.value ?? 1;
  const hasAdvancedClass = actorHasAdvancedClass(actor);

  const rows = [];
  const pushAbility = (name, formula) => {
    if (!formula) return;
    const value = evaluateSkillFormula(formula, { lvl: level });
    if (value) rows.push({ label: game.i18n.format('SKSK.Breakdown.Ability', { name }), perLevel: null, value });
  };

  const replaced = getReplacedTalentIds(actor);
  // Physisch: more Life dice per level (system.extraLifeDicePerLevel).
  const diceFactor = 1 + (Number(actor.system.extraLifeDicePerLevel) || 0);
  for (const item of actor.items) {
    if (isShapeItem(item)) continue;
    if (item.type === 'class') {
      const classLife = getEffectiveClassLife(actor, item) * diceFactor;
      if (item.system.classType === 'first' && classLife) {
        rows.push({
          label: game.i18n.format('SKSK.Breakdown.ClassLife', { name: item.name }),
          perLevel: classLife, value: classLife * level,
        });
      } else if (item.system.classType === 'second') {
        const [threshold] = getClassAbilityLevels('second', hasAdvancedClass);
        if (level >= threshold && classLife) {
          rows.push({
            label: game.i18n.format('SKSK.Breakdown.ClassLife', { name: item.name }),
            perLevel: classLife, value: classLife * level,
          });
        }
      }
      const unlockLevels = getClassAbilityLevels(item.system.classType, hasAdvancedClass);
      item.system.abilities?.forEach((ability, index) => {
        if (!isAbilityChosen(ability) || level < getAbilityUnlockLevel(unlockLevels, item.system.abilities, index)) return;
        pushAbility(ability.name || item.name, ability.lifeBonusFormula);
      });
    } else if (item.type === 'species') {
      for (const ability of item.system.abilities ?? []) {
        if (!isAbilityChosen(ability)) continue;
        pushAbility(ability.name || item.name, ability.lifeBonusFormula);
      }
    } else if (item.type === 'talent' && !replaced.has(item.id)) {
      pushAbility(item.name, item.system.lifeBonusFormula);
    }
  }
  const perLevelBonus = Number(actor.system.lifePerLevelBonus) || 0;
  if (perLevelBonus) rows.push({ label: game.i18n.localize('SKSK.Breakdown.EffectBonus'), perLevel: perLevelBonus, value: perLevelBonus * level });

  // baseMod, not mod - Life is a resource, so it only ever grows from
  // Base-tier bonuses (Species/Talent/Status Effects), never Spezial-/
  // Modifikator-Boni (Item/Armor/Weapon/Technique/Spell/Status Effects).
  // While shapeshifted this stays the actor's own Life (attributes.<key>.own, the form's Life is a snapshot).
  const con = actor.system.attributes?.con;
  const conMod = con?.own?.baseMod ?? con?.baseMod ?? 0;
  // These two parts can count several times (lines of Blutlinien "lifeFactors", keys system.extraLifeFactor); a
  // penalty is never multiplied.
  const factors = bloodlineLifeFactors(actor.items, bloodGrade(actor.system.bloodlineExtraCharges, actor.system.bloodlineBoost));
  const factorOf = key => Math.max(factors[key], 1 + (Number(actor.system.extraLifeFactor?.[key]) || 0));
  const lifeRow = (key, label, perLevel) => {
    const factor = perLevel > 0 ? factorOf(key) : 1;
    rows.push({ key, label: factor > 1 ? `${label} ×${factor}` : label, perLevel: perLevel * factor, value: perLevel * factor * level });
  };
  lifeRow('con', game.i18n.localize('SKSK.Attribute.Con.long'), conMod);

  lifeRow('health', game.i18n.localize('SKSK.Skill.Fighter.Health'), getActorSkillLevel(actor, 'health', { own: true }));

  if (hasAdvancedClass && level >= 13) {
    rows.push({ label: game.i18n.localize('SKSK.Breakdown.AdvancedClassBonus'), perLevel: 20, value: 20 * level });
  }

  const lehrenBonus = computeLehrenTargetBonus(actor, 'life');
  if (lehrenBonus) rows.push({ label: game.i18n.localize('SKSK.Breakdown.LehrenBonus'), perLevel: null, value: lehrenBonus });

  const subtotal = rows.reduce((sum, row) => sum + row.value, 0);

  return {
    rows,
    subtotal,
    // system.tenacityEffectFactor: Tenacity counts that many times (Monster, Monarch der Wildnis: 2).
    toughnessMultiplier: 1 + 0.2 * getActorSkillLevel(actor, 'tenacity', { own: true }) * (actor.system.tenacityEffectFactor ?? 1),
    // Kultivierung der Gesetze: maximum Life bought with Himmelsmacht counts point for point.
    flatBonus: (actor.system.life?.bonus ?? 0) + (actor.system.cultivation?.life ?? 0),
    lehrenBonus,
  };
}

/**
 * An actor's maximum life - no longer directly user-editable (see
 * data/actor-base.mjs#prepareDerivedData, which overwrites system.life.max
 * with this every time). subtotal (see computeLifeComponents) is multiplied
 * by (1 + 0.2 per Tenacity skill level), and finally a flat,
 * Active-Effect-driven bonus (system.life.bonus) is added on top.
 * @param {Actor} actor
 * @return {number}
 */
export function computeMaxLife(actor) {
  const { subtotal, toughnessMultiplier, flatBonus } = computeLifeComponents(actor);
  return Math.max(0, Math.round(subtotal * toughnessMultiplier + flatBonus));
}

/**
 * The parts of a form's Life that are its own (helpers/shapeshift.mjs): everything but Constitution and Health, which
 * the shape counts with its resulting values, and the flat bonus.
 * @param {Actor} form   The NPC at the level of the shape.
 * @return {{base: number, flat: number}}
 */
export function computeFormLifeBase(form) {
  const { rows, flatBonus } = computeLifeComponents(form);
  return { base: rows.filter(row => !['con', 'health'].includes(row.key)).reduce((sum, row) => sum + row.value, 0), flat: flatBonus };
}

/**
 * Max life stripped down to only its permanent-progression components, for
 * Lebenszeit (Longevity - see helpers/longevity.mjs): excludes flatBonus
 * (Item/Active-Effect-driven, freely equipped/unequipped) and the Lehren
 * bonus (a training assignment, not a fixed character-progression gain),
 * leaving only Class flat life, ability formulas, Constitution baseMod,
 * Health skill level and the Advanced-Class-13 bonus, still scaled by
 * Tenacity's multiplier (a skill level, i.e. permanent progression too).
 * @param {Actor} actor
 * @return {number}
 */
export function computePermanentMaxLife(actor) {
  const { subtotal, toughnessMultiplier, lehrenBonus } = computeLifeComponents(actor);
  return Math.max(0, Math.round((subtotal - lehrenBonus) * toughnessMultiplier));
}

/**
 * An actor's maximum negative life - no longer directly user-editable (see
 * data/actor-base.mjs#prepareDerivedData, which overwrites
 * system.negativeLife.max with this every time).
 *
 * By default, it equals max life WITHOUT Tenacity's multiplier - i.e. the
 * portion of max life that Tenacity itself adds acts as a pure "buffer"
 * that protects max negative life from reductions, without extending it
 * (system.negativeLife.includeToughness switches this off, making
 * Tenacity's multiplier count for max negative life too, same as it does
 * for max life).
 *
 * Anything that changes actual max life (e.g. an Active Effect adjusting
 * system.life.bonus) is only reflected in max negative life once it
 * pushes actual max life BELOW that unmultiplied baseline - a reduction
 * smaller than Tenacity's surplus is fully absorbed by it; a reduction
 * larger than that surplus carries the excess through to max negative
 * life. Equivalent to simply taking the smaller of the two:
 * @param {Actor} actor
 * @return {number}
 */
export function computeMaxNegativeLife(actor) {
  const { subtotal, toughnessMultiplier, flatBonus } = computeLifeComponents(actor);
  const includeToughness = actor.system.negativeLife?.includeToughness ?? false;
  const coreMaxLife = subtotal * (includeToughness ? toughnessMultiplier : 1);
  const actualMaxLife = subtotal * toughnessMultiplier + flatBonus;
  return Math.max(0, Math.round(Math.min(coreMaxLife, actualMaxLife)));
}

/**
 * The itemized breakdown shown in the tooltip over the Life/Negative Life
 * labels on the actor sheet - see helpers/tooltips.mjs#renderBreakdownHtml.
 * @param {Actor} actor
 * @return {{
 *   rows: Array, subtotal: number,
 *   multiplier: {label: string, factor: number},
 *   flatBonus: number, total: number
 * }}
 */
export function getLifeBreakdown(actor) {
  const { rows, subtotal, toughnessMultiplier, flatBonus } = computeLifeComponents(actor);
  const tenacityLevel = getActorSkillLevel(actor, 'tenacity');
  return {
    rows,
    subtotal,
    multiplier: {
      label: game.i18n.format('SKSK.Breakdown.ToughnessMultiplier', { level: tenacityLevel }),
      factor: toughnessMultiplier,
    },
    flatBonus,
    total: computeMaxLife(actor),
  };
}

/**
 * The itemized breakdown shown in the tooltip over the Negative Life
 * label - the same per-level components as Life, but ending in the
 * "lower of the two" comparison instead of a flat flatBonus addition (see
 * computeMaxNegativeLife).
 * @param {Actor} actor
 * @return {{
 *   rows: Array, subtotal: number,
 *   multiplier: {label: string, factor: number},
 *   withoutToughness: number, withToughness: number, total: number
 * }}
 */
export function getNegativeLifeBreakdown(actor) {
  const { rows, subtotal, toughnessMultiplier, flatBonus } = computeLifeComponents(actor);
  const tenacityLevel = getActorSkillLevel(actor, 'tenacity');
  const includeToughness = actor.system.negativeLife?.includeToughness ?? false;
  return {
    rows,
    subtotal,
    multiplier: {
      label: game.i18n.format('SKSK.Breakdown.ToughnessMultiplier', { level: tenacityLevel }),
      // Only genuinely in effect for Negative Life when includeToughness
      // is on (see computeMaxNegativeLife/withoutToughness below) - shown
      // as ×1 otherwise so the tooltip's own "a ×1 multiplier changes
      // nothing" rule hides it, rather than always displaying the
      // Tenacity bonus even while its checkbox is off.
      factor: includeToughness ? toughnessMultiplier : 1,
    },
    withoutToughness: Math.round(subtotal * (includeToughness ? toughnessMultiplier : 1)),
    withToughness: Math.round(subtotal * toughnessMultiplier + flatBonus),
    total: computeMaxNegativeLife(actor),
  };
}
