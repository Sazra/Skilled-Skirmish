/**
 * The pure rules of the attackStatus field of an ability (data/abilityResources.mjs), kept apart from the chat and status code
 * (helpers/attackStatus.mjs) so they can be tested.
 */

/**
 * Whether an attack of this kind (classifyAttack) is one a rule of that kind applies to.
 * @param {string} ruleKind   "any" (weapons and Martial Arts), "martialArts", "weapon" (melee/ranged weapons only), "spell"
 *   (spell attack rolls) or "spellDamage" (damage a spell deals, applied with or without an attack roll).
 * @param {string} attackKind   "martialArts", "meleeWeapon", "rangedWeapon", "spell" or "spellDamage".
 * @return {boolean}
 */
export function attackKindMatches(ruleKind, attackKind) {
  if (ruleKind === 'spellDamage' || attackKind === 'spellDamage') return ruleKind === attackKind;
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
 * @param {{weaponType?: string|null, critical?: boolean, technique?: string|null, damageTypes?: string[]}} [context]
 *   damageTypes: the damage types a spell dealt (kind "spellDamage").
 * @return {boolean}
 */
export function attackStatusApplies(data, attackKind, context = {}) {
  if (!attackKindMatches(data.kind, attackKind)) return false;
  const damageType = String(data.damageType ?? '').trim();
  if (attackKind === 'spellDamage' && damageType && !(context.damageTypes ?? []).includes(damageType)) return false;
  const wanted = String(data.weaponType ?? '').trim();
  if (wanted && context.weaponType !== wanted) return false;
  if (!data.critOnly) return true;
  if (context.critical) return true;
  const techniques = String(data.onTechniques ?? '').split(',').map(name => name.trim()).filter(Boolean);
  return !!context.technique && techniques.includes(context.technique);
}

/**
 * The saving throw a hit with a Martial Arts attack forces (its fields saveStatus, saveStacks, saveAttribute and
 * saveDc), or null: it needs a status and a DC.
 * @param {object} attack   An entry of system.martialArtsAttacks.
 * @return {{status: string, stacks: number, attribute: string, dc: string}|null}   dc is still a formula.
 */
export function getAttackOnHitSave(attack) {
  const status = String(attack?.saveStatus ?? '').trim();
  const dc = String(attack?.saveDc ?? '').trim();
  if (!status || !dc) return null;
  return { status, dc, stacks: Math.max(1, Math.floor(Number(attack.saveStacks) || 1)), attribute: attack.saveAttribute || 'con' };
}
