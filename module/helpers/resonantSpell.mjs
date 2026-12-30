/**
 * Resonante Magie (Kriegsmagier): with a weapon attack the creature casts a spell with a casting time of at most 2 AP as a
 * free action - only the Mana is paid. Offered as a button on the attack card (reaction effect "castSpell").
 */
import { chooseSpellCastOptions, rollSpellItem } from './spell-rolls.mjs';
import { isAbilitySpellCopy } from './abilitySpell.mjs';

/** The longest casting time (AP) of a spell cast this way. */
const MAX_AP = 2;

/**
 * @param {Actor} actor
 * @return {Item[]}   The actor's spells with a casting time of at most 2 AP, by name.
 */
export function resonantSpells(actor) {
  return actor.items.filter(item => item.type === 'spell' && !isAbilitySpellCopy(item)
    && (item.system.apCostUnit ?? 'ap') === 'ap' && !item.system.apCostVariable && (item.system.apCost ?? 1) <= MAX_AP)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Ask which spell is cast and how (the Shift+Click cast dialog).
 * @param {Actor} actor
 * @return {Promise<{spell: Item, choice: object}|null>}   null if there is none or a dialog was closed.
 */
export async function chooseResonantSpell(actor) {
  const spells = resonantSpells(actor);
  if (!spells.length) {
    ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.NoResonantSpell'));
    return null;
  }
  const options = spells.map(spell => `<option value="${spell.id}">${foundry.utils.escapeHTML(spell.name)} (${spell.system.apCost ?? 1} AP)</option>`).join('');
  const spellId = await foundry.applications.api.DialogV2.wait({
    window: { title: game.i18n.localize('SKSK.Spell.Roll.ResonantTitle') },
    content: `<p>${game.i18n.localize('SKSK.Spell.Roll.ResonantHint')}</p><div class="form-group"><select name="spell">${options}</select></div>`,
    buttons: [{ action: 'ok', label: game.i18n.localize('SKSK.Spell.Roll.ResonantCast'), default: true, callback: (event, button) => button.form.elements.spell.value }],
    rejectClose: false,
  });
  const spell = spellId ? actor.items.get(spellId) : null;
  if (!spell) return null;
  const choice = await chooseSpellCastOptions(actor, spell);
  return choice ? { spell, choice } : null;
}

/**
 * Cast the chosen spell without AP.
 * @param {{spell: Item, choice: object}} cast   See chooseResonantSpell.
 * @return {Promise<ChatMessage|void>}
 */
export function castResonantSpell({ spell, choice }) {
  return rollSpellItem(spell, choice.overchargeCount, choice.extraCostTier, choice.altResourceIndex, choice.extraCostCounts,
    choice.variableMana, 1, null, null, choice.freeOvercharge, choice.ritualCast, choice.chantless, true, choice.quickCast, choice.situational);
}
