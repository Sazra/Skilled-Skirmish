/**
 * Bard songs (data/spell.mjs#rules.song): a song puts its effects and after-effects on everyone who hears it and is held
 * by the bard. The bard remembers it (flag sksk.songs) and takes it back once it no longer sounds - the rules of its
 * duration are in helpers/songRules.mjs. Every effect of a song carries the flag sksk.song = {id, casterUuid, name}.
 */
import { isCombatActive } from './statusEffects.mjs';
import { releaseConcentrationSoon } from './concentration.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { applySpellEffectGroup, applyResolvedDamageEntries } from './damageApplication.mjs';
import { applyOngoing, getActorsInPlay } from './ongoing.mjs';
import { computeSpellManaCost, getSpellSchool } from './spells.mjs';
import { getActorSkillLevel } from './skills.mjs';
import { isManaBlocked } from './deathRules.mjs';
import {
  singingNeedsConcentration, songPaymentRounds, songEchoRounds, tickSong, stopSong, songStillSounds, audienceTokens,
} from './songRules.mjs';

const FLAG = 'songs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.Song.${key}`, data) : game.i18n.localize(`SKSK.Song.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;

export const getSongs = actor => actor?.getFlag('sksk', FLAG) ?? [];
const setSongs = (actor, songs) => (songs.length ? actor.setFlag('sksk', FLAG, songs) : actor.unsetFlag('sksk', FLAG));

