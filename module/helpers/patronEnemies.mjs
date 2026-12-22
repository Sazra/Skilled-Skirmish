/**
 * Patronsfeinde (Bischof, Heiliger, Inquisitor, Tempelritter): who counts as an enemy of a creature's Patrons, and what
 * counts as Patron magic. A deity (world setting "deities") names its hostile gods (enemyDeities) and hostile creature
 * categories (enemyCreatureTypes); the GM can also mark a single creature by hand (Actor#system.patronEnemyOf).
 */

import { getActorDeitySlots, getActorPatrons, getDeityById } from './religion.mjs';
import { getActorCreatureCategories } from './weaponProperties.mjs';
import { getSpellSchool } from './spells.mjs';

/**
 * The Patrons a creature's faith abilities look at: its own Patrons (main and Zusatzpatrone) and the Patrons its
 * faith classes follow on their own.
 * @param {Actor|null} actor
 * @return {object[]}   Deities, each once.
 */
export function getFaithDeities(actor) {
  if (!actor) return [];
  const deities = getActorPatrons(actor).map(slot => slot.deity);
  for (const item of actor.items) {
    if (item.type !== 'class' || !item.system.isFaithClass || !item.system.faithPatronId) continue;
    const deity = getDeityById(item.system.faithPatronId);
    if (deity) deities.push(deity);
  }
  return [...new Map(deities.map(deity => [deity.id, deity])).values()];
}

/**
 * @param {Actor|null} actor
 * @return {string[]}   The damage types of those Patrons, each once.
 */
export function getPatronElements(actor) {
  const elements = getFaithDeities(actor).flatMap(deity => deity.elements ?? []);
  return [...new Set(elements)].filter(key => key in CONFIG.SKSK.damageTypes);
}

/**
 * Whether the target is an enemy of one of the actor's Patrons: marked by the GM, a follower of a hostile god, or of a
 * hostile creature category.
 * @param {Actor|null} actor    Whose Patrons decide.
 * @param {Actor|null} target
 * @return {boolean}
 */
export function isPatronEnemy(actor, target) {
  if (!actor || !target || actor === target) return false;
  const deities = getFaithDeities(actor);
  if (!deities.length) return false;
  const marked = target.system?.patronEnemyOf ?? {};
  const followed = new Set([
    ...getActorDeitySlots(target).map(slot => slot.deity?.id).filter(Boolean),
    ...getFaithDeities(target).map(deity => deity.id),
  ]);
  const categories = getActorCreatureCategories(target);
  return deities.some(deity => !!marked[deity.id]
    || (deity.enemyDeities ?? []).some(id => followed.has(id))
    || (deity.enemyCreatureTypes ?? []).some(category => categories.has(category)));
}

/**
 * The faith magic of a deity: the combined school its miracles belong to (Wunder, Dämonomantie, Feymantie).
 * @param {object} deity
 * @return {string}
 */
export function getFaithMagic(deity) {
  return deity?.faithMagic || deity?.combinedSchoolOverride || '';
}

/**
 * Whether a spell belongs to the magic of the actor's Patrons: a simple or advanced spell of a school among the Patron's
 * favored skills, or a combined spell of the Patron's faith magic.
 * @param {Actor} actor
 * @param {Item} spell
 * @return {boolean}
 */
export function isPatronMagicSpell(actor, spell) {
  if (!spell?.system) return false;
  const school = getSpellSchool(spell.system);
  if (!school) return false;
  const combined = spell.system.spellType === 'combined';
  if (!combined && spell.system.spellType !== 'simple' && spell.system.spellType !== 'advanced') return false;
  return getFaithDeities(actor).some(deity => (combined ? getFaithMagic(deity) === school : (deity.skills ?? []).includes(school)));
}

/**
 * The alternative payments of Mana-Verstärkungen (system.boostAlternativePayment): entries "Ability:Resource:points:minimum",
 * separated by ";" or line breaks - the ability may be paid with that resource instead of Mana, `points` of it per step of
 * dice, at least `minimum` of it (Kardinal: "Zerschmettern:Glaube:2:4").
 * @param {Actor} actor
 * @param {string} name   The ability's name.
 * @return {{resource: string, perStep: number, minimum: number}|null}
 */
export function findAlternativePayment(actor, name) {
  for (const row of String(actor?.system?.boostAlternativePayment ?? '').split(/[;\n]/)) {
    const [ability, resource, perStep, minimum] = row.split(':').map(part => part?.trim() ?? '');
    if (ability !== name || !resource) continue;
    return { resource, perStep: Math.max(1, Number(perStep) || 1), minimum: Math.max(0, Number(minimum) || 0) };
  }
  return null;
}
