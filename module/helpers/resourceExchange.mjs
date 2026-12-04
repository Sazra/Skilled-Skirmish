/**
 * Exchanging a custom resource for Fertigkeitspunkte (FP): during a long rest (an Anpassungs- or
 * Genesungspause) the owner may turn points of a resource into FP of one skill (Seelenenergie ->
 * Seelenstärke, Blutpunkte -> Blutmagie). Whether a resource can be exchanged, for which skill and at
 * which rate (FP per point) is set per resource definition (apps/resources-config.mjs) or, for a
 * resource the actor made up itself, in its own resource dialog
 * (apps/custom-resource-mana-alternative-dialog.mjs) - both end up in the entry's `fpExchange`
 * (data/actor-base.mjs#customResources, helpers/resourceDefinitions.mjs#applyResourceDefinitions).
 */

import { grantFlatSkillFp } from './skillFp.mjs';

/**
 * @param {Actor} actor
 * @return {Array<{index: number, name: string, value: number, skill: string, rate: number}>}   The resources that can be exchanged now.
 */
export function listExchangeableResources(actor) {
  if (actor?.type !== 'character') return [];
  const list = [];
  (actor.system.customResources ?? []).forEach((entry, index) => {
    const exchange = entry.fpExchange;
    if (!exchange?.enabled || !exchange.skill || !(exchange.rate > 0) || !((entry.value ?? 0) > 0)) return;
    list.push({ index, name: entry.name || entry.abbreviation, value: entry.value, skill: exchange.skill, rate: exchange.rate });
  });
  return list;
}

const skillLabel = (key) => {
  const label = Object.values(CONFIG.SKSK.skills).map(category => category[key]?.label).find(Boolean);
  return label ? game.i18n.localize(label) : key;
};

/**
 * Ask how many points of each exchangeable resource to turn into FP, and do it.
 * @param {Actor} actor
 * @return {Promise<string[]>}   Text lines for the rest card.
 */
export async function offerResourceExchange(actor) {
  const options = listExchangeableResources(actor);
  if (!options.length || !actor.isOwner) return [];
  const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const esc = foundry.utils.escapeHTML;
  const rate = (value) => Math.round(value * 100) / 100;
  const rows = options.map(option => `<div class="form-group">
      <label>${esc(option.name)} (${option.value}) &rarr; ${esc(skillLabel(option.skill))} &times;${rate(option.rate)}</label>
      <input type="number" name="exchange-${option.index}" value="0" min="0" max="${option.value}" step="1" /></div>`).join('');
  const picked = await foundry.applications.api.DialogV2.wait({
    window: { title: L('SKSK.ResourceExchange.Title') },
    content: `<p>${L('SKSK.ResourceExchange.Intro')}</p>${rows}`,
    buttons: [{
      action: 'ok', label: L('SKSK.ResourceExchange.Confirm'), default: true,
      callback: (event, button) => Object.fromEntries(options.map(option => [option.index,
        Math.max(0, Math.min(option.value, Math.floor(Number(button.form.elements[`exchange-${option.index}`]?.value)) || 0))])),
    }],
    rejectClose: false,
  });
  if (!picked) return [];

  const resources = foundry.utils.deepClone(actor._source.system.customResources ?? []);
  const lines = [];
  let changed = false;
  for (const option of options) {
    const points = picked[option.index] ?? 0;
    if (points <= 0 || !resources[option.index]) continue;
    const grant = await grantFlatSkillFp(actor, option.skill, Math.floor(points * option.rate));
    resources[option.index].value = Math.max(0, (resources[option.index].value ?? 0) - points);
    changed = true;
    lines.push(L('SKSK.ResourceExchange.Done', { name: esc(actor.name), points, resource: esc(option.name), fp: grant?.amount ?? 0, skill: esc(skillLabel(option.skill)) }));
  }
  if (changed) await actor.update({ 'system.customResources': resources });
  return lines;
}
