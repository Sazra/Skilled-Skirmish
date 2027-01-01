/**
 * What the spells of Light magic do beyond their cast: sensing creatures (Erkenne ...), the charges of Schwächendes
 * Licht, the chains of the Himmelskettensiegel and Heiliger Hammer's Life dice.
 */
import { durationFromText } from './divinationRules.mjs';
import { compassDirection, lifeDiceFormula } from './lightRules.mjs';
import { getSpellSchool } from './spells.mjs';
import { getActorCreatureCategories } from './weaponProperties.mjs';
import { getEffectiveClassLife } from './religion.mjs';
import { getActorsInPlay } from './ongoing.mjs';
import { getStatusStacks, payManaCost } from './statusEffects.mjs';
import { registerGmRelayAction, requestGmAction } from './gmRelay.mjs';
import { registerPendingSaveKind, offerPendingSave } from './pendingSaves.mjs';
import { recommendSaveMode, saveScore, automaticRollMode } from './rollRecommendation.mjs';
import { evaluateD20WithMode, chooseGenericRollMode } from './criticalRolls.mjs';
import { getActorSkillLevel } from './skills.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.Light.${key}`, data) : game.i18n.localize(`SKSK.Light.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;
const card = html => `<div class="sksk-chat-card sksk-action-card">${html}</div>`;
const post = (actor, html, extra = {}) => ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: card(html), ...extra });
const button = (action, data, label) => `<button type="button" class="sksk-roll-hit-eval" data-action="${action}" data-spell="${encodeURIComponent(JSON.stringify(data))}">${label}</button>`;
const decode = element => JSON.parse(decodeURIComponent(element.dataset.spell));

/* ---------------------------------------- Erkenne ... ---------------------------------------- */

const detections = actor => [...(actor?.effects ?? [])].filter(effect => effect.flags?.sksk?.detect && !effect.disabled && !effect.duration?.expired);

/** The token of a creature on its Scene. */
function tokenOf(actor) {
  if (actor.token) return actor.token;
  const viewed = canvas.scene?.tokens.find(token => token.actor?.uuid === actor.uuid);
  return viewed ?? game.scenes.active?.tokens.find(token => token.actor?.uuid === actor.uuid) ?? null;
}

const centre = token => ({
  x: token._source.x + token.width * token.parent.grid.size / 2,
  y: token._source.y + token.height * token.parent.grid.size / 2,
});

/** Whether a wall of the Scene stands between two points (only known for the Scene on screen). */
function blocked(scene, from, to) {
  if (canvas.scene?.id !== scene.id) return false;
  return !!CONFIG.Canvas.polygonBackends.sight.testCollision(from, to, { type: 'sight', mode: 'any' });
}

/** The schools of the spells whose effects are on a creature. */
function magicSchools(actor) {
  const schools = new Set();
  for (const effect of actor.effects) {
    if (effect.disabled || !effect.origin) continue;
    const origin = fromUuidSync(effect.origin);
    if (origin?.type !== 'spell') continue;
    const school = getSpellSchool(origin.system);
    const label = CONFIG.SKSK.simpleMagicSchools?.[school] ?? CONFIG.SKSK.advancedMagicSchools?.[school];
    schools.add(label ? game.i18n.localize(label) : origin.name);
  }
  return [...schools];
}

/**
 * What a scan finds within the radius, with its direction and distance: every creature of one of the categories
 * ("fey,demon"), or - category "magic" - every creature with the effect of a spell.
 */
function scan(caster, data) {
  const own = tokenOf(caster);
  if (!own) return null;
  const scene = own.parent;
  const origin = centre(own);
  const scale = scene.grid.distance / scene.grid.size;
  const found = [];
  const wanted = String(data.category).split(',').map(key => key.trim());
  for (const token of scene.tokens) {
    if (!token.actor || token.id === own.id) continue;
    const schools = data.category === 'magic' ? magicSchools(token.actor) : [];
    if (data.category === 'magic' ? !schools.length : !wanted.some(key => getActorCreatureCategories(token.actor).has(key))) continue;
    const point = centre(token);
    const metres = Math.hypot(point.x - origin.x, point.y - origin.y) * scale;
    if (metres > data.radius + 0.5) continue;
    found.push({
      name: token.name, direction: compassDirection(point.x - origin.x, point.y - origin.y), hidden: token.hidden,
      metres: Math.round(metres), schools,
      hostile: token.disposition * own.disposition < 0, blocked: blocked(scene, origin, point),
    });
  }
  return found;
}

