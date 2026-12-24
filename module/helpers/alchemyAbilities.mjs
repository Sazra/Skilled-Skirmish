/**
 * Abilities of the type "once" for rituals (Erzalchemist), data/resourceUse.mjs:
 * - "scaledArea" (Materia Transmutatio): the user enters a number n; the Mana price is `rate`, the radius `count` and the saving
 *   throw DC `saveDc` of the attribute `saveAttribute` - all formulas with "@n". `bonus` names what n counts (Raumessenzen).
 *   The Mana price is fixed (no reductions); what the ritual consumes besides is taken off by hand.
 * - "bind" (Das große Werk): a ritual that costs all current Mana and puts a permanent effect with the changes of `cures`
 *   ("system.auraStability.bonus=-1") on the user; it needs that much free Aurastabilität. Using it again takes the binding off.
 * - "fullRestore" (Stein der Weisen, Wiedergeburt): Life, Negative Life and Mana back to their maximum; unconsciousness ends.
 * The ability's own AP/RP, charges, cooldown and resource price are paid as usual.
 */
import { payPlainAbility, evaluateAbilityFormula } from './abilityRolls.mjs';
import { postActionChatCard } from './actions.mjs';
import { parseBoundChanges, auraStabilityNeeded } from './alchemyRules.mjs';

const BOUND_FLAG = 'boundRitual';

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = text => `<div class="sksk-roll-line">${text}</div>`;

async function descriptionHTML(item, ability) {
  return ability.description
    ? `<div class="sksk-roll-description">${await foundry.applications.ux.TextEditor.implementation.enrichHTML(ability.description, { relativeTo: item })}</div>`
    : '';
}

function postCard(actor, name, html) {
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0, html);
}

function confirmDialog(name, text) {
  return foundry.applications.api.DialogV2.confirm({
    window: { title: esc(name) },
    content: `<p>${esc(text)}</p>`,
    rejectClose: false,
  });
}

/**
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useScaledAreaAbility(actor, item, ability) {
  const use = ability.resourceUse;
  const unit = use.bonus?.trim() || L('SKSK.Ritual.Units');
  const n = await foundry.applications.api.DialogV2.wait({
    window: { title: esc(ability.name) },
    content: `<div class="form-group"><label>${esc(unit)}</label><input type="number" name="units" value="1" min="1" step="1" autofocus /></div>`,
    buttons: [{
      action: 'ok', label: L('SKSK.ResourceUse.Confirm'), default: true,
      callback: (event, button) => Math.max(1, Math.floor(Number(button.form.elements.units.value)) || 1),
    }],
    rejectClose: false,
  });
  if (typeof n !== 'number') return;

  const value = formula => (String(formula ?? '').trim() ? Math.floor(evaluateAbilityFormula(formula, actor, { n })) : 0);
  const mana = Math.max(0, value(use.rate));
  const costLines = await payPlainAbility(actor, ability, mana);
  if (costLines === null) return;

  let html = line(L('SKSK.Ritual.ManaForUnits', { mana, n, unit: esc(unit) }));
  const radius = value(use.count);
  if (radius > 0) html += line(L('SKSK.Ritual.Radius', { radius }));
  const dc = value(use.saveDc);
  if (dc > 0) {
    const attribute = CONFIG.SKSK.attributes[use.saveAttribute];
    html += line(L('SKSK.Ritual.Save', { attribute: attribute ? L(attribute) : '', dc }));
  }
  return postCard(actor, ability.name, costLines.join('') + html + await descriptionHTML(item, ability));
}

/**
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useBindAbility(actor, item, ability) {
  const name = ability.name;
  const origin = `${item.uuid}#${name}`;
  const bound = actor.effects.find(effect => effect.getFlag('sksk', BOUND_FLAG) === origin);
  if (bound) {
    if (!await confirmDialog(name, L('SKSK.Ritual.UnbindConfirm', { name }))) return;
    await bound.delete();
    return postCard(actor, name, line(L('SKSK.Ritual.Unbound', { name: esc(name) })));
  }

  const changes = parseBoundChanges(ability.resourceUse.cures);
  const needed = auraStabilityNeeded(changes);
  if (needed > (actor.system.auraStability?.available ?? 0)) return ui.notifications.warn(L('SKSK.Ritual.NoAuraStability', { name }));
  if (!await confirmDialog(name, L('SKSK.Ritual.BindConfirm', { mana: actor.system.mana.value }))) return;
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;

  const mana = actor.system.mana.value;
  if (mana > 0) await actor.update({ 'system.mana.value': 0 });
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name,
    img: item.img || 'icons/svg/aura.svg',
    origin: item.uuid,
    transfer: false,
    changes: changes.map(change => ({ ...change, mode: CONST.ACTIVE_EFFECT_MODES.ADD })),
    flags: { sksk: { [BOUND_FLAG]: origin } },
  }]);
  const html = line(L('SKSK.Ritual.ManaSpent', { mana })) + line(L('SKSK.Ritual.Bound', { name: esc(name) }))
    + (needed ? line(L('SKSK.Ritual.AuraLowered', { value: needed })) : '');
  return postCard(actor, name, costLines.join('') + html + await descriptionHTML(item, ability));
}

/**
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useFullRestoreAbility(actor, item, ability) {
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  // "cures" may name only some of life, negativeLife and mana (Innere Quelle: "mana"); blank = all.
  const named = String(ability.resourceUse.cures ?? '').split(',').map(key => key.trim()).filter(Boolean);
  const wanted = ['life', 'negativeLife', 'mana'].filter(key => !named.length || named.includes(key));
  await actor.update(Object.fromEntries(wanted.map(key => [`system.${key}.value`, actor.system[key].max])));
  if (wanted.includes('life')) {
    const ended = actor.effects.filter(effect => !effect.transfer && (effect.statuses.has('unconscious') || effect.statuses.has('dead')));
    if (ended.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ended.map(effect => effect.id));
  }
  const restored = named.length === 1 && named[0] === 'mana' ? 'SKSK.Ritual.RestoredMana' : 'SKSK.Ritual.Restored';
  return postCard(actor, ability.name, costLines.join('') + line(L(restored)) + await descriptionHTML(item, ability));
}
