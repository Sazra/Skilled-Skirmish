/**
 * The pure rules of Technique automation (data/technique.mjs#automation): a text of "key = value" lines, with sections
 * "[Stance name]" that apply while that Haltung is active. No Foundry calls here - see helpers/techniqueActions.mjs.
 *
 * Lines: "key = value" sets a key; "key += value" adds one more value to a key that takes several (status, extraDamage,
 * ...). In a section a "=" line replaces what the general part (or an earlier section) set for that key; an empty value
 * removes it. Lines starting with "#" are comments.
 */

/** Keys that change a field of the Technique itself; a number or (for the costs) a formula. */
export const OVERRIDE_KEYS = Object.freeze(['apCost', 'rpCost', 'manaCost', 'cooldownRounds', 'durationRounds', 'hitBonusAmount', 'bonusDamageAmount', 'saveDc']);

/** Keys that may hold several values. */
export const LIST_KEYS = Object.freeze(['status', 'extraDamage', 'targetChange', 'convert', 'consumeDamage', 'consumePercent', 'remove', 'selfStatus', 'change', 'damage', 'endStatus', 'keepStatus', 'capCooldown', 'removeStatus']);

/** Every other key with what it means to a reader of the sheet. */
export const SINGLE_KEYS = Object.freeze([
  // the attack the Technique was prepared for
  'attacks', 'noCrit', 'autoHit', 'maximize', 'crit', 'ac', 'acIgnore', 'mrMax', 'multiplyScope', 'drain', 'barrierFromDamage',
  'wounds', 'saveKill', 'targetRounds', 'targetUntil', 'typeFactor', 'markDamage', 'markFactor', 'combinable',
  // asked for when the Technique is used (@input)
  'input', 'inputLabel', 'inputPaysLife',
  // done at once when the Technique is used
  'heal', 'restoreMana', 'adrenalin', 'gainAp', 'meditation', 'meditationFactor', 'manaFromResult',
  'regeneration', 'targetHeal', 'damageSave', 'allyBarrier', 'roll',
]);

export const AUTOMATION_KEYS = Object.freeze([...OVERRIDE_KEYS, ...LIST_KEYS, ...SINGLE_KEYS]);

const KEY_BY_LOWER = new Map(AUTOMATION_KEYS.map(key => [key.toLowerCase(), key]));

/**
 * @param {string} text
 * @return {{sections: Array<{stance: string, lines: Array<{key: string, value: string, add: boolean}>}>, errors: string[]}}
 *   The first section (stance "") is the general part.
 */
export function parseAutomation(text) {
  const sections = [{ stance: '', lines: [] }];
  const errors = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const header = line.match(/^\[(.+)\]$/);
    if (header) {
      sections.push({ stance: header[1].trim(), lines: [] });
      continue;
    }
    const match = line.match(/^([A-Za-z]+)\s*(\+?=)\s*(.*)$/);
    const key = match ? KEY_BY_LOWER.get(match[1].toLowerCase()) : null;
    if (!key) {
      errors.push(line);
      continue;
    }
    sections.at(-1).lines.push({ key, value: match[3].trim(), add: match[2] === '+=' });
  }
  return { sections, errors };
}

/** Whether a section "[Salve]" is meant for the stance "Haltung: Salve". */
export function stanceMatches(stanceName, section) {
  const name = String(stanceName ?? '').trim().toLowerCase();
  const wanted = String(section ?? '').trim().toLowerCase();
  if (!name || !wanted) return false;
  return name === wanted || name.endsWith(`: ${wanted}`);
}

/**
 * The automation that counts right now.
 * @param {string} text
 * @param {string[]} [activeStances]   Names of the owner's active Haltungen.
 * @return {Object<string, string|string[]>}   List keys give arrays, all others the value's text.
 */
export function resolveAutomation(text, activeStances = []) {
  const spec = {};
  const { sections } = parseAutomation(text);
  for (const section of sections) {
    if (section.stance && !activeStances.some(name => stanceMatches(name, section.stance))) continue;
    const replaced = new Set();
    for (const { key, value, add } of section.lines) {
      const isList = LIST_KEYS.includes(key);
      // The first "=" line of a section for a key starts that key anew.
      if (!add && !replaced.has(key)) delete spec[key];
      replaced.add(key);
      if (!value) continue;
      if (isList) (spec[key] ??= []).push(value);
      else spec[key] = value;
    }
  }
  return spec;
}

/** "true"/"1"/"yes"/"ja" are on. */
export function flag(value) {
  return ['true', '1', 'yes', 'ja'].includes(String(value ?? '').trim().toLowerCase());
}

/**
 * "name: rest" or "name rest" (a status with its stacks formula, a key with its value).
 * @return {{name: string, rest: string}}
 */
export function splitPair(value) {
  const match = String(value ?? '').trim().match(/^([^\s:]+)\s*[:\s]\s*(.*)$/);
  return match ? { name: match[1], rest: match[2].trim() } : { name: String(value ?? '').trim(), rest: '' };
}

/** "from>to". */
export function splitConversion(value) {
  const [from, to] = String(value ?? '').split('>').map(part => part.trim());
  return from && to ? { from, to } : null;
}

