/**
 * Zauberbuch (Kampfmagier, from Level 6): the actor writes spells it knows into a book (at most 2 x Charakterlevel).
 * Writing pays the Mana of the spell right away (and takes 3 minutes per AP of the spell - the table's business);
 * casting a spell from the book costs no Mana, only 2 AP, and the spell vanishes from the book afterwards.
 * Modified (metamagic) spells cannot be written. The widget sits in the extras bar (templates/actor/parts/extras-bar.hbs).
 * Opt-in via the switch system.spellbookEnabled (an Active Effect key, or the GM tab).
 */
import { manaPrice } from './deathRules.mjs';
import { payManaCost } from './statusEffects.mjs';
import { computeSpellManaCost } from './spells.mjs';
import { formatRollCardHeading } from './rollCard.mjs';
import { getSpellSchoolKeys } from './spells.mjs';

/** @param {Actor} actor  @return {boolean} */
export function isSpellbookEnabled(actor) {
  return !!actor.system.spellbookEnabled;
}

/**
 * The Mana for writing a spell into the book: its cast cost, with system.spellbookWriteManaReduction (Runenaura) less -
 * then always at least 1 Mana.
 * @param {Item} spell
 * @param {Actor} actor
 * @return {number}
 */
export function computeSpellbookWriteCost(spell, actor) {
  const cost = computeSpellManaCost(spell.system, actor).cost;
  const reduction = Number(actor.system.spellbookWriteManaReduction) || 0;
  return reduction > 0 ? Math.max(1, cost - reduction) : cost;
}

/**
 * The display data of the book: its entries (a spell that no longer exists is shown crossed out).
 * @param {Actor} actor
 * @return {{max: number, used: number, entries: Array<{index: number, name: string, level: number, missing: boolean}>}}
 */
export function prepareSpellbook(actor) {
  const book = actor.system.spellbook;
  const entries = (book?.entries ?? []).map((entry, index) => {
    const spell = actor.items.get(entry.spellId);
    return { index, name: entry.name, level: spell?.system.spellLevel ?? 0, missing: !spell };
  });
  return { max: book?.maxSlots ?? 0, used: entries.length, entries };
}

/**
 * The spells the actor may write: its own, not yet in the book, and no changed (metamagic) copy.
 * @param {Actor} actor
 * @return {Item[]}
 */
function writableSpells(actor) {
  const inBook = new Set((actor.system.spellbook?.entries ?? []).map(entry => entry.spellId));
  return actor.items.filter(item => item.type === 'spell' && !inBook.has(item.id) && !item.system.metamagic);
}

/**
 * Write a spell into the book: choose it, pay its Mana now.
 * @param {Actor} actor
 * @return {Promise<void>}
 */
export async function writeSpell(actor) {
  const book = actor.system.spellbook;
  if ((book?.entries?.length ?? 0) >= (book?.maxSlots ?? 0)) {
    ui.notifications.warn(game.i18n.localize('SKSK.Spellbook.Full'));
    return;
  }
  const spells = writableSpells(actor);
  if (!spells.length) {
    ui.notifications.warn(game.i18n.localize('SKSK.Spellbook.NoSpell'));
    return;
  }
  const options = spells.map(spell => {
    const cost = computeSpellbookWriteCost(spell, actor);
    return `<option value="${spell.id}">${foundry.utils.escapeHTML(spell.name)} (${cost} ${game.i18n.localize('SKSK.Spellbook.Mana')})</option>`;
  }).join('');
  const spellId = await foundry.applications.api.DialogV2.wait({
    window: { title: game.i18n.localize('SKSK.Spellbook.WriteTitle') },
    content: `<p>${game.i18n.localize('SKSK.Spellbook.WriteHint')}</p><div class="form-group"><select name="spell">${options}</select></div>`,
    buttons: [{ action: 'ok', label: game.i18n.localize('SKSK.Spellbook.Write'), default: true, callback: (event, button) => button.form.elements.spell.value }],
    rejectClose: false,
  });
  const spell = spellId ? actor.items.get(spellId) : null;
  if (!spell) return;

  const cost = computeSpellbookWriteCost(spell, actor);
  if (manaPrice(actor, cost) === null) return;
  await payManaCost(actor, cost);
  const entries = foundry.utils.deepClone(actor._source.system.spellbook?.entries ?? []);
  entries.push({ spellId: spell.id, name: spell.name });
  await actor.update({ 'system.spellbook.entries': entries });
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="sksk-chat-card sksk-action-card">${formatRollCardHeading(game.i18n.localize('SKSK.Spellbook.Heading'))}`
      + `<div class="sksk-roll-line">${game.i18n.format('SKSK.Spellbook.Written', { name: foundry.utils.escapeHTML(spell.name), cost })}</div></div>`,
  });
}

/**
 * Cast a spell from the book: 2 AP, no Mana; the spell leaves the book once it is paid.
 * @param {Actor} actor
 * @param {number} index
 * @return {Promise<void>}
 */
export async function castFromSpellbook(actor, index) {
  const entry = actor.system.spellbook?.entries?.[index];
  if (!entry) return;
  const spell = actor.items.get(entry.spellId);
  if (!spell) {
    ui.notifications.warn(game.i18n.format('SKSK.Spellbook.SpellGone', { name: entry.name }));
    return;
  }
  const { rollSpellItem } = await import('./spell-rolls.mjs');
  const { payAbilityCost } = await import('./abilityRolls.mjs');
  await rollSpellItem(spell, 0, 0, -1, [], null, 1, {
    name: game.i18n.format('SKSK.Spellbook.CastName', { name: spell.name }),
    pay: () => payAbilityCost(actor, 2, 0, 0),
    onPaid: async () => {
      await removeFromSpellbook(actor, entry.spellId);
      await grantSpellbookCastFp(actor, spell);
    },
  });
}

/**
 * Lehrbuch (system.spellbookFpPerSpellLevel): skill points in the school of the spell cast from the book, per spell level.
 * @param {Actor} actor
 * @param {Item} spell
 * @return {Promise<void>}
 */
async function grantSpellbookCastFp(actor, spell) {
  const perLevel = actor.system.spellbookFpPerSpellLevel ?? 0;
  const school = getSpellSchoolKeys(spell.system)[0];
  const amount = perLevel * Math.max(0, spell.system.spellLevel ?? 0);
  if (!perLevel || !school || amount <= 0) return;
  const { grantFlatSkillFp } = await import('./skillFp.mjs');
  await grantFlatSkillFp(actor, school, amount);
}

/**
 * Strike a spell out of the book.
 * @param {Actor} actor
 * @param {string} spellId
 * @return {Promise<void>}
 */
export async function removeFromSpellbook(actor, spellId) {
  const entries = foundry.utils.deepClone(actor._source.system.spellbook?.entries ?? []);
  const index = entries.findIndex(entry => entry.spellId === spellId);
  if (index < 0) return;
  entries.splice(index, 1);
  await actor.update({ 'system.spellbook.entries': entries });
}
