/**
 * Swallowed creatures (saveEffect.devour, Hunger der Leere): an effect on the creature that drains Life equal to its
 * level at the start of each of its turns, heals whoever swallowed it by as much, and offers the saving throw again for
 * AP. A success - or the death or unconsciousness of the swallower - brings it back, prone.
 */
import { payAbilityCost } from './abilityRolls.mjs';
import { rollAttributeCheck } from './reactions.mjs';
import { applyLifeChange, increaseStatusStacks, isStatusImmune } from './statusEffects.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';

const FLAG = 'devoured';
export const ESCAPE_AP = 2;

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = text => `<div class="sksk-roll-line">${text}</div>`;

registerGmRelayAction('devourHidden', async ({ uuid, hidden }) => {
  const actor = await fromUuid(uuid);
  if (actor) await setHidden(actor, hidden);
});

const devouredEffects = actor => [...(actor?.effects ?? [])].filter(effect => effect.getFlag('sksk', FLAG));

/** Hide or show the creature's tokens - a player asks the GM's client to do it. */
async function setHidden(actor, hidden) {
  if (!game.user.isGM) return requestGmAction('devourHidden', { uuid: actor.uuid, hidden });
  for (const token of actor.getActiveTokens?.() ?? []) {
    try {
      await token.document.update({ hidden });
    } catch (error) {
      console.warn('SKSK | Could not change the visibility of', token.name, error);
    }
  }
}

/**
 * @param {Actor} target
 * @param {Actor} source
 * @param {{attributes: string[], dc: number}} config
 * @return {Promise<string>}   A chat line.
 */
export async function devourCreature(target, source, config) {
  if (devouredEffects(target).some(effect => effect.getFlag('sksk', FLAG).sourceUuid === source.uuid)) return '';
  await target.createEmbeddedDocuments('ActiveEffect', [{
    name: L('SKSK.Devour.Effect', { name: source.name }),
    img: 'icons/svg/cave.svg',
    flags: { sksk: { [FLAG]: { sourceUuid: source.uuid, attributes: config.attributes, dc: config.dc } } },
  }]);
  await setHidden(target, true);
  return line(L('SKSK.Devour.Swallowed', { name: esc(target.name), source: esc(source.name) }));
}

/**
 * Bring a swallowed creature back.
 * @param {Actor} actor
 * @param {ActiveEffect} effect
 * @return {Promise<string>}   A chat line.
 */
export async function freeCreature(actor, effect) {
  await effect.delete();
  await setHidden(actor, false);
  if (!isStatusImmune(actor, 'prone')) await increaseStatusStacks(actor, 'prone', 1);
  return line(L('SKSK.Devour.Freed', { name: esc(actor.name) }));
}

/** The swallower died or lost consciousness: everyone it holds comes back. */
export async function releaseDevoured(source) {
  const actors = new Set(game.actors.contents);
  for (const token of canvas.scene?.tokens ?? []) if (token.actor) actors.add(token.actor);
  const lines = [];
  for (const actor of actors) {
    for (const effect of devouredEffects(actor)) {
      if (effect.getFlag('sksk', FLAG).sourceUuid === source.uuid) lines.push(await freeCreature(actor, effect));
    }
  }
  if (lines.length) {
    await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: source }), content: `<div class="sksk-chat-card sksk-action-card">${lines.join('')}</div>` });
  }
}

/**
 * The turn of a swallowed creature begins.
 * @param {Actor} actor
 * @return {Promise<{lines: string[], sections: string[]}>}
 */
export async function handleDevouredTurnStart(actor) {
  const lines = [];
  const sections = [];
  for (const effect of devouredEffects(actor)) {
    const data = effect.getFlag('sksk', FLAG);
    const amount = Math.max(0, Math.floor(actor.system.resources?.level?.value ?? 0));
    if (amount) {
      const { lifeDelta, negativeLifeDelta } = await applyLifeChange(actor, -amount);
      const source = await fromUuid(data.sourceUuid);
      if (source) await applyLifeChange(source, amount);
      // The real amount of an NPC stays secret.
      const taken = actor.type === 'npc' ? '' : ` (${-lifeDelta + negativeLifeDelta})`;
      lines.push(line(L('SKSK.Devour.Drained', { name: esc(actor.name), amount: taken })));
    }
    const buttons = data.attributes.map(attribute => `<button type="button" class="sksk-roll-save" data-action="devourEscape"
      data-actor-uuid="${actor.uuid}" data-effect-id="${effect.id}" data-attribute="${attribute}">
      ${L('SKSK.Devour.Escape', { attribute: L(CONFIG.SKSK.attributes[attribute] ?? attribute), dc: data.dc, ap: ESCAPE_AP })}</button>`);
    sections.push(line(esc(effect.name)) + buttons.join(''));
  }
  return { lines, sections };
}

/** The button "try to get free" of the turn-start card. */
export async function devourEscapeFromChat(button) {
  const actor = await fromUuid(button.dataset.actorUuid);
  const effect = actor?.effects.get(button.dataset.effectId);
  if (!effect) return ui.notifications.warn(L('SKSK.Devour.NotSwallowed'));
  if (!actor.isOwner) return ui.notifications.warn(L('SKSK.Devour.NotYours'));
  const { dc } = effect.getFlag('sksk', FLAG);
  const paid = await payAbilityCost(actor, ESCAPE_AP, 0, 0);
  if (paid === null) return;
  const { success, html } = await rollAttributeCheck(actor, button.dataset.attribute, dc);
  const freed = success ? await freeCreature(actor, effect) : '';
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="sksk-chat-card sksk-action-card">${paid.join('')}${html}${freed}</div>`,
  });
}
