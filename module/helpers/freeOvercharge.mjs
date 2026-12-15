import { isAbilityAvailable } from './abilityChoice.mjs';
import { evaluateConditions } from './conditions.mjs';
import { evaluateChargeFormula } from './abilityCharges.mjs';
import { findResource } from './resourceUse.mjs';

/**
 * The free Überladung of an ability (data/abilityResources.mjs "freeOvercharge", Leerenmaid): when casting, the user takes
 * 1 point of a resource (Leere) and the spell is Überladen by a number of levels without extra Mana, AP or duration.
 */

/**
 * The free Überladung the actor can use right now: an ability that counts, whose resource the actor has and can still take
 * a point of.
 * @param {Actor|null} actor
 * @return {{name: string, resource: string, resourceName: string, levels: number}|null}
 */
export function findFreeOvercharge(actor) {
  if (!actor) return null;
  for (const item of actor.items) {
    if (item.type !== 'class' && item.type !== 'species') continue;
    for (const [index, entry] of (item.system.abilities ?? []).entries()) {
      const free = entry.freeOvercharge;
      if (!free?.enabled || !free.resource) continue;
      if (!isAbilityAvailable(actor, item, index) || !evaluateConditions(actor, entry.conditions)) continue;
      const resource = findResource(actor, free.resource);
      if (!resource || (resource.max > 0 && resource.value >= resource.max)) continue;
      const levels = Math.max(0, Math.floor(evaluateChargeFormula(free.levels || '1', actor)));
      if (levels <= 0) continue;
      return { name: entry.name || item.name, resource: free.resource, resourceName: resource.name, levels };
    }
  }
  return null;
}
