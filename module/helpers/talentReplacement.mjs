/**
 * Mythic talents that replace other talents (data/talent.mjs: replaces, replacesOnlyAll, thirdClass). A replaced talent stays on the
 * actor but only its attribute points count: its Active Effects, bonuses (skills, Life, Mana, charges) and abilities rest, and it takes
 * no Talent slot (so new talents can be chosen). Works on item data only - safe to call during data preparation.
 */

const names = text => String(text ?? '').split(',').map(entry => entry.trim()).filter(Boolean);

/**
 * The talents that a replacing talent replaces right now.
 * @param {Actor} actor
 * @param {Item} replacer
 * @param {Item[]} talents   All talents of the actor.
 * @return {Item[]}
 */
function targetsOf(actor, replacer, talents) {
  const targets = [];
  const list = names(replacer.system.replaces);
  if (list.length) {
    const found = talents.filter(talent => talent.id !== replacer.id && list.includes(talent.name));
    if (!replacer.system.replacesOnlyAll || list.every(name => found.some(talent => talent.name === name))) targets.push(...found);
  }
  const third = replacer.system.thirdClass;
  if (third?.enabled && third.chosen) {
    const specialists = talents.filter(talent => talent.id !== replacer.id && talent.system.classSpecialist?.enabled
      && String(talent.system.classSpecialist.chosen ?? '').startsWith(`${third.chosen}:`));
    const ids = new Set(specialists.map(talent => talent.id));
    targets.push(...specialists, ...talents.filter(talent => ids.has(talent.getFlag?.('sksk', 'classSpecialistOf'))));
  }
  return targets;
}

/**
 * The replaced talents of an actor, by item id.
 * @param {Actor} actor
 * @return {Set<string>}
 */
export function getReplacedTalentIds(actor) {
  const replaced = new Set();
  if (!actor?.items) return replaced;
  const talents = actor.items.filter(item => item.type === 'talent');
  const replacers = talents.filter(talent => names(talent.system.replaces).length || talent.system.thirdClass?.enabled);
  for (const replacer of replacers) for (const target of targetsOf(actor, replacer, talents)) replaced.add(target.id);
  return replaced;
}

/**
 * Whether a Talent of an actor is replaced by a mythic talent.
 * @param {Item} item
 * @return {boolean}
 */
export function isTalentReplaced(item) {
  const actor = item?.parent;
  if (item?.type !== 'talent' || actor?.documentName !== 'Actor') return false;
  return getReplacedTalentIds(actor).has(item.id);
}

/**
 * Whether a replacing talent actually replaces something right now (the enhanced effects of Geistig/Physisch count then).
 * @param {Item} item
 * @return {boolean}
 */
export function isReplacementActive(item) {
  const actor = item?.parent;
  if (item?.type !== 'talent' || actor?.documentName !== 'Actor') return false;
  const talents = actor.items.filter(other => other.type === 'talent');
  return targetsOf(actor, item, talents).length > 0;
}
