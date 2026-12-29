/**
 * Marks on a creature (Zeichen des Jägers): a Technique with "markDamage = <status> <formula>" in its automation adds
 * that damage to its owner's weapon attacks against a creature that carries the status. Who placed the mark is kept on
 * the status effect itself, so it goes away with it; a status set by hand counts for every hunter.
 */

import { resolveAutomation, splitPair } from './techniqueRules.mjs';
import { getStatusEffect, getStatusStacks } from './statusEffects.mjs';

/**
 * @param {Actor} actor
 * @return {Array<{status: string, formula: string, name: string}>}   One rule per status.
 */
export function markRules(actor) {
  const techniques = [...(actor?.items ?? [])].filter(item => item.type === 'technique');
  const stances = techniques.filter(item => item.system.category === 'stand' && item.system.active).map(item => item.name);
  const rules = new Map();
  for (const item of techniques) {
    const text = resolveAutomation(item.system.automation, stances).markDamage;
    if (!text) continue;
    const { name: status, rest: formula } = splitPair(text);
    if (status && formula) rules.set(status, { status, formula, name: item.name });
  }
  return [...rules.values()];
}

/** Whether the defender carries this mark and it is (or may be) the actor's own. */
export function isMarkedBy(actor, defender, status) {
  if (!actor || !defender || !(getStatusStacks(defender, status) > 0)) return false;
  const by = getStatusEffect(defender, status)?.getFlag('sksk', 'markedBy') ?? [];
  return !by.length || by.includes(actor.uuid);
}

/** Note that the owner of this Technique placed the mark it has a rule for. */
export async function recordMark(item, defender) {
  if (!item.actor) return;
  const text = resolveAutomation(item.system.automation).markDamage;
  if (!text) return;
  const effect = getStatusEffect(defender, splitPair(text).name);
  if (!effect) return;
  const by = effect.getFlag('sksk', 'markedBy') ?? [];
  if (!by.includes(item.actor.uuid)) await effect.setFlag('sksk', 'markedBy', [...by, item.actor.uuid]);
}
