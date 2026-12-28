/** Pure rules of beast abilities: the unarmed attacks they give (helpers/abilityAttacks.mjs) and the save of a retaliation. */

/**
 * The status a level reaches in "poisonMild, poisonMedium@12, poisonSevere@24" (without "@" from level 1).
 * @param {string} text
 * @param {number} level
 * @return {string}   "" if none.
 */
export function leveledStatus(text, level) {
  let found = '';
  let reached = -1;
  for (const part of String(text ?? '').split(',')) {
    const [status, from] = part.split('@').map(word => word.trim());
    const needed = Number(from) || 0;
    if (status && needed <= level && needed >= reached) { found = status; reached = needed; }
  }
  return found;
}

/**
 * The granted attacks: each works like the owner's first own attack (attributes, damage die unless it names one), with its
 * own name, AP, damage type, further damage and saving throw; riders of the same name add their statuses.
 * @param {object|undefined} base   The first own unarmed attack.
 * @param {object[]} naturals       naturalAttack fields of the abilities that count.
 * @param {object[]} riders         attackRider fields of the abilities that count.
 * @param {number} level
 * @return {object[]}
 */
export function buildNaturalAttacks(base, naturals, riders, level) {
  if (!base) return [];
  const seen = new Set();
  const result = [];
  for (const natural of naturals) {
    if (!natural?.name || seen.has(natural.name)) continue;
    seen.add(natural.name);
    const own = riders.filter(rider => rider.attack === natural.name);
    const saveStatus = leveledStatus(natural.saveStatus, level);
    result.push({
      ...base,
      name: natural.name,
      formula: String(natural.formula ?? '').trim() || base.formula,
      apCost: natural.apCost,
      damageType: natural.damageType || base.damageType,
      strikes: '',
      noReaction: false,
      granted: true,
      wounds: 0,
      saveStatus,
      saveStacks: 1,
      saveAttribute: natural.saveAttribute || 'con',
      saveDc: saveStatus ? String(natural.saveDc ?? '') : '',
      extraFormula: String(natural.damage ?? '').trim(),
      hitStatuses: own.map(rider => rider.hitStatus).filter(Boolean),
      tickStatus: own.map(rider => rider.tickStatus).find(Boolean) ?? '',
    });
  }
  return result;
}

/**
 * "con 15 poisonMild 10" as a saving throw; null if it is none.
 * @param {string} text
 */
export function parseRetaliationSave(text) {
  const [attribute, dc, status, rounds] = String(text ?? '').trim().split(/\s+/);
  if (!status || !(Number(dc) > 0)) return null;
  return { attribute, dc: Number(dc), status, rounds: Number(rounds) || 0, stacks: 1 };
}
