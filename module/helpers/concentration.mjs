/**
 * Concentration goes by itself once nothing holds it any more. What the system can follow (a song, a sustained spell, an
 * effect or after-effect on a creature, an area, ...) holds it as long as it lasts. A cast that leaves nothing of that
 * kind (yet) is remembered in the flag sksk.concentrationOpen until it does - or until Concentration is ended by hand.
 */
import { getStatusStacks, setStatusStacks } from './statusEffects.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { getSongs, spellNeedsConcentration } from './songs.mjs';
import { getSpellLinks } from './spellLinks.mjs';
import { heatOf } from './temperature.mjs';
import { auraNeedsConcentration } from './turnAura.mjs';

const FLAG = 'concentrationOpen';
/** Time for an end that is followed by a new start (a new song, a re-cast) to settle. */
const DELAY = 750;

const openCasts = actor => actor?.getFlag('sksk', FLAG) ?? [];
const setOpenCasts = (actor, names) => (names.length ? actor.setFlag('sksk', FLAG, names) : actor.unsetFlag('sksk', FLAG));

/**
 * A spell held by Concentration was cast. Instant ones (no duration) have nothing to wait for.
 * @param {Actor} actor
 * @param {Item} item
 */
export async function noteConcentrationCast(actor, item) {
  if (!String(item.system.duration ?? '').trim() || openCasts(actor).includes(item.name)) return;
  await setOpenCasts(actor, [...openCasts(actor), item.name]);
}

/** Something of this cast can be followed now. */
async function bind(casterUuid, name) {
  const actor = casterUuid ? await fromUuid(casterUuid) : null;
  if (actor && openCasts(actor).includes(name)) await setOpenCasts(actor, openCasts(actor).filter(open => open !== name));
}

/** Every actor, the unlinked ones of all scenes included. */
function allActors() {
  const tokens = game.scenes.contents.flatMap(scene => scene.tokens.contents).filter(token => !token.actorLink && token.actor);
  return [...game.actors, ...tokens.map(token => token.actor)];
}

/** Whether something the system can follow still needs the Concentration of this actor. */
function isHeld(actor) {
  const uuid = actor.uuid;
  if (actor.system.pendingSpell?.itemId || getStatusStacks(actor, 'activeManaCore') > 0) return true;
  if ((actor.getFlag('sksk', 'channel')?.remaining ?? 0) > 0) return true;
  if (getSongs(actor).some(song => song.concentration) || auraNeedsConcentration(actor)) return true;
  // A song is held by its record above.
  if (actor.items.some(item => item.type === 'spell' && item.system.sustaining && !item.system.rules?.song
    && spellNeedsConcentration(item.system, actor))) return true;
  if (actor.effects.some(effect => effect.flags?.sksk?.detect?.concentration && !effect.duration?.expired)) return true;
  if (allActors().some(other => getSpellLinks(other).some(link => link.concentration && link.casterUuid === uuid)
    || other.effects.some(effect => effect.flags?.sksk?.ongoing?.concentration && effect.flags.sksk.ongoing.casterUuid === uuid))) return true;
  return game.scenes.contents.some(scene => scene.regions.contents.some(region => {
    const area = region.getFlag('sksk', 'area');
    if (area && !area.ring && area.casterUuid === uuid && (area.concentration || area.payloads?.some(data => data.concentration))) return true;
    const zone = heatOf(region);
    return !!zone?.concentration && zone.casterUuid === uuid;
  }));
}

/**
 * End the Concentration of this actor if nothing holds it any more.
 * @param {Actor} actor
 * @param {string[]} [ended]   Spells that just ended.
 */
export async function releaseConcentration(actor, ended = []) {
  if (ended.length && openCasts(actor).some(name => ended.includes(name))) {
    await setOpenCasts(actor, openCasts(actor).filter(name => !ended.includes(name)));
  }
  if (getStatusStacks(actor, 'concentration') <= 0 || openCasts(actor).length || isHeld(actor)) return;
  await setStatusStacks(actor, 'concentration', 0);
}

