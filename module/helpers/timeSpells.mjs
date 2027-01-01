/**
 * Zeitmagie: haste and slow that end or exclude each other, the effects that wait for the next turn, stopped time
 * (Zeitschild, Zeitkäfig, Momentstop), the Zeitanker, ageing and the death of old age, and what Über-Beschleunigung costs.
 * All of it is driven by the flags of the spells' effects (flags.sksk.time, frozen, anchor, initiativeShift, exertion,
 * timeImmunity) and by data/spell.mjs#rules; the rules without Foundry are in timeRules.mjs.
 */
import { getActorSkillLevel } from './skills.mjs';
import { getActorCreatureCategories } from './weaponProperties.mjs';
import { tokenCentre } from './walls.mjs';
import { metresPerUnit } from './ongoingRules.mjs';
import { tokenOf, moveToken } from './spaceSpells.mjs';
import { parseSpec, firstPointInside, pointToward } from './spaceRules.mjs';
import {
  getStatusStacks, setStatusStacks, increaseStatusStacks, isStatusImmune, isCombatActive, handleFrozenSelfTurn,
} from './statusEffects.mjs';
import { applyResolvedDamageEntries, applySpellEffectGroup } from './damageApplication.mjs';
import { applyLongevityDelta, addYearsToAge } from './longevity.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { formatRollCardHeading } from './rollCard.mjs';
import {
  resolveTimeEffect, restAgeing, frozenTurns, movementDamage, shieldShape,
} from './timeRules.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.Time.${key}`, data) : game.i18n.localize(`SKSK.Time.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;
const Dialog = () => foundry.applications.api.DialogV2;
const isActiveGm = () => game.user.id === game.users.activeGM?.id;
const DAYS_PER_YEAR = 360;

const post = (actor, title, html, extra = {}) => ChatMessage.create({
  speaker: ChatMessage.getSpeaker({ actor }),
  content: `<div class="sksk-chat-card sksk-action-card">${formatRollCardHeading(title)}${html}</div>`,
  ...extra,
});

const button = (action, data, label) => `<button type="button" class="sksk-roll-hit-eval" data-action="${action}" data-payload="${encodeURIComponent(JSON.stringify(data))}">${escape(label)}</button>`;
const payload = element => JSON.parse(decodeURIComponent(element.dataset.payload));
const pixelsPerMetre = scene => scene.grid.size / (scene.grid.distance * metresPerUnit(scene.grid.units));
const metresBetween = (scene, a, b) => Math.hypot(b.x - a.x, b.y - a.y) / pixelsPerMetre(scene);

/** The active effects of a creature with a flag of this kind (an effect that ran out counts no more). */
const flagged = (actor, key) => [...(actor?.effects ?? [])].filter(effect => effect.flags?.sksk?.[key] && !effect.duration?.expired);

/* -------------------------------------------- */
/*  Who time cannot touch                       */
/* -------------------------------------------- */

/** An endless lifespan: no ageing and no death of old age. */
export function isTimeless(actor) {
  if ((Number(actor?.system.timeless) || 0) > 0) return true;
  const categories = getActorCreatureCategories(actor);
  return categories.has('undead') || categories.has('construct');
}

/** Temporalimmunität: no effect of time magic, good or bad. */
export const isTimeImmune = actor => (Number(actor?.system.timeImmunity) || 0) > 0;

/** The line of a spell of time magic against an immune creature, or ''. */
export function timeImmuneLine(item, defender) {
  if (item.system.magicSchool !== 'time' || !isTimeImmune(defender)) return '';
  if ([...item.effects].some(effect => effect.flags?.sksk?.timeImmunity)) return '';
  return line(L('Immune', { name: escape(defender.name) }));
}

/* -------------------------------------------- */
/*  Haste and slow                              */
/* -------------------------------------------- */

const blocksConcentration = data => (data.system?.changes ?? data.changes ?? [])
  .some(change => change.key === 'system.castingMethodBlocked.concentration');

async function endHeldConcentration(actor, data) {
  if (blocksConcentration(data) && getStatusStacks(actor, 'concentration') > 0) await setStatusStacks(actor, 'concentration', 0);
}

const inCombat = actor => isCombatActive() && game.combat.combatants.some(combatant => combatant.actor?.uuid === actor.uuid);

/**
 * A speed effect of a spell on a creature: what it ends and what keeps it out, and whether it waits for the creature's
 * next turn. Some give their caster something in return (Zeitraub).
 * @param {Item} item       The spell.
 * @param {Actor} defender
 * @param {object} data     The effect about to be created.
 * @return {Promise<{create: boolean, lines: string[]}>}   create: the caller puts the effect on now.
 */
