/**
 * Kampfstärke ratings a chosen Patron / Paktpartner gives - derived from the deity's data, not stored per deity
 * (the deity's own combatRatings / pactCombatRatings lists stay as manual additions on top, see
 * helpers/combatStrength.mjs). Pure functions, no Foundry access.
 *
 * Rules:
 * - Always (baseline): the Gunst skill ("faith") of the main Patron; and, for every element the deity
 *   strengthens, the weapon skills (physical elements blunt/sharp/piercing) or the magic school that causes that
 *   damage element.
 * - Additionally, while the actor has a class that depends on this role (a Glaubensklasse for a Patron, a
 *   Paktgebundene Klasse for a Paktpartner): every skill the deity lists (Patron: deity.skills, Paktpartner:
 *   deity.pactSkills) and, for the "Unbegrenzte <Attribut>" skills, the attribute itself.
 * All of these are "advantage".
 */

/** The physical damage elements - a deity strengthening one of them favors the weapon skills. */
export const PHYSICAL_ELEMENTS = ['blunt', 'sharp', 'piercing'];

/** Damage element -> the magic school key that causes it (elements not listed here have no school). */
export const ELEMENT_SCHOOLS = {
  fire: 'fire', water: 'water', earth: 'earth', air: 'air', light: 'light', dark: 'dark',
  life: 'life', death: 'death', nature: 'nature',
  mental: 'trickery', cold: 'water', ice: 'water', heat: 'fire',
};

/** "Unbegrenzte <Attribut>" skill -> the attribute it belongs to. */
export const UNLIMITED_SKILL_ATTRIBUTES = {
  unlimitedStrength: 'str', unlimitedDexterity: 'dex', unlimitedConstitution: 'con', unlimitedPerception: 'per',
  unlimitedWillpower: 'wil', unlimitedAura: 'aur', unlimitedCharisma: 'cha', unlimitedAppearance: 'app',
};

/**
 * The advantage targets a deity gives its follower in one role.
 * @param {object} options
 * @param {"patron"|"pactPartner"} options.role
 * @param {string} options.kind       The slot kind ("patron", "extraPatron", "pactPartner", "extraPactPartner").
 * @param {object} options.deity
 * @param {boolean} options.hasRoleClass  Whether the actor has a class depending on this role.
 * @param {string[]} options.weaponSkills  Every weapon skill key.
 * @return {string[]} Rating targets ("attr:wil", "skill:fire"), without duplicates.
 */
export function deriveDeityTargets({ role, kind, deity, hasRoleClass, weaponSkills }) {
  const targets = new Set();
  if (kind === 'patron') targets.add('skill:faith');

  for (const element of deity?.elements ?? []) {
    if (PHYSICAL_ELEMENTS.includes(element)) weaponSkills.forEach(key => targets.add(`skill:${key}`));
    else if (ELEMENT_SCHOOLS[element]) targets.add(`skill:${ELEMENT_SCHOOLS[element]}`);
  }

  if (hasRoleClass) {
    const skills = role === 'patron'
      ? (deity?.skills ?? [])
      : (deity?.pactSkills ?? []).filter(entry => entry?.skill && (entry.bonus ?? 1) > 0).map(entry => entry.skill);
    for (const key of skills) {
      const attribute = UNLIMITED_SKILL_ATTRIBUTES[key];
      targets.add(attribute ? `attr:${attribute}` : `skill:${key}`);
    }
  }
  return [...targets];
}
