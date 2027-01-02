/**
 * The area of a spell on the map (Foundry Scene Regions): a template the caster places from the chat card. It targets
 * everyone standing in it; a spell whose after-effect lies in the area ("area" trigger, data/spell.mjs#ongoing) keeps
 * the Region, and whoever starts or ends a turn inside takes one tick. Rounds count down at the caster's turns.
 * A Region may also carry effects for who stands in it (the spell's item effects flagged sksk.area "inside", "aura"
 * for a second circle around it, sksk.areaMode for the chosen mode) - Foundry puts them on and takes them off itself.
 * The caster of an area with temporary actions gets an effect that lists them in the Actions window.
 */
import { domainOffer } from './demonSpells.mjs';
import { areaShape, metresPerUnit, planElapsed } from './ongoingRules.mjs';
import { inAntimagic } from './spaceSpells.mjs';
import { tickAreaPayload, ongoingAttribute, parseOngoingAttribute, releaseHeld, getActorsInPlay } from './ongoing.mjs';
import { wallsOnPath, tokenCentre } from './walls.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { passedByGrounded } from './targetTraits.mjs';
import { getStatusStacks } from './statusEffects.mjs';
import { evaluateResourceFormula } from './resourceDefinitions.mjs';
import { parseModes } from './spellActionRules.mjs';
import { createHeatZones, padShape, centreOf, heatOf, advanceHeat, advanceHeatByTime, removeConcentrationHeat, temperatureAtPoint } from './temperature.mjs';
import { averageOf } from './fireRules.mjs';
import { lastPointOutside, doubleDice } from './natureRules.mjs';
import { burnIsCold, renderShrinkButton } from './fireSpells.mjs';
import { postBlastCard } from './spell-rolls.mjs';
import { constructTurn } from './earthSpells.mjs';
import { runWaveStep } from './chaosAreas.mjs';
import { computeDamageBonus, computeSavingThrowBonusSum } from './spells.mjs';
import { totemOffer } from './natureSpells.mjs';

/** The area data of a Region placed by a spell, or null. */
const areaOf = region => region.getFlag('sksk', 'area') ?? null;

/**
 * @param {Item} item
 * @param {{indicator: string, distance: number, width: (number|null), payloads: object[], heat?: object[],
 *   cast?: {overcharge?: number, light?: number}, label?: string}} area   heat: the zones of temperature of this cast
 *   (helpers/fireSpells.mjs#templateHeat).
 * @return {string}
 */
export function renderAreaButton(item, { indicator, distance, width = null, payloads, heat = [], cast = {}, label = '' }) {
  const area = areaSettings(item, cast);
  const extra = (area ? ` data-area="${encodeURIComponent(JSON.stringify(area))}"` : '')
    + (item.system.rules?.excludeCaster ? ' data-exclude="1"' : '')
    + (heat.length ? ` data-heat="${encodeURIComponent(JSON.stringify(heat))}"` : '');
  return `<button type="button" class="sksk-roll-hit-eval" data-action="placeSpellArea" data-item-uuid="${item.uuid}" data-shape="${indicator}" data-distance="${distance}" data-width="${width ?? ''}"${extra}${ongoingAttribute(payloads)}>
    ${label || game.i18n.localize('SKSK.Ongoing.PlaceArea')}
  </button>`;
}

const effectUuids = (item, test) => [...(item.effects ?? [])].filter(test).map(effect => `${item.uuid}.ActiveEffect.${effect.id}`);
const temporaryActions = item => (item.system.actions ?? []).some(action => action.where === 'temporary');

/** What the area of a spell does besides its after-effects; null if nothing. */
function areaSettings(item, cast = {}) {
  const rules = item.system.rules ?? {};
  const inside = effectUuids(item, effect => effect.flags?.sksk?.area === 'inside');
  const aura = effectUuids(item, effect => effect.flags?.sksk?.area === 'aura');
  const modes = Object.fromEntries([...(item.effects ?? [])].filter(effect => effect.flags?.sksk?.areaMode)
    .map(effect => [effect.flags.sksk.areaMode, `${item.uuid}.ActiveEffect.${effect.id}`]));
  const grant = temporaryActions(item);
  const fire = {
    light: cast.light ?? 0, sideBand: rules.sideBand ?? 0, follow: rules.areaFollow ?? 0, drains: !!rules.areaDrainsNearEnemies,
    blast: rules.blastDice ? { dice: rules.blastDice, max: rules.blastMax || 15, overcharge: cast.overcharge ?? 0, rounds: 0 } : null,
    // Lichtkugel: the area shines on the map.
    glow: !!rules.areaGlow,
    // Dunkelkugel, Nebel der Pestilenz: magical darkness on the map.
    ...(rules.darkness ? { darkness: true } : {}),
  };
  // Difficult terrain, a storm that lasts while its Unterhalt is paid and may burst, a middle of its own.
  const earth = {
    ...(rules.areaTerrain > 1 ? { terrain: rules.areaTerrain } : {}),
    ...(rules.sustainOnCast ? { sustainBound: true } : {}),
    ...(rules.centreRadius > 0 ? { centre: rules.centreRadius } : {}),
    ...(rules.construct === 'storm' && item.actor ? { storm: stormData(item) } : {}),
    ...(rules.crossingWall ? { wall: true } : {}), ...(rules.areaCarries ? { carries: true } : {}),
    // Raummagie (helpers/spaceSpells.mjs): attack malus, disturbed teleports, no magic.
    ...(rules.crossingMalus && item.actor ? { malus: Math.max(0, evaluateResourceFormula(rules.crossingMalus, item.actor)) } : {}),
    ...(rules.warpsSpace ? { warp: rules.warpsSpace } : {}), ...(rules.antimagic ? { antimagic: true } : {}),
    // Dornenwand: a failed save ends the movement at the wall.
    ...(rules.wallStops ? { stops: true } : {}),
    // Chaotischer Strom: casting inside saves (helpers/chaosSpells.mjs).
    ...(rules.castInterference ? { interference: rules.castInterference } : {}),
    // Chaossturm, Chaoswelle (helpers/chaosAreas.mjs).
    ...(rules.drift ? { drift: true } : {}),
    ...(rules.waveMetres > 0 ? { wave: { metres: rules.waveMetres, overcharge: cast.overcharge ?? 0, step: 0 } } : {}),
    // Lebendreich: actions offered at every turn of the caster.
    ...turnActions(item, cast),
    ...(rules.totemCharges && item.actor ? { totem: totemData(item, cast) } : {}),
    ...(rules.vortex && item.actor ? { vortex: vortexData(item) } : {}),
  };
  if (!inside.length && !aura.length && !Object.keys(modes).length && !grant && !Object.keys(earth).length
    && !fire.light && !fire.sideBand && !fire.follow && !fire.drains && !fire.blast && !fire.glow && !fire.darkness) return null;
  const rounds = String(rules.areaRounds ?? '').trim();
  return {
    itemUuid: item.uuid, name: item.name, img: item.img, inside, aura, auraRadius: rules.auraRadius ?? 0, modes,
    mode: rules.areaMode ?? '', modeList: parseModes((item.system.actions ?? []).find(action => action.kind === 'mode')?.modes),
    grant, casterUuid: item.actor?.uuid ?? null, ...fire, ...earth,
    rounds: rounds ? Math.max(1, evaluateResourceFormula(rounds, item.actor)) : null,
    concentration: !!item.system.castingMethods?.concentration,
  };
}