export async function applyTimeEffect(item, defender, data) {
  const time = data.flags.sksk.time;
  const running = flagged(defender, 'time').map(effect => ({ id: effect.flags.sksk.time.id, effect }));
  const { blocked, remove } = resolveTimeEffect(running, time);
  if (blocked) return { create: false, lines: [line(L('Blocked', { name: escape(defender.name), by: escape(blocked.effect.name), effect: escape(data.name) }))] };
  const ended = [...new Set(remove.filter(entry => entry.id !== time.id).map(entry => entry.effect.name))];
  if (remove.length) await defender.deleteEmbeddedDocuments('ActiveEffect', remove.map(entry => entry.effect.id));
  const lines = ended.length ? [line(L('Ended', { name: escape(defender.name), effects: escape(ended.join(', ')) }))] : [];
  if (time.casterEffect) await giveCaster(item, time.casterEffect);
  if (time.delayed && inCombat(defender)) {
    await defender.createEmbeddedDocuments('ActiveEffect', [{
      name: L('Pending', { name: data.name }), img: data.img, origin: item.uuid, flags: { sksk: { time, pendingEffect: data } },
    }]);
    lines.push(line(L('FromNextTurn', { name: escape(defender.name), effect: escape(data.name) })));
    return { create: false, lines };
  }
  await endHeldConcentration(defender, data);
  return { create: true, lines };
}

async function gift({ actorUuid, itemUuid, effectId }) {
  const actor = await fromUuid(actorUuid);
  const item = await fromUuid(itemUuid);
  const template = item?.effects.get(effectId);
  if (!actor || !template) return;
  if (isTimeImmune(actor)) return post(actor, item.name, line(L('Immune', { name: escape(actor.name) })));
  const data = template.toObject();
  delete data._id;
  data.disabled = false;
  data.origin = item.uuid;
  const { create, lines } = await applyTimeEffect(item, actor, data);
  if (create) {
    await actor.createEmbeddedDocuments('ActiveEffect', [data]);
    lines.push(line(L('Gained', { name: escape(actor.name), effect: escape(data.name) })));
  }
  if (lines.length) await post(actor, item.name, lines.join(''));
}
registerGmRelayAction('timeGift', gift);

/** Zeitraub: the caster gains what the template says, on a card of its own (the GM does it for a foreign caster). */
async function giveCaster(item, effectId) {
  if (!item.actor) return;
  const data = { actorUuid: item.actor.uuid, itemUuid: item.uuid, effectId };
  if (item.actor.isOwner) await gift(data);
  else if (!requestGmAction('timeGift', data)) ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
}

/** The button under an effect that just took hold (Verändere den Zeitpunkt). */
export function timeEffectButtons(defender, data) {
  const shift = data.flags?.sksk?.initiativeShift;
  return shift > 0 ? button('timeInitiative', { uuid: defender.uuid, max: shift }, L('ShiftButton', { max: shift })) : '';
}

/* -------------------------------------------- */
/*  Turn start                                  */
/* -------------------------------------------- */

/** Effects that wait for this turn start now. */
async function activatePending(actor) {
  const lines = [];
  for (const marker of actor.effects.filter(effect => effect.flags?.sksk?.pendingEffect)) {
    const data = foundry.utils.deepClone(marker.flags.sksk.pendingEffect);
    await marker.delete();
    await actor.createEmbeddedDocuments('ActiveEffect', [data]);
    await endHeldConcentration(actor, data);
    lines.push(line(L('Gained', { name: escape(actor.name), effect: escape(data.name) })));
  }
  return lines;
}

/** Whether time stands still for the creature (Zeitschild, Zeitkäfig). */
export const isFrozen = actor => flagged(actor, 'frozen').length > 0;

/**
 * What happens before anything else of a turn: effects that have run out, effects that waited, and stopped time.
 * @return {Promise<{lines: string[], frozen: boolean}>}
 */
export async function handleTimeTurnStart(actor) {
  await sweepTime([actor]);
  const lines = await activatePending(actor);
  if (!isFrozen(actor)) return { lines, frozen: false };
  await actor.update({ 'system.actionPoints.value': 0, 'system.reactionPoints.value': 0 }, { skskNoUse: true });
  lines.push(line(L('Frozen', { name: escape(actor.name) })));
  return { lines, frozen: true };
}

/* -------------------------------------------- */
/*  Zeitkäfig: what happens waits               */
/* -------------------------------------------- */

const cageOf = actor => flagged(actor, 'frozen').find(effect => effect.flags.sksk.frozen.queue) ?? null;

/**
 * Keep something for the end of a Zeitkäfig. Returns the chat line, or '' if the creature is in none.
 * @param {Actor} actor
 * @param {{kind: string}} entry   damage, life, status or spell
 */
