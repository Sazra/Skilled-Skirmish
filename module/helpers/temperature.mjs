/**
 * The temperature on the map. The natural one comes from the Scene (flag sksk.temperature, set in its configuration),
 * else from the weather of Calendaria. Spells change it with zones: Scene Regions flagged sksk.heat, which add to it
 * or raise it to at least their value. A zone either lasts so many rounds, is held (Concentration, or tied to the area
 * of a spell) or wears off by 5 °C per round. Every Region a spell makes is drawn faintly so the map stays readable.
 */
import { combineTemperature, decayHeat } from './fireRules.mjs';
import { metresPerUnit, ROUND_SECONDS } from './ongoingRules.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { getStatusStacks } from './statusEffects.mjs';

const REGION_ALPHA = 0.15;
const DEFAULT_TEMPERATURE = 20;
const WARM = '#ff6a00';
const COLD = '#3fa9ff';

export const heatOf = region => region.getFlag('sksk', 'heat') ?? null;

/** The natural temperature of a Scene. */
export function baseTemperature(scene = canvas.scene) {
  const own = scene?.getFlag('sksk', 'temperature');
  if (own !== undefined && own !== null && own !== '') return Number(own);
  let weather = null;
  try {
    weather = globalThis.CALENDARIA?.api?.getTemperature?.() ?? null;
  } catch {
    weather = null;
  }
  return weather !== null && Number.isFinite(Number(weather)) ? Number(weather) : DEFAULT_TEMPERATURE;
}

export const pixelsPerMetre = (scene = canvas.scene) => scene.grid.size / (scene.grid.distance * metresPerUnit(scene.grid.units));

/** The token of an actor on the viewed Scene, or null. */
export function tokenOf(actor) {
  if (!actor) return null;
  return actor.token ?? canvas.scene?.tokens.find(token => token.actor?.uuid === actor.uuid) ?? null;
}

export function centreOf(token) {
  const size = token.parent.grid.size;
  // The stored position: while a Token is still animating its movement, `x`/`y` lag behind it.
  const { x, y, width, height, elevation } = token._source ?? token;
  return { x: x + width * size / 2, y: y + height * size / 2, elevation };
}

/** The temperature at a point of a Scene. */
export function temperatureAtPoint(scene, point) {
  if (!scene) return baseTemperature(null);
  const zones = scene.regions.filter(region => heatOf(region) && region.testPoint(point)).map(heatOf);
  return combineTemperature(baseTemperature(scene), zones);
}

/** The temperature where an actor stands (without a token: the natural one). */
export function temperatureOf(actor) {
  const token = tokenOf(actor);
  return token?.parent ? temperatureAtPoint(token.parent, centreOf(token)) : baseTemperature();
}

/** A template enlarged by so many pixels to every side. */
export function padShape(shape, pad) {
  if (!(pad > 0)) return { ...shape };
  if (shape.type === 'circle' || shape.type === 'cone') return { ...shape, radius: shape.radius + pad };
  if (shape.type === 'rectangle') return { ...shape, width: shape.width + 2 * pad, height: shape.height + 2 * pad };
  if (shape.type === 'line') {
    const angle = (shape.rotation ?? 0) * Math.PI / 180;
    return { ...shape, x: shape.x - pad * Math.cos(angle), y: shape.y - pad * Math.sin(angle), length: shape.length + 2 * pad, width: shape.width + 2 * pad };
  }
  return { ...shape };
}

const degrees = zone => (zone.mode === 'atLeast' ? `≥ ${zone.value} °C` : `${zone.value > 0 ? '+' : ''}${zone.value} °C`);
const zoneName = zone => `${zone.name} (${degrees(zone)})`;

/** The Region of one zone. */
function zoneDocument(zone, shape, attachment = null) {
  return {
    name: zoneName(zone), color: zone.value < 0 ? COLD : WARM, visibility: CONST.REGION_VISIBILITY.ALWAYS,
    shapes: [shape], flags: { sksk: { heat: zone } }, ...(attachment ? { attachment: { token: attachment } } : {}),
  };
}

/**
 * Put zones onto a Scene (the GM does it for a player).
 * @param {string} sceneId
 * @param {Array<{zone: object, shape: object, attachment?: string|null}>} entries   zone: value, mode, rounds (null =
 *   no fixed time), name, casterUuid, concentration, group (of the area it belongs to).
 */
