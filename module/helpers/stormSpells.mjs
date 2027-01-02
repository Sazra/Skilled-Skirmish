/**
 * The storm spells with rules of their own: jumps from target to target (Kettenblitz, Ionisierender Funken), the ball
 * lightning that travels (Kugelblitz), turning into lightning (Blitzschritt), the strikes of a thunderstorm (Gewitter)
 * and the siege bolt (Belagerungsbolzen). Their damage entries are the spell's own, with the trigger "action" and a
 * number of their own, so that formulas and scaling stay data.
 */
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { applyResolvedDamageEntries, resolveClickDefender } from './damageApplication.mjs';
import { renderDamageRoll } from './spell-rolls.mjs';
import { computeSpellAttackBonus } from './attackRolls.mjs';
import { resolveSpellDamages, getCastOverchargeSettings, computeSavingThrowValue, getSpellSchool } from './spells.mjs';
import { createVariantItem } from './spellVariants.mjs';
import { renderOnHitSaveHTML } from './weaponAttack.mjs';
import { buildOngoingPayloads } from './ongoing.mjs';
import { sendArea } from './spellArea.mjs';
import { tokenOf, pickPoint, teleportTo } from './spaceSpells.mjs';
import { measureTokenDistance } from './tokenDistance.mjs';
import { getStatusStacks, increaseStatusStacks, isCombatActive } from './statusEffects.mjs';
import { chooseGenericRollMode, evaluateD20WithMode } from './criticalRolls.mjs';
import { getActorSkillLevel } from './skills.mjs';
import { metresPerUnit } from './ongoingRules.mjs';
import { tokenCentre } from './walls.mjs';
import { buildTraits, castTags, heatArmor, isWellGrounded, wearsMetal } from './targetTraits.mjs';
import { nextJump, segmentDistance, parseSpec } from './stormRules.mjs';
import { stormSaveKey } from './stormShield.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.Storm.${key}`, data) : game.i18n.localize(`SKSK.Storm.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;
const button = (data, label) => `<button type="button" class="sksk-roll-hit-eval" data-action="storm" data-storm="${encodeURIComponent(JSON.stringify(data))}">${label}</button>`;

