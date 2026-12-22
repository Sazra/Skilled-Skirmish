/**
 * Aura der Heiligkeit (Heiliger) - data-driven by system.holyAuraRadius (metres), holyAuraDie (die faces) and
 * holyAuraResistance (data/actor-base.mjs). Nothing is applied to the creatures: who stands in the aura is looked
 * up from the tokens at the moment of the roll or damage.
 * - Allies (same token disposition, the bearer included) add the die to attack rolls and saving throws (Segnung)
 *   and have Allgemeinresistenz against the bearer's Patronsfeinde.
 * - Enemies (friendly against hostile) subtract the die (Ruin).
 * Several auras do not add up. A bearer without Life has no aura.
 */

import { getActorToken, measureTokenDistance } from './tokenDistance.mjs';
import { isPatronEnemy } from './patronEnemies.mjs';

function radiusOf(actor) {
  if ((actor?.system?.life?.value ?? 1) <= 0) return 0;
  return Math.max(0, Number(actor?.system?.holyAuraRadius) || 0);
}

/**
 * The auras the actor stands in.
 * @param {Actor|null} actor
 * @return {Array<{source: Actor, ally: boolean}>}
 */
export function getHolyAuras(actor) {
  if (!actor) return [];
  const result = [];
  // The bearer is in its own aura, also without a token.
  if (radiusOf(actor) > 0) result.push({ source: actor, ally: true });
  const token = getActorToken(actor);
  if (!token) return result;
  for (const other of canvas.tokens?.placeables ?? []) {
    const source = other.actor;
    if (!source || other === token || source === actor) continue;
    const radius = radiusOf(source);
    if (!radius || measureTokenDistance(other, token) > radius) continue;
    const a = other.document.disposition;
    const b = token.document.disposition;
    const enemy = a * b === -1;
    if (enemy || a === b) result.push({ source, ally: !enemy });
  }
  return result;
}

/**
 * The die faces of Segnung and Ruin that count for the actor (0 = none).
 * @param {Actor|null} actor
 * @return {{bless: number, ruin: number}}
 */
function auraDice(actor) {
  const dice = { bless: 0, ruin: 0 };
  for (const { source, ally } of getHolyAuras(actor)) {
    const faces = Math.max(0, Math.floor(Number(source.system.holyAuraDie) || 0));
    const key = ally ? 'bless' : 'ruin';
    dice[key] = Math.max(dice[key], faces);
  }
  return dice;
}

const label = key => game.i18n.localize(`SKSK.HolyAura.${key}`);

/**
 * Append the aura dice to the formula of a saving throw.
 * @param {string} formula
 * @param {Actor|null} actor
 * @return {string}
 */
export function applyHolyAura(formula, actor) {
  const { bless, ruin } = auraDice(actor);
  return `${formula}${bless ? ` + 1d${bless}[${label('Bless')}]` : ''}${ruin ? ` - 1d${ruin}[${label('Ruin')}]` : ''}`;
}

/**
 * The aura dice of an attack, rolled once, as a fixed number to append to both rolls of the pair - they must
 * keep the same modifier.
 * @param {Actor|null} actor
 * @return {Promise<string>}
 */
export async function rollHolyAuraBonus(actor) {
  const { bless, ruin } = auraDice(actor);
  let text = '';
  if (bless) text += ` + ${(await new Roll(`1d${bless}`).evaluate()).total}[${label('Bless')}]`;
  if (ruin) text += ` - ${(await new Roll(`1d${ruin}`).evaluate()).total}[${label('Ruin')}]`;
  return text;
}

/**
 * The Allgemeinresistenz levels an aura gives the defender against this attacker (the highest one).
 * @param {Actor} defender
 * @param {Actor|null} attacker
 * @return {number}
 */
export function computeHolyAuraResistance(defender, attacker) {
  if (!attacker) return 0;
  return Math.max(0, ...getHolyAuras(defender)
    .filter(({ source, ally }) => ally && isPatronEnemy(source, attacker))
    .map(({ source }) => Number(source.system.holyAuraResistance) || 0));
}