/** The actions a running area offers at the turn of its caster (data/spell.mjs#actions.atTurn). */
function turnActions(item, cast) {
  const list = (item.system.actions ?? []).map((action, index) => ({ action, index })).filter(({ action }) => action.atTurn);
  if (!list.length) return {};
  return {
    turnActions: list.map(({ action, index }) => ({
      itemUuid: item.uuid, index, cast: { overcharge: cast.overcharge ?? 0 }, upkeep: true,
      label: `${action.label}${action.manaCost > 0 ? ` (${action.manaCost} Mana)` : ''}`,
    })),
  };
}

/** Heilendes Totem: its charges and what one of them heals, worked out for the caster. */
function totemData(item, cast) {
  const { actor } = item;
  const rules = item.system.rules;
  const damage = (item.system.damages ?? []).find(entry => entry.trigger === 'action');
  if (!damage) return null;
  const extra = Array.from({ length: cast.overcharge ?? 0 }, () => rules.overchargeDice);
  const dice = [damage.formula, computeDamageBonus(damage, actor, item.system), ...extra].filter(Boolean).join(' + ');
  // Natürlicher Strom doubles what the totem heals, fixed at this cast.
  const formula = cast.stream === null || cast.stream === undefined ? dice : doubleDice(dice, cast.stream);
  return {
    charges: Math.max(0, Math.floor(evaluateResourceFormula(rules.totemCharges, actor))),
    formula: Roll.replaceFormulaData(formula, actor.getRollData(), { missing: '0' }), damageType: damage.damageType,
  };
}

/** Energiestrudel: what the creator of the vortex contests the spells cast in it with. */
function vortexData(item) {
  const save = item.system.savingThrows?.[0];
  return save ? { bonus: computeSavingThrowBonusSum(save, item.actor), label: save.label || item.name, testAttributes: save.testAttributes } : null;
}

/** What Manaresonanz does with a storm (helpers/earthSpells.mjs), worked out for its caster. */
function stormData(item) {
  const [first] = item.system.damages ?? [];
  const bonus = first ? computeDamageBonus(first, item.actor, item.system) : 0;
  const formula = item.system.rules.resonanceFormula;
  return {
    name: item.name, damageType: first?.damageType ?? 'earth', radius: item.system.rules.resonanceRadius ?? 0,
    formula: Roll.replaceFormulaData(bonus ? `${formula} + ${bonus}` : formula, item.actor.getRollData(), { missing: '0' }),
  };
}

/** The effects of an area in one of its modes. */
const modeEffects = (area, mode) => [...area.inside, ...(area.modes?.[mode] ? [area.modes[mode]] : [])];

const behaviour = effects => (effects.length ? [{ type: 'applyActiveEffect', name: 'sksk', system: { effects } }] : []);
/** Difficult terrain: walking through it costs so many times as much. */
const terrainBehaviour = factor => (factor > 1 ? [{ type: 'modifyMovementCost', name: 'sksk-terrain', system: { difficulties: { walk: factor } } }] : []);

/** Target the tokens whose centre lies in the Region; cones and lines do not hit their own caster. */
function targetTokens(region, casterUuid, indicator, excludeCaster = false) {
  const tokens = canvas.tokens.placeables.filter(token => {
    if (!token.actor || ((excludeCaster || ['cone', 'line'].includes(indicator)) && token.actor.uuid === casterUuid)) return false;
    const { x, y } = token.center;
    return region.testPoint({ x, y, elevation: token.document.elevation });
  });
  canvas.tokens.setTargets(tokens.map(token => token.id), { mode: 'replace' });
  return tokens;
}

const pixelsPerMetre = () => canvas.scene.grid.size / (canvas.scene.grid.distance * metresPerUnit(canvas.scene.grid.units));

/**
 * Place a template and target who stands in it.
 * @param {string} name
 * @param {string} indicator
 * @param {number} distance   Metres.
 * @param {number|null} width
 * @param {string|null} casterUuid
 * @return {Promise<{region: object, tokens: Token[]}|null>}
 */
export async function pickArea(name, indicator, distance, width = null, casterUuid = null, excludeCaster = false) {
  if (!canvas.scene) return null;
  const shape = areaShape(indicator, distance, pixelsPerMetre(), width);
  if (!shape) return null;
  if (Math.max(shape.radius ?? 0, shape.length ?? 0, shape.width ?? 0) < canvas.scene.grid.size / 4) {
    ui.notifications.warn(game.i18n.localize('SKSK.Ongoing.AreaTooSmall'));
  }
  // The other shapes keep the facing the mouse wheel gives them.
  const region = await canvas.regions.placeRegion({ name, shapes: [shape], color: game.user.color?.css ?? '#8844ff' }, { create: false });
  if (!region) return null;
  return { region, tokens: targetTokens(region, casterUuid, indicator, excludeCaster) };
}

/** Create the area (the GM does it for a player). */
export async function sendArea(data) {
  if (game.user.isGM) return createArea(data);
  if (!requestGmAction('createSpellArea', data)) ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
}

