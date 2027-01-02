/**
 * Events other modules listen to. No imports on purpose: the modules that send and those that listen both load this
 * without forming a circle.
 */

const listeners = { lifeChanged: [], ongoingApplied: [], killed: [], spellCast: [], spellSave: [], damaged: [], maxLifeTaken: [] };

/**
 * @param {"lifeChanged"|"ongoingApplied"|"killed"|"spellCast"|"spellSave"|"damaged"|"maxLifeTaken"} event
 * @param {(payload: object) => (void|Promise<void>)} listener
 */
export function onSpellEvent(event, listener) {
  listeners[event].push(listener);
}

/** Run every listener one after another; one that fails does not stop what sent the event. */
export async function sendSpellEvent(event, payload) {
  for (const listener of listeners[event]) {
    try {
      await listener(payload);
    } catch (error) {
      console.warn(`sksk | ${event} listener failed`, error);
    }
  }
}
