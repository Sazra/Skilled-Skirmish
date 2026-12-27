/**
 * Das schwarze Buch, Perspektive: an effect with the flag sksk.fpTransfer ({max, used}) lets its owner move up to `max`
 * Fertigkeitspunkte from one skill into another after each Anpassungs- or Genesungspause; the level of the first never
 * drops.
 */
import { computeSkillBonusTotals, findSkillDefinition, getSkillLabel, getTrainedSkillLevel } from './skills.mjs';
import { surplusPoints } from './fpTransferRules.mjs';

const FLAG = 'fpTransfer';

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));

const transferEffect = actor => [...(actor?.effects ?? [])].find(effect => !effect.disabled && effect.getFlag('sksk', FLAG));

/**
 * A rest: the transfer is free again.
 * @param {Actor} actor
 * @return {Promise<string>}   The button for the rest card ("" = the actor has none).
 */
export async function restFpTransfer(actor) {
  const effect = transferEffect(actor);
  if (!effect) return '';
  const data = effect.getFlag('sksk', FLAG);
  if (data.used) await effect.setFlag('sksk', FLAG, { ...data, used: false });
  return `<button type="button" class="sksk-roll-save" data-action="fpTransfer" data-actor-uuid="${actor.uuid}">${L('SKSK.FpTransfer.Button', { max: data.max })}</button>`;
}

/** The skills of the actor that have points to give, with how many. */
function sources(actor) {
  const totals = computeSkillBonusTotals(actor);
  return Object.entries(actor.system.skills ?? {}).map(([key, data]) => {
    const def = findSkillDefinition(key);
    if (!def || (def.maxLevel !== 5 && def.maxLevel !== 10) || !(data.points > 0)) return null;
    const free = surplusPoints(data.points, points => getTrainedSkillLevel(actor, key, points, totals[key] ?? 0));
    return free > 0 ? { key, free, label: L(getSkillLabel(key)) } : null;
  }).filter(Boolean);
}

/** The button of the rest card. */
export async function fpTransferFromChat(button) {
  const actor = await fromUuid(button.dataset.actorUuid);
  if (!actor?.isOwner) return ui.notifications.warn(L('SKSK.Devour.NotYours'));
  const effect = transferEffect(actor);
  const data = effect?.getFlag('sksk', FLAG);
  if (!data) return ui.notifications.warn(L('SKSK.FpTransfer.Gone'));
  if (data.used) return ui.notifications.warn(L('SKSK.FpTransfer.Used'));
  const from = sources(actor);
  if (!from.length) return ui.notifications.warn(L('SKSK.FpTransfer.Nothing'));

  const targets = Object.keys(actor.system.skills ?? {}).filter(key => {
    const def = findSkillDefinition(key);
    return def && (def.maxLevel === 5 || def.maxLevel === 10);
  }).map(key => ({ key, label: L(getSkillLabel(key)) })).sort((a, b) => a.label.localeCompare(b.label));
  const option = (entry, extra = '') => `<option value="${entry.key}">${esc(entry.label)}${extra}</option>`;

  const picked = await foundry.applications.api.DialogV2.wait({
    window: { title: L('SKSK.FpTransfer.Title') },
    content: `<div class="form-group"><label>${L('SKSK.FpTransfer.From')}</label><select name="from">${from.sort((a, b) => a.label.localeCompare(b.label)).map(entry => option(entry, ` (${entry.free})`)).join('')}</select></div>
      <div class="form-group"><label>${L('SKSK.FpTransfer.To')}</label><select name="to">${targets.map(entry => option(entry)).join('')}</select></div>
      <div class="form-group"><label>${L('SKSK.FpTransfer.Amount', { max: data.max })}</label><input type="number" name="amount" value="1" min="1" max="${data.max}" step="1" /></div>`,
    buttons: [{
      action: 'ok', label: L('SKSK.SelfEffect.Confirm'), default: true,
      callback: (event, button) => ({
        from: button.form.elements.from.value, to: button.form.elements.to.value, amount: Math.floor(Number(button.form.elements.amount.value)) || 0,
      }),
    }],
    rejectClose: false,
  });
  if (!picked || picked.from === picked.to) return;
  const source = from.find(entry => entry.key === picked.from);
  const amount = Math.max(0, Math.min(picked.amount, data.max, source.free));
  if (!amount) return;

  await actor.update({
    [`system.skills.${picked.from}.points`]: actor.system.skills[picked.from].points - amount,
    [`system.skills.${picked.to}.points`]: (actor.system.skills[picked.to]?.points ?? 0) + amount,
  });
  await effect.setFlag('sksk', FLAG, { ...data, used: true });
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="sksk-chat-card sksk-action-card"><div class="sksk-roll-line">${L('SKSK.FpTransfer.Done', {
      name: esc(actor.name), amount, from: esc(source.label), to: esc(L(getSkillLabel(picked.to))),
    })}</div></div>`,
  });
}