/** Handle the card's template button. */
export async function placeSpellAreaFromChat(button) {
  const item = await fromUuid(button.dataset.itemUuid);
  if (!item || !canvas.scene) return ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.ItemNotFound'));
  const indicator = button.dataset.shape;
  const distance = Number(button.dataset.distance);
  const width = Number(button.dataset.width) || null;
  const picked = await pickArea(item.name, indicator, distance, width, item.actor?.uuid ?? null, button.dataset.exclude === '1');
  if (!picked) return;
  ui.notifications.info(game.i18n.format('SKSK.Ongoing.AreaTargets', { count: picked.tokens.length }));

  const payloads = parseOngoingAttribute(button.dataset.ongoing).map(payload => payload.data);
  const area = button.dataset.area ? JSON.parse(decodeURIComponent(button.dataset.area)) : null;
  const heat = button.dataset.heat ? JSON.parse(decodeURIComponent(button.dataset.heat)) : [];
  if (!payloads.length && !area && !heat.length) return;
  // Feuerwand: the side of the wall that burns.
  if (area?.sideBand) {
    const side = await foundry.applications.api.DialogV2.prompt({
      window: { title: item.name },
      content: `<div class="form-group"><label>${game.i18n.localize('SKSK.Fire.Side')}</label><select name="side">
        <option value="1">${game.i18n.localize('SKSK.Fire.SideRight')}</option><option value="-1">${game.i18n.localize('SKSK.Fire.SideLeft')}</option></select></div>`,
      ok: { callback: (event, ok) => Number(ok.form.elements.side.value) },
      rejectClose: false,
    });
    area.side = side || 1;
  }
  // The mode the area starts in (Kontrolliere die Winde).
  if (area?.modeList.length) {
    const options = area.modeList.map(mode => `<option value="${foundry.utils.escapeHTML(mode.id)}" ${mode.id === area.mode ? 'selected' : ''}>${foundry.utils.escapeHTML(mode.label)}</option>`).join('');
    const chosen = await foundry.applications.api.DialogV2.prompt({
      window: { title: item.name },
      content: `<div class="form-group"><label>${game.i18n.localize('SKSK.SpellAction.Mode')}</label><select name="mode">${options}</select></div>`,
      ok: { callback: (event, ok) => ok.form.elements.mode.value },
      rejectClose: false,
    });
    if (chosen) area.mode = chosen;
  }
  return sendArea({ sceneId: canvas.scene.id, region: picked.region.toObject(), payloads, area, heat, placement: { indicator, distance, width } });
}

/** The strip beside a wall: a line of the band's width, shifted to one side. */
function sideShape(shape, side, band, scale) {
  const angle = (shape.rotation ?? 0) * Math.PI / 180;
  const width = band * scale;
  const offset = side * ((shape.width ?? 0) + width) / 2;
  return { ...shape, x: shape.x - offset * Math.sin(angle), y: shape.y + offset * Math.cos(angle), width };
}

/** The aura around a caster (Investitur): a circle that moves with the token. */
export async function placeSelfAura(item, payloads, radius) {
  const actor = item.actor;
  const token = actor?.token ?? canvas.scene?.tokens.find(token => token.actor?.uuid === actor?.uuid);
  if (!token?.parent || !payloads.length) return;
  const scene = token.parent;
  const { x, y } = centreOf(token);
  const size = radius * scene.grid.size / (scene.grid.distance * metresPerUnit(scene.grid.units));
  const data = {
    sceneId: scene.id, region: { shapes: [{ type: 'circle', x, y, radius: size }], color: '#ff6a00' }, attachment: token.id,
    payloads: payloads.map(payload => payload.data), area: null, selfAura: true, itemUuid: item.uuid,
    // Beißender Nebel: the cloud grows every round.
    extra: item.system.rules?.auraGrowth > 0 ? { growth: item.system.rules.auraGrowth } : {},
  };
  return sendArea(data);
}

