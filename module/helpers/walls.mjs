/**
 * Walls on the map (Wasserwand, data/spell.mjs#rules.crossingWall): whether a path or an attack passes through one.
 */
import { lineCrosses } from './waterRules.mjs';

const wallRegions = scene => scene?.regions.filter(region => region.getFlag('sksk', 'area')?.wall && !region.getFlag('sksk', 'area').ring) ?? [];

/** The centre of a token at its stored position (during a movement animation x/y still lag behind). */
export function tokenCentre(token, position = null) {
  const size = token.parent.grid.size;
  const source = position ?? token._source;
  return { x: source.x + token.width * size / 2, y: source.y + token.height * size / 2 };
}

const passes = (region, from, to, elevation) => lineCrosses(
  point => region.testPoint({ ...point, elevation }), from, to, region.parent.grid.size / 4);

/** The walls the straight way between two points of a Scene passes through. */
export function wallsOnPath(scene, from, to, elevation = 0) {
  return wallRegions(scene).filter(region => passes(region, from, to, elevation));
}

/** Whether a wall stands between two creatures on the viewed Scene (false if one of them has no token there). */
export function wallBetween(attacker, defender) {
  const scene = globalThis.canvas?.scene;
  if (!scene || !attacker || !defender || !wallRegions(scene).length) return false;
  const tokenOf = actor => actor.token?.parent === scene ? actor.token : scene.tokens.find(token => token.actor?.uuid === actor.uuid);
  const from = tokenOf(attacker);
  const to = tokenOf(defender);
  if (!from || !to || from === to) return false;
  return wallsOnPath(scene, tokenCentre(from), tokenCentre(to), from._source.elevation ?? 0).length > 0;
}