export async function queueForCage(actor, entry) {
  const cage = cageOf(actor);
  if (!cage) return '';
  await cage.setFlag('sksk', 'queue', [...(cage.flags.sksk.queue ?? []), entry]);
  return line(L('Caged', { name: escape(actor.name) }));
}

/** The Zeitkäfig is gone: everything kept happens now (the effect was already deleted, so nothing is kept again). */
async function releaseCage(actor, queue) {
  if (!queue.length) return;
  const lines = [line(L('Released', { name: escape(actor.name) }))];
  for (const entry of queue) {
    if (entry.kind === 'damage') {
      const attacker = entry.attackerUuid ? await fromUuid(entry.attackerUuid) : null;
      const result = await applyResolvedDamageEntries(actor, attacker, entry.entries, entry.killSkillKey, entry.technique, entry.wounds, entry.options);
      lines.push(...result.lines);
    } else if (entry.kind === 'life') {
      const { applyLifeChange } = await import('./statusEffects.mjs');
      await applyLifeChange(actor, entry.delta);
      lines.push(line(L(entry.delta > 0 ? 'KeptHeal' : 'KeptDamage', { amount: Math.abs(entry.delta) })));
    } else if (entry.kind === 'status') {
      await increaseStatusStacks(actor, entry.id, entry.stacks);
      lines.push(line(L('KeptStatus', { status: escape(entry.id), stacks: entry.stacks })));
    } else if (entry.kind === 'spell') {
      lines.push(await applySpellEffectGroup(entry.args[0], entry.args[1], entry.args[2], actor, ...entry.args.slice(3)));
    }
  }
  await post(actor, L('CageTitle'), lines.join(''));
}

/* -------------------------------------------- */
/*  Zeitanker                                   */
/* -------------------------------------------- */

const ANCHOR_IGNORES = ['concentration', 'activeManaCore'];
const statusEffectsOf = actor => actor.effects.filter(effect => effect.statuses.size && !effect.flags?.sksk?.anchor
  && ![...effect.statuses].some(id => ANCHOR_IGNORES.includes(id)));

async function takeSnapshot(effect, actor) {
  await effect.setFlag('sksk', 'snapshot', {
    life: actor.system.life.value, negativeLife: actor.system.negativeLife.value, mana: actor.system.mana.value,
    effects: statusEffectsOf(actor).map(status => status.toObject()),
  });
}

/** The creature becomes what it was when the anchor was cast, dead or not. */
async function restoreSnapshot(actor, snapshot) {
  const now = statusEffectsOf(actor).map(effect => effect.id);
  if (now.length) await actor.deleteEmbeddedDocuments('ActiveEffect', now);
  if (snapshot.effects.length) await actor.createEmbeddedDocuments('ActiveEffect', snapshot.effects, { keepId: true });
  await actor.update({
    'system.life.value': snapshot.life, 'system.negativeLife.value': snapshot.negativeLife, 'system.mana.value': snapshot.mana,
  });
  for (const combatant of game.combat?.combatants ?? []) {
    if (combatant.actor?.uuid === actor.uuid && combatant.defeated && snapshot.life > 0) await combatant.update({ defeated: false });
  }
  await post(actor, L('AnchorTitle'), line(L('Restored', { name: escape(actor.name) })));
}

/* -------------------------------------------- */
/*  What runs out                               */
/* -------------------------------------------- */

const handled = new Set();

/** A Zeitanker or Zeitkäfig whose duration is over does its work (GM). */
async function sweepTime(actors) {
  if (!isActiveGm()) return;
  for (const actor of actors) {
    for (const effect of [...actor.effects]) {
      const flags = effect.flags?.sksk;
      if (!(flags?.snapshot || flags?.frozen?.queue) || !effect.duration?.expired || handled.has(effect.uuid)) continue;
      handled.add(effect.uuid);
      const snapshot = flags.snapshot;
      // Deleting a Zeitkäfig releases it (the delete hook).
      await effect.delete();
      if (snapshot) await restoreSnapshot(actor, snapshot);
    }
  }
}

const actorsInPlay = () => {
  const actors = new Set(game.actors.contents);
  for (const scene of game.scenes) for (const token of scene.tokens) if (token.actor) actors.add(token.actor);
  return [...actors];
};

/* -------------------------------------------- */
/*  Ageing                                      */
/* -------------------------------------------- */

