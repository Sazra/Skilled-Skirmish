import { applyDazedMovementReduction } from './statusEffects.mjs';
import { speedWithBonus } from './timeRules.mjs';
import { getShape } from './shapeRules.mjs';
import { getActorSkillLevel } from './skills.mjs';
import { computeBloodlineMovementBonus, hasEffect as hasBloodlineEffect, bloodlineMovementCategoryMatches, applyBloodlineMovementRules, movementEntryActive } from './bloodlines.mjs';
import { getActorCreatureCategories } from './weaponProperties.mjs';

/**
 * Item types whose movementBonuses entries can grant an actor a bonus to
 * one specific movement type, or to all of them at once.
 */
const MOVEMENT_BONUS_ITEM_TYPES = ['talent', 'class', 'species', 'item', 'armor', 'weapon'];

/**
 * The minimum speed an "unlocked" movement type is floored to, based on the
 * actor's size category (CONFIG.SKSK.sizeCategories) - only Species items
 * can unlock a movement type (see SKSKSpecies#defineSchema). "flying" holds
 * the minimum for both the "flying" and "hovering" types; every other
 * unlocked type uses "general". Per the design spreadsheet.
 * @type {Object<string, {general: number, flying: number}>}
 */
const SIZE_MOVEMENT_MINIMUMS = {
  tiny: { general: 6, flying: 20 },
  small: { general: 8, flying: 16 },
  medium: { general: 10, flying: 10 },
  large: { general: 14, flying: 14 },
  huge: { general: 18, flying: 18 },
  gigantic: { general: 24, flying: 24 },
  titanic: { general: 30, flying: 30 },
};

/**
 * The actor's main Species item's own innate base speeds (data/species.mjs#
 * movement) - walking/flying/hovering used exactly as set; climbing/
 * swimming fall back to floor(walking / 2) whenever the Species leaves them
 * at 0 (its own field default acting as an "unset" sentinel), and digging
 * falls back to max(0, floor(Strength modifier / 2)) under the same
 * condition. Per the design, only the MAIN Species counts, same as Aura/
 * sizeCategory (see getMainSpeciesItem below).
 * @param {Item} speciesItem
 * @param {Actor} actor
 * @return {Object<string, number>}
 */
function computeSpeciesBaseMovement(speciesItem, actor) {
  const base = speciesItem.system.movement;
  const strMod = actor.system.attributes?.str?.mod ?? 0;
  return {
    walking: base.walking,
    flying: base.flying,
    hovering: base.hovering,
    climbing: base.climbing || Math.floor(base.walking / 2),
    swimming: base.swimming || Math.floor(base.walking / 2),
    digging: base.digging || Math.max(0, Math.floor(strMod / 2)),
  };
}

/**
 * The fraction of its base speed the Ausdauer (stamina) skill adds: +10 %
 * per level, plus another +50 % on reaching level 5 and again on level 10
 * (so 100 % at level 5, 200 % at level 10). Additive, never compounding.
 * @param {Actor} actor
 * @return {number}
 */
export function computeEnduranceSpeedFactor(actor) {
  const level = getActorSkillLevel(actor, 'stamina');
  return level * 0.1 + (level >= 5 ? 0.5 : 0) + (level >= 10 ? 0.5 : 0);
}

/**
 * Compute an actor's effective speed for every movement type
 * (CONFIG.SKSK.movementTypes): the base value entered on the actor (or, if
 * they have a main Species, that Species' own innate base speeds instead -
 * see computeSpeciesBaseMovement above), replaced by any Species
 * "override"-mode entry, plus every "bonus"-mode movementBonuses entry
 * across their Talent/Class/Species/Item/Armor/Weapon items - an entry with
 * movementType "all" applies to every type at once, in addition to any
 * type-specific entries. Finally, any movement type a Species has
 * "unlocked" is floored to a size-based minimum (see
 * SIZE_MOVEMENT_MINIMUMS above). Ausdauer's % bonus
 * (computeEnduranceSpeedFactor) is added to the base speed before any of
 * those flat bonuses.
 * @param {Actor} actor
 * @return {Object<string, number>}   Final speed per movement type key.
 */