async function createArea({ sceneId, region, payloads, area = null, placement = null, grantId = null, mode = null, remaining = undefined, heat = [], attachment = null, selfAura = false, itemUuid = null, group: kept = null, extra = {} }) {
  const scene = game.scenes.get(sceneId);
  if (!scene) return;
  delete region._id;
  const scale = scene.grid.size / (scene.grid.distance * metresPerUnit(scene.grid.units));
  // A moved area keeps its group: what it holds on creatures stays with it.
  const group = kept ?? foundry.utils.randomID();
  const zones = heat.map(entry => ({
    zone: { ...entry.zone, group: entry.tied ? group : null }, shape: padShape(region.shapes[0], (entry.padding ?? 0) * scale),
  }));
  // Only a change of temperature (Flammen): no area of its own.
  if (!payloads.length && !area) return createHeatZones(sceneId, zones);
  // A new aura takes the place of the old one of the same spell.
  if (selfAura) {
    const old = scene.regions.filter(other => areaOf(other)?.selfAura && areaOf(other).itemUuid === itemUuid).map(other => other.id);
    if (old.length) await scene.deleteEmbeddedDocuments('Region', old);
  }
  const main = payloads.filter(data => data.zone !== 'side');
  const side = payloads.filter(data => data.zone === 'side');
  const first = main[0] ?? payloads[0] ?? null;
  const casterUuid = first?.casterUuid ?? area?.casterUuid ?? null;
  const chosen = mode ?? area?.mode ?? '';
  const rounds = remaining !== undefined ? remaining : area?.rounds ?? first?.remaining ?? null;
  const flags = {
    payloads: main, casterUuid, remaining: rounds, pendingSeconds: 0, hit: {}, mode: chosen,
    concentration: !!area?.concentration || payloads.some(data => data.concentration), settings: area,
    group, selfAura, itemUuid: itemUuid ?? area?.itemUuid ?? first?.spellUuid ?? null,
    follow: area?.follow ?? 0, drains: !!area?.drains, blast: area?.blast ?? null,
    ...(area?.sustainBound ? { sustainBound: true } : {}), ...(area?.centre ? { centre: area.centre } : {}), ...(area?.storm ? { storm: area.storm } : {}),
    ...(area?.wall ? { wall: true } : {}), ...(area?.carries ? { carries: true } : {}), ...(area?.stops ? { stops: true } : {}),
    ...(area?.interference ? { interference: area.interference } : {}),
    ...(area?.drift ? { drift: true } : {}), ...(area?.wave ? { wave: area.wave } : {}),
    ...(area?.malus > 0 ? { malus: area.malus } : {}), ...(area?.warp ? { warp: area.warp } : {}), ...(area?.antimagic ? { antimagic: true } : {}), ...(area?.timeShield ? { timeShield: true } : {}),
    ...(area?.turnActions ? { turnActions: area.turnActions } : {}), ...(area?.totem ? { totem: area.totem } : {}), ...(area?.vortex ? { vortex: area.vortex } : {}),
    ...(area?.growth > 0 ? { growth: area.growth } : {}),
    // Dämonische Domäne: who stays out, what freeing oneself takes.
    ...extra,
  };
  // With modes the entries' labels name one mode each (Kontrolliere die Winde): the area keeps the spell's name.
  const labelled = first?.label && !area?.modeList?.length;
  region.name = labelled ? `${first.name}: ${first.label}` : first?.name ?? area.name;
  // Verzögerte Explosion from the third Überladung on: the sphere is invisible.
  region.visibility = area?.blast?.overcharge >= 3 ? CONST.REGION_VISIBILITY.LAYER : CONST.REGION_VISIBILITY.ALWAYS;
  region.flags = { sksk: { area: flags } };
  region.behaviors = area ? [...behaviour(modeEffects(area, chosen)), ...terrainBehaviour(area.terrain)] : [];
  if (attachment) region.attachment = { token: attachment };
  const documents = [region];
  const beside = (extra, name, flagged) => documents.push({
    name, visibility: region.visibility, color: region.color, shapes: [extra], behaviors: [],
    flags: { sksk: { area: { ...flags, ring: true, settings: null, blast: null, ...flagged } } },
  });
  // Fackellicht: the light reaches further than the heat.
  if (area?.light > 0) {
    beside({ type: 'circle', x: region.shapes[0].x, y: region.shapes[0].y, radius: area.light * scale }, `${region.name} (${area.light} m)`, { payloads: [], light: true });
  }
  // Feuerwand: the burning side.
  if (area?.sideBand && side.length) {
    beside(sideShape(region.shapes[0], area.side ?? 1, area.sideBand, scale), `${region.name} (${game.i18n.localize('SKSK.Fire.SideName')})`, { payloads: side });
  }
  // The second circle around the area (Tornado: no ranged attacks within 10 m).
  if (area?.aura.length && area.auraRadius > 0) {
    const [shape] = region.shapes;
    const grid = scene.grid;
    const radius = area.auraRadius * grid.size / (grid.distance * metresPerUnit(grid.units));
    documents.push({
      name: `${region.name} (${area.auraRadius} m)`, visibility: CONST.REGION_VISIBILITY.ALWAYS, color: region.color,
      shapes: [{ type: 'circle', x: shape.x, y: shape.y, radius }], behaviors: behaviour(area.aura),
      flags: { sksk: { area: { ...flags, payloads: [], settings: null, aura: true, ring: true, blast: null } } },
    });
  }
  const created = await scene.createEmbeddedDocuments('Region', documents);
  // Who stands in a wall that stops when it appears saves when leaving it.
  if (area?.stops) {
    const trapped = scene.tokens.filter(token => token.actor && token.testInsideRegion(created[0])).map(token => token.id);
    if (trapped.length) await created[0].setFlag('sksk', 'area.trapped', trapped);
  }
  await createHeatZones(sceneId, zones);
  // The wave starts as soon as it stands (not again when an area is put anew).
  if (area?.wave && !grantId) await runWaveStep(created[0]);
  if (area?.glow || area?.darkness) await setAreaLight(scene, group, region.shapes[0], area.darkness);
  if (area?.grant) await grantAreaActions(area, scene, created, { placement, payloads, grantId, mode: chosen, heat });
  if (!grantId) {
    // A burning area can be put out in part (Zauberkontrolle).
    const shrink = main.some(data => data.group === 'burn') ? renderShrinkButton(scene.id, created[0].id) : '';
    await ChatMessage.create({ content: `<div class="sksk-chat-card sksk-action-card"><div class="sksk-roll-line">${game.i18n.format('SKSK.Ongoing.AreaCreated', { name: foundry.utils.escapeHTML(region.name) })}</div>${shrink}</div>` });
  }
}
registerGmRelayAction('createSpellArea', createArea);

const areaLights = (scene, group) => scene.lights.filter(light => light.flags?.sksk?.spellLight === group);

/**
 * The light of an area: bright to half its radius, dim up to it. A moved area takes it along. Darkness is a light that
 * takes away: it fills the whole radius.
 */
async function setAreaLight(scene, group, shape, darkness = false) {
  const old = areaLights(scene, group).map(light => light.id);
  if (old.length) await scene.deleteEmbeddedDocuments('AmbientLight', old);
  const radius = (shape.radius ?? 0) / scene.grid.size * scene.grid.distance;
  if (!radius) return;
  await scene.createEmbeddedDocuments('AmbientLight', [{
    x: Math.round(shape.x), y: Math.round(shape.y),
    config: darkness ? { dim: radius, bright: radius, negative: true, priority: 20 } : { dim: radius, bright: radius / 2, color: '#fff4c2', alpha: 0.25 },
    flags: { sksk: { spellLight: group } },
  }]);
}

/** The effect on the caster that offers the actions of an area while it lasts. */
async function grantAreaActions(area, scene, regions, { placement, payloads, grantId, mode, heat = [] }) {
  const caster = area.casterUuid ? await fromUuid(area.casterUuid) : null;
  if (!caster) return;
  const data = { sceneId: scene.id, regionIds: regions.map(region => region.id), area, placement, payloads, mode, heat };
  const old = grantId ? caster.effects.get(grantId) : null;
  if (old) return old.update({ 'flags.sksk.spellActions': data });
  await caster.createEmbeddedDocuments('ActiveEffect', [{
    name: area.name, img: area.img, origin: area.itemUuid, flags: { sksk: { spellActions: data } },
  }]);
}

/**
 * Place the area of a running spell anew (Tornado): the old Regions go, the rounds left and the mode stay.
 * @param {Actor} caster
 * @param {ActiveEffect} effect   The effect that grants the action.
 * @param {number} maxMetres   0 = any distance.
 * @return {Promise<boolean>}
 */