/** An after-effect that ages (rules.ageYears): the years come off the Lifetime and onto the age. */
async function age(effect, actor) {
  const years = effect.flags.sksk.ongoing.ageYears;
  const longevity = actor.system.longevity;
  let days = 0;
  let dies = null;
  if (longevity?.initialized) {
    days = Math.min(longevity.days ?? 0, years * DAYS_PER_YEAR);
    dies = (longevity.days ?? 0) < years * DAYS_PER_YEAR;
    await applyLongevityDelta(actor, -years * DAYS_PER_YEAR);
  } else {
    const aged = addYearsToAge(actor.system.age, years);
    if (aged !== null) await actor.update({ 'system.age': aged });
  }
  await effect.setFlag('sksk', 'aged', { years, days });
  let html = line(L('Aged', { name: escape(actor.name), years }));
  if (dies === null) html += line(L('LifespanUnknown'));
  if (dies !== false) html += button('timeKill', { uuids: [actor.uuid] }, L('DieOfAge', { name: actor.name }));
  await post(actor, effect.name, html);
}

/** The curse was lifted: the years come back, on both counts. */
async function rejuvenate(actor, { years, days }) {
  if (actor.system.longevity?.initialized && days > 0) await applyLongevityDelta(actor, days);
  const aged = addYearsToAge(actor.system.age, -years);
  if (aged !== null) await actor.update({ 'system.age': aged });
  await post(actor, L('AgeTitle'), line(L('Younger', { name: escape(actor.name), years })));
}

/* -------------------------------------------- */
/*  Card buttons of a cast                      */
/* -------------------------------------------- */

const firstTargets = () => [...(game.user.targets ?? [])].map(token => token.actor?.uuid).filter(Boolean);

/**
 * What a cast of time magic does or offers beyond its effects.
 * @return {Promise<string>}
 */
export async function timeCastParts(item, { overcharge = 0 } = {}) {
  const rules = item.system.rules ?? {};
  const actor = item.actor;
  let html = '';
  if (rules.timeKill === 'target') {
    html += button('timeKill', { uuids: firstTargets() }, L('Dust'));
    if (rules.timeBackfire) html += button('timeKill', { uuids: [actor.uuid] }, L('Interrupted'));
  } else if (rules.timeKill) {
    const radius = parseSpec(rules.timeKill).radius ?? 0;
    html += button('timeKill', { casterUuid: actor.uuid, radius }, L('DustAll', { radius }));
  }
  if (rules.timeRest) html += button('timeRest', { casterUuid: actor.uuid }, L('Rest'));
  if (rules.timeShield) html += button('timeShield', { spellUuid: item.uuid }, L('PlaceShield'));
  if (rules.momentStop) html += await stopTime(item, overcharge);
  return html;
}

/* -------------------------------------------- */
/*  Death of old age                            */
/* -------------------------------------------- */

async function crumble(actor) {
  if (isTimeless(actor) || isTimeImmune(actor)) return line(L('Immune', { name: escape(actor.name) }));
  const { lines } = await applyResolvedDamageEntries(actor, null, [{ damageType: 'kill', amount: 1, school: 'time' }]);
  return line(L('Crumbles', { name: escape(actor.name) })) + lines.join('');
}

export async function timeKillFromChat(element) {
  if (!game.user.isGM) return ui.notifications.warn(L('GmOnly'));
  const data = payload(element);
  let actors = [];
  if (data.radius !== undefined) {
    const caster = await fromUuid(data.casterUuid);
    const own = tokenOf(caster);
    if (!own) return ui.notifications.warn(game.i18n.localize('SKSK.Space.NoToken'));
    const scene = own.parent;
    actors = scene.tokens.filter(token => token.actor && token !== own
      && metresBetween(scene, tokenCentre(own), tokenCentre(token)) <= data.radius + 0.5).map(token => token.actor);
  } else {
    const uuids = data.uuids?.length ? data.uuids : firstTargets();
    actors = (await Promise.all(uuids.map(uuid => fromUuid(uuid)))).filter(Boolean);
  }
  if (!actors.length) return ui.notifications.warn(L('NoTarget'));
  let html = '';
  for (const actor of actors) html += await crumble(actor);
  return post(null, L('DustTitle'), html);
}

/* -------------------------------------------- */
/*  Initiative                                  */
/* -------------------------------------------- */

