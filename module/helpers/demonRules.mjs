/**
 * The pure rules of the demonic magic (helpers/demonSpells.mjs), kept apart so they can be tested.
 */

/** Skill level per corruption stage; the fifth one turns the creature into a demon. */
export const CORRUPTION_STAGES = 5;

/**
 * The corruption stage a number of points has reached. The thresholds are those of a 5-level skill
 * (helpers/skills.mjs#getSkillPointThreshold), one per stage.
 * @param {number} points
 * @param {number[]} thresholds
 * @return {number}
 */
export function corruptionStage(points, thresholds) {
  return Math.min(CORRUPTION_STAGES, thresholds.filter(threshold => points >= threshold).length);
}

/** The points one dark or demonic spell gives a corrupted creature: its Mana cost / 10, rounded up. */
export const corruptionPoints = manaCost => Math.max(0, Math.ceil((Number(manaCost) || 0) / 10));

/**
 * The factor of the highest tier a value reaches, from "aur:1:10,10:20,20:40,30:80" (attribute, then "from:factor").
 * @return {{attribute: string, factor: number}|null}   null if the text is empty; factor 0 below the first tier.
 */
export function targetTier(text, valueOf) {
  const [attribute, ...rest] = String(text ?? '').split(':');
  if (!attribute.trim() || !rest.length) return null;
  const key = attribute.trim();
  const value = Number(valueOf(key)) || 0;
  let factor = 0;
  for (const pair of rest.join(':').split(',')) {
    const [from, amount] = pair.split(':').map(Number);
    if (value >= from) factor = amount;
  }
  return { attribute: key, factor };
}

/**
 * The DC of the save after an effect by how long it ran, from "1:10,60:12,360:15,*:30" (up to so many minutes: DC).
 */
export function durationDc(text, seconds) {
  const minutes = Math.max(0, Number(seconds) || 0) / 60;
  for (const pair of String(text ?? '').split(',')) {
    const [upTo, dc] = pair.split(':').map(piece => piece.trim());
    if (upTo === '*' || minutes <= Number(upTo)) return Number(dc) || 0;
  }
  return 0;
}

/**
 * What an effect tier covers: an effect of the spell holds from "from" Mana up to "to" (without "to": for ever).
 * @param {{from?: number, to?: number}|undefined} tier
 * @param {number} mana
 */
export const tierHolds = (tier, mana) => !!tier && mana >= (tier.from ?? 0) && (!tier.to || mana <= tier.to);

/**
 * A use is noted with its world time; those older than the window fall away.
 * @return {{uses: number[], reached: boolean}}
 */
export function noteUse(uses, now, { count, days }) {
  const kept = [...(uses ?? []), now].filter(time => now - time <= days * 86400);
  return { uses: kept, reached: kept.length >= count };
}

/**
 * The price of an extra turn: one Adrenalin point per AP used, at most what is there.
 * @return {{points: number, mana: number, life: number, short: boolean}}
 */
export function extraTurnCost(apUsed, charges, manaPerPoint) {
  const used = Math.max(0, Math.floor(apUsed) || 0);
  const points = Math.min(used, Math.max(0, Math.floor(charges) || 0));
  return { points, mana: points * manaPerPoint, life: points * 2, short: used > points };
}

/** Darkvision of the Infusion: 10 m per point of the Perception modifier, 5 m per level of Observation. */
export const darkvisionMetres = (perceptionMod, observation) => Math.max(0, 10 * perceptionMod + 5 * observation);

/** The ranks of the demonic domain: radius, Unterhalt, malus on all rolls and what the higher ones add. */
export const DOMAIN_RANKS = Object.freeze([
  { id: 'lesser', radius: 100, upkeep: 50, malus: 2, weakness: false, reflect: false },
  { id: 'middle', radius: 200, upkeep: 100, malus: 4, weakness: true, reflect: false },
  { id: 'greater', radius: 300, upkeep: 200, malus: 6, weakness: true, reflect: true },
  { id: 'noble', radius: 400, upkeep: 300, malus: 8, weakness: true, reflect: true },
]);

/** "Segnung:4,Unterstützung:2" -> what delays a countdown, by how many days. */
export function parseDelays(text) {
  return String(text ?? '').split(',').map(pair => pair.split(':').map(piece => piece.trim()))
    .filter(([label, days]) => label && Number(days) > 0).map(([label, days]) => ({ label, days: Number(days) }));
}