/** The scan of a running detection: directions for the caster, names for the GM (the GM does it). */
async function runDetection({ casterUuid, effectId }) {
  const caster = await fromUuid(casterUuid);
  const data = caster?.effects.get(effectId)?.flags?.sksk?.detect;
  if (!data) return;
  const found = scan(caster, data);
  if (!found) return ui.notifications.warn(L('NoToken', { name: caster.name }));
  // Without the extra Mana walls hide the creatures; hidden tokens are only named to the GM.
  const sensed = found.filter(entry => !entry.hidden && (data.walls || !entry.blocked));
  const directions = [...new Set(sensed.map(entry => entry.direction))];
  const hostileMark = entry => (data.hostile && entry.hostile ? ` <strong>(${L('Hostile')})</strong>` : '');
  const aura = entry => (entry.schools?.length ? `: ${entry.schools.map(escape).join(', ')}` : '');
  // With the distance (or an aura) every creature has its line, else one line per direction.
  const lines = data.distance || data.category === 'magic'
    ? sensed.map(entry => line(`${L(`Direction.${entry.direction}`)}${data.distance ? `, ${entry.metres} m` : ''}${aura(entry)}${hostileMark(entry)}`))
    : directions.map(direction => line(`${L(`Direction.${direction}`)}${hostileMark({ hostile: sensed.some(entry => entry.direction === direction && entry.hostile) })}`));
  const players = game.users.filter(user => user.isGM || caster.testUserPermission(user, 'OWNER')).map(user => user.id);
  await post(caster, line(`<strong>${escape(data.name)}</strong>: ${lines.length ? L('Sensed') : L('Nothing')}`) + lines.join(''), { whisper: players });
  if (!found.length) return;
  const notes = entry => [data.hostile && entry.hostile ? L('Hostile') : '', entry.blocked ? L(data.walls ? 'BehindWallSensed' : 'BehindWall') : '', entry.hidden ? L('HiddenToken') : '']
    .filter(Boolean).join(', ');
  await post(caster, line(`<strong>${escape(data.name)}</strong> (${L('ForGm')})`)
    + found.map(entry => line(`${escape(entry.name)}: ${L(`Direction.${entry.direction}`)}${data.distance ? `, ${entry.metres} m` : ''}${entry.schools?.length ? ` [${entry.schools.map(escape).join(', ')}]` : ''}${notes(entry) ? ` (${notes(entry)})` : ''}`)).join('')
    + (data.walls ? line(L('WallMaterials')) : ''), { whisper: ChatMessage.getWhisperRecipients('GM').map(user => user.id) });
}
registerGmRelayAction('lightDetect', runDetection);

function requestDetection(caster, effectId) {
  const data = { casterUuid: caster.uuid, effectId };
  if (game.user.isGM) return runDetection(data);
  if (!requestGmAction('lightDetect', data)) ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
}

/** The cast of an "Erkenne ..." spell: note what is sensed on the caster and look around once. */
export async function startDetection(item) {
  const caster = item.actor;
  const rules = item.system.rules ?? {};
  const old = detections(caster).filter(effect => effect.origin === item.uuid).map(effect => effect.id);
  if (old.length) await caster.deleteEmbeddedDocuments('ActiveEffect', old);
  const [effect] = await caster.createEmbeddedDocuments('ActiveEffect', [{
    name: item.name, img: item.img, origin: item.uuid, duration: { value: 10, units: 'minutes', ...durationFromText(item.system.duration) },
    flags: { sksk: { marker: true, detect: {
      name: item.name, category: rules.detect, hostile: !!rules.detectHostile, walls: !!rules.detectWalls, distance: !!rules.detectDistance,
      radius: Math.max(0, ...(item.system.ranges ?? []).map(range => range.distance || 0)) || 10, concentration: !!item.system.castingMethods?.concentration,
    } } },
  }]);
  if (effect) await requestDetection(caster, effect.id);
}

/** Look around again (temporary action). */
export const detectAgain = (actor, effect) => requestDetection(actor, effect.id);

/** At the start of the own turn the running detections look around again. */
export async function handleDetectionTurnStart(actor) {
  for (const effect of detections(actor)) await requestDetection(actor, effect.id);
}

