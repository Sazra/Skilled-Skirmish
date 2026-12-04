/**
 * Resource triggers of Class/Species abilities (data/abilityResources.mjs): while an ability counts, a
 * kill, damage the owner takes or damage the owner deals changes one of the owner's custom resources
 * (and may heal the owner). Called from helpers/damageApplication.mjs#applyResolvedDamageEntries.
 */

import { isAbilityAvailable } from './abilityChoice.mjs';
import { evaluateConditions } from './conditions.mjs';
import { findResource, changeResource } from './resourceUse.mjs';
import { applyLifeChange } from './statusEffects.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';

/**
 * The resource trigger rows of the actor for an event, with their ability.
 * @param {Actor|null} actor
 * @param {string} event
 * @return {Array<{name: string, trigger: object}>}
 */
export function findResourceTriggers(actor, event) {
  if (!actor) return [];
  const found = [];
  for (const item of actor.items) {
    if (item.type !== 'class' && item.type !== 'species') continue;
    (item.system.abilities ?? []).forEach((entry, index) => {
      const triggers = (entry.resourceTriggers ?? []).filter(trigger => trigger.event === event && String(trigger.resource ?? '').trim());
      if (!triggers.length || !isAbilityAvailable(actor, item, index)) return;
      if (!evaluateConditions(actor, entry.conditions)) return;
      for (const trigger of triggers) found.push({ name: entry.name || item.name, trigger });
    });
  }
  return found;
}

/**
 * A formula with "@amount" (and "L" = the level), floored, never negative.
 * @param {string} formula
 * @param {Actor} actor
 * @param {number} amount
 * @return {number}
 */
function evaluateTriggerFormula(formula, actor, amount) {
  const text = String(formula ?? '').trim();
  if (!text) return 0;
  try {
    const data = { ...actor.getRollData(), amount };
    const total = new Roll(text.replace(/\bL\b/g, '@lvl'), data).evaluateSync({ strict: false }).total;
    return Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  } catch (error) {
    return 0;
  }
}

/**
 * Run the resource triggers of an event for the actor.
 * @param {Actor|null} actor   The actor whose abilities are looked at.
 * @param {"kill"|"damageTaken"|"weaponDamageDealt"|"damageDealt"} event
 * @param {number} amount   The killed creature's level / the damage.
 * @return {Promise<string[]>}   Chat lines.
 */
export async function runResourceTriggers(actor, event, amount) {
  const lines = [];
  if (!actor || !(amount > 0)) return lines;
  // A weapon hit is damage dealt as well.
  const events = event === 'weaponDamageDealt' ? ['weaponDamageDealt', 'damageDealt'] : [event];
  for (const eventKey of events) {
    for (const { name, trigger } of findResourceTriggers(actor, eventKey)) {
      const resource = findResource(actor, trigger.resource);
      if (!resource) continue;
      let points = evaluateTriggerFormula(trigger.amount || '@amount', actor, amount);
      if (trigger.effect === 'spend') points = Math.min(points, resource.value);
      if (points <= 0) continue;
      const result = await changeResource(actor, trigger.resource, trigger.effect === 'spend' ? -points : points);
      if (!result) continue;
      const moved = Math.abs(result.to - result.from);
      if (!moved) continue;
      lines.push(`<div class="sksk-roll-line">${game.i18n.format(trigger.effect === 'spend' ? 'SKSK.ResourceTrigger.Spent' : 'SKSK.ResourceTrigger.Gained',
        { name: foundry.utils.escapeHTML(actor.name), resource: foundry.utils.escapeHTML(result.name), amount: moved, ability: foundry.utils.escapeHTML(name) })}</div>`);
      const heal = evaluateTriggerFormula(trigger.heal, actor, moved);
      if (heal > 0) {
        await applyLifeChange(actor, heal);
        lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.ResourceTrigger.Healed', { name: foundry.utils.escapeHTML(actor.name), amount: heal })}</div>`);
      }
    }
  }
  return lines;
}

/**
 * Like runResourceTriggers, but for an actor the current user may not change the work goes to the
 * active GM (helpers/gmRelay.mjs) - the chat then gets no line for it.
 * @param {Actor|null} actor
 * @param {"kill"|"damageTaken"|"weaponDamageDealt"|"damageDealt"} event
 * @param {number} amount
 * @return {Promise<string[]>}
 */
export async function triggerResources(actor, event, amount) {
  if (!actor || !(amount > 0)) return [];
  if (actor.isOwner) return runResourceTriggers(actor, event, amount);
  if (findResourceTriggers(actor, event).length) requestGmAction('resourceTriggers', { actorUuid: actor.uuid, event, amount });
  return [];
}

registerGmRelayAction('resourceTriggers', async (data) => {
  const actor = await fromUuid(data.actorUuid);
  if (!actor) return;
  const lines = await runResourceTriggers(actor, data.event, data.amount);
  if (lines.length) {
    await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<div class="sksk-chat-card sksk-action-card">${lines.join('')}</div>` });
  }
});