async function card(actor, html) {
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<div class="sksk-chat-card sksk-action-card">${html}</div>` });
}

/** Whether a spell of this caster needs Concentration (bard magic does not from Singing 10 on). */
export function spellNeedsConcentration(system, actor) {
  if (!system.castingMethods?.concentration) return false;
  // Beißende Wut, Blutrausch: no Concentration while the Rasende Wut runs.
  const free = system.rules?.freeConcentrationWith;
  if (free && [...(actor?.effects ?? [])].some(effect => !effect.disabled && effect.name.startsWith(free))) return false;
  return getSpellSchool(system) !== 'bardic' || singingNeedsConcentration(getActorSkillLevel(actor, 'singing'));
}

/**
 * Whom a spell heard by many reaches: the targeted creatures, else everyone of that side on the scene. A song for the
 * allies reaches the bard as well (unless rules.excludeCaster).
 * @param {Item} item
 * @return {Actor[]}
 */
export function audienceActors(item) {
  const caster = item.actor;
  const audience = item.system.rules?.audience || 'allies';
  let actors = [...(game.user.targets ?? [])].map(token => token.actor).filter(Boolean);
  if (!actors.length) {
    const own = caster.getActiveTokens?.()[0]?.document.disposition ?? caster.prototypeToken?.disposition ?? 0;
    const tokens = [...(canvas.scene?.tokens ?? [])].filter(token => token.actor && !token.hidden);
    actors = audienceTokens(tokens, own, audience).map(token => token.actor);
  }
  if (audience === 'allies') actors.unshift(caster);
  if (item.system.rules?.excludeCaster) actors = actors.filter(actor => actor.uuid !== caster.uuid);
  return [...new Map(actors.filter(actor => !actor.statuses?.has('dead')).map(actor => [actor.uuid, actor])).values()];
}

/**
 * Sing a song (the caster's client): who hears it is taken from here, the rest is done where everyone can be written to.
 * @param {Item} item   The spell as cast.
 * @param {object} cast
 * @param {number} cast.overcharge   Überladungen of the effects.
 * @param {number} cast.paidOvercharge   Überladungen that were paid (cost and echo).
 * @param {number|null} cast.variableMana
 * @param {object[]} cast.payloads   The after-effects of the cast.
 * @return {Promise<string>}   Chat lines.
 */
export async function castSong(item, { overcharge = 0, paidOvercharge = null, variableMana = null, payloads = [] } = {}) {
  const targets = audienceActors(item);
  const data = {
    casterUuid: item.actor.uuid, itemId: item.id, overcharge, paidOvercharge: paidOvercharge ?? overcharge, variableMana,
    targetUuids: targets.map(actor => actor.uuid), variants: item.variantIndexes ?? [],
    payloads: payloads.filter(payload => payload.trigger === 'unconditional'),
  };
  if (game.user.isGM) await startSong(data);
  else if (!requestGmAction('startSong', data)) return line(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  return line(L('Heard', { names: targets.map(actor => escape(actor.name)).join(', ') }));
}

async function startSong({ casterUuid, itemId, overcharge, paidOvercharge, variableMana, targetUuids, variants, payloads }) {
  const caster = await fromUuid(casterUuid);
  const item = caster?.items.get(itemId);
  if (!item) return;
  const singing = getActorSkillLevel(caster, 'singing');
  const record = {
    id: foundry.utils.randomID(), itemId, name: item.name, active: true, paid: songPaymentRounds(singing),
    echo: songEchoRounds(item.system.rules?.songEcho, paidOvercharge, singing), overcharge: paidOvercharge, variableMana,
    concentration: spellNeedsConcentration(item.system, caster), targets: targetUuids,
  };
  // The same song starts anew; any other one stops being sung and echoes on.
  const kept = [];
  const stopped = [];
  for (const old of getSongs(caster)) {
    if (old.itemId === itemId) {
      await removeSongEffects(caster, old);
      continue;
    }
    const next = old.active ? stopSong(old) : old;
    if (old.active) stopped.push(old.itemId);
    if (songStillSounds(next, isCombatActive())) kept.push(next);
    else await removeSongEffects(caster, old);
  }
  await setSongs(caster, [...kept, record]);
  for (const id of stopped) await caster.items.get(id)?.update({ 'system.sustaining': false });
  if (!item.system.sustaining) await item.update({ 'system.sustaining': true });

  const flag = { id: record.id, casterUuid, name: item.name };
  const lines = [];
  for (const uuid of targetUuids) {
    const target = await fromUuid(uuid);
    if (!target) continue;
    // The same song of another bard does not add up.
    const same = target.effects.filter(effect => effect.getFlag('sksk', 'song')?.name === item.name);
    if (same.length) await target.deleteEmbeddedDocuments('ActiveEffect', same.map(effect => effect.id));
    lines.push(await applySpellEffectGroup(item.uuid, 'unconditional', null, target, 0, [], null, variants,
      { cauter: { overcharge }, song: flag }));
    for (const payload of payloads) await applyOngoing(target, { ...payload.data, concentration: false, song: flag });
    await shortenRunningCooldowns(target);
  }
}
registerGmRelayAction('startSong', startSong);

/** Take a song off everyone who heard it. */
async function removeSongEffects(caster, record) {
  if (record.concentration) releaseConcentrationSoon(caster.uuid, record.name);
  for (const uuid of record.targets ?? []) {
    const actor = await fromUuid(uuid);
    if (!actor) continue;
    const ids = actor.effects.filter(effect => effect.getFlag('sksk', 'song')?.id === record.id).map(effect => effect.id);
    if (!ids.length) continue;
    await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
    if (!((actor.system.songCooldownReduction ?? 0) > 0)) await restoreCooldowns(actor);
  }
}

/** Treibende Melodie: cooldowns that already run get shorter as well. */
async function shortenRunningCooldowns(actor) {
  if (!((actor.system.songCooldownReduction ?? 0) > 0)) return;
  for (const item of actor.items.filter(i => i.type === 'technique')) {
    if (item.system.active || (item.system.roundsRemaining ?? 0) <= 1 || item.getFlag('sksk', 'songCut')) continue;
    await item.update({ 'system.roundsRemaining': item.system.roundsRemaining - 1, 'flags.sksk.songCut': true });
  }
}

/** The song ended before the cooldown did: it takes its normal time again. */
async function restoreCooldowns(actor) {
  for (const item of actor.items.filter(i => i.type === 'technique' && i.getFlag('sksk', 'songCut'))) {
    const running = !item.system.active && (item.system.roundsRemaining ?? 0) > 0;
    await item.update({ ...(running ? { 'system.roundsRemaining': item.system.roundsRemaining + 1 } : {}), 'flags.sksk.-=songCut': null });
  }
}

/** The bard's turn start (GM client): pay for the songs, let the stopped ones run out. */
export async function handleSongTurnStart(actor) {
  const songs = getSongs(actor);
  if (!songs.length) return [];
  const lines = [];
  const kept = [];
  const silent = [];
  let mana = actor.system.mana.value;
  for (const song of songs) {
    const item = actor.items.get(song.itemId);
    let step = tickSong(song.active && !item?.system.sustaining ? stopSong(song) : song);
    if (step.action === 'pay') {
      const cost = item ? computeSpellManaCost(item.system, actor, song.overcharge, 0, [], song.variableMana).cost : 0;
      if (item && mana >= cost && !(cost > 0 && isManaBlocked(actor.system))) {
        mana -= cost;
        step = { record: { ...step.record, paid: songPaymentRounds(getActorSkillLevel(actor, 'singing')) }, action: 'hold' };
        lines.push(L('Paid', { name: song.name, mana: cost }));
      } else {
        silent.push(song.itemId);
        step = tickSong({ ...step.record, active: false });
        lines.push(game.i18n.format('SKSK.Spell.UpkeepAutoDeactivated', { name: song.name }));
      }
    }
    if (step.action === 'end') {
      await removeSongEffects(actor, song);
      lines.push(L('Ended', { name: song.name }));
    } else {
      kept.push(step.record);
      if (step.action === 'echo') lines.push(L('Echoes', { name: song.name }));
    }
  }
  if (mana !== actor.system.mana.value) await actor.update({ 'system.mana.value': mana });
  await setSongs(actor, kept);
  for (const id of silent) await actor.items.get(id)?.update({ 'system.sustaining': false });
  return lines;
}

/**
 * Stop the songs a filter picks. In Combat they sound on for their remaining rounds.
 * @param {Actor} caster
 * @param {(song: object) => boolean} filter
 * @param {{broken?: boolean}} [options]   broken: by a lost Concentration.
 */
async function silence(caster, filter, { broken = false } = {}) {
  const songs = getSongs(caster);
  if (!songs.some(filter)) return;
  const kept = [];
  const stopped = [];
  const lines = [];
  for (const song of songs) {
    if (!filter(song)) {
      kept.push(song);
      continue;
    }
    const next = stopSong(song, broken);
    if (song.active) stopped.push(song.itemId);
    if (songStillSounds(next, isCombatActive())) {
      kept.push(next);
      lines.push(line(L('StillSounds', { name: escape(song.name) })));
    } else {
      await removeSongEffects(caster, song);
      lines.push(line(L('Ended', { name: escape(song.name) })));
    }
  }
  await setSongs(caster, kept);
  for (const id of stopped) {
    const item = caster.items.get(id);
    if (item?.system.sustaining) await item.update({ 'system.sustaining': false });
  }
  if (lines.length) await card(caster, lines.join(''));
}

/** A caster who lost Concentration (GM client). */
export const endConcentrationSongs = caster => silence(caster, song => song.concentration, { broken: true });

/** Heard by many without being a song (Lied der Schmerzen): the button that applies the damage to all of them. */
export function renderAudienceButton(item, entries) {
  if (!entries.length) return '';
  return `<button type="button" class="sksk-apply-damage" data-action="applyToAudience" data-item-uuid="${item.uuid}"
    data-damage="${encodeURIComponent(JSON.stringify(entries))}">${L(item.system.rules.audience === 'enemies' ? 'ApplyEnemies' : 'ApplyAllies')}</button>`;
}

export async function applyToAudienceFromChat(button) {
  const item = await fromUuid(button.dataset.itemUuid);
  if (!item?.actor) return ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.ItemNotFound'));
  const targets = audienceActors(item);
  if (!targets.length) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoDefender'));
  const data = {
    casterUuid: item.actor.uuid, name: item.name, targetUuids: targets.map(actor => actor.uuid),
    entries: JSON.parse(decodeURIComponent(button.dataset.damage)),
  };
  if (game.user.isGM) return applyToAudience(data);
  if (!requestGmAction('applyToAudience', data)) ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
}

async function applyToAudience({ casterUuid, name, targetUuids, entries }) {
  const caster = await fromUuid(casterUuid);
  const lines = [];
  for (const uuid of targetUuids) {
    const target = await fromUuid(uuid);
    if (!target) continue;
    const result = await applyResolvedDamageEntries(target, caster, foundry.utils.deepClone(entries), null, null, 0, { attackKind: 'spell' });
    lines.push(...result.lines.filter(Boolean));
  }
  await card(caster, `${line(`<strong>${escape(name)}</strong>`)}${lines.join('')}`);
}
registerGmRelayAction('applyToAudience', applyToAudience);

const isDown = actor => (actor.system.life?.value ?? 0) <= 0 || actor.statuses.has('unconscious') || actor.statuses.has('dead');

export function registerSongHooks() {
  const gm = () => game.user.id === game.users.activeGM?.id;
  Hooks.on('updateItem', (item, changes) => {
    if (!gm() || item.type !== 'spell' || changes.system?.sustaining !== false || !item.actor) return;
    silence(item.actor, song => song.active && song.itemId === item.id);
  });
  // Who is knocked out sings no more.
  const check = actor => {
    if (gm() && actor && getSongs(actor).some(song => song.active) && isDown(actor)) silence(actor, song => song.active);
  };
  Hooks.on('updateActor', (actor, changes) => {
    if (changes.system?.life?.value !== undefined) check(actor);
  });
  Hooks.on('createActiveEffect', effect => {
    if (effect.parent?.documentName === 'Actor' && (effect.statuses.has('unconscious') || effect.statuses.has('dead'))) check(effect.parent);
  });
  // Without rounds nothing echoes.
  Hooks.on('deleteCombat', async () => {
    if (!gm()) return;
    for (const actor of getActorsInPlay()) {
      if (getSongs(actor).some(song => !song.active)) await silence(actor, song => !song.active, { broken: true });
    }
  });
  // Treibende Melodie: a cooldown that starts while it sounds is marked (helpers/techniqueCooldown.mjs made it shorter).
  Hooks.on('preUpdateItem', (item, changes) => {
    if (item.type !== 'technique' || !((item.actor?.system.songCooldownReduction ?? 0) > 0)) return;
    const rounds = changes.system?.roundsRemaining;
    const active = changes.system?.active ?? item.system.active;
    if (rounds > 0 && !active && (item.system.active || !item.system.roundsRemaining)) {
      foundry.utils.setProperty(changes, 'flags.sksk.songCut', true);
    }
  });
}