/** Move a creature in the order; if that would take its turn from it, it acts at once. */
async function shiftInitiative({ uuid, delta }) {
  const combat = game.combat;
  const combatant = combat?.combatants.find(entry => entry.actor?.uuid === uuid);
  if (!combatant || combatant.initiative === null) return ui.notifications.warn(L('NotInCombat'));
  const current = combat.combatant?.id;
  const waiting = combat.turns.findIndex(entry => entry.id === combatant.id) > combat.turn;
  await combatant.update({ initiative: combatant.initiative + delta });
  const keep = combat.turns.findIndex(entry => entry.id === current);
  if (keep >= 0 && keep !== combat.turn) await combat.update({ turn: keep }, { skskKeepTurn: true });
  const lost = waiting && combat.turns.findIndex(entry => entry.id === combatant.id) < combat.turn;
  const actor = combatant.actor;
  // The shift is used up: the marker of the spell goes.
  const markers = actor.effects.filter(effect => effect.flags?.sksk?.initiativeShift).map(effect => effect.id);
  if (markers.length) await actor.deleteEmbeddedDocuments('ActiveEffect', markers);
  await post(actor, L('ShiftTitle'), line(L('Shifted', { name: escape(actor.name), delta: delta > 0 ? `+${delta}` : delta }))
    + (lost ? line(L('ActsNow', { name: escape(actor.name) })) : ''));
  if (lost) {
    const { handleCombatTurnStart } = await import('./statusEffects.mjs');
    await handleCombatTurnStart(actor, combat.round);
  }
}
registerGmRelayAction('timeShift', shiftInitiative);

export async function timeInitiativeFromChat(element) {
  const { uuid, max } = payload(element);
  const delta = await Dialog().prompt({
    window: { title: L('ShiftTitle') },
    content: `<div class="form-group"><label>${L('ShiftPrompt', { max })}</label><input type="number" name="delta" min="-${max}" max="${max}" step="1" value="0" autofocus></div>`,
    ok: { callback: (event, ok) => Math.max(-max, Math.min(max, Math.round(Number(ok.form.elements.delta.value) || 0))) },
    rejectClose: false,
  });
  if (!delta) return;
  if (game.user.isGM) return shiftInitiative({ uuid, delta });
  if (!requestGmAction('timeShift', { uuid, delta })) ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
}

/* -------------------------------------------- */
/*  Zeitige Rast                                */
/* -------------------------------------------- */

/** The Erholungspause of a Zeitige Rast, and what the hours it costs do to the creature. */
async function timeRest({ uuid }) {
  const actor = await fromUuid(uuid);
  if (!actor) return;
  if (isTimeImmune(actor)) return post(actor, L('RestTitle'), line(L('Immune', { name: escape(actor.name) })));
  const state = actor.getFlag('sksk', 'timeRest') ?? {};
  const uses = state.uses ?? 0;
  const aged = state.aged ?? 0;
  const hours = restAgeing(uses);
  const since = state.lastRest !== undefined ? Math.max(0, (game.time.worldTime - state.lastRest) / 3600) : 0;
  const awake = since + aged + hours;
  const days = Math.max(state.days ?? 0, Math.floor(awake / 24));
  const newDays = days - (state.days ?? 0);
  const { applyRest } = await import('./rest.mjs');
  await applyRest(actor, { segments: 2, isBreak: true, magical: true });
  const lines = [line(L('RestAged', { name: escape(actor.name), hours }))];
  const lifeDays = Math.floor((aged + hours) / 24) - Math.floor(aged / 24);
  if (lifeDays > 0 && actor.system.longevity?.initialized) await applyLongevityDelta(actor, -lifeDays);
  await actor.setFlag('sksk', 'timeRest', { ...state, uses: uses + 1, aged: aged + hours, days });
  if (newDays > 0) {
    if (isStatusImmune(actor, 'exhaustion')) lines.push(await wither(actor, newDays * Math.max(1, actor.system.resources?.level?.value ?? 1)));
    else {
      await increaseStatusStacks(actor, 'exhaustion', newDays);
      lines.push(line(L('RestExhaustion', { stacks: newDays })));
    }
  }
  await post(actor, L('RestTitle'), lines.join(''));
}
registerGmRelayAction('timeRest', timeRest);

const witherChange = amount => [{ key: 'system.life.bonus', type: 'add', value: String(-amount), phase: 'initial', priority: 20 }];

/** A creature without Exhaustion loses maximum Life instead. */
async function wither(actor, amount) {
  const effect = actor.effects.find(entry => entry.flags?.sksk?.wither);
  const total = (effect?.flags.sksk.wither ?? 0) + amount;
  if (effect) await effect.update({ 'flags.sksk.wither': total, 'system.changes': witherChange(total) });
  else await actor.createEmbeddedDocuments('ActiveEffect', [{ name: L('Withered'), img: 'icons/svg/aging.svg', flags: { sksk: { wither: total } }, system: { changes: witherChange(total) } }]);
  return line(L('RestWithered', { amount }));
}