export function computeMovementSpeeds(actor) {
  // Gestaltwandel: the speeds of the form, with the actor's own effects and hindrances on top.
  const shape = getShape(actor);
  if (shape) {
    const formSpeeds = {};
    for (const key of Object.keys(CONFIG.SKSK.movementTypes)) {
      formSpeeds[key] = (shape.values.movement?.[key] ?? 0) + (actor.system.movementBonusAll ?? 0) + (actor.system.movementBonus?.[key] ?? 0);
    }
    const slowed = Math.min(100, Math.max(0, actor.system.movementReductionPercent ?? 0));
    if (slowed) for (const key of Object.keys(formSpeeds)) formSpeeds[key] = Math.floor(formSpeeds[key] * (100 - slowed) / 100);
    applySpellSpeeds(actor, formSpeeds);
    return applyDazedMovementReduction(actor, formSpeeds);
  }
  const speeds = {};
  for (const key of Object.keys(CONFIG.SKSK.movementTypes)) {
    speeds[key] = actor.system.movement?.[key] ?? 0;
  }

  const mainSpecies = getMainSpeciesItem(actor);
  if (mainSpecies) Object.assign(speeds, computeSpeciesBaseMovement(mainSpecies, actor));

  const bloodlineEntries = collectBloodlineMovement(actor);

  const bonusEntries = [];
  const unlockedTypes = new Set();

  for (const item of actor.items) {
    if (!MOVEMENT_BONUS_ITEM_TYPES.includes(item.type)) continue;
    for (const entry of item.system.movementBonuses ?? []) {
      if (item.type === 'species' && entry.mode === 'override') {
        const bonus = entry.bonus ?? 0;
        if (entry.movementType === 'all') {
          for (const key of Object.keys(speeds)) speeds[key] = bonus;
        } else if (entry.movementType in speeds) {
          speeds[entry.movementType] = bonus;
        }
      } else {
        bonusEntries.push(entry);
      }

      if (item.type === 'species' && entry.unlocked) {
        if (entry.movementType === 'all') {
          for (const key of Object.keys(speeds)) unlockedTypes.add(key);
        } else if (entry.movementType in speeds) {
          unlockedTypes.add(entry.movementType);
        }
      }
    }
  }

  // A line that replaces the base speed (mode "base"): Feet instead of Fins.
  const replaced = new Set();
  for (const rule of bloodlineEntries.rules) {
    if (rule.mode !== 'base') continue;
    for (const key of rule.movementType === 'all' ? Object.keys(speeds) : [rule.movementType]) {
      if (!(key in speeds)) continue;
      speeds[key] = rule.bonus ?? 0;
      replaced.add(key);
    }
  }
  for (const key of replaced) unlockedTypes.delete(key);

  // Ausdauer's % speed bonus counts against the base speed only (what's
  // been established above: innate/Species base, replaced by any override),
  // never against the flat bonuses added next.
  // The percent bonus of the Active Effect key system.movementPercentBonus.<type> (Steinerner Körper) counts the same way.
  const enduranceFactor = computeEnduranceSpeedFactor(actor);
  for (const key of Object.keys(speeds)) {
    const endurance = key === 'hovering' && !actor.system.enduranceAffectsHovering ? 0 : enduranceFactor;
    const factor = endurance + (actor.system.movementPercentBonus?.[key] ?? 0) / 100;
    if (factor > 0) speeds[key] += Math.round(speeds[key] * factor);
  }

  for (const entry of bonusEntries) {
    const bonus = entry.bonus ?? 0;
    if (entry.movementType === 'all') {
      for (const key of Object.keys(speeds)) speeds[key] += bonus;
    } else if (entry.movementType in speeds) {
      speeds[entry.movementType] += bonus;
    }
  }

  // The fixed speeds of the Blutlinien, scaled by their share (helpers/bloodlines.mjs).
  if (bloodlineEntries.scaled.length) {
    const allBonus = computeBloodlineMovementBonus(bloodlineEntries.scaled, 'all');
    for (const key of Object.keys(speeds)) speeds[key] += allBonus + computeBloodlineMovementBonus(bloodlineEntries.scaled, key);
  }

  // The Active-Effect counterparts of those "bonus" entries (see
  // data/actor-base.mjs#movementBonus/movementBonusAll).
  const allBonus = actor.system.movementBonusAll ?? 0;
  for (const key of Object.keys(speeds)) {
    speeds[key] += allBonus + (actor.system.movementBonus?.[key] ?? 0);
    // What the Species' effects add to a speed that was replaced (crawling on land) does not count.
    if (replaced.has(key)) speeds[key] -= speciesEffectBonus(actor, key);
  }

  // The speeds of the Blutlinien that depend on another speed (a flying speed equal to the walking speed, ...) or set a
  // value; they count in full from 20% share. Entries that set a value come last.
  applyBloodlineMovementRules(speeds, bloodlineEntries.rules.filter(rule => rule.mode !== 'base'), getActorSizeSteps(actor));

  // Wings (Leerenplünderer Mutation, Active Effect key system.flightFromWalking): flying is at least as fast as walking.
  if ((actor.system.flightFromWalking ?? 0) > 0) speeds.flying = Math.max(speeds.flying, speeds.walking);
  // Athlet (system.climbFromWalking): climbing is at least as fast as walking.
  if ((actor.system.climbFromWalking ?? 0) > 0) speeds.climbing = Math.max(speeds.climbing ?? 0, speeds.walking);

  if (unlockedTypes.size) {
    const minimums = SIZE_MOVEMENT_MINIMUMS[getActorSizeCategory(actor)] ?? SIZE_MOVEMENT_MINIMUMS.medium;
    for (const type of unlockedTypes) {
      const minimum = (type === 'flying' || type === 'hovering') ? minimums.flying : minimums.general;
      speeds[type] = Math.max(speeds[type], minimum);
    }
  }

  // A percent reduction of every speed (Active Effect key system.movementReductionPercent, status "Erschüttert").
  const reduction = Math.min(100, Math.max(0, actor.system.movementReductionPercent ?? 0));
  if (reduction) for (const key of Object.keys(speeds)) speeds[key] = Math.floor(speeds[key] * (100 - reduction) / 100);
  applySpellSpeeds(actor, speeds);

  // Dazed reduces every type but Hovering, floored at half of what's
  // already been computed above - see helpers/statusEffects.mjs.
  return applyDazedMovementReduction(actor, speeds);
}

