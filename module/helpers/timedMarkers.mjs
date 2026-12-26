/**
 * Marker effects that end by themselves: after their rounds (outside of combat only the world time tells), with the
 * combat, or deleted by hand. An effect with flags.sksk.<flag> of a registered kind is such a marker; when it is
 * deleted its handler (if any) undoes what the marker stands for. Used by Ruf der Herde, Raub, Melodie des Friedens
 * and Schildwächter.
 */

const handlers = new Map();

/** Delete options that replace a marker without undoing it. */
export const KEEP_MARKER = Object.freeze({ skskKeepMarker: true });

/**
 * @param {string} flag   The flag key in flags.sksk that marks such an effect.
 * @param {((effect: ActiveEffect) => Promise<void>)|null} [onEnd]   Undoes it once the effect is gone.
 */
export function registerTimedMarker(flag, onEnd = null) {
  handlers.set(flag, onEnd);
}

/** The duration of a marker (and of an effect that shall end the same way). */
export function markerDuration(rounds) {
  return { value: rounds, units: 'rounds', expiry: 'turnStart' };
}

const markerFlags = effect => [...handlers.keys()].filter(flag => effect.getFlag('sksk', flag));

/** Whether an effect's time is up. */
export function isTimeUp(effect) {
  if (effect.duration?.expired) return true;
  const start = effect.start?.time;
  const seconds = effect.duration?.seconds;
  return Number.isFinite(start) && Number.isFinite(seconds) && seconds > 0 && game.time.worldTime >= start + seconds;
}

async function removeMarkers(actors, only = () => true) {
  for (const actor of actors) {
    const ids = actor.effects.filter(effect => markerFlags(effect).length && only(effect)).map(effect => effect.id);
    if (ids.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
  }
}

function sceneActors() {
  const actors = new Set(game.actors.contents);
  for (const token of canvas.scene?.tokens ?? []) if (token.actor) actors.add(token.actor);
  return actors;
}

export function registerTimedMarkerHooks() {
  const isActiveGm = () => game.user === game.users.activeGM;
  Hooks.on('deleteActiveEffect', async (effect, options) => {
    if (!isActiveGm() || options.skskKeepMarker) return;
    for (const flag of markerFlags(effect)) await handlers.get(flag)?.(effect);
  });
  Hooks.on('combatTurnChange', () => {
    if (isActiveGm()) removeMarkers(sceneActors(), isTimeUp);
  });
  Hooks.on('updateWorldTime', () => {
    if (isActiveGm()) removeMarkers(sceneActors(), isTimeUp);
  });
  Hooks.on('deleteCombat', (combat) => {
    if (isActiveGm()) removeMarkers(new Set([...combat.combatants].map(combatant => combatant.actor).filter(Boolean)));
  });
}