export async function moveArea(caster, effect, maxMetres = 0) {
  const data = effect.getFlag('sksk', 'spellActions');
  const scene = game.scenes.get(data?.sceneId);
  if (!data?.placement || !scene || canvas.scene?.id !== scene.id) {
    ui.notifications.warn(game.i18n.localize('SKSK.SpellAction.NoArea'));
    return false;
  }
  const old = scene.regions.get(data.regionIds[0]);
  const { indicator, distance, width } = data.placement;
  const picked = await pickArea(effect.name, indicator, distance, width, caster.uuid);
  if (!picked) return false;
  const region = picked.region.toObject();
  let moved = 0;
  if (old) {
    const from = old.shapes[0];
    const to = region.shapes[0];
    const metres = Math.hypot(to.x - from.x, to.y - from.y) / scene.grid.size * scene.grid.distance * metresPerUnit(scene.grid.units);
    moved = metres;
    if (maxMetres > 0 && metres > maxMetres + 0.5) {
      ui.notifications.warn(game.i18n.format('SKSK.SpellAction.TooFar', { metres: Math.round(metres), max: maxMetres }));
      return false;
    }
  }
  // Lichtkugel: it cannot be sent further from its caster than it would follow.
  const follow = data.area?.follow ?? 0;
  const own = follow > 0 ? scene.tokens.find(token => token.actor?.uuid === caster.uuid) : null;
  if (own) {
    const to = region.shapes[0];
    const centre = centreOf(own);
    const metres = Math.hypot(to.x - centre.x, to.y - centre.y) / scene.grid.size * scene.grid.distance * metresPerUnit(scene.grid.units);
    if (metres > follow + 0.5) {
      ui.notifications.warn(game.i18n.format('SKSK.SpellAction.TooFar', { metres: Math.round(metres), max: follow }));
      return false;
    }
  }
  const request = {
    casterUuid: caster.uuid, effectId: effect.id,
    create: {
      sceneId: scene.id, region, payloads: data.payloads, area: data.area, placement: data.placement,
      grantId: effect.id, mode: data.mode, remaining: old ? areaOf(old)?.remaining ?? null : null, heat: data.heat ?? [],
      group: old && areaOf(old)?.carries ? areaOf(old).group : null,
    },
  };
  if (old && areaOf(old)?.carries) {
    const from = old.shapes[0];
    const to = region.shapes[0];
    request.carry = { group: areaOf(old).group, dx: to.x - from.x, dy: to.y - from.y };
  }
  if (game.user.isGM) await replaceArea(request);
  else if (!requestGmAction('replaceSpellArea', request)) return false;
  return { metres: moved };
}

/** The creatures an area holds are taken along when it moves. */
async function carryHeld(scene, { group, dx, dy }) {
  const updates = scene.tokens.filter(token => token.actor?.effects.some(effect => effect.getFlag('sksk', 'heldBy') === group))
    .map(token => ({ _id: token.id, x: Math.round(token._source.x + dx), y: Math.round(token._source.y + dy) }));
  if (updates.length) await scene.updateEmbeddedDocuments('Token', updates, { skskCarried: true });
}

/** Feuerwand: lowered for one round. */
export async function lowerArea(effect) {
  const data = effect.getFlag('sksk', 'spellActions');
  const scene = game.scenes.get(data?.sceneId);
  const request = { sceneId: scene?.id, regionIds: data?.regionIds ?? [] };
  if (game.user.isGM) await setLowered(request);
  else requestGmAction('lowerSpellArea', request);
}

async function setLowered({ sceneId, regionIds }) {
  const scene = game.scenes.get(sceneId);
  for (const id of regionIds) await scene?.regions.get(id)?.setFlag('sksk', 'area.lowered', game.combat?.round ?? 0);
}
registerGmRelayAction('lowerSpellArea', setLowered);

/* ---------------------------------------- Verzögerte Explosion ---------------------------------------- */

/** The sphere(s) of a spell go off: the card with attack, damage and saves; the Regions go. */
async function explode(region) {
  const area = areaOf(region);
  const item = area.itemUuid ? await fromUuid(area.itemUuid) : null;
  if (item) {
    if (canvas.scene?.id === region.parent.id) {
      const tokens = canvas.tokens.placeables.filter(token => token.actor && region.testPoint({ x: token.center.x, y: token.center.y, elevation: token.document.elevation }));
      canvas.tokens.setTargets(tokens.map(token => token.id), { mode: 'replace' });
    }
    await postBlastCard(item, area.blast);
  }
  await region.delete();
}

/** The "Berührt" action: every sphere of the spell explodes. */
export async function detonate(itemUuid) {
  if (!game.user.isGM) return requestGmAction('detonateSpell', { itemUuid });
  for (const scene of game.scenes) {
    for (const region of [...scene.regions.filter(region => areaOf(region)?.blast && areaOf(region).itemUuid === itemUuid)]) await explode(region);
  }
  return true;
}
registerGmRelayAction('detonateSpell', ({ itemUuid }) => detonate(itemUuid));

async function replaceArea({ casterUuid, effectId, create, carry = null }) {
  const caster = await fromUuid(casterUuid);
  const effect = caster?.effects.get(effectId);
  if (!effect) return;
  const scene = game.scenes.get(create.sceneId);
  const oldIds = effect.getFlag('sksk', 'spellActions').regionIds.filter(id => scene.regions.has(id));
  // The effect first learns its new Regions, then the old ones go.
  await createArea(create);
  if (carry && oldIds.length) await scene.updateEmbeddedDocuments('Region', oldIds.map(id => ({ _id: id, 'flags.sksk.area.replaced': true })));
  if (oldIds.length) await scene.deleteEmbeddedDocuments('Region', oldIds);
  if (carry) await carryHeld(scene, carry);
}
registerGmRelayAction('replaceSpellArea', replaceArea);

/** Choose the mode of a running area (Kontrolliere die Winde); "stopped" takes the effects away. */
export async function setAreaMode(caster, effect, mode) {
  const request = { casterUuid: caster.uuid, effectId: effect.id, mode };
  if (game.user.isGM) return applyAreaMode(request);
  return requestGmAction('setSpellAreaMode', request);
}

