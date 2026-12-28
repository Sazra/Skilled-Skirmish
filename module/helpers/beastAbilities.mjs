/**
 * The resource use kinds of the beast Blutlinien:
 *
 * - "huntCall" (Ruf der wilden Jagd): for one Inspiration charge the user and the targeted creatures (without targets all
 *   allies) get an Inspiration die; for `rounds` rounds each gets a new one at the start of its turn while it holds none.
 * - "drag" (Mitzerren, Durchbohrende Hauer): spends Action Points to move on by AP x the speed used right now; a card with
 *   the Strength saving throw of creatures that are hit on the way.
 * - "markTarget" (Silberzunge): marks the targeted creatures with the key `resource`; abilities with "markAdvantage"
 *   recommend Advantage on that skill against them.
 * - "shareSight" (Augen des Raben): whoever owns the user sees through the eyes of the targeted creature until the effect
 *   is removed (helpers/sharedSight.mjs).
 */
import { payPlainAbility } from './abilityRolls.mjs';
import { postActionChatCard } from './actions.mjs';
import { getInspirationDieSize, setInspirationDie, getInspirationBarrier, giveInspirationBarrier } from './inspiration.mjs';
import { getAllyTokens, getActorToken, measureTokenDistance } from './tokenDistance.mjs';
import { registerGmRelayAction, requestGmAction } from './gmRelay.mjs';
import { registerTimedMarker, markerDuration } from './timedMarkers.mjs';
import { computeMovementSpeeds } from './movement.mjs';
import { renderOnHitSaveHTML } from './weaponAttack.mjs';
import { runningAbilities } from './runningAbilities.mjs';
import { startSharedSight } from './sharedSight.mjs';

const HUNT = 'huntCall';
const MARK = 'targetMark';
const MOVEMENT_ACTIONS = { walk: 'walking', fly: 'flying', swim: 'swimming', climb: 'climbing', burrow: 'digging', hover: 'hovering' };

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = text => `<div class="sksk-roll-line">${text}</div>`;
const used = (actor, ability, html) => postActionChatCard(actor, L('SKSK.Ability.Used', { name: ability.name }), null, 0, html);
const targetActors = actor => [...(game.user.targets ?? [])].map(token => token.actor).filter(other => other && other !== actor);

/* -------------------------------------------- */
/*  Ruf der wilden Jagd                         */
/* -------------------------------------------- */

async function createHuntMarker(actor, data) {
  const old = actor.effects.filter(effect => effect.getFlag('sksk', HUNT)).map(effect => effect.id);
  if (old.length) await actor.deleteEmbeddedDocuments('ActiveEffect', old);
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: data.name, img: data.img, duration: markerDuration(data.rounds),
    flags: { sksk: { [HUNT]: { die: data.die, granterUuid: data.granterUuid, granterName: data.granterName } } },
  }]);
}

registerGmRelayAction('huntMarker', async (data) => {
  const actor = await fromUuid(data.actorUuid);
  if (actor) await createHuntMarker(actor, data);
});

export async function useHuntCallAbility(actor, item, ability) {
  const inspiration = actor.system.inspirationCharges?.value ?? 0;
  if (inspiration < 1) return ui.notifications.warn(L('SKSK.Inspiration.NotEnoughCharges'));
  const die = getInspirationDieSize(actor) || 6;
  const targets = targetActors(actor);
  const allies = targets.length ? targets : getAllyTokens(actor).map(token => token.actor);
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  await actor.update({ 'system.inspirationCharges.value': inspiration - 1 });

  const rounds = ability.durationRounds || 10;
  const barrier = getInspirationBarrier(actor);
  const given = [];
  for (const other of new Set([actor, ...allies])) {
    const data = { name: ability.name, img: item.img, rounds, die, granterUuid: actor.uuid, granterName: actor.name };
    if (other.isOwner) await createHuntMarker(other, data);
    else if (!requestGmAction('huntMarker', { ...data, actorUuid: other.uuid })) continue;
    if ((other.system.inspirationDie?.size ?? 0) === 0) {
      await setInspirationDie(other, { size: die, grantedByUuid: actor.uuid, grantedByName: actor.name });
      await giveInspirationBarrier(other, barrier, actor);
    }
    given.push(other.name);
  }
  return used(actor, ability, costLines.join('') + line(L('SKSK.Beast.HuntCall', { names: esc(given.join(', ')), die, rounds })));
}

/**
 * At the start of a turn under the call: a new die while none is held.
 * @param {Actor} actor
 * @return {Promise<string[]>}   Lines for the turn-start card.
 */
export async function handleHuntCallTurnStart(actor) {
  const effect = actor.effects.find(entry => !entry.disabled && entry.getFlag('sksk', HUNT));
  if (!effect || (actor.system.inspirationDie?.size ?? 0) > 0) return [];
  const { die, granterUuid, granterName } = effect.getFlag('sksk', HUNT);
  await setInspirationDie(actor, { size: die, grantedByUuid: granterUuid, grantedByName: granterName });
  return [L('SKSK.Beast.HuntCallDie', { name: esc(effect.name), die })];
}

/* -------------------------------------------- */
/*  Mitzerren (Durchbohrende Hauer)             */
/* -------------------------------------------- */

/** The speed type the actor's token moves with right now and its speed. */
function currentSpeed(actor) {
  const type = MOVEMENT_ACTIONS[getActorToken(actor)?.document?.movementAction] ?? 'walking';
  const speeds = computeMovementSpeeds(actor);
  return { type: speeds[type] > 0 ? type : 'walking', speed: speeds[type] > 0 ? speeds[type] : speeds.walking ?? 0 };
}

