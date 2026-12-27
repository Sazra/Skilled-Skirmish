/**
 * Tokens follow a size change: while an effect makes a creature bigger or smaller (system.sizeCategoryStep /
 * system.sizeCategoryMin - Baumverteidiger, Wachstum), its tokens take the squares of that size; afterwards they
 * get their own width and height back (kept in flags.sksk.sizeLook). Only the active GM writes.
 */
import { getActorBaseSizeCategory, getActorSizeCategory } from './movement.mjs';
import { getShape } from './shapeRules.mjs';

/** Grid squares per side for a size category. */
const SQUARES = Object.freeze({ tiny: 0.5, small: 1, medium: 1, large: 2, huge: 3, gigantic: 4, titanic: 5 });

/** The tokens that show this actor. */
function tokensOf(actor) {
  if (actor.isToken) return actor.token ? [actor.token] : [];
  return game.scenes.contents.flatMap(scene => scene.tokens.filter(token => token.actorId === actor.id && token.actorLink));
}

async function syncTokenSize(actor) {
  // A shape brings its own token look (helpers/shapeshift.mjs).
  if (getShape(actor)) return;
  const base = getActorBaseSizeCategory(actor);
  const now = getActorSizeCategory(actor);
  const squares = SQUARES[now] ?? 1;
  const changed = squares !== (SQUARES[base] ?? 1);
  for (const token of tokensOf(actor)) {
    const own = token.getFlag('sksk', 'sizeLook');
    if (changed) {
      const look = own ?? { width: token.width, height: token.height };
      const grows = squares > (SQUARES[base] ?? 1);
      const width = grows ? Math.max(look.width, squares) : Math.min(look.width, squares);
      const height = grows ? Math.max(look.height, squares) : Math.min(look.height, squares);
      if (own && token.width === width && token.height === height) continue;
      await resizeToken(token, width, height, look, false);
    } else if (own) {
      await resizeToken(token, own.width, own.height, own, true);
    }
  }
}

/**
 * Give a token a new width and height around its middle, on the grid (where the middle cannot be kept exactly, it is
 * the nearest place on it). `look` keeps the token's own size and how far it was shifted for the other one (dx/dy),
 * so that it gets back to its place. It is displaced there: no walls, no movement cost.
 */
async function resizeToken(token, width, height, look, restore) {
  const source = token._source;
  const { elevation, shape } = source;
  // Where the token would stand with its own size.
  const home = { x: source.x - (look.dx ?? 0), y: source.y - (look.dy ?? 0) };
  let target = home;
  if (!restore) {
    const center = token.getCenterPoint({ ...home, elevation, width: look.width, height: look.height, shape });
    const pivot = token.getCenterPoint({ x: 0, y: 0, elevation: 0, width, height, shape });
    target = { x: center.x - pivot.x, y: center.y - pivot.y };
  }
  const snapped = token.getSnappedPosition({ ...target, elevation, width, height, shape });
  const x = Math.round(snapped.x);
  const y = Math.round(snapped.y);
  await token.move({
    x, y, width, height, action: 'displace',
    'flags.sksk.sizeLook': restore ? null : { width: look.width, height: look.height, dx: x - home.x, dy: y - home.y },
  }, { autoRotate: false, showRuler: false, constrainOptions: { ignoreWalls: true, ignoreCost: true } });
}

const pending = new Map();

/** Look again shortly after a change, once for several changes in a row. */
function schedule(document) {
  if (game.user !== game.users.activeGM) return;
  const actor = document?.documentName === 'Actor' ? document
    : document?.parent?.documentName === 'Actor' ? document.parent
      : document?.parent?.parent?.documentName === 'Actor' ? document.parent.parent : null;
  if (!actor) return;
  clearTimeout(pending.get(actor.uuid));
  pending.set(actor.uuid, setTimeout(() => {
    pending.delete(actor.uuid);
    syncTokenSize(actor).catch(error => console.error('SKSK | Token size', error));
  }, 200));
}

export function registerTokenSizeHooks() {
  for (const hook of ['createActiveEffect', 'updateActiveEffect', 'deleteActiveEffect', 'createItem', 'updateItem', 'deleteItem']) {
    Hooks.on(hook, document => schedule(document));
  }
  Hooks.on('updateActor', actor => schedule(actor));
  // A new token of a creature that is already bigger.
  Hooks.on('createToken', token => schedule(token.actor));
}