async function post(actor, title, html, extra = {}) {
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="sksk-chat-card sksk-action-card">${line(`<strong>${escape(title)}</strong>`)}${html}</div>`, ...extra,
  });
}

const pixelsPerMetre = scene => scene.grid.size / (scene.grid.distance * metresPerUnit(scene.grid.units));
const alive = actor => (actor.system.life?.value ?? 1) > 0;

/** The tokens of the viewed Scene that stand for a living creature. */
const creatures = () => canvas.tokens.placeables.filter(token => token.actor && !token.document.hidden && alive(token.actor));

/** The spell as it was cast (its variants) from what a button carries. */
async function castItem(itemUuid, cast = {}) {
  const item = await fromUuid(itemUuid);
  return item ? createVariantItem(item, cast.variants ?? []) : null;
}

/** Roll the spell's damage entries of one number (trigger "action"). */
async function rollRows(item, number, cast = {}) {
  const { actor, system } = item;
  const result = { html: '', entries: [] };
  const oc = getCastOverchargeSettings(system, actor, !!system.castingMethods?.ritual);
  const flags = { reflectable: true, school: getSpellSchool(system), ...castTags(item) };
  const rows = resolveSpellDamages(system.damages, cast.element ?? null, system)
    .filter(damage => damage.trigger === 'action' && (damage.actionIndex ?? 0) === number);
  for (const damage of rows) {
    const { html, entry } = await renderDamageRoll(damage, actor, cast.overcharge ?? 0, system, null, { name: item.name, uuid: item.uuid, mana: system.manaCost ?? 0 }, oc);
    result.html += html;
    result.entries.push({ ...entry, ...flags });
  }
  return result;
}

/** Damage on a creature, by its owner or the GM. Returns the chat lines. */
async function hurt(defender, attacker, entries) {
  if (!entries.length) return '';
  if (defender.isOwner) return (await applyResolvedDamageEntries(defender, attacker, entries, null)).lines.join('');
  const data = { defenderUuid: defender.uuid, attackerUuid: attacker?.uuid ?? null, entries };
  return line(requestGmAction('stormDamage', data) ? L('Requested', { name: escape(defender.name) }) : game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
}
registerGmRelayAction('stormDamage', async ({ defenderUuid, attackerUuid, entries }) => {
  const defender = await fromUuid(defenderUuid);
  if (!defender) return;
  const lines = await hurt(defender, attackerUuid ? await fromUuid(attackerUuid) : null, entries);
  await post(defender, defender.name, lines);
});

const dcOf = (item, index, cast = {}) => {
  const save = item.system.savingThrows?.[index];
  return save ? computeSavingThrowValue(save, item.actor, cast.overcharge ?? 0, 0, item.system) : 0;
};

/** The button of a save one creature rolls against a status. */
function statusSave(item, index, defender, status, stacks, cast = {}) {
  const save = item.system.savingThrows?.[index];
  if (!save) return '';
  const attribute = Object.keys(save.testAttributes ?? {}).find(key => save.testAttributes[key]) ?? 'con';
  return renderOnHitSaveHTML(item.actor, { name: item.name, attribute, dc: dcOf(item, index, cast), status, stacks, stormKey: stormSaveKey(item) }, defender.uuid, 'SKSK.Storm.SaveAgainst');
}

/** A d20 against a DC for an attribute. Returns null if closed. */
async function rollAttribute(actor, attribute, dc, { suggested = null } = {}) {
  const mode = await chooseGenericRollMode(suggested);
  if (!mode) return null;
  const { roll, criticalType } = await evaluateD20WithMode(`1d20 + ${actor.system.attributes?.[attribute]?.mod ?? 0}`, actor.getRollData(), mode);
  const success = criticalType === 'success' || (criticalType !== 'failure' && roll.total >= dc);
  const html = `${line(`${game.i18n.localize(CONFIG.SKSK.attributes[attribute])} (DC ${dc})`)}${await roll.render()}${line(game.i18n.localize(success ? 'SKSK.Spell.Roll.Success' : 'SKSK.Spell.Roll.Failure'))}`;
  return { success, criticalType, html, roll };
}

/** Pay Reaction Points in Combat. */
async function payRp(actor, cost) {
  if (!isCombatActive()) return true;
  const points = actor.system.reactionPoints?.value ?? 0;
  if (points < cost) {
    ui.notifications.warn(game.i18n.localize('SKSK.Ongoing.NoRp'));
    return false;
  }
  await actor.update({ 'system.reactionPoints.value': points - cost });
  return true;
}

/* ---------------------------------------- Jumps ---------------------------------------- */

/**
 * The jumps of a spell after its first target was hit.
 * @param {object} options
 * @param {{defender: Actor, hit: boolean}|null} options.first
 * @param {(defender: Actor, number: number) => Promise<{html: string, hit: boolean}>} options.strike   One further attack.
 * @return {Promise<string>}
 */
export async function runChain({ item, first, strike }) {
  const { actor } = item;
  const rules = item.system.rules ?? {};
  if (!(rules.chainJumps > 0) || !first?.hit) return '';
  const own = tokenOf(actor)?.object;
  let current = tokenOf(first.defender)?.object;
  if (!own || !current) return line(L('NoToken'));
  let remaining = Math.max(0, ...(item.system.ranges ?? []).map(range => range.distance ?? 0)) - measureTokenDistance(own, current);
  const struck = new Set([first.defender.uuid]);
  const parts = [];
  for (let jump = 1; jump <= rules.chainJumps; jump++) {
    // The well grounded never count as hit in full: the lightning ends there.
    if (rules.groundedTarget && isWellGrounded(current.actor)) {
      parts.push(line(L('ChainGrounded', { name: escape(current.actor.name) })));
      break;
    }
    const candidates = creatures()
      .filter(token => token.actor.uuid !== actor.uuid && token.actor.uuid !== current.actor.uuid && !(rules.chainMetalOnly && struck.has(token.actor.uuid)))
      .map(token => ({ id: token.actor.uuid, token, distance: measureTokenDistance(current, token), metal: wearsMetal(token.actor) }));
    const next = nextJump(candidates, remaining, { metalOnly: rules.chainMetalOnly });
    if (!next) break;
    remaining -= next.distance;
    parts.push(line(`<strong>${L('ChainJump', { name: escape(next.token.actor.name), metres: Math.round(next.distance), rest: Math.max(0, Math.round(remaining)) })}</strong>`));
    const result = await strike(next.token.actor, jump + 1);
    parts.push(result.html);
    struck.add(next.token.actor.uuid);
    if (!result.hit) break;
    current = next.token;
  }
  return parts.join('');
}

/* ---------------------------------------- Kugelblitz ---------------------------------------- */

const BALL_STEP = 10;
const BALL_RADIUS = 10;

const ballOf = region => region.getFlag('sksk', 'ball') ?? null;

/** Send the ball off: a click gives the direction. Returns the chat lines of the cast. */
export async function castBall(item, cast) {
  const token = tokenOf(item.actor);
  if (!token) return line(L('NoToken'));
  const point = await pickPoint(`${item.name}: ${L('Direction')}`);
  if (!point) return line(L('NoDirection'));
  const from = tokenCentre(token);
  const angle = Math.atan2(point.y - from.y, point.x - from.x);
  const rounds = item.system.rules.ballRounds;
  // One attack roll for the whole flight: every stretch is held against it.
  const { roll } = await evaluateD20WithMode(`1d20 + ${computeSpellAttackBonus(item.system, item.actor)}`, item.actor.getRollData(), await chooseGenericRollMode() ?? 'neutral');
  const attackHTML = line(L('BallAttack')) + await roll.render();
  const data = {
    sceneId: token.parent.id, x: from.x, y: from.y, angle,
    ball: { itemUuid: item.uuid, casterUuid: item.actor.uuid, angle, moves: 0, rounds, attack: roll.total, cast: { overcharge: cast.overcharge ?? 0, variants: cast.variants ?? [] }, ending: false, previous: [] },
  };
  if (game.user.isGM) return attackHTML + ((await createBall(data)) ?? '');
  return attackHTML + (requestGmAction('stormBall', data) ? line(L('BallRequested')) : line(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply')));
}

const ballShape = (scene, point) => ({ type: 'circle', x: point.x, y: point.y, radius: BALL_RADIUS * pixelsPerMetre(scene) });

async function createBall({ sceneId, x, y, ball }) {
  const scene = game.scenes.get(sceneId);
  if (!scene) return '';
  const item = await castItem(ball.itemUuid, ball.cast);
  if (!item) return '';
  const old = scene.regions.filter(region => ballOf(region)?.casterUuid === ball.casterUuid).map(region => region.id);
  if (old.length) await scene.deleteEmbeddedDocuments('Region', old);
  const [region] = await scene.createEmbeddedDocuments('Region', [{
    name: item.name, color: '#9ad7ff', visibility: CONST.REGION_VISIBILITY.ALWAYS, shapes: [ballShape(scene, { x, y })], flags: { sksk: { ball: { ...ball, x, y } } },
  }]);
  return moveBall(region, item);
}
registerGmRelayAction('stormBall', async data => {
  const html = await createBall(data);
  const actor = await fromUuid(data.ball.casterUuid);
  if (html && actor) await post(actor, L('BallTitle'), html);
});

/** The ball flies its next stretch; who it passes is listed with buttons. */
async function moveBall(region, item) {
  const scene = region.parent;
  const ball = foundry.utils.deepClone(ballOf(region));
  const metre = pixelsPerMetre(scene);
  const from = { x: ball.x, y: ball.y };
  const to = { x: from.x + Math.cos(ball.angle) * BALL_STEP * metre, y: from.y + Math.sin(ball.angle) * BALL_STEP * metre };
  const first = ball.moves === 0;
  const passed = [];
  for (const token of canvas.scene?.id === scene.id ? creatures() : []) {
    // It leaves the caster's hands.
    if (first && token.actor.uuid === ball.casterUuid) continue;
    const size = Math.min(token.bounds.width, token.bounds.height) / 2;
    const distance = Math.max(0, segmentDistance(token.center, from, to).distance - size) / metre;
    if (distance <= BALL_RADIUS) passed.push({ actor: token.actor, direct: distance <= 1 });
  }
  const direct = await rollRows(item, 0, ball.cast);
  const side = await rollRows(item, 1, ball.cast);
  const rules = item.system.rules;
  const sideTraits = buildTraits({ metalTarget: rules.sideMetal, groundedTarget: rules.sideGrounded }, { name: item.name, casterUuid: ball.casterUuid });
  const sideEntries = side.entries.map(entry => ({ ...entry, traits: sideTraits ?? undefined }));
  // Who the attack of the cast does not beat takes half.
  const parts = [line(L('BallMoves', { move: ball.moves + 1, rounds: ball.rounds })), line(L('BallAttackKept', { total: ball.attack ?? 0 })),
    line(L('BallDirect')), direct.html, line(L('BallSide')), side.html];
  for (const { actor, direct: hit } of passed) {
    parts.push(line(`<strong>${escape(actor.name)}</strong>: ${L(hit ? 'BallDirect' : 'BallSide')}`));
    const known = ball.previous.includes(actor.uuid);
    if (wearsMetal(actor)) parts.push(line(L('BallMetal')));
    else if (!known) parts.push(button({ kind: 'dodge', itemUuid: item.uuid, cast: ball.cast, defenderUuid: actor.uuid }, L('BallDodge', { dc: dcOf(item, 1, ball.cast) })));
    parts.push(button({
      kind: 'ballHit', itemUuid: item.uuid, cast: ball.cast, defenderUuid: actor.uuid, entries: hit ? direct.entries : sideEntries, stacks: hit ? 2 : 1, attack: ball.attack ?? 0,
      ...(hit ? { sceneId: scene.id, regionId: region.id } : {}),
    }, L('BallHit', { name: escape(actor.name) })));
  }
  if (!passed.length) parts.push(line(L('Nobody')));
  await region.update({
    shapes: [ballShape(scene, to)], 'flags.sksk.ball.x': to.x, 'flags.sksk.ball.y': to.y,
    'flags.sksk.ball.moves': ball.moves + 1, 'flags.sksk.ball.previous': passed.map(entry => entry.actor.uuid),
  });
  return parts.join('');
}

/** At the caster's turn: the ball flies on, ends (grounding) or becomes an electric field. */
export async function handleBallTurns(actor) {
  const sections = [];
  for (const region of [...(canvas.scene?.regions.filter(region => ballOf(region)?.casterUuid === actor.uuid) ?? [])]) {
    const ball = ballOf(region);
    const item = await castItem(ball.itemUuid, ball.cast);
    if (!item || ball.ending) {
      await region.delete();
      sections.push(line(L('BallGrounded')));
    } else if (ball.moves >= ball.rounds) {
      sections.push(await becomeField(region, item));
    } else sections.push(line(`<strong>${escape(item.name)}</strong>`) + await moveBall(region, item));
  }
  return sections;
}

/** A world spell as if the caster had it (the caster does not know the field). */
const castBy = (item, actor) => new Proxy(item, {
  get(target, prop) {
    if (prop === 'actor') return actor;
    const value = Reflect.get(target, prop, target);
    return typeof value === 'function' ? value.bind(target) : value;
  },
});

/** The ball has flown its distance: it stands still as an electric field. */
async function becomeField(region, item) {
  const scene = region.parent;
  const ball = ballOf(region);
  const name = item.system.rules.ballBecomes;
  const field = item.actor?.items.find(other => other.type === 'spell' && other.name === name)
    ?? game.items.find(other => other.type === 'spell' && other.name === name);
  const centre = { x: ball.x, y: ball.y };
  await region.delete();
  if (!field) return line(L('FieldMissing', { name: escape(name) }));
  const source = field.actor ? field : castBy(field, item.actor);
  const payloads = buildOngoingPayloads(source, { damages: resolveSpellDamages(field.system.damages, null, field.system) })
    .filter(payload => payload.trigger === 'area').map(payload => payload.data);
  await sendArea({ sceneId: scene.id, region: { shapes: [ballShape(scene, centre)], color: '#9ad7ff' }, payloads, area: null });
  return line(L('BallField', { name: escape(name) }));
}

/* ---------------------------------------- Blitzschritt ---------------------------------------- */

/** The buttons of the cast: the own save and the jump itself. */
export function renderBlinkButtons(item, cast) {
  const base = { itemUuid: item.uuid, cast: { overcharge: cast.overcharge ?? 0, variants: cast.variants ?? [] } };
  return button({ ...base, kind: 'blinkSelf' }, L('BlinkSelf', { dc: dcOf(item, 0, cast) })) + button({ ...base, kind: 'blinkAim' }, L('BlinkAim'));
}

async function blinkSelf({ itemUuid, cast }) {
  const item = await castItem(itemUuid, cast);
  const actor = item.actor;
  const result = await rollAttribute(actor, 'con', dcOf(item, 0, cast));
  if (!result) return;
  let html = result.html;
  if (!result.success) {
    const critical = result.criticalType === 'failure';
    const stacks = critical ? 6 : 3;
    await increaseStatusStacks(actor, 'dazed', stacks);
    html += line(L('Dazed', { name: escape(actor.name), stacks, total: getStatusStacks(actor, 'dazed') }));
    if (critical) {
      const own = await rollRows(item, 1, cast);
      html += own.html + await hurt(actor, null, own.entries.map(({ traits, stormKey, ...entry }) => entry));
      if (wearsMetal(actor)) html += await heatArmor(actor, item.system.rules.blinkHeat, { casterUuid: actor.uuid, source: item.name });
    }
  }
  return post(actor, item.name, html, { rolls: [result.roll] });
}

/** Where to: the creatures in the way, and who could still step into it. */
async function blinkAim({ itemUuid, cast }) {
  const item = await castItem(itemUuid, cast);
  const actor = item.actor;
  const token = tokenOf(actor);
  if (!token) return ui.notifications.warn(L('NoToken'));
  const point = await pickPoint(item.name);
  if (!point) return;
  const metre = pixelsPerMetre(token.parent);
  const from = tokenCentre(token);
  const reach = Math.max(0, ...(item.system.ranges ?? []).map(range => range.distance ?? 0));
  const length = Math.hypot(point.x - from.x, point.y - from.y) / metre;
  if (length > reach + 0.5) return ui.notifications.warn(L('TooFar', { metres: Math.round(length), max: reach }));
  const pass = !!item.system.rules.blinkPass;
  const way = [];
  const near = [];
  for (const other of creatures()) {
    if (other.actor.uuid === actor.uuid) continue;
    const size = Math.min(other.bounds.width, other.bounds.height) / 2;
    const { distance, along } = segmentDistance(other.center, from, point);
    if (along <= 0) continue;
    const gap = Math.max(0, distance - size) / metre;
    // Charged: who is not well grounded is passed through.
    if (pass && !isWellGrounded(other.actor)) continue;
    if (gap <= 0.1) way.push({ uuid: other.actor.uuid, along });
    else if (gap <= 2 && (other.actor.system.attributes?.dex?.value ?? 0) >= 24) near.push({ uuid: other.actor.uuid, along, actor: other.actor });
  }
  const data = { itemUuid, cast, from, to: point, way };
  if (!near.length) return blinkGo({ ...data, interrupters: [] });
  await actor.setFlag('sksk', 'blink', []);
  const buttons = near.map(entry => button({
    kind: 'blinkBlock', itemUuid, cast, defenderUuid: entry.uuid, along: entry.along,
  }, L('BlinkBlock', { name: escape(entry.actor.name), dc: dcOf(item, 2, cast) })));
  return post(actor, item.name, line(L('BlinkWaiting')) + buttons.join('') + button({ ...data, kind: 'blinkGo' }, L('BlinkGo')));
}

async function blinkBlock({ itemUuid, cast, defenderUuid, along }) {
  const item = await castItem(itemUuid, cast);
  const defender = await fromUuid(defenderUuid);
  if (!defender?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  if (!await payRp(defender, 2)) return;
  const result = await rollAttribute(defender, 'dex', dcOf(item, 2, cast));
  if (!result) return;
  if (result.success) await noteBlink({ casterUuid: item.actor.uuid, uuid: defenderUuid, along });
  return post(defender, item.name, result.html, { rolls: [result.roll] });
}

async function noteBlink({ casterUuid, uuid, along }) {
  const caster = await fromUuid(casterUuid);
  if (!caster) return;
  if (!caster.isOwner) return requestGmAction('stormBlink', { casterUuid, uuid, along });
  await caster.setFlag('sksk', 'blink', [...(caster.getFlag('sksk', 'blink') ?? []), { uuid, along }]);
}
registerGmRelayAction('stormBlink', noteBlink);

/** The jump: it ends at the destination, or in front of the first creature that takes it in the way. */
async function blinkGo({ itemUuid, cast, from, to, way, interrupters = null }) {
  const item = await castItem(itemUuid, cast);
  const actor = item.actor;
  if (!actor.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const token = tokenOf(actor);
  if (!token) return ui.notifications.warn(L('NoToken'));
  const stepped = interrupters ?? actor.getFlag('sksk', 'blink') ?? [];
  const [block] = [...way, ...stepped].sort((a, b) => a.along - b.along);
  const parts = [];
  if (!block) {
    parts.push(await teleportTo(token, to), line(L('BlinkArrived', { name: escape(actor.name) })));
  } else {
    const defender = await fromUuid(block.uuid);
    // The caster stands in front of the creature.
    const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const back = Math.max(0, block.along - token.parent.grid.size);
    parts.push(await teleportTo(token, { x: from.x + (to.x - from.x) * back / length, y: from.y + (to.y - from.y) * back / length }));
    parts.push(line(L('BlinkStopped', { name: escape(actor.name), blocker: escape(defender.name) })));
    if (isWellGrounded(defender)) {
      const own = await rollRows(item, 2, cast);
      const theirs = await rollRows(item, 3, cast);
      const plain = entries => entries.map(({ traits, stormKey, ...entry }) => entry);
      parts.push(own.html, await hurt(actor, null, plain(own.entries)), theirs.html, await hurt(defender, actor, plain(theirs.entries)));
    } else {
      const strike = await rollRows(item, 0, cast);
      parts.push(strike.html, await hurt(defender, actor, strike.entries), statusSave(item, 1, defender, 'dazed', 1, cast));
    }
  }
  await actor.unsetFlag('sksk', 'blink');
  return post(actor, item.name, parts.join(''));
}

/* ---------------------------------------- Gewitter ---------------------------------------- */

export function renderStrikeButton(item, cast) {
  return button({ kind: 'strike', itemUuid: item.uuid, cast: { overcharge: cast.overcharge ?? 0, variants: cast.variants ?? [] } }, L('Strike'));
}

/** Lightning at the targeted creatures: one block each. */
async function strike({ itemUuid, cast }) {
  const item = await castItem(itemUuid, cast);
  const targets = [...(game.user.targets ?? [])].map(token => token.actor).filter(Boolean);
  if (!targets.length) return ui.notifications.warn(L('NoTargets'));
  const parts = [];
  for (const actor of targets) {
    const base = { itemUuid, cast, defenderUuid: actor.uuid };
    parts.push(line(`<strong>${escape(actor.name)}</strong>`));
    if (wearsMetal(actor) && !isWellGrounded(actor)) {
      parts.push(line(L('StrikeMetal')), button({ ...base, kind: 'strikeHit' }, L('StrikeHit', { name: escape(actor.name) })));
    } else {
      const dc = isWellGrounded(actor) ? item.system.rules.groundedDc : dcOf(item, 0, cast);
      parts.push(button({ ...base, kind: 'strikeDodge', dc }, L('StrikeDodge', { dc })));
    }
  }
  return post(item.actor, item.name, parts.join(''));
}

async function strikeDodge({ itemUuid, cast, defenderUuid, dc }) {
  const defender = await fromUuid(defenderUuid);
  if (!defender?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const item = await castItem(itemUuid, cast);
  const result = await rollAttribute(defender, 'dex', dc, { suggested: (defender.system.attributes?.dex?.value ?? 0) >= 20 ? 'advantage' : null });
  if (!result) return;
  const html = result.success ? '' : button({ kind: 'strikeHit', itemUuid, cast, defenderUuid }, L('StrikeHit', { name: escape(defender.name) }));
  return post(defender, item.name, result.html + html, { rolls: [result.roll] });
}

async function strikeHit({ itemUuid, cast, defenderUuid }) {
  const defender = await fromUuid(defenderUuid);
  const item = await castItem(itemUuid, cast);
  const bolt = await rollRows(item, 0, cast);
  const metal = wearsMetal(defender) && !isWellGrounded(defender);
  const html = bolt.html + await hurt(defender, item.actor, bolt.entries)
    + (isWellGrounded(defender) ? line(L('DazeAdvantage')) : '')
    + statusSave(item, 1, defender, 'dazed', metal ? 6 : 4, cast);
  return post(defender, item.name, html);
}

/* ---------------------------------------- Belagerungsbolzen ---------------------------------------- */

/** After the attack roll: on a hit the save against death, on a miss half the damage; then the blast around. */
export async function siegeAfterAttack(item, outcomes, cast) {
  if (!outcomes.length) return line(L('SiegeNoTarget'));
  const parts = [];
  const base = { itemUuid: item.uuid, cast: { overcharge: cast.overcharge ?? 0, variants: cast.variants ?? [] } };
  for (const { defender, hit } of outcomes) {
    if (hit) parts.push(button({ ...base, kind: 'siegeHit', defenderUuid: defender.uuid }, L('SiegeDeath', { name: escape(defender.name), dc: dcOf(item, 0, cast) })));
    else {
      const bolt = await rollRows(item, 0, cast);
      const halved = bolt.entries.map(entry => ({ ...entry, amount: Math.ceil(entry.amount / 2) }));
      parts.push(line(L('SiegeMiss', { name: escape(defender.name) })), bolt.html, await hurt(defender, item.actor, halved));
    }
    parts.push(button({ ...base, kind: 'siegeBlast', defenderUuid: defender.uuid }, L('SiegeBlast')));
  }
  return parts.join('');
}

async function siegeHit({ itemUuid, cast, defenderUuid }) {
  const defender = await fromUuid(defenderUuid);
  if (!defender?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const item = await castItem(itemUuid, cast);
  const result = await rollAttribute(defender, 'con', dcOf(item, 0, cast));
  if (!result) return;
  const bolt = await rollRows(item, 0, cast);
  // Who is immune against instant death takes the damage instead (the kill entry is refused then).
  const kill = result.success ? [] : [{ damageType: 'kill', amount: 1, school: getSpellSchool(item.system) }];
  const entries = [...kill, ...bolt.entries.map(entry => ({ ...entry, ...(kill.length ? { skipIfKilled: true } : {}) }))];
  const html = result.html + bolt.html + await hurt(defender, item.actor, entries)
    + statusSave(item, 2, defender, 'dazed', wearsMetal(defender) ? 16 : 8, cast);
  return post(defender, item.name, html, { rolls: [result.roll] });
}

async function siegeBlast({ itemUuid, cast, defenderUuid }) {
  const item = await castItem(itemUuid, cast);
  const struck = await fromUuid(defenderUuid);
  const centre = tokenOf(struck)?.object;
  if (!centre) return ui.notifications.warn(L('NoToken'));
  const radius = item.system.rules.blastRadius;
  const blast = await rollRows(item, 1, cast);
  const parts = [blast.html];
  for (const token of creatures().filter(token => token === centre || measureTokenDistance(centre, token) <= radius)) {
    parts.push(await hurt(token.actor, item.actor, blast.entries), statusSave(item, 1, token.actor, 'deafened', 1, cast));
  }
  return post(item.actor, item.name, parts.join(''));
}

/* ---------------------------------------- Sturmklinge ---------------------------------------- */

/** The targeted creature was hit and wears metal: the lightning arcs to the nearest other creature. */
async function arc({ attackerUuid, distance, name, entries, hitSave }) {
  const struck = resolveClickDefender();
  const centre = tokenOf(struck)?.object;
  if (!centre) return ui.notifications.warn(L('NoTargets'));
  if (!wearsMetal(struck)) return ui.notifications.warn(L('ArcNoMetal', { name: struck.name }));
  const next = creatures()
    .filter(token => token.actor.uuid !== struck.uuid && token.actor.uuid !== attackerUuid)
    .map(token => ({ token, distance: measureTokenDistance(centre, token) }))
    .filter(entry => entry.distance <= distance)
    .sort((a, b) => a.distance - b.distance)[0];
  const attacker = await fromUuid(attackerUuid);
  if (!next) return post(attacker, name, line(L('Nobody')));
  const defender = next.token.actor;
  const html = line(L('ArcTo', { name: escape(defender.name) })) + await hurt(defender, attacker, entries)
    + (hitSave ? renderOnHitSaveHTML(attacker, hitSave, defender.uuid, 'SKSK.Storm.SaveAgainst') : '');
  return post(attacker, name, html);
}

/* ---------------------------------------- Buttons ---------------------------------------- */

async function ballHit({ itemUuid, cast, defenderUuid, entries, stacks, attack = 0, sceneId = null, regionId = null }) {
  const defender = await fromUuid(defenderUuid);
  const item = await castItem(itemUuid, cast);
  let html = '';
  let dealt = entries;
  if (attack <= (defender.system.magicResistance ?? 0)) {
    const resisted = !!defender.system.improvedMagicResistance;
    dealt = resisted ? [] : entries.map(entry => ({ ...entry, amount: Math.ceil(entry.amount / 2) }));
    html += line(game.i18n.localize(resisted ? 'SKSK.AttackRoll.SpellMissResisted' : 'SKSK.AttackRoll.SpellMissHalfDamage'));
  }
  html += await hurt(defender, item.actor, dealt);
  // Grounding takes the ball out of the air at the start of the caster's next turn.
  if (regionId && isWellGrounded(defender)) {
    const region = game.scenes.get(sceneId)?.regions.get(regionId);
    if (region?.isOwner) await region.setFlag('sksk', 'ball.ending', true);
    else requestGmAction('stormBallEnd', { sceneId, regionId });
    html += line(L('BallWillEnd'));
  }
  if (isWellGrounded(defender)) html += line(L('DazeAdvantage'));
  return post(defender, item.name, html + statusSave(item, 0, defender, 'dazed', stacks, cast));
}
registerGmRelayAction('stormBallEnd', async ({ sceneId, regionId }) => game.scenes.get(sceneId)?.regions.get(regionId)?.setFlag('sksk', 'ball.ending', true));

async function dodge({ itemUuid, cast, defenderUuid }) {
  const defender = await fromUuid(defenderUuid);
  if (!defender?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const item = await castItem(itemUuid, cast);
  if (!await payRp(defender, 2)) return;
  const result = await rollAttribute(defender, 'dex', dcOf(item, 1, cast), { suggested: getActorSkillLevel(defender, 'reflexes') >= 3 ? 'advantage' : null });
  if (!result) return;
  return post(defender, item.name, result.html + (result.success ? line(L('Escaped', { name: escape(defender.name) })) : ''), { rolls: [result.roll] });
}

const KINDS = { arc, blinkSelf, blinkAim, blinkBlock, blinkGo, strike, strikeDodge, strikeHit, siegeHit, siegeBlast, ballHit, dodge };

export async function stormFromChat(element) {
  const data = JSON.parse(decodeURIComponent(element.dataset.storm));
  return KINDS[data.kind]?.(data);
}
