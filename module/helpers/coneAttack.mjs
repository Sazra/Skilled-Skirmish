/**
 * system.weaponConeLength (Baumverteidiger): a weapon or unarmed attack against a target also hits every other
 * creature in a cone of that length from the attacker towards the target - with the same attack and damage roll.
 */
import { inCone, tokenPoints } from './coneRules.mjs';

/**
 * The further creatures the cone catches, none without the key, a target or the tokens on the current scene.
 * @param {Actor} attacker
 * @param {Actor[]} targeted   The creatures already attacked.
 * @param {number} [coneMetres]   Metres of the cone; without it the attacker's weapon cone.
 * @return {Actor[]}
 */
export function coneDefenders(attacker, targeted, coneMetres = 0) {
  const metres = Number(coneMetres) || Number(attacker?.system?.weaponConeLength) || 0;
  if (!(metres > 0) || !targeted.length || !canvas?.ready) return [];
  const own = attacker.getActiveTokens?.()[0];
  const aimed = [...(game.user.targets ?? [])].find(token => token.actor === targeted[0]);
  if (!own || !aimed) return [];

  const gridSize = canvas.grid.size;
  const middle = token => ({ x: token.document.x + token.document.width * gridSize / 2, y: token.document.y + token.document.height * gridSize / 2 });
  const apex = middle(own);
  // The cone starts at the edge of the attacker, not in its middle.
  const length = metres / canvas.grid.distance * gridSize + own.document.width * gridSize / 2;
  const toward = middle(aimed);

  const known = new Set([attacker.uuid, ...targeted.map(actor => actor.uuid)]);
  const found = [];
  for (const token of canvas.tokens.placeables) {
    const actor = token.actor;
    if (!actor || token === own || known.has(actor.uuid)) continue;
    if (!tokenPoints(token.document, gridSize).some(point => inCone(apex, toward, length, point))) continue;
    known.add(actor.uuid);
    found.push(actor);
  }
  return found;
}