/** Lost Concentration (GM client): what was sustained by it is not paid any more. Songs end on their own path. */
export async function endConcentrationSustained(actor) {
  // A spell handed on (rules.transferConcentration) is held by the other creature now.
  const spells = actor.items.filter(item => item.type === 'spell' && item.system.sustaining && !item.system.rules?.song
    && !item.system.rules?.transferConcentration && spellNeedsConcentration(item.system, actor));
  if (!spells.length) return;
  for (const item of spells) await item.update({ 'system.sustaining': false });
  const lines = spells.map(item => `<div class="sksk-roll-line">${game.i18n.format('SKSK.Spell.UpkeepConcentrationLost', { name: foundry.utils.escapeHTML(item.name) })}</div>`);
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<div class="sksk-chat-card sksk-action-card">${lines.join('')}</div>` });
}

const waiting = new Map();

/**
 * Something held by Concentration ended: look (on the GM's client, a moment later) whether the caster still needs it.
 * @param {string} casterUuid
 * @param {string} [name]   The spell that ended.
 */
export function releaseConcentrationSoon(casterUuid, name = '') {
  if (!casterUuid) return;
  if (game.user.id !== game.users.activeGM?.id) return void requestGmAction('releaseConcentration', { casterUuid, name });
  const entry = waiting.get(casterUuid) ?? { names: new Set() };
  clearTimeout(entry.timer);
  if (name) entry.names.add(name);
  entry.timer = setTimeout(async () => {
    waiting.delete(casterUuid);
    const actor = await fromUuid(casterUuid);
    if (actor) await releaseConcentration(actor, [...entry.names]);
  }, DELAY);
  waiting.set(casterUuid, entry);
}
registerGmRelayAction('releaseConcentration', ({ casterUuid, name }) => releaseConcentrationSoon(casterUuid, name));

const areaName = area => area.settings?.name ?? area.payloads?.[0]?.name ?? '';

export function registerConcentrationHooks() {
  const gm = () => game.user.id === game.users.activeGM?.id;

  // What can be followed from now on.
  Hooks.on('createActiveEffect', effect => {
    if (!gm()) return;
    const { ongoing, detect } = effect.flags?.sksk ?? {};
    if (ongoing?.concentration) bind(ongoing.casterUuid, ongoing.name);
    if (detect?.concentration) bind(effect.parent?.uuid, detect.name);
  });
  Hooks.on('createRegion', region => {
    if (!gm()) return;
    const area = region.getFlag('sksk', 'area');
    if (area?.concentration) bind(area.casterUuid, areaName(area));
    const zone = heatOf(region);
    if (zone?.concentration) bind(zone.casterUuid, zone.name);
  });
  Hooks.on('updateActor', async (actor, changes) => {
    if (!gm() || !changes.flags?.sksk) return;
    if (changes.flags.sksk.spellLinks) {
      for (const link of getSpellLinks(actor).filter(link => link.concentration)) await bind(link.casterUuid, link.name);
    }
    if (changes.flags.sksk.songs) {
      for (const song of getSongs(actor)) await bind(actor.uuid, song.name);
    }
  });

  // What ends. Spell links and songs report their own end (helpers/spellLinks.mjs, helpers/songs.mjs).
  Hooks.on('updateItem', (item, changes) => {
    if (!gm() || item.type !== 'spell' || !item.actor || changes.system?.sustaining === undefined) return;
    if (changes.system.sustaining) return void bind(item.actor.uuid, item.name);
    if (spellNeedsConcentration(item.system, item.actor)) releaseConcentrationSoon(item.actor.uuid, item.name);
  });
  Hooks.on('deleteActiveEffect', effect => {
    if (!gm() || !(effect.parent instanceof Actor)) return;
    const { ongoing, detect } = effect.flags?.sksk ?? {};
    if (ongoing?.concentration) releaseConcentrationSoon(ongoing.casterUuid, ongoing.name);
    if (detect?.concentration) releaseConcentrationSoon(effect.parent.uuid, detect.name);
    if (effect.statuses.has('activeManaCore')) releaseConcentrationSoon(effect.parent.uuid);
    // Concentration itself ended: nothing is waited for any more.
    if (effect.statuses.has('concentration') && openCasts(effect.parent).length) effect.parent.unsetFlag('sksk', FLAG);
  });
  Hooks.on('deleteRegion', region => {
    if (!gm()) return;
    const area = region.getFlag('sksk', 'area');
    if (area && !area.ring && (area.concentration || area.payloads?.some(data => data.concentration))) {
      releaseConcentrationSoon(area.casterUuid, areaName(area));
    }
    const zone = heatOf(region);
    if (zone?.concentration) releaseConcentrationSoon(zone.casterUuid, zone.name);
  });
}