async function applyAreaMode({ casterUuid, effectId, mode }) {
  const caster = await fromUuid(casterUuid);
  const effect = caster?.effects.get(effectId);
  const data = effect?.getFlag('sksk', 'spellActions');
  const region = game.scenes.get(data?.sceneId)?.regions.get(data.regionIds[0]);
  if (!region) return;
  await region.setFlag('sksk', 'area.mode', mode);
  const effects = modeEffects(data.area, mode);
  const current = region.behaviors.find(entry => entry.type === 'applyActiveEffect');
  // Removing and creating the behaviour takes the old effects off everyone inside and puts the new ones on.
  if (current) await region.deleteEmbeddedDocuments('RegionBehavior', [current.id]);
  if (effects.length) await region.createEmbeddedDocuments('RegionBehavior', behaviour(effects));
  await effect.update({ 'flags.sksk.spellActions.mode': mode });
}
registerGmRelayAction('setSpellAreaMode', applyAreaMode);

/**
 * One tick of one payload of a Region for one token, at most once per round (an area that also catches who enters it
 * counts turn and entry together).
 * @return {Promise<string>}
 */
async function tickToken(region, token, data, moment, stop = null) {
  // A mode of the area, or only certain creatures (flying ones in a downwind).
  if (data.areaMode && areaOf(region).mode !== data.areaMode) return '';
  const only = String(data.onlyStatuses ?? '').split(',').map(id => id.trim()).filter(Boolean);
  if (only.length && !only.some(id => getStatusStacks(token.actor, id) > 0 || token.actor.statuses.has(id))) return '';
  const combat = game.combat;
  const area = areaOf(region);
  // Antimagiefeld: spell areas do nothing to who stands in it.
  if (inAntimagic(token.actor)) return '';
  // Dämonische Domäne: left out by the caster, or kept off for this round.
  if (area.excluded?.includes(token.actor.uuid)) return '';
  if (combat && (area.freed?.[token.id] ?? 0) >= combat.round) return '';
  if (data.centreOnly && !inCentre(region, token)) return '';
  if (data.outerOnly && inCentre(region, token)) return '';
  // The well grounded are no target of it.
  if (passedByGrounded(token.actor, data.traits)) return '';
  // Lowered for this round; an aura does not burn its own caster.
  if (combat && area.lowered === combat.round) return '';
  if (area.selfAura && token.actor.uuid === area.casterUuid) return '';
  // Burning areas (and mists) of one kind together hit a creature only once a round.
  if (/^(burn|mist)/.test(data.group ?? '') && combat) {
    const flag = `${data.group}Round`;
    const hit = token.actor.getFlag('sksk', flag);
    if (hit?.combat === combat.id && hit.round === combat.round) return '';
    await token.actor.setFlag('sksk', flag, { combat: combat.id, round: combat.round });
  }
  // Fackellicht: in the same square as the flame it is worse.
  const [shape] = region.shapes;
  const centre = centreOf(token);
  if (data.centreEntries && Math.hypot(centre.x - shape.x, centre.y - shape.y) <= region.parent.grid.size / 2) {
    data = { ...data, entries: data.centreEntries };
  }
  // Every entry of the area acts once a round on its own.
  const key = `${data.onEnter || data.timing === 'enter' ? token.id : `${token.id}-${moment}`}-${data.slot ?? 0}${data.centreOnly ? '-centre' : ''}`;
  // A wall that stops asks again at every further try.
  // Elektrisches Feld: once per turn of whoever's turn it is, not once per round.
  const stamp = combat ? (data.perTurn ? combat.round * 1000 + (combat.turn ?? 0) : combat.round) : 0;
  if (!(stop && moment === 'enter') && combat && areaOf(region).hit?.[key] === stamp) return '';
  if (combat) await region.setFlag('sksk', `area.hit.${key}`, stamp);
  // Inferno: the damage follows the temperature of the spot.
  if (data.heatDivisor > 0) {
    const amount = Math.floor(temperatureAtPoint(region.parent, centre) / data.heatDivisor);
    if (amount <= 0) return '';
    data = { ...data, entries: [{ formula: String(amount), factor: 1, damageType: 'fire', onSave: 'none' }] };
  }
  // What holds and what pulls needs to know its area and its middle.
  data = { ...data, ...(stop ? { areaStop: { sceneId: region.parent.id, tokenId: token.id, x: stop.x, y: stop.y } } : {}), areaGroup: area.group, ...(data.pull > 0 ? { areaPull: { sceneId: region.parent.id, tokenId: token.id, x: shape.x, y: shape.y } } : {}) };
  return tickAreaPayload(token.actor, data, region.name, { offer: moment === 'turnStart' });
}

/** Whether a token stands in the middle of an area (Splittersturm: the occupied squares). */
function inCentre(region, token) {
  const [shape] = region.shapes;
  const centre = centreOf(token);
  const scene = region.parent;
  const reach = (areaOf(region).centre ?? 0) * scene.grid.size / (scene.grid.distance * metresPerUnit(scene.grid.units));
  return Math.abs(centre.x - shape.x) <= reach && Math.abs(centre.y - shape.y) <= reach;
}

/**
 * The creature starts or ends its turn: every spell area it stands in takes its tick.
 * @return {Promise<string[]>}
 */
export async function handleAreaTurn(actor, phase) {
  const scene = canvas.scene;
  const token = scene?.tokens.find(token => token.actor?.uuid === actor.uuid);
  if (!token) return [];
  const sections = [];
  const due = [];
  for (const region of scene.regions.filter(areaOf)) {
    if (!token.testInsideRegion(region)) continue;
    for (const data of areaOf(region).payloads.filter(data => data.timing === phase)) due.push({ region, data });
  }
  // Of the burning areas the strongest one counts (it is taken first, the others then skip).
  const strength = data => data.entries.reduce((sum, entry) => sum + averageOf(entry.formula) * (entry.factor ?? 1), 0);
  due.sort((a, b) => (a.data.group === 'burn' && b.data.group === 'burn' ? strength(b.data) - strength(a.data) : 0));
  for (const { region, data } of due) sections.push(await tickToken(region, token, data, phase));
  // Dämonische Domäne: at the end of the turn the creature may keep it off.
  if (phase === 'turnEnd') {
    for (const region of scene.regions.filter(region => areaOf(region)?.domain)) {
      const area = areaOf(region);
      if (!token.testInsideRegion(region) || area.casterUuid === actor.uuid || area.excluded?.includes(actor.uuid)) continue;
      sections.push(await domainOffer(actor, { sceneId: scene.id, regionId: region.id, group: area.group, dc: area.domain.dc, name: region.name }));
    }
  }
  if (phase === 'turnStart') {
    for (const region of scene.regions.filter(region => areaOf(region)?.totem)) {
      if (token.testInsideRegion(region)) sections.push(totemOffer(region, token));
    }
  }
  return sections.filter(Boolean);
}

