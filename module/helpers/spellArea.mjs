/**
 * The area of a spell on the map (Foundry Scene Regions): a template the caster places from the chat card. It targets
 * everyone standing in it; a spell whose after-effect lies in the area ("area" trigger, data/spell.mjs#ongoing) keeps
 * the Region, and whoever starts or ends a turn inside takes one tick. Rounds count down at the caster's turns.
 */
import { areaShape, metresPerUnit, planElapsed } from './ongoingRules.mjs';
import { tickAreaPayload, ongoingAttribute, parseOngoingAttribute } from './ongoing.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { getStatusStacks } from './statusEffects.mjs';

/** The area data of a Region placed by a spell, or null. */
const areaOf = region => region.getFlag('sksk', 'area') ?? null;

/**
 * @param {Item} item
 * @param {{indicator: string, distance: number, width: (number|null), payloads: object[]}} area
 * @return {string}
 */
export function renderAreaButton(item, { indicator, distance, width = null, payloads }) {
  return `<button type="button" class="sksk-roll-hit-eval" data-action="placeSpellArea" data-item-uuid="${item.uuid}" data-shape="${indicator}" data-distance="${distance}" data-width="${width ?? ''}"${ongoingAttribute(payloads)}>
    ${game.i18n.localize('SKSK.Ongoing.PlaceArea')}
  </button>`;
}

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

/** Handle the card's template button. */
export async function placeSpellAreaFromChat(button) {
  const item = await fromUuid(button.dataset.itemUuid);
  if (!item || !canvas.scene) return ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.ItemNotFound'));
  const { grid } = canvas.scene;
  const pixelsPerMetre = grid.size / (grid.distance * metresPerUnit(grid.units));
  const indicator = button.dataset.shape;
  const shape = areaShape(indicator, Number(button.dataset.distance), pixelsPerMetre, Number(button.dataset.width) || null);
  if (!shape) return;
  if (Math.max(shape.radius ?? 0, shape.length ?? 0, shape.width ?? 0) < grid.size / 4) {
    ui.notifications.warn(game.i18n.localize('SKSK.Ongoing.AreaTooSmall'));
  }
  // The other shapes keep the facing the mouse wheel gives them.
  const region = await canvas.regions.placeRegion({ name: item.name, shapes: [shape], color: game.user.color?.css ?? '#8844ff' }, { create: false });
  if (!region) return;
  const tokens = targetTokens(region, item.actor?.uuid, indicator);
  ui.notifications.info(game.i18n.format('SKSK.Ongoing.AreaTargets', { count: tokens.length }));

  const payloads = parseOngoingAttribute(button.dataset.ongoing);
  if (!payloads.length) return;
  const data = { sceneId: canvas.scene.id, region: region.toObject(), payloads: payloads.map(payload => payload.data) };
  if (game.user.isGM) return createArea(data);
  if (!requestGmAction('createSpellArea', data)) ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
}

async function createArea({ sceneId, region, payloads }) {
  const scene = game.scenes.get(sceneId);
  if (!scene) return;
  delete region._id;
  const [first] = payloads;
  region.name = first.label ? `${first.name}: ${first.label}` : first.name;
  region.visibility = CONST.REGION_VISIBILITY.ALWAYS;
  region.flags = { sksk: { area: { payloads, casterUuid: first.casterUuid, remaining: first.remaining, pendingSeconds: 0, hit: {} } } };
  await scene.createEmbeddedDocuments('Region', [region]);
  await ChatMessage.create({ content: `<div class="sksk-chat-card sksk-action-card"><div class="sksk-roll-line">${game.i18n.format('SKSK.Ongoing.AreaCreated', { name: foundry.utils.escapeHTML(region.name) })}</div></div>` });
}
registerGmRelayAction('createSpellArea', createArea);

/**
 * One tick of one payload of a Region for one token, at most once per round (an area that also catches who enters it
 * counts turn and entry together).
 * @return {Promise<string>}
 */
async function tickToken(region, token, data, moment) {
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
    if (area.payloads.some(data => data.concentration) && getStatusStacks(actor, 'concentration') <= 0) {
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
      if (areaOf(region).payloads.some(data => data.concentration)) await region.delete();
    }
  }
}
