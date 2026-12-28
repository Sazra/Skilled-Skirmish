/**
 * Distances between tokens on the active scene, for the weapon properties
 * that depend on how far away the target is (Ranged: no attack at 2m or
 * less; Reach/Long/Very Long: attacks over more than 2m use other
 * attributes). Distances are in scene units (metres in this system) and
 * measured edge to edge, so two adjacent tokens are 0 apart.
 */

/**
 * The token that represents an actor for an attack: a controlled token of
 * it if there is one, otherwise its first active token on the scene.
 * @param {Actor} actor
 * @return {Token|null}
 */
export function getActorToken(actor) {
  if (!canvas?.ready || !actor) return null;
  const controlled = canvas.tokens?.controlled?.find(token => token.actor === actor);
  return controlled ?? actor.getActiveTokens()[0] ?? null;
}

/** The point of a rectangle closest to a given point. */
function closestPointOnRect(rect, point) {
  return {
    x: Math.min(Math.max(point.x, rect.x), rect.x + rect.width),
    y: Math.min(Math.max(point.y, rect.y), rect.y + rect.height),
  };
}

/**
 * The edge-to-edge distance between two tokens in scene units.
 * @param {Token} a
 * @param {Token} b
 * @return {number}
 */
export function measureTokenDistance(a, b) {
  const pointA = closestPointOnRect(a.bounds, b.center);
  const pointB = closestPointOnRect(b.bounds, pointA);
  const refinedA = closestPointOnRect(a.bounds, pointB);
  return canvas.grid.measurePath([refinedA, pointB]).distance;
}

/**
 * The tokens of an actor's allies on the scene: same disposition as its own token, itself excluded, at most `range`
 * away (edge to edge). Empty without a token.
 * @param {Actor} actor
 * @param {number} [range]
 * @return {Token[]}
 */
export function getAllyTokens(actor, range = Infinity) {
  const own = getActorToken(actor);
  if (!own) return [];
  return (canvas.tokens?.placeables ?? []).filter(token => token !== own && token.actor && token.actor !== actor
    && token.document.disposition === own.document.disposition
    && (range === Infinity || measureTokenDistance(own, token) <= range));
}

/**
 * The distances from an attacker's token to every OTHER token the current
 * user has targeted. Empty if the attacker has no token on the scene or
 * nothing else is targeted - in that case no distance rule can be applied.
 * @param {Actor} attacker
 * @return {number[]}
 */
export function getTargetDistances(attacker) {
  const attackerToken = getActorToken(attacker);
  if (!attackerToken) return [];
  const distances = [];
  for (const target of game.user.targets ?? []) {
    if (target === attackerToken || target.actor === attacker) continue;
    distances.push(measureTokenDistance(attackerToken, target));
  }
  return distances;
}

/**
 * The targeted actors sorted by the distance of their token from the attacker's, nearest first (the order
 * itself if the attacker has no token on the scene).
 * @param {Actor} attacker
 * @param {Actor[]} actors   Actors the current user targets.
 * @return {Actor[]}
 */
export function sortActorsByDistance(attacker, actors) {
  const attackerToken = getActorToken(attacker);
  if (!attackerToken) return actors;
  const distanceOf = actor => {
    const token = [...(game.user.targets ?? [])].find(target => target.actor === actor);
    return token ? measureTokenDistance(attackerToken, token) : Infinity;
  };
  return [...actors].sort((a, b) => distanceOf(a) - distanceOf(b));
}

/**
 * The distance to the nearest other targeted token, or null if it can't be
 * determined (see getTargetDistances).
 * @param {Actor} attacker
 * @return {number|null}
 */
export function getNearestTargetDistance(attacker) {
  const distances = getTargetDistances(attacker);
  return distances.length ? Math.min(...distances) : null;
}

/**
 * Wachsame Herde (system.assassinationWard = metres): the creature has the key and another one with it is that close.
 * @param {Actor|null} defender
 * @return {boolean}
 */
export function isHerdWarded(defender) {
  const radius = defender?.system?.assassinationWard ?? 0;
  const own = radius > 0 ? getActorToken(defender) : null;
  if (!own) return false;
  return (canvas.tokens?.placeables ?? []).some(token => token !== own && token.actor && token.actor !== defender
    && (token.actor.system.assassinationWard ?? 0) > 0 && measureTokenDistance(own, token) <= radius);
}
