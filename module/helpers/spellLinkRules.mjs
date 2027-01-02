/**
 * The pure rules of the special spell behaviour (data/spell.mjs#rules; helpers/spellLinks.mjs and spellSpecials.mjs),
 * kept apart so they can be tested.
 */

/** The damage element(s) a simple magic school counts as for the Gunst scaling (besides the damage's own type). */
export const SCHOOL_ELEMENTS = Object.freeze({
  fire: ['fire'], water: ['water'], earth: ['earth'], air: ['air'], life: ['life'], death: ['death'],
  light: ['light'], nature: ['nature'], dark: ['dark'], trickery: ['mental', 'dark'],
});

/**
 * The combined schools whose spells add the skills they ask for to their damage (helpers/stormRules.mjs#combinedScaling),
 * and whose Gunst counts only from a Patron of the school itself or of its element. The other schools follow in their own
 * passes.
 */
export const COMBINED_SCHOOL_RULES = Object.freeze({
  stormancy: { elements: ['electricity'] },
  // No skills asked for count; damage other than Aether adds the school of its element, and Gunst follows the element.
  chaomancy: { elements: null, addSkills: false, elementSchools: true },
  // One damage type: the skills asked for count. Several: each takes the school of its element. Aether takes neither.
  // "kin": the spells ask for that blood, worship or pact (a warning only, helpers/demonSpells.mjs).
  demomancy: { elements: null, splitByType: true, elementSchools: true, kin: 'demon' },
});

/**
 * How a damage entry of a combined spell scales: "skills" (the levels of the skills asked for), "element" (the school of
 * its damage type), "both" or "none".
 * @param {object|undefined} rule   The entry of COMBINED_SCHOOL_RULES.
 * @param {Array<{damageType: string}>} damages   All damage entries of the spell.
 * @param {{damageType: string, skillBonuses?: Array<{skill: string}>}} damage
 */
export function combinedShare(rule, damages, damage) {
  if (!rule) return 'none';
  if (!rule.splitByType) {
    if (rule.elementSchools) return rule.addSkills === false ? 'element' : 'both';
    return rule.addSkills === false ? 'none' : 'skills';
  }
  const real = type => !!type && !type.startsWith('@') && type !== 'aether';
  const types = new Set((damages ?? []).map(entry => entry.damageType).filter(real));
  if (!real(damage.damageType)) return 'none';
  if (types.size <= 1) return 'skills';
  // Peitsche: what only scales with an attribute of its own does not take a school.
  return (damage.skillBonuses ?? []).some(entry => entry.skill === 'magicControl') ? 'element' : 'none';
}

/** The D20 result from which an attack goes to a duplicate, by the number of duplicates left (Spiegelbild). */
export function mirrorThreshold(count) {
  if (count >= 5) return 2;
  return { 4: 4, 3: 6, 2: 8, 1: 11 }[count] ?? Infinity;
}

/**
 * How many targets beyond the ones in the base cost are paid for.
 * @param {{included?: number, extraMana?: number, extraAp?: number, min?: number}} rule
 * @param {number} chosen   The targets picked for this cast.
 * @return {number}
 */
export function extraTargets(rule, chosen) {
  if (!(rule?.extraMana > 0 || rule?.extraAp > 0)) return 0;
  const count = Math.max(Math.floor(Number(chosen) || 0), rule.min || 0);
  return Math.max(0, count - Math.max(1, rule.included || 0));
}

/**
 * The number of lines (Schattendorn's spikes) per Überladung, "1,2,4,8,16,24"; the last value holds beyond the list.
 * @return {number}   0 without a list.
 */
export function lineCount(text, overcharge = 0) {
  const counts = String(text ?? '').split(',').map(part => parseInt(part, 10)).filter(value => value > 0);
  if (!counts.length) return 0;
  return counts[Math.min(Math.max(0, overcharge), counts.length - 1)];
}

/** The attribute a "spezialisiert" weapon uses, by its weapon skill. */
const SPECIALIZED_ATTRIBUTE = { dagger: 'dex', bow: 'dex', firearms: 'dex' };

/**
 * The weapons a spell can conjure (data/spell.mjs#rules.conjure), one per line or ";":
 * "label | dice | damage type | properties | number". A property may carry a value ("throwable:12"); "finesse" means
 * Raffiniert with Strength or Dexterity.
 * @return {Array<{label: string, formula: string, damageType: string, properties: Array<{property: string, value: number}>, finesse: boolean, count: number}>}
 */
export function parseConjure(text) {
  return String(text ?? '').split(/[\n;]/).map(line => {
    const [label, formula, damageType, props = '', count = '1'] = line.split('|').map(part => part.trim());
    if (!label || !formula || !damageType) return null;
    const list = props.split(',').map(part => part.trim()).filter(Boolean);
    const finesse = list.includes('finesse');
    const properties = list.filter(part => part !== 'finesse').map(part => {
      const [property, value] = part.split(':').map(entry => entry.trim());
      return { property, value: Number(value) || 0 };
    });
    if (finesse && !properties.some(entry => entry.property === 'refined')) properties.unshift({ property: 'refined', value: 0 });
    return { label, formula, damageType, properties, finesse, count: Math.max(1, parseInt(count, 10) || 1) };
  }).filter(Boolean);
}

/** The attributes a conjured weapon attacks with. */
export function conjureAttributes(option, weaponType) {
  if (option.finesse) return ['str', 'dex'];
  return [SPECIALIZED_ATTRIBUTE[weaponType] ?? 'str'];
}

/** Whether a spell's effects on others need a link (to be taken back when Concentration, Unterhalt, ... end). */
export function needsSpellLink(system) {
  const rules = system?.rules ?? {};
  // A song is held and taken back by helpers/songs.mjs.
  if (rules.song) return false;
  return !!(system?.castingMethods?.concentration || system?.upkeep > 0 || system?.upkeepVariable || system?.manaCostPerRound || rules.endsOnDamage
    || rules.immunityMinutes > 0 || rules.breaksOnAttack || rules.breaksOnSpell || rules.breaksOnAp > 0 || rules.halveStealth);
}

/**
 * One action that may end a concealment (attack, spell, or action of so many AP).
 * @param {{breaksOnAttack?: boolean, breaksOnSpell?: boolean, breaksOnAp?: number, breakCount?: number}} link
 * @param {"attack"|"spell"|"action"} kind
 * @param {number} [ap]   The AP of an action.
 * @return {{counts: boolean, left: number}}   counts: the action counts against this link; left: how many it still takes.
 */
export function noteBreakOnLink(link, kind, ap = 0) {
  const counts = kind === 'attack' ? !!link.breaksOnAttack : kind === 'spell' ? !!link.breaksOnSpell
    : link.breaksOnAp > 0 && ap >= link.breaksOnAp;
  const left = Math.max(1, link.breakCount || 1);
  return { counts, left: counts ? left - 1 : left };
}

/** Whether this action was already counted for this link (one attack against several targets). */
export const sameAction = (link, key) => !!key && link.lastBreakKey === key;

/**
 * Stacked "used up with the next roll" effects (flag sksk.useOne, Bösartiger Spott): one roll takes only one of each name.
 * @param {Array<{name: string, flags?: object}>} effects
 */
export function oneUseEach(effects) {
  const seen = new Set();
  return effects.filter(effect => {
    if (!effect.flags?.sksk?.useOne) return true;
    if (seen.has(effect.name)) return false;
    seen.add(effect.name);
    return true;
  });
}

/** A stealth bonus while the creature is also Unerkannt: half of it, rounded down. */
export function halvedStealth(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number / 2) : number;
}
