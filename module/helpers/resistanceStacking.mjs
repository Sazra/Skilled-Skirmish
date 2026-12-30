/**
 * A general rule of the system: temporary bonuses to one Resistance skill (spells, active abilities, techniques and the
 * like) do not stack - only the strongest counts. Permanent ones (species, talents, passive abilities, trained levels)
 * stack with each other and with that strongest temporary one.
 *
 * Temporary is an Active Effect that lies on the creature itself or has a duration; one of an owned item without a
 * duration is passive.
 */
import { temporaryExcess } from './lightRules.mjs';

const KEY = /^system\.skillLevelBonus\.(\w+Resistance)$/;

/** The number a change adds (a formula may use @lvl and the like). */
function changeValue(value, rollData) {
  const number = Number(value);
  if (Number.isFinite(number)) return number;
  try {
    return Number(Roll.safeEval(Roll.replaceFormulaData(String(value), rollData(), { missing: '0' }))) || 0;
  } catch {
    return 0;
  }
}

/** Take the stacked temporary Resistance bonuses back out of system.skillLevelBonus (data preparation of an actor). */
export function applyResistanceStacking(system) {
  const actor = system.parent;
  if (!actor?.allApplicableEffects || !system.skillLevelBonus) return;
  let data = null;
  const rollData = () => (data ??= { ...actor.system, lvl: actor.system.resources?.level?.value ?? 1 });
  const temporary = {};
  for (const effect of actor.allApplicableEffects()) {
    if (!effect.active || !(effect.parent === actor || effect.duration?.value)) continue;
    for (const change of effect.system?.changes ?? effect.changes ?? []) {
      const key = KEY.exec(change.key)?.[1];
      if (key && change.type === 'add') (temporary[key] ??= []).push(changeValue(change.value, rollData));
    }
  }
  for (const [key, values] of Object.entries(temporary)) {
    const excess = temporaryExcess(values);
    if (excess) system.skillLevelBonus[key] -= excess;
  }
}
