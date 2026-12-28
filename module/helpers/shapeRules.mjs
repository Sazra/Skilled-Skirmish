/**
 * The pure rules of the shapeshifting system (helpers/shapeshift.mjs): only pure imports, so the derived data of an actor
 * (attributes, skills, movement, size) can ask for the current shape without an import cycle.
 *
 * A shape is an ActiveEffect on the actor (flags.sksk.shape) holding the options of the transformation and a
 * snapshot of the values of the NPC whose form was taken. Nothing of the actor's own data is overwritten; deleting
 * the effect ends the shape.
 */
import { applyUnarmedBase } from './unarmedDice.mjs';
import { withGrantedAttacks } from './naturalWeapons.mjs';

/** Which attributes a shape takes over. */
export const SHAPE_ATTRIBUTE_GROUPS = Object.freeze({
  none: Object.freeze([]),
  physical: Object.freeze(['str', 'dex', 'con', 'per', 'app']),
  mental: Object.freeze(['wil', 'aur', 'cha']),
  all: Object.freeze(['str', 'dex', 'con', 'per', 'app', 'wil', 'aur', 'cha']),
});

export const SHAPE_ATTRIBUTE_MODES = Object.freeze(['replace', 'add']);
export const SHAPE_SKILL_MODES = Object.freeze(['own', 'form']);
export const SHAPE_LIFE_MODES = Object.freeze(['own', 'barrier', 'form']);

/** The settings of a shapeshift (an ability's resourceUse.shape, and the choices of the manual dialog). */
export const SHAPE_DEFAULTS = Object.freeze({
  forms: '', attributes: 'physical', attributeMode: 'replace', attributeBonus: '', skills: 'own', life: 'own', rounds: '',
  canEnd: true, endApCost: 0, keepGear: false, exhaustionOnZero: 0,
});

/**
 * The running shape of an actor, or null.
 * @param {Actor} actor
 * @return {object|null}   flags.sksk.shape of the effect, plus effectId.
 */
export function getShape(actor) {
  for (const effect of actor?.effects ?? []) {
    const shape = effect.flags?.sksk?.shape;
    if (shape && !effect.disabled) return { ...shape, effectId: effect.id };
  }
  return null;
}

/** Whether an item is a temporary copy that came with a shape (it grants no skill levels, life or mana). */
export function isShapeItem(item) {
  return !!item?.flags?.sksk?.shapeItem;
}

/** Whether a shape takes over an attribute. */
export function shapesAttribute(shape, key) {
  return !!shape && (SHAPE_ATTRIBUTE_GROUPS[shape.options?.attributes] ?? []).includes(key);
}

/**
 * The attribute value in a shape.
 * @param {object} parts
 * @param {number} parts.form      The value of the form.
 * @param {number} parts.own       The actor's own value.
 * @param {string} parts.mode      "replace" or "add" (own value on top).
 * @param {number} [parts.bonus]   A fixed bonus of the transformation.
 * @param {number} [parts.penalty] The special bonus of the actor's items and statuses; only a negative one counts.
 * @return {number}
 */
export function shapeAttributeValue({ form, own, mode, bonus = 0, penalty = 0 }) {
  return Math.max(0, (form ?? 0) + (mode === 'add' ? (own ?? 0) : 0) + (bonus ?? 0) + Math.min(0, penalty ?? 0));
}

/**
 * The maximum Life of a form.
 * @param {object} parts
 * @param {number} parts.base       The form's own Life apart from Constitution and Health (class, abilities, bonuses).
 * @param {number} parts.level
 * @param {number} parts.conMod     Constitution modifier in the shape.
 * @param {number} parts.health     Health level in the shape.
 * @param {number} parts.tenacity   Tenacity level in the shape.
 * @param {number} [parts.tenacityFactor]
 * @param {number} [parts.flat]     Added after Tenacity.
 * @return {number}
 */
export function shapeLife({ base, level, conMod, health, tenacity, tenacityFactor = 1, flat = 0 }) {
  const subtotal = (base ?? 0) + (conMod ?? 0) * level + (health ?? 0) * level;
  return Math.max(1, Math.round(subtotal * (1 + 0.2 * (tenacity ?? 0) * tenacityFactor) + flat));
}

/** The entries of a form list ("Wolf, Ratte" or one per line). */
export function parseFormList(text) {
  return String(text ?? '').split(/[\n,;]+/).map(entry => entry.trim()).filter(Boolean);
}

/**
 * The form list with one more NPC: by its name, or by its uuid when the name would not find it again.
 * @param {string} text
 * @param {{id: string, name: string}} npc
 * @param {Iterable<{name: string}>} actors   The world's actors.
 */
export function addFormEntry(text, npc, actors) {
  const entries = parseFormList(text);
  const unique = !/[,;\n]/.test(npc.name) && [...actors].filter(actor => actor.name === npc.name).length === 1;
  const entry = unique ? npc.name : `Actor.${npc.id}`;
  if (!entries.includes(entry)) entries.push(entry);
  return entries.join(', ');
}

/**
 * The attribute bonuses of a shape: "con: 2, str: @bloodlineValues.x".
 * @param {string} text
 * @return {Object<string, string>}   Formula per attribute key.
 */
export function parseAttributeBonus(text) {
  const result = {};
  for (const entry of parseFormList(text)) {
    const [key, ...rest] = entry.split(':');
    const formula = rest.join(':').trim();
    const attribute = key.trim().toLowerCase();
    if (SHAPE_ATTRIBUTE_GROUPS.all.includes(attribute) && formula) result[attribute] = formula;
  }
  return result;
}

/**
 * The martial arts attacks an actor currently has: those of its shape, else its own - and those a running self effect adds
 * (natural weapons, naturalWeapons.mjs).
 * @param {Actor} actor
 * @return {object[]}
 */
export function getMartialArtsAttacks(actor) {
  const own = ownAttacks(actor);
  return attackProvider ? attackProvider(actor, own) : own;
}

// Attacks that abilities add (helpers/abilityAttacks.mjs) - injected, so this file stays free of Foundry imports.
let attackProvider = null;
export function setAttackProvider(provider) {
  attackProvider = provider;
}

function ownAttacks(actor) {
  const shape = getShape(actor)?.values?.attacks;
  if (shape) return withGrantedAttacks(shape, actor.effects);
  // system.unarmedBaseDie / unarmedDamageType (Langkrallen): the actor's own unarmed attacks get another base.
  const { unarmedBaseDie, unarmedDamageType } = actor.system;
  return withGrantedAttacks(actor.system.martialArtsAttacks ?? [], actor.effects)
    .map(attack => applyUnarmedBase(attack, unarmedBaseDie, unarmedDamageType));
}
