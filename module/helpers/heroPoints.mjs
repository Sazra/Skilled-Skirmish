/**
 * Held (Schicksal eines Helden): a critical success or critical hit gives the creature a heroic point back
 * (system.heroPointOnCritical points of the resource Heldenhaftigkeit, up to its maximum).
 */
import { findResource, changeResource } from './resourceUse.mjs';

/**
 * Give the heroic point(s) of a critical success and say so in the chat.
 * @param {Actor|null} actor
 * @return {Promise<void>}
 */
export async function grantHeroPointOnCritical(actor) {
  const points = Number(actor?.system?.heroPointOnCritical) || 0;
  if (points <= 0 || !actor.isOwner || !findResource(actor, 'HP')) return;
  const change = await changeResource(actor, 'HP', points);
  if (!change || change.to === change.from) return;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="sksk-chat-card sksk-action-card"><div class="sksk-roll-line">${game.i18n.format('SKSK.Fate.HeroPointGained', {
      resource: foundry.utils.escapeHTML(change.name), from: change.from, to: change.to,
    })}</div></div>`,
  });
}