/** Lost Concentration ends the detections that are held by it. */
export async function removeConcentrationDetections(actor) {
  const ids = detections(actor).filter(effect => effect.flags.sksk.detect.concentration).map(effect => effect.id);
  if (ids.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
}

/* ---------------------------------------- Schwächendes Licht ---------------------------------------- */

const charged = actor => [...(actor?.effects ?? [])].find(effect => (effect.flags?.sksk?.d20Charges ?? 0) > 0 && !effect.disabled && !effect.duration?.expired);

/** How many d20 a chat message rolled: one per attack of a card, else one for a d20 roll. */
function rolledD20(message) {
  const attacks = (message.content?.match(/class="sksk-attack-block"/g) ?? []).length;
  if (attacks) return attacks;
  return message.rolls?.some(roll => roll.dice?.[0]?.faces === 20) ? 1 : 0;
}

/** Every d20 a weakened creature rolls uses up one charge (the active GM counts). */
export function registerLightHooks() {
  Hooks.on('createChatMessage', async message => {
    if (game.user.id !== game.users.activeGM?.id || message.flags?.sksk?.noCharge) return;
    const actor = ChatMessage.getSpeakerActor(message.speaker);
    const effect = charged(actor);
    if (!effect) return;
    const used = rolledD20(message);
    if (!used) return;
    const left = effect.flags.sksk.d20Charges - used;
    const name = effect.name.replace(/\s*\(\d+\)$/, '');
    if (left > 0) return effect.update({ name: `${name} (${left})`, 'flags.sksk.d20Charges': left });
    await effect.delete();
    await post(actor, line(L('ChargesUsed', { name: escape(name), target: escape(actor.name) })));
  });
}

/* ---------------------------------------- Heiliger Hammer ---------------------------------------- */

/**
 * The dice of a Heiliger Hammer: so many of every Life die of the target's first and second class. Without a class (and
 * without a target) the die is asked for.
 * @return {Promise<string|null>}
 */
export async function lifeDiceOfTarget(item, count) {
  const target = [...(game.user.targets ?? [])].map(token => token.actor).find(actor => actor && actor !== item.actor);
  const dice = [...(target?.items ?? [])].filter(entry => entry.type === 'class' && ['first', 'second'].includes(entry.system.classType))
    .map(entry => getEffectiveClassLife(target, entry)).filter(die => die > 0);
  if (dice.length) return lifeDiceFormula(dice, count);
  const die = await foundry.applications.api.DialogV2.prompt({
    window: { title: item.name },
    content: `<p>${L('LifeDiePrompt', { name: escape(target?.name ?? '?') })}</p>
      <div class="form-group"><label>${L('LifeDie')}</label><select name="die">${[4, 6, 8, 10, 12].map(value => `<option value="${value}" ${value === 8 ? 'selected' : ''}>d${value}</option>`).join('')}</select></div>`,
    ok: { callback: (event, ok) => Number(ok.form.elements.die.value) },
    rejectClose: false,
  });
  return die ? lifeDiceFormula([die], count) : null;
}

/* ---------------------------------------- Himmelskettensiegel ---------------------------------------- */

const chainOf = effect => effect?.flags?.sksk?.chain ?? null;
const chains = actor => [...(actor?.effects ?? [])].filter(chainOf);
const today = () => Math.floor(game.time.worldTime / 86400);

/** The button on the card of the seal. */
export function renderChainButton(item, { dc, mana }) {
  return line(L('ChainHint')) + button('lightChain', { itemUuid: item.uuid, dc, mana }, L('ChainButton', { dc }));
}

export async function chainFromChat(element) {
  const data = decode(element);
  const target = [...(game.user.targets ?? [])].map(token => token.actor).find(Boolean);
  if (!target) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoDefender'));
  if (getStatusStacks(target, 'restrained') <= 0) {
    const anyway = await foundry.applications.api.DialogV2.confirm({
      window: { title: escape(target.name) }, content: `<p>${L('NotRestrained', { name: escape(target.name) })}</p>`, rejectClose: false,
    });
    if (!anyway) return;
  }
  const request = { ...data, targetUuid: target.uuid };
  if (game.user.isGM) return applyChain(request);
  if (!requestGmAction('lightChain', request)) ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
}

async function applyChain({ itemUuid, targetUuid, dc, mana }) {
  const item = await fromUuid(itemUuid);
  const target = await fromUuid(targetUuid);
  if (!item || !target) return;
  const old = chains(target).map(effect => effect.id);
  if (old.length) await target.deleteEmbeddedDocuments('ActiveEffect', old);
  const [effect] = await target.createEmbeddedDocuments('ActiveEffect', [{
    name: item.name, img: item.img, origin: item.uuid, statuses: ['chained'],
    flags: { sksk: { chain: { name: item.name, itemUuid, casterUuid: item.actor?.uuid ?? null, dc, mana, day: null } } },
  }]);
  // The caster keeps a marker: it offers the action that releases the chains.
  if (item.actor && !item.actor.effects.some(entry => entry.origin === item.uuid && entry.flags?.sksk?.marker)) {
    await item.actor.createEmbeddedDocuments('ActiveEffect', [{ name: item.name, img: item.img, origin: item.uuid, flags: { sksk: { marker: true } } }]);
  }
  if (effect) await post(target, line(L('Chained', { name: escape(target.name), dc })) + line(L('ChainRules')));
}
registerGmRelayAction('lightChain', applyChain);

/** Take the chains off; the caster's marker goes with the last of them. */
async function unchain({ targetUuid, effectId }) {
  const target = await fromUuid(targetUuid);
  const effect = target?.effects.get(effectId);
  const data = chainOf(effect);
  if (!data) return;
  await effect.delete();
  const caster = data.casterUuid ? await fromUuid(data.casterUuid) : null;
  if (!caster || getActorsInPlay().some(actor => chains(actor).some(other => chainOf(other).itemUuid === data.itemUuid))) return;
  const marker = caster.effects.filter(entry => entry.origin === data.itemUuid && entry.flags?.sksk?.marker).map(entry => entry.id);
  if (marker.length) await caster.deleteEmbeddedDocuments('ActiveEffect', marker);
}
registerGmRelayAction('lightUnchain', unchain);

const requestUnchain = async (target, effectId) => {
  const data = { targetUuid: target.uuid, effectId };
  if (game.user.isGM) await unchain(data);
  else requestGmAction('lightUnchain', data);
};

const CHAIN_SAVE = Object.freeze({ testAttributes: { str: true }, testSkills: [], statuses: ['restrained'], fromSpell: true });
const chainOptions = (actor, data) => ({ ...CHAIN_SAVE, spellName: data.name, getSkillLevel: skill => getActorSkillLevel(actor, skill) });

/** The daily saving throw against the chains. A natural 20 counts like any other roll. */
async function rollChainSave(actor, effectId, mode) {
  const effect = actor.effects.get(effectId);
  const data = chainOf(effect);
  if (!data) return '';
  if (data.day === today()) return line(L('ChainAlreadyTried', { name: escape(actor.name) }));
  await effect.update({ 'flags.sksk.chain.day': today() });
  const bonus = (actor.system.attributes?.str?.mod ?? 0) + (actor.system.saveBonusVsMagic ?? 0) + (actor.system.saveBonusAll ?? 0);
  const { roll } = await evaluateD20WithMode(`1d20 + ${bonus}`, actor.getRollData(), mode ?? automaticRollMode(actor, saveScore(actor, chainOptions(actor, data))));
  const success = roll.total >= data.dc;
  if (success) await requestUnchain(actor, effectId);
  return line(L('ChainRoll', { name: escape(data.name), dc: data.dc })) + await roll.render()
    + line(success ? L('ChainBroken', { name: escape(actor.name) }) : game.i18n.localize('SKSK.Spell.Roll.Failure'));
}

registerPendingSaveKind('chain', {
  suggest: (actor, { effectId }) => {
    const data = chainOf(actor.effects.get(effectId));
    return data ? recommendSaveMode(actor, chainOptions(actor, data)) : null;
  },
  resolve: async (actor, { effectId }, mode) => ({ html: await rollChainSave(actor, effectId, mode), done: true }),
});

/** The sections of the turn-start card: one save per chain that has not been tried today. */
export async function offerChainSaves(actor) {
  const sections = [];
  for (const effect of chains(actor)) {
    const data = chainOf(effect);
    if (data.day === today()) continue;
    sections.push(line(`<strong>${escape(data.name)}</strong>`) + await offerPendingSave(actor, 'chain', { effectId: effect.id }, { label: L('ChainSaveButton', { dc: data.dc }) }));
  }
  return sections;
}

/** The temporary actions of a chained creature. */
export const chainActions = actor => chains(actor).map(effect => ({
  effectId: effect.id, index: -1, spell: chainOf(effect).name, img: effect.img, label: L('ChainSaveButton', { dc: chainOf(effect).dc }),
  cost: '', note: chainOf(effect).day === today() ? L('ChainTriedToday') : '',
}));

/** The temporary action of a chained creature: its saving throw of the day. */
export async function chainSaveAction(actor, effectId) {
  const data = chainOf(actor.effects.get(effectId));
  if (!data) return;
  if (data.day === today()) return ui.notifications.warn(L('ChainAlreadyTried', { name: actor.name }));
  const mode = await chooseGenericRollMode(recommendSaveMode(actor, chainOptions(actor, data)), { allowFail: true });
  if (!mode) return;
  const html = await rollChainSave(actor, effectId, mode);
  if (html) await post(actor, html);
}

/** The caster's action: lift the chains again, for four times the Mana that went into them. */
export async function releaseChains(caster, item) {
  const held = getActorsInPlay().flatMap(actor => chains(actor).filter(effect => chainOf(effect).itemUuid === item.uuid).map(effect => ({ actor, effect })));
  if (!held.length) return ui.notifications.warn(L('NoChained'));
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: item.name },
    content: `<div class="form-group"><label>${L('Release')}</label><select name="chain">${held.map((entry, index) =>
      `<option value="${index}">${escape(entry.actor.name)} (${4 * chainOf(entry.effect).mana} Mana)</option>`).join('')}</select></div>`,
    ok: { callback: (event, ok) => Number(ok.form.elements.chain.value) },
    rejectClose: false,
  });
  const entry = held[picked];
  if (!entry) return;
  const cost = 4 * chainOf(entry.effect).mana;
  if (cost > caster.system.mana.value) {
    const anyway = await foundry.applications.api.DialogV2.confirm({
      window: { title: item.name }, content: `<p>${L('ReleaseFromLife', { cost, mana: caster.system.mana.value })}</p>`, rejectClose: false,
    });
    if (!anyway) return;
  }
  await payManaCost(caster, cost);
  await requestUnchain(entry.actor, entry.effect.id);
  await post(caster, line(L('Released', { name: escape(entry.actor.name), cost })));
}