export async function useDragAbility(actor, item, ability) {
  const ap = actor.system.actionPoints?.value ?? 0;
  if (ap < 1) return ui.notifications.warn(L('SKSK.Beast.NoActionPoints', { name: ability.name }));
  const { type, speed } = currentSpeed(actor);
  const answer = await foundry.applications.api.DialogV2.prompt({
    window: { title: ability.name }, position: { width: 420 }, rejectClose: false,
    content: `<p>${L('SKSK.Beast.DragAsk', { speed, type: L(CONFIG.SKSK.movementTypes[type]) })}</p>
      <div class="form-group"><label>${L('SKSK.Resource.AP')}</label><input type="number" name="ap" value="${ap}" min="1" max="${ap}" autofocus /></div>
      <div class="form-group"><label>${L('SKSK.Beast.DragDamage')}</label><input type="number" name="damage" value="0" min="0" /></div>`,
    ok: { callback: (event, button) => ({ ap: Number(button.form.elements.ap.value), damage: Number(button.form.elements.damage.value) }) },
  });
  if (!answer) return;
  const spent = Math.min(ap, Math.max(1, Math.floor(answer.ap) || 0));
  const costLines = await payPlainAbility(actor, { ...ability, apCost: spent });
  if (costLines === null) return;

  const dc = 10 + (actor.system.attributes?.str?.mod ?? 0);
  const half = Math.floor((Number(answer.damage) || 0) / 2);
  const payload = encodeURIComponent(JSON.stringify({
    attackerUuid: actor.uuid, name: ability.name, attribute: 'str', dc, killSkillKey: 'martialArts',
    failDamage: half > 0 ? [{ damageType: 'piercing', amount: half }] : [], failNote: L('SKSK.Beast.DragFailed'),
  }));
  const attribute = L(CONFIG.SKSK.attributes.str);
  return used(actor, ability, costLines.join('')
    + line(`<strong>${L('SKSK.Beast.Drag', { metres: spent * speed })}</strong>`)
    + line(L('SKSK.Beast.DragOthers', { attribute, dc }))
    + `<button type="button" class="sksk-roll-save" data-action="rollWeaponSave" data-payload="${payload}">${L('SKSK.WeaponAttack.SaveButton', { attribute, dc })}</button>`);
}

/* -------------------------------------------- */
/*  Silberzunge                                 */
/* -------------------------------------------- */

export async function useMarkTargetAbility(actor, item, ability) {
  const targets = targetActors(actor);
  if (!targets.length) return ui.notifications.warn(L('SKSK.Beast.NeedTarget', { name: ability.name }));
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  const key = ability.resourceUse.resource || ability.name;
  const marked = new Set(actor.effects.map(effect => effect.getFlag('sksk', MARK)?.uuid).filter(Boolean));
  const created = targets.filter(target => !marked.has(target.uuid)).map(target => ({
    name: `${ability.name}: ${target.name}`, img: item.img || 'icons/svg/aura.svg', origin: item.uuid,
    flags: { sksk: { [MARK]: { key, uuid: target.uuid } } },
  }));
  if (created.length) await actor.createEmbeddedDocuments('ActiveEffect', created);
  return used(actor, ability, costLines.join('')
    + line(L('SKSK.Beast.Marked', { names: esc(targets.map(target => target.name).join(', ')) })));
}

/**
 * 1 (Advantage) if one of the targeted creatures is marked for an ability that helps with this skill, else 0.
 * @param {Actor|null} actor
 * @param {string} skillKey
 */
export function markAdvantageScore(actor, skillKey) {
  if (!actor || !skillKey) return 0;
  const keys = runningAbilities(actor, entry => entry.markAdvantage?.skill === skillKey && !!entry.markAdvantage.mark)
    .map(found => found.entry.markAdvantage.mark);
  if (!keys.length) return 0;
  const targets = new Set([...(game.user.targets ?? [])].map(token => token.actor?.uuid));
  return actor.effects.some(effect => {
    const mark = effect.getFlag('sksk', MARK);
    return !effect.disabled && mark && keys.includes(mark.key) && targets.has(mark.uuid);
  }) ? 1 : 0;
}

/* -------------------------------------------- */
/*  Geteilte Sicht                              */
/* -------------------------------------------- */

export async function useShareSightAbility(actor, item, ability) {
  const [token] = [...(game.user.targets ?? [])].filter(target => target.actor && target.actor !== actor);
  if (!token) return ui.notifications.warn(L('SKSK.Beast.NeedTarget', { name: ability.name }));
  const range = Number(ability.resourceUse.rate) || 0;
  const own = getActorToken(actor);
  if (range && own && measureTokenDistance(own, token) > range) {
    return ui.notifications.warn(L('SKSK.Beast.TooFar', { name: ability.name, range }));
  }
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  await startSharedSight(actor, token, ability.name, item.img);
  return used(actor, ability, costLines.join('') + line(L('SKSK.Beast.SharedSight', { name: esc(token.name) })));
}

export function registerBeastAbilityHooks() {
  // The die stays when the call ends; the marker alone goes.
  registerTimedMarker(HUNT);
  // The bonus of Blutrausch goes with the Combat (helpers/attackStack.mjs).
  registerTimedMarker('attackStack');
}
