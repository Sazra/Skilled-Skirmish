/**
 * Raummagie: the pure rules (no Foundry), see helpers/spaceSpells.mjs and tests/space-rules.test.mjs.
 */

/** "key:value, ..." of a rules text field; numbers where the value is one. */
export function parseSpec(text) {
  const spec = {};
  for (const part of String(text ?? '').split(',')) {
    const [key, value] = part.split(':').map(entry => entry?.trim());
    if (!key) continue;
    const number = Number(value);
    spec[key] = value !== undefined && value !== '' && Number.isFinite(number) ? number : value ?? '';
  }
  return spec;
}

/**
 * What a teleport over so many metres costs (data/spell.mjs#rules.teleport).
 *   mana/manaPermanent per metre, discountAbove (school level from which every level takes 1 Mana off per metre),
 *   minMana/maxMana; AP as apStep for every started apPer metres, one per started apPerMana Mana, or
 *   apPerMetre/apPerMetrePermanent; never below minAp.
 * @return {{mana: number|null, ap: number|null}}   null: the spell keeps its own cost.
 */
export function teleportCost(spec, metres, level = 0, permanent = false) {
  const distance = Math.max(0, Math.ceil(Number(metres) - 1e-6) || 0);
  let mana = null;
  const rate = permanent ? spec.manaPermanent : spec.mana;
  if (rate > 0) {
    const discount = spec.discountAbove > 0 ? Math.max(0, level - spec.discountAbove) : 0;
    mana = Math.ceil(Math.max(0, rate - discount) * distance);
    if (spec.minMana > 0) mana = Math.max(spec.minMana, mana);
    if (spec.maxMana > 0) mana = Math.min(spec.maxMana, mana);
  }
  let ap = null;
  const perMetre = permanent ? spec.apPerMetrePermanent : spec.apPerMetre;
  if (spec.apPer > 0) ap = (spec.apStep || 1) * Math.ceil(distance / spec.apPer);
  else if (spec.apPerMana > 0) ap = Math.ceil((mana ?? 0) / spec.apPerMana);
  else if (perMetre > 0) ap = Math.ceil(distance * perMetre);
  if (ap !== null && spec.minAp > 0) ap = Math.max(spec.minAp, ap);
  return { mana, ap };
}

/**
 * The Mana of a message (data/spell.mjs#rules.messageCost): base + letter per second of the message (at least minLetter)
 * + duration per second the rift stays (at least minDuration).
 */
export function messageMana(spec, length, seconds) {
  const letter = Math.max(spec.minLetter || 0, Math.ceil((spec.letter || 0) * Math.max(0, Number(length) || 0)));
  const duration = Math.max(spec.minDuration || 0, Math.ceil((spec.duration || 0) * Math.max(0, Number(seconds) || 0)));
  return (spec.base || 0) + letter + duration;
}

/** The Mana by the size of the target (data/spell.mjs#rules.sizeMana); 0 for a size that is not listed. */
export const sizeMana = (text, size) => Number(parseSpec(text)[size]) || 0;

/** The point so many pixels from "from", straight away from "awayFrom" (to the right if both are one spot). */
export function pointAway(from, awayFrom, pixels) {
  const dx = from.x - awayFrom.x;
  const dy = from.y - awayFrom.y;
  const length = Math.hypot(dx, dy);
  const [ux, uy] = length ? [dx / length, dy / length] : [1, 0];
  return { x: from.x + ux * pixels, y: from.y + uy * pixels };
}

/** The point so many pixels from "from" towards "toward", never beyond it less the gap. */
export function pointToward(from, toward, pixels, gap = 0) {
  const length = Math.hypot(toward.x - from.x, toward.y - from.y);
  const step = Math.min(pixels, Math.max(0, length - gap));
  return length ? { x: from.x + (toward.x - from.x) / length * step, y: from.y + (toward.y - from.y) / length * step } : { ...from };
}

/** The first point of the straight way for which "inside" holds, or null. */
export function firstPointInside(from, to, inside, step) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const count = Math.max(1, Math.ceil(length / Math.max(1, step)));
  for (let i = 0; i <= count; i++) {
    const point = { x: from.x + (to.x - from.x) * i / count, y: from.y + (to.y - from.y) * i / count };
    if (inside(point)) return point;
  }
  return null;
}

/**
 * Umleitung (the spell): whether a ranged attack goes back to the attacker - only if its range is at least twice the
 * distance between the two; otherwise it is led away harmlessly.
 */
export const reflects = (range, distance) => range >= 2 * distance;