export async function createHeatZones(sceneId, entries) {
  const list = entries.filter(entry => entry.zone.value !== 0);
  if (!list.length) return;
  if (!game.user.isGM) {
    requestGmAction('createHeatZones', { sceneId, entries: list });
    return;
  }
  await postZones({ sceneId, entries: list });
}

async function postZones({ sceneId, entries }) {
  const scene = game.scenes.get(sceneId);
  if (!scene) return;
  await scene.createEmbeddedDocuments('Region', entries.map(({ zone, shape, attachment }) => zoneDocument(zone, shape, attachment)));
}
registerGmRelayAction('createHeatZones', postZones);

/** Take zones away again (the GM does it for a player). */
export async function removeHeatZones(sceneId, ids) {
  if (!ids.length) return;
  if (!game.user.isGM) {
    requestGmAction('removeHeatZones', { sceneId, ids });
    return;
  }
  await dropZones({ sceneId, ids });
}

async function dropZones({ sceneId, ids }) {
  const scene = game.scenes.get(sceneId);
  const present = ids.filter(id => scene?.regions.has(id));
  if (present.length) await scene.deleteEmbeddedDocuments('Region', present);
}
registerGmRelayAction('removeHeatZones', dropZones);

/**
 * A round (or more) went by for the zones: fixed times run out, the rest wears off.
 * @param {number} rounds
 * @param {function(object): boolean} [filter]   Which zones this is for.
 * @param {Scene[]} [scenes]
 */
export async function advanceHeat(rounds, filter = () => true, scenes = [canvas.scene]) {
  if (!(rounds > 0)) return;
  for (const scene of scenes) {
    for (const region of scene?.regions.filter(region => heatOf(region) && filter(heatOf(region))) ?? []) {
      const zone = heatOf(region);
      if (zone.concentration) {
        const caster = zone.casterUuid ? await fromUuid(zone.casterUuid) : null;
        if (!caster || getStatusStacks(caster, 'concentration') <= 0) await region.delete();
        continue;
      }
      // Tied zones live and end with the area of their spell.
      if (zone.group) continue;
      if (zone.rounds !== null && zone.rounds !== undefined) {
        if (zone.rounds <= rounds) await region.delete();
        else await region.setFlag('sksk', 'heat.rounds', zone.rounds - rounds);
        continue;
      }
      const value = zone.mode === 'atLeast' ? 0 : decayHeat(zone.value, rounds);
      if (!value) await region.delete();
      else await region.update({ 'flags.sksk.heat.value': value, name: zoneName({ ...zone, value }) });
    }
  }
}

/** World time passed outside of Combat. */
export function advanceHeatByTime(seconds) {
  return advanceHeat(Math.floor(seconds / ROUND_SECONDS), () => true, [...game.scenes]);
}

/** Concentration lost: the caster's held zones go. */
export async function removeConcentrationHeat(casterUuid) {
  for (const scene of game.scenes) {
    const ids = scene.regions.filter(region => heatOf(region)?.concentration && heatOf(region).casterUuid === casterUuid).map(region => region.id);
    if (ids.length) await scene.deleteEmbeddedDocuments('Region', ids);
  }
}

/** Whether a Region comes from a spell (and is drawn faintly). */
const ofSpell = document => !!(document.flags?.sksk?.heat || document.flags?.sksk?.area || document.flags?.sksk?.template);

function fade(placeable) {
  if (!ofSpell(placeable.document)) return;
  const mesh = canvas.regions?._highlights?.children.find(child => child.region === placeable);
  if (mesh) mesh.alpha = REGION_ALPHA;
}

export function registerTemperatureHooks() {
  Hooks.on('drawRegion', fade);
  Hooks.on('refreshRegion', fade);
  // The natural temperature of a Scene, in its configuration.
  Hooks.on('renderSceneConfig', (app, html) => {
    const root = html instanceof HTMLElement ? html : html[0];
    const tab = root?.querySelector('.tab[data-tab="environment"]') ?? root?.querySelector('.tab[data-tab="basics"]');
    if (!tab || tab.querySelector('input[name="flags.sksk.temperature"]')) return;
    const value = app.document.getFlag('sksk', 'temperature') ?? '';
    const group = document.createElement('div');
    group.className = 'form-group';
    group.innerHTML = `<label>${game.i18n.localize('SKSK.Temperature.SceneLabel')}</label>
      <div class="form-fields"><input type="number" name="flags.sksk.temperature" value="${value}" step="1" /></div>
      <p class="hint">${game.i18n.localize('SKSK.Temperature.SceneHint')}</p>`;
    tab.prepend(group);
  });
}
