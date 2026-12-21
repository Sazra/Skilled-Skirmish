/**
 * Auslöser-Aktionen (data/triggerActions.mjs): talent abilities that act by themselves when something happens - a spell was cast, an
 * attack was made, an attack was made against the owner. Each entry runs one action: a counter roll with a RollTable (Wilder Magier),
 * an Active Effect that stacks, or a chat note. The counters live on the actor (flag sksk.triggerCounters).
 */

import { evaluateConditions } from './conditions.mjs';

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const line = text => `<div class="sksk-roll-line">${text}</div>`;
export const TRIGGER_COUNTER_FLAG = 'triggerCounters';
export const TRIGGER_EFFECT_FLAG = 'triggerAction';

/**
 * The trigger actions of the actor for an event.
 * @param {Actor|null} actor
 * @param {string} event
 * @return {Array<{key: string, name: string, entry: object, item: Item}>}
 */
export function findTriggerActions(actor, event) {
  if (!actor) return [];
  const found = [];
  for (const item of actor.items) {
    if (item.type !== 'talent') continue;
    const entries = item.system.abilityTriggerActions ?? [];
    if (!entries.length || !evaluateConditions(actor, item.system.abilityConditions)) continue;
    entries.forEach((entry, index) => {
      const matches = entry.trigger === event
        || (entry.trigger === 'targetedByAnyAttack' && event === 'targetedByWeaponAttack');
      if (matches) found.push({ key: `${item.id}#${index}`, name: entry.label || item.name, entry, item });
    });
  }
  return found;
}

/**
 * Run every trigger action of an event for the actor.
 * @param {Actor|null} actor
 * @param {"spellCast"|"attackMade"|"targetedByWeaponAttack"|"targetedByAnyAttack"|"manaSpent"} event
 * @return {Promise<string[]>}   Chat lines (HTML) to add to the card of whatever fired the event.
 */
export async function fireTriggerActions(actor, event) {
  const lines = [];
  for (const found of findTriggerActions(actor, event)) {
    try {
      if (found.entry.action === 'counterRoll') lines.push(...await runCounterRoll(actor, found));
      else if (found.entry.action === 'applyEffect') lines.push(...await runApplyEffect(actor, found));
      else if (found.entry.action === 'offerMeditation') lines.push(...await runOfferMeditation(actor, found));
      else if (found.entry.note) lines.push(line(`<strong>${foundry.utils.escapeHTML(found.name)}:</strong> ${foundry.utils.escapeHTML(found.entry.note)}`));
    } catch (error) {
      console.error('sksk | trigger action failed', found.name, error);
    }
  }
  return lines;
}

/**
 * The RollTable of a counter roll, by UUID or name.
 * @param {string} reference
 * @return {Promise<RollTable|null>}
 */
async function findTable(reference) {
  const text = String(reference ?? '').trim();
  if (!text) return null;
  if (text.includes('.')) {
    const document = await fromUuid(text);
    if (document) return document;
  }
  return game.tables.getName(text) ?? game.tables.get(text) ?? null;
}

/**
 * Counter roll: 1d10cs>=(X - counter); a success rolls the table and resets the counter, a failure raises it.
 * @param {Actor} actor
 * @param {{key: string, name: string, entry: object}} found
 * @return {Promise<string[]>}
 */
async function runCounterRoll(actor, { key, name, entry }) {
  const counters = foundry.utils.deepClone(actor.getFlag('sksk', TRIGGER_COUNTER_FLAG) ?? {});
  const counter = Math.max(0, Number(counters[key]) || 0);
  const start = Math.max(1, Number(entry.counterStart) || 10);
  const threshold = Math.max(1, start - counter);
  const roll = await new Roll(`${entry.counterDie || '1d10'}cs>=${threshold}`).evaluate();
  const success = roll.total > 0;
  const lines = [await roll.render()];
  const safeName = foundry.utils.escapeHTML(name);
  if (success) {
    counters[key] = 0;
    lines.push(line(`<strong>${L('SKSK.TriggerAction.CounterSuccess', { name: safeName, threshold })}</strong>`));
    const table = await findTable(entry.counterTable);
    if (table) await table.draw();
    else lines.push(line(L('SKSK.TriggerAction.TableMissing', { table: foundry.utils.escapeHTML(entry.counterTable || '-') })));
  } else {
    counters[key] = counter + 1;
    lines.push(line(L('SKSK.TriggerAction.CounterFailure', { name: safeName, threshold, next: Math.max(1, start - counters[key]) })));
  }
  await actor.setFlag('sksk', TRIGGER_COUNTER_FLAG, counters);
  return lines;
}

/**
 * An Active Effect for a time that stacks (the oldest ends when the maximum is reached).
 * @param {Actor} actor
 * @param {{key: string, name: string, entry: object, item: Item}} found
 * @return {Promise<string[]>}
 */
async function runApplyEffect(actor, { key, name, entry, item }) {
  const changes = [];
  for (const row of String(entry.effectChanges ?? '').split('\n')) {
    const match = row.trim().match(/^([\w.]+)\s*=\s*(.+)$/);
    if (match) changes.push({ key: match[1], mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: match[2].trim() });
  }
  const own = actor.effects.filter(effect => effect.getFlag('sksk', TRIGGER_EFFECT_FLAG)?.key === key);
  const maxStacks = Math.max(0, Number(entry.effectMaxStacks) || 0);
  if (maxStacks > 0 && own.length >= maxStacks) {
    const oldest = [...own].sort((a, b) => (a._stats?.createdTime ?? 0) - (b._stats?.createdTime ?? 0)).slice(0, own.length - maxStacks + 1);
    await actor.deleteEmbeddedDocuments('ActiveEffect', oldest.map(effect => effect.id));
  }
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: entry.effectName || name,
    img: item.img || 'icons/svg/aura.svg',
    origin: item.uuid,
    disabled: false,
    transfer: false,
    changes,
    duration: { value: Math.max(1, Number(entry.effectMinutes) || 10), units: 'minutes' },
    flags: { sksk: { [TRIGGER_EFFECT_FLAG]: { key } } },
  }]);
  const stacks = actor.effects.filter(effect => effect.getFlag('sksk', TRIGGER_EFFECT_FLAG)?.key === key).length;
  return [line(L('SKSK.TriggerAction.EffectApplied', { name: foundry.utils.escapeHTML(entry.effectName || name), stacks, minutes: entry.effectMinutes }))];
}

/**
 * Arkane Quelle: offer a Meditation die as a free action (no AP). Nothing happens without a die left.
 * @param {Actor} actor
 * @param {{name: string}} found
 * @return {Promise<string[]>}
 */
async function runOfferMeditation(actor, { name }) {
  if ((actor.system.meditationCharges?.value ?? 0) < 1) return [];
  const yes = await foundry.applications.api.DialogV2.confirm({
    window: { title: foundry.utils.escapeHTML(name) },
    content: `<p>${L('SKSK.TriggerAction.OfferMeditation', { value: actor.system.meditationCharges.value })}</p>`,
    rejectClose: false,
  });
  if (!yes) return [];
  const { rollMeditation } = await import('./actions.mjs');
  await rollMeditation(actor, { apCost: 0 });
  return [];
}
