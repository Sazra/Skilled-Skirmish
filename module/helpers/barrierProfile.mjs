/**
 * A Barrier granted by a spell takes over the Resistances, Immunities and Weaknesses of its caster; an Absorption of the
 * caster (also of Life damage) counts as an Immunity. The profile is taken once, when the Barrier is rolled, and travels
 * with the layer (helpers/barrier.mjs).
 */
import { getActorSkillLevel, isActorSkillUnlocked, getSkillStacks } from './skills.mjs';
import { getPatronElements } from './patronEnemies.mjs';

/**
 * @param {Actor|null} caster
 * @return {{immune: string[], resist: Object<string, number>, weak: Object<string, number>}|null}
 */
export function buildDefenseProfile(caster) {
  if (!caster) return null;
  const system = caster.system;
  const profile = { immune: [], resist: {}, weak: {} };
  const patronImmune = (system.patronElementImmunity ?? 0) > 0 ? getPatronElements(caster) : [];
  for (const type of Object.keys(CONFIG.SKSK.damageTypes)) {
    if (type === 'aether') continue;
    const lifeOverride = type === 'life' ? system.lifeAbsorptionOverride : 'default';
    const absorbs = (Number(system.damageHealed?.[type]) || 0) > 0 || lifeOverride === 'force'
      || (lifeOverride !== 'deny' && isActorSkillUnlocked(caster, `${type}Absorption`));
    if (absorbs || isActorSkillUnlocked(caster, `${type}Immunity`) || patronImmune.includes(type)) {
      profile.immune.push(type);
      continue;
    }
    const resistance = getActorSkillLevel(caster, `${type}Resistance`);
    if (resistance > 0) profile.resist[type] = resistance;
    const weakness = system.ignoreWeaknesses || (system.weaknessIgnored?.[type] ?? 0) > 0 ? 0 : getSkillStacks(caster, `${type}Weakness`);
    if (weakness > 0) profile.weak[type] = weakness;
  }
  return profile;
}
