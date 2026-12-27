/**
 * The pure geometry of a weapon attack that hits everyone in a cone (helpers/coneAttack.mjs, Baumverteidiger): no
 * imports, so it can be tested alone. Everything is in pixels.
 */

/** The opening of a cone in degrees (as wide at its end as it is long, like Foundry's cone templates). */
export const CONE_ANGLE = 53.13;

/**
 * The points a token is hit at: the middle of every grid square it covers (a smaller one has just its middle).
 * @param {{x: number, y: number, width: number, height: number}} token   x/y in pixels, width/height in squares.
 * @param {number} gridSize
 * @return {Array<{x: number, y: number}>}
 */
export function tokenPoints({ x, y, width, height }, gridSize) {
  const columns = Math.max(1, Math.floor(width));
  const rows = Math.max(1, Math.floor(height));
  const points = [];
  for (let column = 0; column < columns; column++) {
    for (let row = 0; row < rows; row++) {
      points.push({ x: x + (column + 0.5) * (width * gridSize / columns), y: y + (row + 0.5) * (height * gridSize / rows) });
    }
  }
  return points;
}

/**
 * Whether a point lies in the cone that starts at `apex` and opens towards `toward`.
 * @param {{x: number, y: number}} apex
 * @param {{x: number, y: number}} toward
 * @param {number} length
 * @param {{x: number, y: number}} point
 * @return {boolean}
 */
export function inCone(apex, toward, length, point) {
  const direction = { x: toward.x - apex.x, y: toward.y - apex.y };
  const vector = { x: point.x - apex.x, y: point.y - apex.y };
  const distance = Math.hypot(vector.x, vector.y);
  const reach = Math.hypot(direction.x, direction.y);
  if (!distance || !reach || distance > length + 1e-6) return false;
  const cosine = (vector.x * direction.x + vector.y * direction.y) / (distance * reach);
  return cosine >= Math.cos(CONE_ANGLE * Math.PI / 360) - 1e-6;
}