/** An Anpassungspause or longer (helpers/rest.mjs): the count starts anew and withered Life comes back in part. */
export async function restTimeEffects(actor, tier) {
  if (tier !== 'anpassung' && tier !== 'genesung') return [];
  await actor.setFlag('sksk', 'timeRest', { uses: 0, aged: 0, days: 0, lastRest: game.time.worldTime });
  const effect = actor.effects.find(entry => entry.flags?.sksk?.wither);
  if (!effect) return [];
  const healed = Math.max(1, Math.floor((actor.system.resources?.level?.value ?? 1) / 2));
  const left = effect.flags.sksk.wither - healed;
  if (left > 0) await effect.update({ 'flags.sksk.wither': left, 'system.changes': witherChange(left) });
  else await effect.delete();
  return [L('WitherHealed', { amount: Math.min(healed, effect.flags.sksk?.wither ?? healed) })];
}

export async function timeRestFromChat(element) {
  const { casterUuid } = payload(element);
  const uuid = firstTargets()[0] ?? casterUuid;
  const actor = await fromUuid(uuid);
  if (actor?.isOwner) return timeRest({ uuid });
  if (!requestGmAction('timeRest', { uuid })) ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
}

/* -------------------------------------------- */
/*  Zeitschild                                  */
/* -------------------------------------------- */

const shieldsOf = scene => scene?.regions.filter(region => region.getFlag('sksk', 'area')?.timeShield) ?? [];

export async function timeShieldFromChat(element) {
  const { spellUuid } = payload(element);
  const spell = await fromUuid(spellUuid);
  const actor = spell?.actor;
  if (!actor?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const own = tokenOf(actor);
  if (!own) return ui.notifications.warn(game.i18n.localize('SKSK.Space.NoToken'));
  ui.notifications.info(L('ShieldDirection'));
  const marker = await canvas.regions.placeRegion({
    name: spell.name, color: game.user.color?.css ?? '#88ccff', shapes: [{ type: 'circle', x: 0, y: 0, radius: canvas.scene.grid.size / 4 }],
  }, { create: false });
  const toward = marker?.shapes?.[0];
  if (!toward) return;
  const scene = own.parent;
  const spec = parseSpec(spell.system.rules.timeShield);
  const data = {
    sceneId: scene.id,
    region: { shapes: [shieldShape(tokenCentre(own), toward, spec, pixelsPerMetre(scene))], color: '#88ccff' },
    payloads: [],
    area: { casterUuid: actor.uuid, name: spell.name, rounds: spec.rounds ?? 5, timeShield: true, inside: [], modes: {}, modeList: [], aura: [] },
  };
  const { sendArea } = await import('./spellArea.mjs');
  await sendArea(data);
}

/** Creatures whose hold is being put on or taken off: a movement and its correction ask twice. */
const holding = new Set();

/** Who stands in a Zeitschild stands still (GM). */
async function syncShields(scene) {
  if (!scene || !isActiveGm()) return;
  const shields = shieldsOf(scene);
  for (const token of scene.tokens) {
    const actor = token.actor;
    if (!actor || holding.has(actor.uuid)) continue;
    const inside = shields.some(region => token.testInsideRegion(region));
    const held = actor.effects.filter(effect => effect.flags?.sksk?.frozen?.shield).map(effect => effect.id);
    const hold = inside && !held.length && !isTimeImmune(actor);
    if (!hold && (inside || !held.length)) continue;
    holding.add(actor.uuid);
    try {
      if (hold) await actor.createEmbeddedDocuments('ActiveEffect', [{ name: L('InShield'), img: 'icons/magic/time/clock-stopwatch-white-blue.webp', flags: { sksk: { frozen: { shield: true } } } }]);
      else await actor.deleteEmbeddedDocuments('ActiveEffect', held);
    } finally {
      holding.delete(actor.uuid);
    }
  }
}

/** Where a movement into a Zeitschild ends: just inside it. Null if it meets none. */
function caughtAt(token, from, to) {
  const scene = token.parent;
  const elevation = token._source.elevation ?? 0;
  for (const region of shieldsOf(scene)) {
    if (region.testPoint({ ...from, elevation })) continue;
    const at = firstPointInside(from, to, point => region.testPoint({ ...point, elevation }), scene.grid.size / 4);
    if (!at) continue;
    const inner = pointToward(at, to, scene.grid.size / 2);
    return region.testPoint({ ...inner, elevation }) ? inner : at;
  }
  return null;
}

/** Ranged and spell attacks stick in a Zeitschild on their way. */
export function timeShieldBlocks(attacker, defender, damageDice) {
  if (!damageDice?.some(die => die.ranged || die.school)) return null;
  const from = tokenOf(attacker);
  const to = tokenOf(defender);
  if (!from || !to) return null;
  const scene = from.parent;
  const elevation = from._source.elevation ?? 0;
  const region = shieldsOf(scene).find(shield => !shield.testPoint({ ...tokenCentre(from), elevation })
    && firstPointInside(tokenCentre(from), tokenCentre(to), point => shield.testPoint({ ...point, elevation }), scene.grid.size / 4));
  return region ? line(L('StuckInShield', { name: escape(region.name) })) : null;
}

/* -------------------------------------------- */
/*  Momentstop                                  */
/* -------------------------------------------- */

const momentOf = actor => actor?.effects.find(effect => effect.flags?.sksk?.momentstop) ?? null;

const momentButton = actor => button('momentStep', { uuid: actor.uuid }, L('NextTurn'))
  + button('momentEnd', { uuid: actor.uuid }, L('EndStop'));

async function stopTime(item, overcharge) {
  const actor = item.actor;
  const roll = await new Roll('1d4').evaluate();
  const turns = frozenTurns(roll.total, getActorSkillLevel(actor, item.system.magicSchool), overcharge);
  const token = tokenOf(actor);
  const old = momentOf(actor);
  if (old) await old.delete();
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: L('Stopped', { turns }), img: item.img, origin: item.uuid,
    flags: { sksk: { momentstop: { left: turns, sceneId: token?.parent.id ?? null, origin: token ? tokenCentre(token) : null, metres: 500 } } },
  }]);
  return await roll.render() + line(L('StoppedLine', { name: escape(actor.name), turns })) + momentButton(actor);
}

