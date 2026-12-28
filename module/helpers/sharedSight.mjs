/**
 * Shared sight (kind "shareSight"): an effect on the watched creature (flags.sksk.shareSight {viewerUuid}) makes its token
 * a vision source for everyone who owns the viewer. Ends when the effect is deleted (on the watched creature, or with the
 * viewer's own effect of the same name). A token without sight gets it switched on for that time.
 */
import { registerGmRelayAction, requestGmAction } from './gmRelay.mjs';

const FLAG = 'shareSight';
const BACKLINK = 'shareSightFor';

const sharedEffects = token => [...(token?.actor?.effects ?? [])].filter(effect => !effect.disabled && effect.getFlag('sksk', FLAG));

/** Whether this user watches through this token. */
function watches(token) {
  if (game.user.isGM) return false;
  return sharedEffects(token).some(effect => fromUuidSync(effect.getFlag('sksk', FLAG).viewerUuid)?.isOwner);
}

async function createOnTarget({ tokenUuid, viewerUuid, name, img }) {
  const token = await fromUuid(tokenUuid);
  const viewer = await fromUuid(viewerUuid);
  if (!token?.actor || !viewer) return;
  const enabledSight = !token.sight?.enabled;
  if (enabledSight) await token.update({ 'sight.enabled': true });
  const [effect] = await token.actor.createEmbeddedDocuments('ActiveEffect', [{
    name: `${name}: ${viewer.name}`, img: img || 'icons/svg/eye.svg',
    flags: { sksk: { [FLAG]: { viewerUuid, tokenUuid, enabledSight } } },
  }]);
  // The viewer's own note: deleting it ends the sight too.
  await viewer.createEmbeddedDocuments('ActiveEffect', [{
    name: `${name}: ${token.name}`, img: img || 'icons/svg/eye.svg', flags: { sksk: { [BACKLINK]: effect.uuid } },
  }]);
}

registerGmRelayAction('shareSight', createOnTarget);

/**
 * @param {Actor} viewer
 * @param {Token} token    The watched token.
 * @param {string} name
 * @param {string} img
 */
export async function startSharedSight(viewer, token, name, img) {
  const data = { tokenUuid: token.document.uuid, viewerUuid: viewer.uuid, name, img };
  if (game.user.isGM) return createOnTarget(data);
  if (!requestGmAction('shareSight', data)) ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
}

function refreshSight() {
  if (!canvas?.ready) return;
  for (const token of canvas.tokens?.placeables ?? []) token.initializeVisionSource();
  canvas.perception.update({ initializeVision: true, refreshVision: true, refreshLighting: true });
}

async function onDelete(effect) {
  if (effect.getFlag('sksk', FLAG) || effect.getFlag('sksk', BACKLINK)) refreshSight();
  if (game.user !== game.users.activeGM) return;
  const linked = effect.getFlag('sksk', BACKLINK);
  if (linked) await fromUuidSync(linked)?.delete();
  const data = effect.getFlag('sksk', FLAG);
  if (!data) return;
  if (data.enabledSight) await fromUuidSync(data.tokenUuid)?.update({ 'sight.enabled': false });
  // The note on the viewer goes with it.
  const viewer = fromUuidSync(data.viewerUuid);
  const notes = viewer?.effects.filter(entry => entry.getFlag('sksk', BACKLINK) === effect.uuid).map(entry => entry.id) ?? [];
  if (notes.length) await viewer.deleteEmbeddedDocuments('ActiveEffect', notes);
}

export function registerSharedSightHooks() {
  const prototype = CONFIG.Token.objectClass.prototype;
  const original = prototype._isVisionSource;
  prototype._isVisionSource = function () {
    if (canvas.visibility.tokenVision && this.hasSight && this.document.level === canvas.level?.id && watches(this)) return true;
    return original.call(this);
  };
  if (canvas?.ready) refreshSight();
  Hooks.on('createActiveEffect', effect => { if (effect.getFlag('sksk', FLAG)) refreshSight(); });
  Hooks.on('deleteActiveEffect', effect => { onDelete(effect).catch(error => console.warn('SKSK | ending shared sight failed', error)); });
}

/**
 * Scharfe Augen (system.visionFactor): the sight and detection ranges of the creature's tokens count that many times.
 */
export function registerVisionFactor() {
  const prototype = CONFIG.Token.objectClass.prototype;
  const getter = name => Object.getOwnPropertyDescriptor(foundry.canvas.placeables.Token.prototype, name)?.get;
  const sightRange = getter('sightRange');
  const detectionModes = getter('detectionModes');
  const factorOf = token => Number(token.actor?.system?.visionFactor ?? 1);
  if (sightRange) {
    Object.defineProperty(prototype, 'sightRange', {
      configurable: true,
      get() {
        const factor = factorOf(this);
        return factor === 1 ? sightRange.call(this) : this.getLightRadius(this.document.sight.range * factor);
      },
    });
  }
  if (detectionModes) {
    Object.defineProperty(prototype, 'detectionModes', {
      configurable: true,
      get() {
        const modes = detectionModes.call(this);
        const factor = factorOf(this);
        if (factor === 1) return modes;
        return Object.fromEntries(Object.entries(modes).map(([key, mode]) => [key, { ...mode, range: mode.range * factor }]));
      },
    });
  }
  const refreshFor = document => { if (document?.type === 'bloodline') refreshSight(); };
  for (const hook of ['createItem', 'updateItem', 'deleteItem']) Hooks.on(hook, refreshFor);
  if (canvas?.ready) refreshSight();
}
