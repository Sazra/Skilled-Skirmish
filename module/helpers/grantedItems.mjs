/**
 * Abilities that hand their owner another item ("system.abilities[].grantItems", one UUID per line): the Held gets the
 * talent Heroisch. Whenever a Class/Species arrives on an actor, the actor's level rises or an option is chosen, the
 * items of every available ability are copied onto the actor, unless it already has one of that name and type.
 * Nothing is taken away again. A line may set values on the handed out item ("uuid|system.elementChoice.chosen=mental",
 * Dominante Aura: the Elementare Aura is mental); those are also set on one the actor already has.
 */
import { holdsAbilityList, isAbilityAvailable } from './abilityChoice.mjs';
import { parseGrantLine } from './package11Rules.mjs';

const pending = new Map();

/** The UUIDs an actor's available abilities hand out. */
function grantedUuids(actor) {
  const uuids = new Set();
  for (const item of actor.items.filter(holdsAbilityList)) {
    (item.system.abilities ?? []).forEach((ability, index) => {
      const lines = String(ability.grantItems ?? '').split(/[\n,;]+/).map(line => line.trim()).filter(Boolean);
      if (lines.length && isAbilityAvailable(actor, item, index)) lines.forEach(line => uuids.add(line));
    });
  }
  return [...uuids];
}

/** @param {Actor} actor */
export async function grantAbilityItems(actor) {
  const missing = [];
  for (const entry of grantedUuids(actor)) {
    const { uuid, overrides } = parseGrantLine(entry);
    const source = await fromUuid(uuid);
    if (!source) {
      console.warn(`SKSK | granted item not found: ${uuid}`);
      continue;
    }
    const owned = actor.items.find(item => item.type === source.type && item.name === source.name);
    if (owned) {
      const changes = Object.entries(overrides).filter(([path, value]) => String(foundry.utils.getProperty(owned, path) ?? '') !== value);
      if (changes.length) await owned.update(Object.fromEntries(changes));
      continue;
    }
    if (missing.some(data => data.type === source.type && data.name === source.name)) continue;
    const data = source.toObject();
    delete data._id;
    foundry.utils.setProperty(data, '_stats.compendiumSource', source.uuid);
    for (const [path, value] of Object.entries(overrides)) foundry.utils.setProperty(data, path, value);
    missing.push(data);
  }
  if (missing.length) await actor.createEmbeddedDocuments('Item', missing);
}

/** One run per actor at a time, a little after the change (level up, several items at once). */
function schedule(actor, userId) {
  if (!(actor instanceof Actor) || userId !== game.user.id || !actor.isOwner) return;
  clearTimeout(pending.get(actor.uuid));
  pending.set(actor.uuid, setTimeout(() => {
    pending.delete(actor.uuid);
    grantAbilityItems(actor).catch(error => console.warn('SKSK | granting items failed', error));
  }, 300));
}

/** Register once at init (see sksk.mjs). */
export function registerGrantedItemHooks() {
  Hooks.on('createItem', (item, options, userId) => {
    if (holdsAbilityList(item)) schedule(item.parent, userId);
  });
  Hooks.on('updateItem', (item, changes, options, userId) => {
    if (holdsAbilityList(item)) schedule(item.parent, userId);
  });
  Hooks.on('updateActor', (actor, changes, options, userId) => {
    if (foundry.utils.getProperty(changes, 'system.resources.level.value') !== undefined) schedule(actor, userId);
  });
}
