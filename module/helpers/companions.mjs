import { getActorToken, measureTokenDistance } from './tokenDistance.mjs';

/**
 * Companions (Bändiger: Tierpartner). The owner keeps a list of linked actors (system.companions); the owner's
 * keys system.companionLifeBonus / companionDamageBonus are written as numbers to a managed ActiveEffect on every
 * companion (extra maximum Life, extra physical damage), and system.companionNearAdvantage / packLeaderDisadvantage
 * give attack Vorteil/Nachteil recommendations while a companion is within COMPANION_RANGE.
 */

/** Metres within which a companion counts as "in der Nähe". */
export const COMPANION_RANGE = 10;

const PHYSICAL_TYPES = ['blunt', 'sharp', 'piercing'];

/**
 * The linked companion actors of an actor (entries whose actor is gone are skipped).
 * @param {Actor} owner
 * @return {Actor[]}
 */
export function getCompanionActors(owner) {
  return (owner?.system?.companions ?? [])
    .map(entry => (entry.uuid ? fromUuidSync(entry.uuid) : null))
    .filter(actor => actor instanceof Actor && actor.id !== owner.id);
}

/**
 * The owner of a companion, read from its managed effect (null if it is nobody's companion).
 * @param {Actor} actor
 * @return {Actor|null}
 */
export function getCompanionOwner(actor) {
  for (const effect of actor?.effects ?? []) {
    const uuid = effect.getFlag('sksk', 'companionOf');
    const owner = uuid ? fromUuidSync(uuid) : null;
    if (owner instanceof Actor) return owner;
  }
  return null;
}

/** The distance between the tokens of two actors on the active scene, or null if one of them has none. */
function distanceBetween(actorA, actorB) {
  const tokenA = getActorToken(actorA);
  const tokenB = getActorToken(actorB);
  if (!tokenA || !tokenB) return null;
  return measureTokenDistance(tokenA, tokenB);
}

/**
 * Whether at least one companion of the owner stands within the range of its token (false if the tokens aren't on the scene).
 * @param {Actor} owner
 * @return {boolean}
 */
export function hasCompanionNear(owner) {
  return getCompanionActors(owner).some(companion => {
    const distance = distanceBetween(owner, companion);
    return distance !== null && distance <= COMPANION_RANGE;
  });
}

/**
 * -1 if the attacked creature is protected by a pack leader (Rudelführer): it is the leader with a companion within
 * range, or a companion within range of its leader. 0 otherwise.
 * @param {Actor|null} defender
 * @return {number}
 */
export function packLeaderScore(defender) {
  if (!defender) return 0;
  if (defender.system.packLeaderDisadvantage > 0) return hasCompanionNear(defender) ? -1 : 0;
  const owner = getCompanionOwner(defender);
  if (!owner || !(owner.system.packLeaderDisadvantage > 0)) return 0;
  const distance = distanceBetween(owner, defender);
  return distance !== null && distance <= COMPANION_RANGE ? -1 : 0;
}

/**
 * Write the owner's companion bonuses to every companion (a managed effect each) and take the effect off the actors that
 * aren't companions any more (or when the owner has no such bonuses).
 * @param {Actor} owner
 * @return {Promise<void>}
 */
export async function syncCompanionEffects(owner) {
  const lifeBonus = Math.round(Number(owner.system.companionLifeBonus) || 0);
  const damageBonus = Math.round(Number(owner.system.companionDamageBonus) || 0);
  const changes = [];
  if (lifeBonus) changes.push({ key: 'system.life.bonus', type: 'add', value: String(lifeBonus), phase: 'initial', priority: 20 });
  if (damageBonus) {
    for (const type of PHYSICAL_TYPES) {
      changes.push({ key: `system.damageBonus.${type}`, type: 'add', value: String(damageBonus), phase: 'initial', priority: 20 });
    }
  }
  const companions = getCompanionActors(owner);
  const ids = new Set(companions.map(actor => actor.id));
  for (const actor of game.actors) {
    if (ids.has(actor.id)) continue;
    const stale = actor.effects.filter(effect => effect.getFlag('sksk', 'companionOf') === owner.uuid).map(effect => effect.id);
    if (stale.length) await actor.deleteEmbeddedDocuments('ActiveEffect', stale);
  }
  for (const actor of companions) {
    const effect = actor.effects.find(entry => entry.getFlag('sksk', 'companionOf') === owner.uuid);
    if (!changes.length) {
      if (effect) await effect.delete();
      continue;
    }
    if (!effect) {
      await actor.createEmbeddedDocuments('ActiveEffect', [{
        name: game.i18n.format('SKSK.Companion.EffectName', { owner: owner.name }),
        img: 'icons/svg/pawprint.svg',
        origin: owner.uuid,
        flags: { sksk: { companionOf: owner.uuid } },
        system: { changes },
      }]);
    } else if (JSON.stringify((effect.system.changes ?? []).map(({ key, value }) => [key, value])) !== JSON.stringify(changes.map(({ key, value }) => [key, value]))) {
      await effect.update({ 'system.changes': changes });
    }
  }
}

/**
 * Keep the companions' effects in step with their owner: whenever an owner with companions (or one of its items) changes,
 * the active GM's client syncs them (a managed effect is only written when its numbers changed).
 */
export function registerCompanionHooks() {
  let timers = new Map();
  const schedule = owner => {
    if (!(owner instanceof Actor) || !owner.system?.companions?.length) return;
    if (!game.users.activeGM?.isSelf) return;
    clearTimeout(timers.get(owner.id));
    timers.set(owner.id, setTimeout(() => {
      timers.delete(owner.id);
      syncCompanionEffects(owner).catch(error => console.warn('sksk | companion sync failed', error));
    }, 500));
  };
  Hooks.on('updateActor', actor => schedule(actor));
  Hooks.on('createItem', item => schedule(item.parent));
  Hooks.on('updateItem', item => schedule(item.parent));
  Hooks.on('deleteItem', item => schedule(item.parent));
  // A deleted owner takes its effects off its companions.
  Hooks.on('deleteActor', async actor => {
    if (!game.users.activeGM?.isSelf) return;
    for (const other of game.actors) {
      const stale = other.effects.filter(effect => effect.getFlag('sksk', 'companionOf') === actor.uuid).map(effect => effect.id);
      if (stale.length) await other.deleteEmbeddedDocuments('ActiveEffect', stale);
    }
  });
}
