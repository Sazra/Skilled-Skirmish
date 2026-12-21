/**
 * The pure rules of the attackStatus field of an ability (data/abilityResources.mjs), kept apart from the chat and status code
 * (helpers/attackStatus.mjs) so they can be tested.
 */

/**
 * Whether an attack of this kind (classifyAttack) is one a rule of that kind applies to.
 * @param {string} ruleKind   "any" (weapons and Martial Arts), "martialArts" or "weapon" (melee/ranged weapons only).
 * @param {string} attackKind   "martialArts", "meleeWeapon", "rangedWeapon" or "spell".
 * @return {boolean}
 */
export function attackKindMatches(ruleKind, attackKind) {
  // "spell" (only the conditional attack bonus knows it): the spell attacks, nothing else.
  if (ruleKind === 'spell') return attackKind === 'spell';
  if (attackKind === 'spell') return false;
  if (ruleKind === 'martialArts') return attackKind === 'martialArts';
  if (ruleKind === 'weapon') return attackKind === 'meleeWeapon' || attackKind === 'rangedWeapon';
  return true;
}

/**
 * Whether the attackStatus rule applies to this attack: the kind of attack, the weapon skill and - if the rule says so - a critical hit,
 * or a Technique of the rule's list that the attack used up (which replaces the critical-hit requirement).
 * @param {object} data   The rule (attackStatus of an ability).
 * @param {string} attackKind
 * @param {{weaponType?: string|null, critical?: boolean, technique?: string|null}} [context]
 * @return {boolean}
 */
export function attackStatusApplies(data, attackKind, context = {}) {
  if (!attackKindMatches(data.kind, attackKind)) return false;
  const wanted = String(data.weaponType ?? '').trim();
  if (wanted && context.weaponType !== wanted) return false;
  if (!data.critOnly) return true;
  if (context.critical) return true;
  const techniques = String(data.onTechniques ?? '').split(',').map(name => name.trim()).filter(Boolean);
  return !!context.technique && techniques.includes(context.technique);
}