async function endStop(actor, reason) {
  const effect = momentOf(actor);
  if (!effect) return;
  await effect.delete();
  await post(actor, L('StopTitle'), line(L(reason, { name: escape(actor.name) })));
}

export async function momentStepFromChat(element) {
  const actor = await fromUuid(payload(element).uuid);
  if (!actor?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const effect = momentOf(actor);
  if (!effect) return ui.notifications.warn(L('TimeRuns'));
  const stop = effect.flags.sksk.momentstop;
  const left = stop.left - 1;
  await effect.update({ name: L('Stopped', { turns: left }), 'flags.sksk.momentstop.left': left });
  await handleFrozenSelfTurn(actor, L('FrozenTurn', { left }), left > 0 ? momentButton(actor) : line(L('LastTurn')) + button('momentEnd', { uuid: actor.uuid }, L('EndStop')));
}

export async function momentEndFromChat(element) {
  const actor = await fromUuid(payload(element).uuid);
  if (actor?.isOwner) await endStop(actor, 'TimeFlows');
}

/** An attack, or a spell on someone else, ends the stopped time (helpers/spellLinks.mjs#noteBreak). */
export async function noteMomentBreak(actor, kind) {
  if (!momentOf(actor)) return;
  const others = [...(game.user.targets ?? [])].some(token => token.actor && token.actor.uuid !== actor.uuid);
  if (kind === 'attack' || (kind === 'spell' && others)) await endStop(actor, 'TimeFlows');
}

/* -------------------------------------------- */
/*  Über-Beschleunigung                         */
/* -------------------------------------------- */

const exertionOf = actor => flagged(actor, 'exertion')[0]?.flags.sksk.exertion ?? null;

async function strain(actor, amount, why) {
  if (!(amount > 0)) return;
  const { lines } = await applyResolvedDamageEntries(actor, null, [{ damageType: 'aether', amount }]);
  await post(actor, L('ExertionTitle'), line(L(why, { name: escape(actor.name), amount })) + lines.join(''));
}

/** Who dies under it explodes. */
async function offerExplosion(actor, exertion) {
  const radius = exertion.radius * Math.max(1, actor.system.resources?.level?.value ?? 1);
  const amount = actor.system.life.max;
  await post(actor, L('ExplosionTitle'), line(L('Explosion', { name: escape(actor.name), radius, amount }))
    + button('hasteExplosion', { uuid: actor.uuid, radius, amount }, L('Explode')));
}

export async function hasteExplosionFromChat(element) {
  if (!game.user.isGM) return ui.notifications.warn(L('GmOnly'));
  const { uuid, radius, amount } = payload(element);
  const actor = await fromUuid(uuid);
  const own = tokenOf(actor);
  if (!own) return ui.notifications.warn(game.i18n.localize('SKSK.Space.NoToken'));
  const scene = own.parent;
  let html = '';
  for (const token of scene.tokens) {
    if (!token.actor || token === own || metresBetween(scene, tokenCentre(own), tokenCentre(token)) > radius + 0.5) continue;
    const { lines } = await applyResolvedDamageEntries(token.actor, null, [{ damageType: 'aether', amount }]);
    html += line(`<strong>${escape(token.actor.name)}</strong>`) + lines.join('');
  }
  await post(actor, L('ExplosionTitle'), (html || line(L('NoTarget'))) + line(L('Radiation', { radius })));
}

/* -------------------------------------------- */
/*  Temporalimmunität                           */
/* -------------------------------------------- */

const timeSpellEffect = (effect) => {
  if (!effect.origin) return false;
  try {
    const source = fromUuidSync(effect.origin);
    const item = source?.documentName === 'Item' ? source : source?.parent;
    return item?.type === 'spell' && item.system.magicSchool === 'time';
  } catch (error) {
    return false;
  }
};

/** Casting it ends the effects of time magic already there, an Alterung included. */
async function shedTimeEffects(actor, own) {
  const ids = actor.effects.filter(effect => effect.id !== own.id
    && (effect.flags?.sksk?.time || effect.flags?.sksk?.frozen || effect.flags?.sksk?.snapshot || timeSpellEffect(effect))).map(effect => effect.id);
  if (ids.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
}

/* -------------------------------------------- */
/*  Hooks                                       */
/* -------------------------------------------- */

export function registerTimeHooks() {
  const actorOf = effect => (effect.parent?.documentName === 'Actor' ? effect.parent : null);

  Hooks.on('createActiveEffect', async (effect) => {
    const actor = actorOf(effect);
    if (!actor || !isActiveGm()) return;
    const flags = effect.flags?.sksk ?? {};
    if (flags.anchor && !flags.snapshot) await takeSnapshot(effect, actor);
    if (flags.ongoing?.ageYears && !flags.aged) await age(effect, actor);
    if (flags.timeImmunity) await shedTimeEffects(actor, effect);
    const exertion = effect.statuses.has('dead') ? exertionOf(actor) : null;
    if (exertion?.radius > 0) await offerExplosion(actor, exertion);
  });

  Hooks.on('deleteActiveEffect', async (effect) => {
    const actor = actorOf(effect);
    if (!actor || !isActiveGm()) return;
    const flags = effect.flags?.sksk ?? {};
    if (flags.aged) await rejuvenate(actor, flags.aged);
    if (flags.frozen?.queue) await releaseCage(actor, flags.queue ?? []);
  });

  Hooks.on('updateActiveEffect', (effect) => {
    const actor = actorOf(effect);
    if (actor && effect.duration?.expired) sweepTime([actor]);
  });
  Hooks.on('updateWorldTime', () => sweepTime(actorsInPlay()));

  // Über-Beschleunigung: every Action Point spent and every movement in a Combat hurts.
  Hooks.on('preUpdateActor', (actor, changes, options) => {
    const next = changes.system?.actionPoints?.value;
    if (next === undefined || options.skskNoUse || !isCombatActive() || !exertionOf(actor)) return;
    const spent = actor.system.actionPoints.value - next;
    if (spent > 0) options.skskExerted = spent;
  });
  Hooks.on('updateActor', (actor, changes, options, userId) => {
    if (game.user.id !== userId || !options.skskExerted) return;
    strain(actor, options.skskExerted * exertionOf(actor)?.ap, 'StrainAction');
  });

  Hooks.on('preUpdateToken', (token, changes, options, userId) => {
    if (!(('x' in changes) || ('y' in changes)) || !token.actor || options.skskTeleport) return;
    const from = tokenCentre(token);
    const to = tokenCentre(token, { x: changes.x ?? token._source.x, y: changes.y ?? token._source.y });
    if (isFrozen(token.actor) && !game.users.get(userId)?.isGM) {
      ui.notifications.warn(L('CannotMove', { name: token.name }));
      return false;
    }
    // A movement that runs into a Zeitschild ends there (the token is set back below).
    const caught = !isTimeImmune(token.actor) ? caughtAt(token, from, to) : null;
    if (caught) options.skskCaughtAt = caught;
    if (isCombatActive() && exertionOf(token.actor)) options.skskStrainMetres = metresBetween(token.parent, from, caught ?? to);
  });

  Hooks.on('updateToken', async (token, changes, options, userId) => {
    if (!(('x' in changes) || ('y' in changes)) || !token.actor) return;
    if (game.user.id === userId && options.skskCaughtAt) await moveToken(token, options.skskCaughtAt);
    if (game.user.id === userId && options.skskStrainMetres) {
      await strain(token.actor, movementDamage(options.skskStrainMetres), 'StrainMovement');
    }
    if (!isActiveGm()) return;
    const stop = momentOf(token.actor)?.flags.sksk.momentstop;
    if (stop?.origin && stop.sceneId === token.parent.id && metresBetween(token.parent, stop.origin, tokenCentre(token)) > stop.metres) {
      await endStop(token.actor, 'TooFarGone');
    }
    await syncShields(token.parent);
  });

  const isShield = region => !!region.getFlag('sksk', 'area')?.timeShield;
  Hooks.on('createRegion', region => isShield(region) && syncShields(region.parent));
  Hooks.on('deleteRegion', region => isShield(region) && syncShields(region.parent));
}