/* ---------------------------------------- Several beams or projectiles ---------------------------------------- */

/**
 * Which of the targeted creatures each attack goes at. null: nothing to choose (one target or one attack); a closed
 * window leaves every attack without a target, so that nothing is applied by itself.
 * @return {Promise<Array<Actor|null>|null>}
 */
export async function assignTargets(item, count) {
  const targets = [...new Set([...(game.user.targets ?? [])].map(token => token.actor).filter(actor => actor && actor !== item.actor))];
  if (targets.length < 2 || count < 2) return null;
  const rows = Array.from({ length: count }, (entry, attack) => `<div class="form-group"><label>${L('Attack', { number: attack + 1 })}</label><select name="t${attack}">${
    targets.map((actor, index) => `<option value="${index}" ${index === attack % targets.length ? 'selected' : ''}>${escape(actor.name)}</option>`).join('')}</select></div>`);
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: `${item.name}: ${L('SplitTargets')}` },
    content: rows.join(''),
    ok: { callback: (event, ok) => Array.from({ length: count }, (entry, attack) => Number(ok.form.elements[`t${attack}`].value)) },
    rejectClose: false,
  });
  return picked ? picked.map(index => targets[index]) : Array(count).fill(null);
}

/* ---------------------------------------- Elementar erschaffen ---------------------------------------- */

/**
 * The maximum Mana is lower by the cost of the spell while what it made lasts: an effect on the caster, deleted by hand
 * when the elemental is gone.
 * @return {Promise<string>}   The line for the card.
 */
export async function bindMana(item, amount) {
  if (!(amount > 0)) return '';
  await item.actor.createEmbeddedDocuments('ActiveEffect', [{
    name: `${item.name} (-${amount} Mana)`, img: item.img, origin: item.uuid,
    system: { changes: [{ key: 'system.manaBonusFlat', type: 'add', value: String(-amount), phase: 'initial', priority: 20 }] },
  }]);
  return line(L('ManaBound', { amount }));
}