/** A minimum flying speed (Fliegen), then a factor on every speed, rounded up (Rückenwind, Niederdrücken). */
function applySpellSpeeds(actor, speeds) {
  const flight = Number(actor.system.flightSpeedMin) || 0;
  if (flight > 0) speeds.flying = Math.max(speeds.flying ?? 0, flight);
  // Zeitmagie: faster or slower in every way of movement one has.
  const own = Number(actor.system.movementBonusOwn) || 0;
  if (own) for (const key of Object.keys(speeds)) speeds[key] = speedWithBonus(speeds[key], own);
  const factor = Number(actor.system.movementFactor ?? 1);
  for (const key of Object.keys(speeds)) {
    const total = factor * Number(actor.system.movementTypeFactor?.[key] ?? 1);
    if (total !== 1) speeds[key] = Math.ceil(speeds[key] * total - 1e-9);
  }
  // Schwere: neither flying nor hovering.
  if (actor.system.flightBlocked > 0) for (const key of ['flying', 'hovering']) if (key in speeds) speeds[key] = 0;
}

/**
 * What the Active Effects of the actor's Species items add to system.movementBonus.<key>.
 * @param {Actor} actor
 * @param {string} key
 * @return {number}
 */
function speciesEffectBonus(actor, key) {
  let total = 0;
  const rollData = actor.getRollData();
  for (const item of actor.items) {
    if (item.type !== 'species') continue;
    for (const effect of item.effects) {
      if (effect.disabled) continue;
      for (const change of effect.system?.changes ?? effect.changes ?? []) {
        if (change.key !== `system.movementBonus.${key}`) continue;
        try {
          const value = new Roll(String(change.value), rollData).evaluateSync({ strict: false }).total;
          if (Number.isFinite(value)) total += value;
        } catch (error) {
          console.warn(`SKSK | Bad movement formula "${change.value}"`, error);
        }
      }
    }
  }
  return total;
}

/**
 * How many size categories the actor is above Mittel (0 for Mittel and smaller).
 * @param {Actor} actor
 * @return {number}
 */
function getActorSizeSteps(actor) {
  const order = Object.keys(CONFIG.SKSK.sizeCategories);
  return Math.max(0, order.indexOf(getActorSizeCategory(actor)) - order.indexOf('medium'));
}