/** An area whose Unterhalt is being paid does not run out. */
async function isSustained(area) {
  const item = area.itemUuid ? await fromUuid(area.itemUuid) : null;
  return !!item?.system.sustaining;
}

/**
 * At the caster's turn: its areas lose a round (also gone once its Concentration is), and those that act at this moment
 * hit everyone inside.
 * @return {Promise<string[]>}
 */
export async function handleAreaRounds(actor) {
  const sections = [];
  await advanceHeat(1, zone => zone.casterUuid === actor.uuid);
  for (const region of [...(canvas.scene?.regions.filter(areaOf) ?? [])]) {
    const area = areaOf(region);
    if (area.casterUuid !== actor.uuid || !canvas.scene.regions.has(region.id)) continue;
    if ((area.concentration || area.payloads.some(data => data.concentration)) && getStatusStacks(actor, 'concentration') <= 0) {
      if (area.blast) await explode(region);
      else await region.delete();
      continue;
    }
    // A storm whose Unterhalt is not paid any more is over.
    if (area.sustainBound && !(await isSustained(area))) {
      await region.delete();
      continue;
    }
    // Chaoswelle: the next band; it ends with its reach.
    if (area.wave) {
      await runWaveStep(region);
      if (!canvas.scene.regions.has(region.id)) continue;
    }
    // The columns act at their creator's turn.
    if (area.construct) sections.push(await constructTurn(region, actor));
    // Lebendreich: what the caster may do with the area now.
    for (const offer of area.ring ? [] : area.turnActions ?? []) {
      sections.push(`<button type="button" class="sksk-apply-damage" data-action="spellCardAction" data-spell="${encodeURIComponent(JSON.stringify(offer))}">${foundry.utils.escapeHTML(offer.label)}</button>`);
    }
    // A burning area that has cooled down goes out.
    if (!area.ring && area.payloads.some(data => data.group === 'burn') && burnIsCold(region)) {
      await region.delete();
      continue;
    }
    if (area.growth > 0 && !area.ring) {
      const scene = region.parent;
      const step = area.growth * scene.grid.size / (scene.grid.distance * metresPerUnit(scene.grid.units));
      await region.update({ shapes: region.toObject().shapes.map(shape => ({ ...shape, radius: shape.radius + step })) });
    }
    // Verzögerte Explosion gathers strength with every round it is held.
    if (area.blast) await region.setFlag('sksk', 'area.blast.rounds', Math.min(area.blast.max, (area.blast.rounds ?? 0) + 1));
    for (const data of area.payloads.filter(data => data.timing === 'casterTurnStart')) {
      for (const token of canvas.scene.tokens.filter(token => token.actor && token.testInsideRegion(region))) {
        sections.push(await tickToken(region, token, data, 'casterTurnStart'));
      }
    }
    // The rings around an area go with it.
    if (area.ring || area.remaining === null || await isSustained(area)) continue;
    // Fackellicht: an enemy in the light costs one more round.
    let lost = 1;
    if (area.drains) {
      const own = canvas.scene.tokens.find(token => token.actor?.uuid === actor.uuid)?.disposition ?? 1;
      if (canvas.scene.tokens.some(token => token.actor && token.disposition === -own && token.testInsideRegion(region))) lost = 2;
    }
    if (area.remaining <= lost) await region.delete();
    else await region.setFlag('sksk', 'area.remaining', area.remaining - lost);
  }
  return sections.filter(Boolean);
}

/** The areas with "beim Betreten" a token stands in. */
function enterRegions(token) {
  return (token.parent?.regions.filter(region => areaOf(region)?.totem || areaOf(region)?.payloads.some(data => data.onEnter || data.timing === 'enter')) ?? [])
    .filter(region => token.testInsideRegion(region));
}

/** Entries that act on whoever moves in. */
const actsOnEntry = data => data.onEnter || data.timing === 'enter';

/** A creature that left an area loses what only held inside it. */
async function releaseLeft(token) {
  const groups = new Set(token.actor?.effects.map(effect => effect.getFlag('sksk', 'heldBy')).filter(Boolean));
  for (const group of groups) {
    if (token.parent.regions.some(region => areaOf(region)?.group === group && !areaOf(region).ring && token.testInsideRegion(region))) continue;
    for (const section of await releaseHeld(token.actor, group)) {
      await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: token.actor }), content: `<div class="sksk-chat-card sksk-action-card">${section}</div>` });
    }
  }
}

