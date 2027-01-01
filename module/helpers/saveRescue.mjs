/**
 * Hasenglück (ability field "saveRescue"): after a failed saving throw that was no critical failure the owner is asked whether
 * to spend a use, which turns it into a bare success. For other failed rolls the ability is used by hand.
 */
import { runningAbilities } from './runningAbilities.mjs';
import { readAbility, getChargeState, changeCharges, startChargeClocks } from './abilityCharges.mjs';

/**
 * @param {Actor} actor             Who rolled.
 * @param {string|null} criticalType
 * @return {Promise<boolean>}       Whether the roll succeeds after all.
 */
export async function rescueFailedSave(actor, criticalType) {
  if (criticalType === 'failure' || criticalType === 'voluntary' || !actor?.isOwner) return false;
  for (const { item, index } of runningAbilities(actor, entry => !!entry.saveRescue)) {
    const ability = readAbility(item, index);
    const charges = getChargeState(actor, ability);
    if (charges.has && charges.current <= 0) continue;
    const name = foundry.utils.escapeHTML(ability.name);
    const use = await foundry.applications.api.DialogV2.confirm({
      window: { title: ability.name },
      content: `<p>${game.i18n.format('SKSK.SaveRescue.Ask', { name, actor: foundry.utils.escapeHTML(actor.name), current: charges.current, max: charges.max })}</p>`,
      rejectClose: false,
    });
    if (!use) return false;
    if (charges.has) {
      await changeCharges(actor, ability, -1);
      if (charges.used === 0) await startChargeClocks(ability);
    }
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `<div class="sksk-chat-card sksk-action-card"><div class="sksk-roll-line"><strong>${game.i18n.format('SKSK.SaveRescue.Used', { name, actor: foundry.utils.escapeHTML(actor.name) })}</strong></div></div>`,
    });
    return true;
  }
  return false;
}
