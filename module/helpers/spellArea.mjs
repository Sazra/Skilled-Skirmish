/**
 * The area of a spell on the map (Foundry Scene Regions): a template the caster places from the chat card. It targets
 * everyone standing in it; a spell whose after-effect lies in the area ("area" trigger, data/spell.mjs#ongoing) keeps
 * the Region, and whoever starts or ends a turn inside takes one tick. Rounds count down at the caster's turns.
 * A Region may also carry effects for who stands in it (the spell's item effects flagged sksk.area "inside", "aura"
 * for a second circle around it, sksk.areaMode for the chosen mode) - Foundry puts them on and takes them off itself.
 * The caster of an area with temporary actions gets an effect that lists them in the Actions window.
 */
import { areaShape, metresPerUnit, planElapsed } from './ongoingRules.mjs';
import { tickAreaPayload, ongoingAttribute, parseOngoingAttribute } from './ongoing.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { getStatusStacks } from './statusEffects.mjs';
import { evaluateResourceFormula } from './resourceDefinitions.mjs';
import { parseModes } from './spellActionRules.mjs';

/** The area data of a Region placed by a spell, or null. */
const areaOf = region => region.getFlag('sksk', 'area') ?? null;

/**
 * @param {Item} item
 * @param {{indicator: string, distance: number, width: (number|null), payloads: object[]}} area
 * @return {string}
 */
export function renderAreaButton(item, { indicator, distance, width = null, payloads }) {
  const area = areaSettings(item);
  const extra = area ? ` data-area="${encodeURIComponent(JSON.stringify(area))}"` : '';
  return `<button type="button" class="sksk-roll-hit-eval" data-action="placeSpellArea" data-item-uuid="${item.uuid}" data-shape="${indicator}" data-distance="${distance}" data-width="${width ?? ''}"${extra}${ongoingAttribute(payloads)}>
    ${game.i18n.localize('SKSK.Ongoing.PlaceArea')}
  </button>`;
}

const effectUuids = (item, test) => [...(item.effects ?? [])].filter(test).map(effect => `${item.uuid}.ActiveEffect.${effect.id}`);
const temporaryActions = item => (item.system.actions ?? []).some(action => action.where === 'temporary');

/** What the area of a spell does besides its after-effects; null if nothing. */
function areaSettings(item) {
  const rules = item.system.rules ?? {};
  const inside = effectUuids(item, effect => effect.flags?.sksk?.area === 'inside');
  const aura = effectUuids(item, effect => effect.flags?.sksk?.area === 'aura');
  const modes = Object.fromEntries([...(item.effects ?? [])].filter(effect => effect.flags?.sksk?.areaMode)
    .map(effect => [effect.flags.sksk.areaMode, `${item.uuid}.ActiveEffect.${effect.id}`]));
  const grant = temporaryActions(item);
  if (!inside.length && !aura.length && !Object.keys(modes).length && !grant) return null;
  const rounds = String(rules.areaRounds ?? '').trim();
  return {
    itemUuid: item.uuid, name: item.name, img: item.img, inside, aura, auraRadius: rules.auraRadius ?? 0, modes,
    mode: rules.areaMode ?? '', modeList: parseModes((item.system.actions ?? []).find(action => action.kind === 'mode')?.modes),
    grant, casterUuid: item.actor?.uuid ?? null,
    rounds: rounds ? Math.max(1, evaluateResourceFormula(rounds, item.actor)) : null,
    concentration: !!item.system.castingMethods?.concentration,
  };
}

/** The effects of an area in one of its modes. */
const modeEffects = (area, mode) => [...area.inside, ...(area.modes?.[mode] ? [area.modes[mode]] : [])];

const behaviour = effects => (effects.length ? [{ type: 'applyActiveEffect', name: 'sksk', system: { effects } }] : []);

