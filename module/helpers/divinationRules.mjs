/**
 * The pure rules of the Wahrsagung spells (helpers/divinationSpells.mjs does the rest). Tested in
 * tests/divination-rules.test.mjs.
 */

const list = (text, separator) => String(text ?? '').split(separator).map(part => part.trim()).filter(Boolean);

/**
 * A spell's required skills: "a:2,b" = a at level 2 and b at level 1; "a:2|b:5" = either of the two.
 * @param {string} text
 * @return {Array<Array<{key: string, level: number}>>}   Every group has to be met by one of its alternatives.
 */
export function parseRequirements(text) {
  return list(text, ',').map(group => list(group, '|').map(entry => {
    const [key, level] = entry.split(':');
    return { key: key.trim(), level: Math.max(1, Number(level) || 1) };
  }));
}

/** The groups of the requirements the actor does not meet. */
export function missingRequirements(text, levelOf) {
  return parseRequirements(text).filter(group => !group.some(entry => levelOf(entry.key) >= entry.level));
}

/**
 * The cost and DC of the picked cast options.
 * @param {Array<{label: string, mana: number, dc: number}>} options
 * @param {number[]} picked   Indexes into the options.
 */
export function optionTotals(options, picked) {
  const chosen = picked.map(index => options[index]).filter(Boolean);
  return {
    mana: chosen.reduce((sum, option) => sum + (option.mana || 0), 0),
    dc: chosen.reduce((sum, option) => sum + (option.dc || 0), 0),
    labels: chosen.map(option => option.label),
  };
}

/** Several units of a spell (questions, spell levels): the first is in the spell's Mana cost, every one raises the DC. */
export function unitTotals(count, mana, dc) {
  const units = Math.max(1, Math.floor(Number(count)) || 1);
  return { units, mana: (units - 1) * (mana || 0), dc: units * (dc || 0) };
}

/** A spell's duration text ("10 Minuten", "bis zu einer Stunde") as the duration of an effect; {} if it names no time. */
export function durationFromText(text) {
  const source = String(text ?? '');
  const amount = Number(source.match(/\d+/)?.[0]) || 1;
  if (/Stunde/i.test(source)) return { value: amount, units: 'hours' };
  if (/Minute/i.test(source)) return { value: amount, units: 'minutes' };
  return {};
}

/** The chance (percent) that an omen is false: rises with every cast after the first. */
export function falseChance(casts, step) {
  return Math.min(100, Math.max(0, casts - 1) * (step || 0));
}

/** A DC from the values of some attributes, rounded up. */
export function attributeDc(values, factor) {
  const sum = values.reduce((total, value) => total + (Number(value) || 0), 0);
  return Math.ceil(Math.round(sum * (factor || 1) * 1000) / 1000);
}

/** What an analysis tells at a skill level. */
export const ANALYSIS_TIERS = Object.freeze([[1, 'level'], [3, 'pools'], [5, 'defense'], [7, 'origin'], [9, 'attributes'], [10, 'skills']]);

export const analysisTiers = level => ANALYSIS_TIERS.filter(([from]) => level >= from).map(([, key]) => key);

/**
 * The sight of the magic eye by the paid extra-cost step: 1 night, 2 dark, 3 magic, 4 true sight. Every higher one holds
 * the lower ones.
 */
export function sensorSight(tier, perceptionMod, observation) {
  const range = Math.max(0, 10 * (Number(perceptionMod) || 0) + 5 * (Number(observation) || 0));
  const step = Math.max(0, Math.min(4, Math.floor(tier) || 0));
  if (!step) return { visionMode: 'basic', range: 0, detection: [] };
  const visionMode = step === 1 ? 'lightAmplification' : 'darkvision';
  const detection = step >= 4 ? ['seeInvisibility', 'senseInvisibility'] : step === 3 ? ['seeInvisibility'] : [];
  return { visionMode, range, detection };
}

/** "a; b; c" -> the answers a GM can give. */
export const parseAnswers = text => list(text, ';');