/**
 * The movement entries of the actor's Blutlinien that pass their creature category filter: the fixed "add" ones as
 * pseudo-items for the scaled sum (bonus plus the per-size part), and the others as plain rules for
 * applyBloodlineMovementRules.
 * @param {Actor} actor
 * @return {{scaled: Array<{type: string, system: object}>, rules: object[]}}
 */
function collectBloodlineMovement(actor) {
  const steps = getActorSizeSteps(actor);
  const categories = getActorCreatureCategories(actor);
  const scaled = [];
  const rules = [];
  for (const item of actor.items) {
    if (item.type !== 'bloodline') continue;
    const entries = (item.system.movementBonuses ?? []).filter(entry => bloodlineMovementCategoryMatches(entry, categories) && movementEntryActive(entry, item));
    const fixed = entries.filter(entry => (entry.mode ?? 'add') === 'add' && (entry.source ?? 'fixed') === 'fixed' && !entry.byShare);
    if (fixed.length) {
      scaled.push({
        type: 'bloodline', name: item.name,
        system: { share: item.system.share, movementBonuses: fixed.map(entry => ({ ...entry, bonus: (entry.bonus ?? 0) + (entry.perSize ?? 0) * steps })) },
      });
    }
    // "byShare" rules count with any share (rounded like the bonuses), the others in full from 20%.
    for (const entry of entries) {
      if (fixed.includes(entry)) continue;
      if (entry.byShare) rules.push({ ...(entry.toObject?.() ?? entry), share: item.system.share });
      else if (hasBloodlineEffect(item.system.share)) rules.push(entry);
    }
  }
  return { scaled, rules };
}

/**
 * An actor's main Species item (the one whose sizeCategory/Aura actually
 * count) - the one explicitly flagged speciesType "main", or, failing that,
 * whichever Species item happens to be present first (covers an actor with
 * only a single, technically-"sub" Species item). Sub-species never affect
 * size. Used both to resolve the actor's own size category below and by
 * the createItem/updateItem hooks in sksk.mjs that keep system.sizeCategory
 * in sync whenever this item (or its own sizeCategory) changes.
 * @param {Actor} actor
 * @return {Item|undefined}
 */
export function getMainSpeciesItem(actor) {
  return actor.items.find(i => i.type === 'species' && i.system.speciesType === 'main')
    ?? actor.items.find(i => i.type === 'species');
}

/**
 * An actor's size category (CONFIG.SKSK.sizeCategories) - a normal,
 * user-editable field (system.sizeCategory, edited on the General tab's
 * Charakter/Daten sub-section - see templates/actor/parts/character.hbs),
 * "medium" if blank. Kept in sync with the actor's main Species item by the
 * createItem/updateItem hooks in sksk.mjs (mirroring how system.attributes.
 * aur.rawValue is kept in sync with every Species item's own Aura) rather
 * than derived fresh on every read, so a GM can still hand-edit it
 * afterward for an individual exception - exactly like Aura - without that
 * being silently overwritten by anything other than an actual Species
 * change.
 * @param {Actor} actor
 * @return {string}
 */
export function getActorSizeCategory(actor) {
  const base = getActorBaseSizeCategory(actor);
  const stepped = steppedSizeCategory(actor, base);
  const order = Object.keys(CONFIG.SKSK.sizeCategories);
  const min = actor.system.sizeCategoryMin;
  return min && order.indexOf(min) > order.indexOf(stepped) ? min : stepped;
}

/**
 * The size category without any effect on it (of the shape, if there is one).
 * @param {Actor} actor
 * @return {string}
 */
export function getActorBaseSizeCategory(actor) {
  return getShape(actor)?.values?.sizeCategory || actor.system.sizeCategory || 'medium';
}

function steppedSizeCategory(actor, base) {
  const step = actor.system.sizeCategoryStep ?? 0;
  if (!step) return base;
  const order = Object.keys(CONFIG.SKSK.sizeCategories);
  const from = order.indexOf(base);
  if (from < 0) return base;
  // Growing stops at Gigantisch (a creature already bigger does not grow further, nor shrink).
  const cap = Math.max(from, order.indexOf('gigantic'));
  return order[Math.max(0, Math.min(step > 0 ? cap : order.length - 1, from + step))];
}