/**
 * How much longer a Haltung lasts by the Technik skill: from level 3 five times (1 minute becomes 5), from level 5
 * twenty times (20 minutes).
 */
export function stanceDurationFactor(techniqueLevel) {
  const level = Number(techniqueLevel) || 0;
  if (level >= 5) return 20;
  if (level >= 3) return 5;
  return 1;
}

/** The physical damage types (the rest is magical). */
export const PHYSICAL_DAMAGE_TYPES = Object.freeze(['blunt', 'sharp', 'piercing']);

/**
 * Whether a damage multiplier counts for a damage entry. scope "" (main): only the attack's own damage; "all": every
 * entry; "physical"/"magic": the entries of that nature, the main one included.
 */
export function multiplies(scope, damageType, isMain) {
  if (scope === 'all') return true;
  if (scope === 'physical') return PHYSICAL_DAMAGE_TYPES.includes(damageType);
  if (scope === 'magic') return !PHYSICAL_DAMAGE_TYPES.includes(damageType);
  return isMain;
}

/**
 * The number a target's AC/MR counts as against this attack.
 * @param {object} values
 * @param {number} values.stat          AC or MR after the usual modifiers.
 * @param {number} [values.ground]      The Grund-AC.
 * @param {number} [values.armor]       AC from worn armor (material and armor skill).
 * @param {number} [values.shield]      AC from shields.
 * @param {{ac?: string, acIgnore?: number, mrMax?: number}|null} rule
 * @param {boolean} magic               A comparison with the Magieresistenz.
 * @return {number}
 */
export function adjustDefense({ stat, ground = stat, armor = 0, shield = 0, spellBonus = 0, big = false }, rule, magic) {
  if (!rule) return stat;
  if (magic) return rule.mrMax > 0 ? Math.min(stat, rule.mrMax) : stat;
  let value = stat;
  if (rule.ac === 'base') value = Math.min(value, ground);
  else if (rule.ac === 'noArmor') value -= armor + shield;
  else if (rule.ac === 'noShield') value -= shield;
  // Rüstungsschlag: armor and shields do not count, what magic adds still does.
  else if (rule.ac === 'baseMagic') value = Math.min(value, ground + spellBonus);
  if (rule.acIgnore > 0) value -= rule.acIgnore;
  // Durchschlagender Hieb: less against heavy armor and large creatures.
  if (big && rule.acIgnoreBig > 0) value -= rule.acIgnoreBig;
  return value;
}

/**
 * A damage formula with every dice count multiplied (Erlegen: ten times the dice of the mark).
 * @param {string} formula   e.g. "1d6" or "(1 + floor(@lvl / 6))d6[patron]"
 * @param {number} factor
 * @return {string}
 */
export function multiplyDice(formula, factor) {
  const text = String(formula);
  let result = '';
  let done = 0;
  for (const match of text.matchAll(/d(?=\d|\()/g)) {
    let start = match.index;
    if (text[start - 1] === ')') {
      let depth = 0;
      for (start -= 1; start > 0; start--) {
        if (text[start] === ')') depth++;
        else if (text[start] === '(' && --depth === 0) break;
      }
      while (start > 0 && /[a-z]/i.test(text[start - 1])) start--;
    } else {
      while (start > 0 && /\d/.test(text[start - 1])) start--;
      // A "d" inside a word is no die.
      if (/[a-z_.@]/i.test(text[start - 1] ?? '')) continue;
    }
    if (start < done) continue;
    const count = text.slice(start, match.index) || '1';
    result += text.slice(done, start) + (/^\d+$/.test(count) ? String(Number(count) * factor) : `(${count} * ${factor})`);
    done = match.index;
  }
  return result + text.slice(done);
}

/**
 * Several Techniques in one attack (Erlegen goes along with another one): the first plan leads, the others add what
 * they bring. Their own extra damage stays with them (plan.combined), as it is worked out with their own values.
 * @param {object} plan            helpers/techniqueActions.mjs#buildAttackPlan
 * @param {Array<object>} others
 * @return {object}
 */
export function combinePlans(plan, others) {
  if (!others.length) return plan;
  const all = [plan, ...others];
  const first = key => all.map(part => part[key]).find(Boolean) ?? plan[key];
  const sum = key => all.reduce((total, part) => total + (part[key] ?? 0), 0);
  const max = key => Math.max(...all.map(part => part[key] ?? 0));
  const any = key => all.some(part => part[key]);
  return {
    ...plan,
    combined: others,
    needsTarget: any('needsTarget'),
    typeFactors: all.flatMap(part => part.typeFactors ?? []),
    wounds: sum('wounds'),
    consumePercent: sum('consumePercent'),
    drain: max('drain'),
    barrierRounds: max('barrierRounds'),
    noCrit: any('noCrit'),
    autoHit: any('autoHit'),
    maximize: any('maximize'),
    crit: any('crit'),
    markFactor: first('markFactor'),
    defense: first('defense'),
    saveKill: first('saveKill'),
    damageSave: first('damageSave'),
  };
}
