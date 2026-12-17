import { findResource, changeResource } from './resourceUse.mjs';
import { applyLifeChange } from './statusEffects.mjs';
import { postActionChatCard } from './actions.mjs';

/**
 * Resource actions of a spell (system.resourceActions): a button on the spell's chat card that gains or pays points of a
 * custom resource from a number the caster enters (Leben anzapfen: BP = 3 x the Life sacrificed; Lebensblut: pay X BP, heal
 * 1.5 x X). `formula` turns the entered value (@value) into the amount, `healFormula` optionally heals the caster by an amount
 * of @value/@amount.
 */

/** The buttons for a spell's chat card. */
export function renderSpellResourceActionButtons(item) {
  const actions = item.system.resourceActions ?? [];
  if (!actions.length || !(item.actor instanceof Actor)) return '';
  return actions.map((action, index) => `<div class="sksk-roll-line"><button type="button" class="sksk-roll-save" data-action="spellResourceAction"
    data-item-uuid="${item.uuid}" data-index="${index}">${foundry.utils.escapeHTML(action.label || game.i18n.localize('SKSK.Spell.ResourceActions.Button'))}</button></div>`).join('');
}

function evaluate(formula, data, actor) {
  try {
    const total = new Roll(String(formula ?? '').replace(/\bL\b/g, '@lvl'), { ...actor.getRollData(), ...data }).evaluateSync({ strict: false }).total;
    return Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  } catch (error) {
    return 0;
  }
}

/**
 * A resource action button was clicked: ask for the value, apply gain/payment and the optional healing, post a chat line.
 * @param {HTMLElement} button
 * @return {Promise<void>}
 */
export async function handleSpellResourceAction(button) {
  const item = await fromUuid(button.dataset.itemUuid);
  const action = item?.system?.resourceActions?.[Number(button.dataset.index)];
  const actor = item?.actor;
  if (!action || !actor) return;
  if (!actor.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.Spell.ResourceActions.NotOwner'));
  const found = findResource(actor, action.resource);
  if (!found) return ui.notifications.warn(game.i18n.format('SKSK.Spell.ResourceActions.NoResource', { resource: action.resource }));

  const value = await foundry.applications.api.DialogV2.prompt({
    window: { title: action.label || item.name },
    content: `<div class="form-group"><label>${foundry.utils.escapeHTML(action.prompt || game.i18n.localize('SKSK.Spell.ResourceActions.Value'))}</label><input type="number" name="value" value="0" min="0" step="1" autofocus /></div>`,
    ok: { label: game.i18n.localize('SKSK.TalentChoice.Confirm'), callback: (event, btn) => Math.max(0, Math.floor(Number(btn.form.elements.value.value) || 0)) },
    rejectClose: false,
  });
  if (!value) return;

  const amount = evaluate(action.formula, { value }, actor);
  const heal = action.healFormula ? evaluate(action.healFormula, { value, amount }, actor) : 0;
  let line;
  if (action.mode === 'spend') {
    if (found.value < amount) return ui.notifications.warn(game.i18n.format('SKSK.Spell.ResourceActions.NotEnough', { resource: found.name }));
    const result = await changeResource(actor, action.resource, -amount);
    line = game.i18n.format('SKSK.Spell.ResourceActions.Spent', { amount, resource: found.name, left: result?.to ?? 0 });
  } else {
    const result = await changeResource(actor, action.resource, amount);
    line = game.i18n.format('SKSK.Spell.ResourceActions.Gained', { amount: (result?.to ?? 0) - (result?.from ?? 0), resource: found.name, total: result?.to ?? 0 });
  }
  if (heal > 0) {
    await applyLifeChange(actor, heal);
    line += `<br>${game.i18n.format('SKSK.Spell.ResourceActions.Healed', { amount: heal })}`;
  }
  await postActionChatCard(actor, action.label || item.name, null, 0, `<div class="sksk-roll-line">${line}</div>`);
}