/** Creatures moving into an area that acts on entry (only in Combat, by the active GM's client). */
export function registerSpellAreaHooks() {
  // The actions an area granted go with its last Region.
  Hooks.on('deleteRegion', async region => {
    // The rings and tied zones of temperature end with their area.
    const main = region.getFlag('sksk', 'area');
    if (main?.group && !main.ring && !main.replaced && game.user.id === game.users.activeGM?.id) {
      const scene = region.parent;
      const ids = scene.regions.filter(other => other.id !== region.id
        && (areaOf(other)?.group === main.group || heatOf(other)?.group === main.group)).map(other => other.id);
      if (ids.length) await scene.deleteEmbeddedDocuments('Region', ids);
      const lights = areaLights(scene, main.group).map(light => light.id);
      if (lights.length) await scene.deleteEmbeddedDocuments('AmbientLight', lights);
    }
    // The area is gone: what it held on creatures goes too.
    if (main?.group && !main.ring && !main.replaced && game.user.id === game.users.activeGM?.id
      && !game.scenes.some(scene => scene.regions.some(other => other.id !== region.id && areaOf(other)?.group === main.group && !areaOf(other).ring))) {
      for (const actor of getActorsInPlay()) await releaseHeld(actor, main.group);
    }
    const casterUuid = region.getFlag('sksk', 'area')?.casterUuid;
    if (!casterUuid || game.user.id !== game.users.activeGM?.id) return;
    const caster = await fromUuid(casterUuid);
    for (const effect of [...(caster?.effects ?? [])]) {
      const granted = effect.getFlag('sksk', 'spellActions');
      if (!granted?.regionIds?.includes(region.id)) continue;
      const left = granted.regionIds.filter(id => id !== region.id && region.parent.regions.has(id));
      if (!left.length) await effect.delete();
    }
  });
  Hooks.on('preUpdateToken', (token, changes, options) => {
    if (!(('x' in changes) || ('y' in changes))) return;
    options.skskMoveFrom = { ...tokenCentre(token), uuid: token.uuid };
    options.skskInAreas = enterRegions(token).map(region => region.id);
    options.skskInCentres = enterRegions(token).filter(region => areaOf(region).centre && inCentre(region, token)).map(region => region.id);
  });
  // Fackellicht follows its caster once the leash is stretched.
  Hooks.on('updateToken', async (token, changes) => {
    if (game.user.id !== game.users.activeGM?.id || !(('x' in changes) || ('y' in changes)) || !token.actor) return;
    const scene = token.parent;
    const scale = scene.grid.size / (scene.grid.distance * metresPerUnit(scene.grid.units));
    const centre = centreOf(token);
    for (const region of scene.regions.filter(region => areaOf(region)?.follow > 0 && !areaOf(region).ring && areaOf(region).casterUuid === token.actor.uuid)) {
      const [shape] = region.shapes;
      const distance = Math.hypot(shape.x - centre.x, shape.y - centre.y);
      const leash = areaOf(region).follow * scale;
      if (distance <= leash) continue;
      const factor = (distance - leash) / distance;
      const dx = (centre.x - shape.x) * factor;
      const dy = (centre.y - shape.y) * factor;
      const group = areaOf(region).group;
      const updates = scene.regions.filter(other => areaOf(other)?.group === group || heatOf(other)?.group === group)
        .map(other => ({ _id: other.id, shapes: other.toObject().shapes.map(entry => ({ ...entry, x: entry.x + dx, y: entry.y + dy })) }));
      await scene.updateEmbeddedDocuments('Region', updates);
      const lights = areaLights(scene, group).map(light => ({ _id: light.id, x: Math.round(light.x + dx), y: Math.round(light.y + dy) }));
      if (lights.length) await scene.updateEmbeddedDocuments('AmbientLight', lights);
    }
  });
  Hooks.on('updateToken', async (token, changes, options) => {
    if (game.user.id !== game.users.activeGM?.id || !(('x' in changes) || ('y' in changes)) || !token.actor) return;
    await releaseLeft(token);
    if (!game.combat?.started || !options.skskInAreas || options.skskCarried) return;
    const fresh = enterRegions(token).filter(region => !options.skskInAreas.includes(region.id)
      || (areaOf(region).centre && inCentre(region, token) && !(options.skskInCentres ?? []).includes(region.id)));
    // A wall is also passed by who ends up beyond it.
    const from = options.skskMoveFrom;
    if (from?.uuid === token.uuid && !options.skskTeleport) {
      for (const region of wallsOnPath(token.parent, from, tokenCentre(token), token._source.elevation ?? 0)) {
        if (!options.skskInAreas.includes(region.id) && !fresh.some(other => other.id === region.id)) fresh.push(region);
      }
    }
    const post = async section => section && ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: token.actor }),
      content: `<div class="sksk-chat-card sksk-action-card">${section}</div>`,
    });
    for (const region of fresh) {
      // Already inside, now in the middle: only what belongs to the middle is new.
      const middleOnly = options.skskInAreas.includes(region.id);
      if (areaOf(region).totem) await post(totemOffer(region, token));
      // Dornenwand: where the movement ends on a failed save.
      const stop = areaOf(region).stops && from?.uuid === token.uuid
        ? lastPointOutside(from, tokenCentre(token), point => region.testPoint({ ...point, elevation: token._source.elevation ?? 0 })) ?? from : null;
      for (const data of areaOf(region).payloads.filter(data => actsOnEntry(data) && (!middleOnly || data.centreOnly))) {
        await post(await tickToken(region, token, data, 'enter', stop));
      }
    }
    // Who was in a wall when it appeared saves on the way out.
    for (const region of token.parent.regions.filter(region => areaOf(region)?.trapped?.includes(token.id))) {
      if (token.testInsideRegion(region)) continue;
      await region.setFlag('sksk', 'area.trapped', areaOf(region).trapped.filter(id => id !== token.id));
      for (const data of areaOf(region).payloads.filter(actsOnEntry)) {
        await post(await tickToken(region, token, data, 'enter', from?.uuid === token.uuid ? from : null));
      }
    }
  });
}

/** World time passed outside of Combat: areas run out. */
export async function advanceAreasByTime(seconds) {
  await advanceHeatByTime(seconds);
  for (const scene of game.scenes) {
    for (const region of [...scene.regions.filter(areaOf)]) {
      const area = areaOf(region);
      if (area.ring || !scene.regions.has(region.id) || await isSustained(area)) continue;
      const plan = planElapsed({ seconds, pending: area.pendingSeconds, remaining: area.remaining });
      if (plan.expired) await region.delete();
      else await region.update({ 'flags.sksk.area.remaining': plan.remaining, 'flags.sksk.area.pendingSeconds': plan.pending });
    }
  }
}

/** Concentration lost: the caster's areas go. */
export async function removeConcentrationAreas(casterUuid) {
  await removeConcentrationHeat(casterUuid);
  for (const scene of game.scenes) {
    for (const region of [...scene.regions.filter(region => areaOf(region)?.casterUuid === casterUuid)]) {
      const area = areaOf(region);
      if (!area || !scene.regions.has(region.id) || area.ring) continue;
      if (!area.concentration && !area.payloads.some(data => data.concentration)) continue;
      // Verzögerte Explosion goes off when the Concentration ends.
      if (area.blast) await explode(region);
      else await region.delete();
    }
  }
}
