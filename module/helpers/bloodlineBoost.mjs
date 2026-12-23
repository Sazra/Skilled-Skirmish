/**
 * What the abilities of an actor change about its Blutlinien (data/abilityResources.mjs#bloodlineBoost).
 */

import { isAbilityAvailable } from './abilityChoice.mjs';
import { combineBloodlineBoosts } from './hexenmeisterRules.mjs';

/**
 * @param {Actor|null} actor
 * @return {{tier: number, chargeFactor: number, extraScale: number, chargeResource: string, chargeCost: number}}
 */
export function collectBloodlineBoost(actor) {
  const boosts = [];
  for (const item of actor?.items ?? []) {
    if (item.type !== 'class' && item.type !== 'species') continue;
    (item.system.abilities ?? []).forEach((ability, index) => {
      const boost = ability.bloodlineBoost;
      if (!boost) return;
      const changes = boost.tier > 0 || boost.chargeFactor > 1 || boost.extraScale > 1 || boost.chargeCost > 0;
      if (changes && isAbilityAvailable(actor, item, index)) boosts.push(boost);
    });
  }
  return combineBloodlineBoosts(boosts);
}