/** Target the tokens whose centre lies in the Region; cones and lines do not hit their own caster. */
function targetTokens(region, casterUuid, indicator) {
  const tokens = canvas.tokens.placeables.filter(token => {
    if (!token.actor || (['cone', 'line'].includes(indicator) && token.actor.uuid === casterUuid)) return false;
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
export async function pickArea(name, indicator, distance, width = null, casterUuid = null) {
  if (!canvas.scene) return null;
  const shape = areaShape(indicator, distance, pixelsPerMetre(), width);
  if (!shape) return null;
  if (Math.max(shape.radius ?? 0, shape.length ?? 0, shape.width ?? 0) < canvas.scene.grid.size / 4) {
    ui.notifications.warn(game.i18n.localize('SKSK.Ongoing.AreaTooSmall'));
  }
  // The other shapes keep the facing the mouse wheel gives them.
  const region = await canvas.regions.placeRegion({ name, shapes: [shape], color: game.user.color?.css ?? '#8844ff' }, { create: false });
  if (!region) return null;
  return { region, tokens: targetTokens(region, casterUuid, indicator) };
}

/** Create the area (the GM does it for a player). */
async function sendArea(data) {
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
  const picked = await pickArea(item.name, indicator, distance, width, item.actor?.uuid ?? null);
  if (!picked) return;
  ui.notifications.info(game.i18n.format('SKSK.Ongoing.AreaTargets', { count: picked.tokens.length }));

  const payloads = parseOngoingAttribute(button.dataset.ongoing).map(payload => payload.data);
  const area = button.dataset.area ? JSON.parse(decodeURIComponent(button.dataset.area)) : null;
  if (!payloads.length && !area) return;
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
  return sendArea({ sceneId: canvas.scene.id, region: picked.region.toObject(), payloads, area, placement: { indicator, distance, width } });
}

async function createArea({ sceneId, region, payloads, area = null, placement = null, grantId = null, mode = null, remaining = undefined }) {
  const scene = game.scenes.get(sceneId);
  if (!scene) return;
  delete region._id;
  const first = payloads[0] ?? null;
  const casterUuid = first?.casterUuid ?? area?.casterUuid ?? null;
  const chosen = mode ?? area?.mode ?? '';
  const rounds = remaining !== undefined ? remaining : area?.rounds ?? first?.remaining ?? null;
  const flags = {
    payloads, casterUuid, remaining: rounds, pendingSeconds: 0, hit: {}, mode: chosen,
    concentration: !!area?.concentration || payloads.some(data => data.concentration), settings: area,
  };
  // With modes the entries' labels name one mode each (Kontrolliere die Winde): the area keeps the spell's name.
  const labelled = first?.label && !area?.modeList?.length;
  region.name = labelled ? `${first.name}: ${first.label}` : first?.name ?? area.name;
  region.visibility = CONST.REGION_VISIBILITY.ALWAYS;
  region.flags = { sksk: { area: flags } };
  region.behaviors = area ? behaviour(modeEffects(area, chosen)) : [];
  const documents = [region];
  // The second circle around the area (Tornado: no ranged attacks within 10 m).
  if (area?.aura.length && area.auraRadius > 0) {
    const [shape] = region.shapes;
    const grid = scene.grid;
    const radius = area.auraRadius * grid.size / (grid.distance * metresPerUnit(grid.units));
    documents.push({
      name: `${region.name} (${area.auraRadius} m)`, visibility: CONST.REGION_VISIBILITY.ALWAYS, color: region.color,
      shapes: [{ type: 'circle', x: shape.x, y: shape.y, radius }], behaviors: behaviour(area.aura),
      flags: { sksk: { area: { ...flags, payloads: [], settings: null, aura: true } } },
    });
  }
  const created = await scene.createEmbeddedDocuments('Region', documents);
  if (area?.grant) await grantAreaActions(area, scene, created, { placement, payloads, grantId, mode: chosen });
  if (!grantId) {
    await ChatMessage.create({ content: `<div class="sksk-chat-card sksk-action-card"><div class="sksk-roll-line">${game.i18n.format('SKSK.Ongoing.AreaCreated', { name: foundry.utils.escapeHTML(region.name) })}</div></div>` });
  }
}
registerGmRelayAction('createSpellArea', createArea);

/** The effect on the caster that offers the actions of an area while it lasts. */
async function grantAreaActions(area, scene, regions, { placement, payloads, grantId, mode }) {
  const caster = area.casterUuid ? await fromUuid(area.casterUuid) : null;
  if (!caster) return;
  const data = { sceneId: scene.id, regionIds: regions.map(region => region.id), area, placement, payloads, mode };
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
  if (old && maxMetres > 0) {
    const from = old.shapes[0];
    const to = region.shapes[0];
    const metres = Math.hypot(to.x - from.x, to.y - from.y) / scene.grid.size * scene.grid.distance * metresPerUnit(scene.grid.units);
    if (metres > maxMetres + 0.5) {
      ui.notifications.warn(game.i18n.format('SKSK.SpellAction.TooFar', { metres: Math.round(metres), max: maxMetres }));
      return false;
    }
  }
  const request = {
    casterUuid: caster.uuid, effectId: effect.id,
    create: {
      sceneId: scene.id, region, payloads: data.payloads, area: data.area, placement: data.placement,
      grantId: effect.id, mode: data.mode, remaining: old ? areaOf(old)?.remaining ?? null : null,
    },
  };
  if (game.user.isGM) await replaceArea(request);
  else if (!requestGmAction('replaceSpellArea', request)) return false;
  return true;
}

async function replaceArea({ casterUuid, effectId, create }) {
  const caster = await fromUuid(casterUuid);
  const effect = caster?.effects.get(effectId);
  if (!effect) return;
  const scene = game.scenes.get(create.sceneId);
  const oldIds = effect.getFlag('sksk', 'spellActions').regionIds.filter(id => scene.regions.has(id));
  // The effect first learns its new Regions, then the old ones go.
  await createArea(create);
  if (oldIds.length) await scene.deleteEmbeddedDocuments('Region', oldIds);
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
async function tickToken(region, token, data, moment) {
  // A mode of the area, or only certain creatures (flying ones in a downwind).
  if (data.areaMode && areaOf(region).mode !== data.areaMode) return '';
  const only = String(data.onlyStatuses ?? '').split(',').map(id => id.trim()).filter(Boolean);
  if (only.length && !only.some(id => getStatusStacks(token.actor, id) > 0 || token.actor.statuses.has(id))) return '';
  const combat = game.combat;
  const key = data.onEnter ? token.id : `${token.id}-${moment}`;
  if (combat && areaOf(region).hit?.[key] === combat.round) return '';
  if (combat) await region.setFlag('sksk', `area.hit.${key}`, combat.round);
  return tickAreaPayload(token.actor, data, region.name, { offer: moment === 'turnStart' });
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
  for (const region of scene.regions.filter(areaOf)) {
    if (!token.testInsideRegion(region)) continue;
    for (const data of areaOf(region).payloads.filter(data => data.timing === phase)) {
      sections.push(await tickToken(region, token, data, phase));
    }
  }
  return sections.filter(Boolean);
}

/**
 * At the caster's turn: its areas lose a round (also gone once its Concentration is), and those that act at this moment
 * hit everyone inside.
 * @return {Promise<string[]>}
 */
export async function handleAreaRounds(actor) {
  const sections = [];
  for (const region of (canvas.scene?.regions.filter(areaOf) ?? [])) {
    const area = areaOf(region);
    if (area.casterUuid !== actor.uuid) continue;
    if ((area.concentration || area.payloads.some(data => data.concentration)) && getStatusStacks(actor, 'concentration') <= 0) {
      await region.delete();
      continue;
    }
    for (const data of area.payloads.filter(data => data.timing === 'casterTurnStart')) {
      for (const token of canvas.scene.tokens.filter(token => token.actor && token.testInsideRegion(region))) {
        sections.push(await tickToken(region, token, data, 'casterTurnStart'));
      }
    }
    if (area.remaining === null) continue;
    if (area.remaining <= 1) await region.delete();
    else await region.setFlag('sksk', 'area.remaining', area.remaining - 1);
  }
  return sections.filter(Boolean);
}

/** The areas with "beim Betreten" a token stands in. */
function enterRegions(token) {
  return (token.parent?.regions.filter(region => areaOf(region)?.payloads.some(data => data.onEnter)) ?? [])
    .filter(region => token.testInsideRegion(region));
}

/** Creatures moving into an area that acts on entry (only in Combat, by the active GM's client). */
export function registerSpellAreaHooks() {
  // The actions an area granted go with its last Region.
  Hooks.on('deleteRegion', async region => {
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
    if (('x' in changes) || ('y' in changes)) options.skskInAreas = enterRegions(token).map(region => region.id);
  });
  Hooks.on('updateToken', async (token, changes, options) => {
    if (game.user.id !== game.users.activeGM?.id || !game.combat?.started) return;
    if (!options.skskInAreas || !token.actor) return;
    for (const region of enterRegions(token).filter(region => !options.skskInAreas.includes(region.id))) {
      for (const data of areaOf(region).payloads.filter(data => data.onEnter)) {
        const section = await tickToken(region, token, data, 'enter');
        if (section) {
          await ChatMessage.create({
            speaker: ChatMessage.getSpeaker({ actor: token.actor }),
            content: `<div class="sksk-chat-card sksk-action-card">${section}</div>`,
          });
        }
      }
    }
  });
}

/** World time passed outside of Combat: areas run out. */
export async function advanceAreasByTime(seconds) {
  for (const scene of game.scenes) {
    for (const region of scene.regions.filter(areaOf)) {
      const area = areaOf(region);
      const plan = planElapsed({ seconds, pending: area.pendingSeconds, remaining: area.remaining });
      if (plan.expired) await region.delete();
      else await region.update({ 'flags.sksk.area.remaining': plan.remaining, 'flags.sksk.area.pendingSeconds': plan.pending });
    }
  }
}

/** Concentration lost: the caster's areas go. */
export async function removeConcentrationAreas(casterUuid) {
  for (const scene of game.scenes) {
    for (const region of scene.regions.filter(region => areaOf(region)?.casterUuid === casterUuid)) {
      if (areaOf(region).concentration || areaOf(region).payloads.some(data => data.concentration)) await region.delete();
    }
  }
}
