/**
 * Runen (Intarsal: Runenschöpfer) - a small opt-in Bottom-Bar widget (templates/actor/parts/runes-bar.hbs).
 * Every spell cast with the casting method Runenzeichen leaves a magic rune behind. The actor holds at most
 * Willenskraft's modifier of them (a new one replaces the oldest) and each rune lasts as many rounds as the
 * Constitution modifier (6 seconds of world time per round - a lazy, read-time check like the Elementarladungen).
 *
 * A rune is used by clicking it:
 * - Temporäre Verzauberung (1 AP): a weapon gets +1 damage per spell level on its next attack (an Active Effect
 *   "until used"), an armor lowers the damage of the spell's element by 1 per spell level (an Active Effect for the
 *   rest of the rune's lifetime). The enchanted item itself is left to the table.
 * - Echowirkung (2 AP): the spell is cast once more without Mana (helpers/spell-rolls.mjs, ability cast).
 * - Laden (3 AP) only posts a note - the Einfache Ladung of the item is made by hand.
 * Every use removes the rune.
 */

import { isCombatActive, isActorsOwnTurn } from './statusEffects.mjs';
import { formatRollCardHeading } from './rollCard.mjs';
import { EXTRA_DAMAGE_USE_EVENT } from './extraDamage.mjs';

const ROUND_SECONDS = 6;
const FLAG = 'runeEnchant';

/** @param {Actor} actor  @return {boolean} */
export function isRunesEnabled(actor) {
  return !!actor.system.runesEnabled;
}

/**
 * The actor's runes that still exist, newest last (a rune older than the Constitution modifier in rounds is gone).
 * @param {Actor} actor
 * @return {Array<{spellId: string, name: string, level: number, element: string, school: string, time: number}>}
 */
export function getActiveRunes(actor) {
  const runes = actor.system.runes;
  const lifetime = (runes?.lifetimeRounds ?? 0) * ROUND_SECONDS;
  return (runes?.slots ?? []).filter(rune => (game.time.worldTime - rune.time) < lifetime);
}

/**
 * The damage type a spell stands for: its first damage's type, else its school if that is a damage type.
 * @param {Item} spell
 * @return {string}
 */
function spellElement(spell) {
  const damageType = (spell.system.damages ?? []).map(entry => entry.damageType).find(Boolean);
  if (damageType) return damageType;
  return CONFIG.SKSK.damageTypes[spell.system.magicSchool] ? spell.system.magicSchool : '';
}

/**
 * A spell with the casting method Runenzeichen was cast: leave a rune (the oldest one goes if the actor already
 * holds the maximum). A no-op while the widget is off or there is no room at all.
 * @param {Actor} actor
 * @param {Item} spell
 * @return {Promise<void>}
 */
export async function registerRune(actor, spell) {
  if (!isRunesEnabled(actor) || !spell.system.castingMethods?.runes) return;
  const max = actor.system.runes.maxSlots;
  if (max <= 0 || actor.system.runes.lifetimeRounds <= 0) return;
  const slots = foundry.utils.deepClone(getActiveRunes(actor).map(rune => ({ ...rune })));
  slots.push({
    spellId: spell.id, name: spell.name, level: spell.system.spellLevel ?? 1,
    element: spellElement(spell), school: spell.system.magicSchool ?? '', time: game.time.worldTime,
  });
  while (slots.length > max) slots.shift();
  await actor.update({ 'system.runes.slots': slots });
}

/**
 * The bar's display data: one entry per slot (an empty one has no `name`).
 * @param {Actor} actor
 * @return {Array<{name: string, level: number, label: string, cssClass: string, abbr: string}>}
 */
export function prepareRuneSlots(actor) {
  const max = actor.system.runes?.maxSlots ?? 0;
  const runes = getActiveRunes(actor);
  const lifetime = (actor.system.runes?.lifetimeRounds ?? 0) * ROUND_SECONDS;
  const result = [];
  for (let index = 0; index < max; index++) {
    const rune = runes[index];
    if (!rune) {
      result.push({ name: '', level: 0, label: '', cssClass: '', abbr: '' });
      continue;
    }
    const rounds = Math.max(0, Math.ceil((lifetime - (game.time.worldTime - rune.time)) / ROUND_SECONDS));
    result.push({
      name: rune.name, level: rune.level, abbr: String(rune.level),
      cssClass: rune.school ? `rune-slot-${rune.school}` : '',
      label: game.i18n.format('SKSK.Runes.SlotLabel', { name: rune.name, level: rune.level, rounds }),
    });
  }
  return result;
}

/**
 * Pay AP (RP off the actor's own turn) in a combat like an ability does.
 * @param {Actor} actor
 * @param {number} cost
 * @return {Promise<string|null>}   The cost line for the chat card ('' outside of combat), null if unaffordable.
 */
async function payAp(actor, cost) {
  if (!isCombatActive() || cost <= 0) return '';
  const offTurn = !isActorsOwnTurn(actor);
  const pool = offTurn ? actor.system.reactionPoints : actor.system.actionPoints;
  if (pool.value < cost) {
    ui.notifications.warn(game.i18n.localize(offTurn ? 'SKSK.Action.NotEnoughRP' : 'SKSK.Action.NotEnoughAP'));
    return null;
  }
  await actor.update({ [offTurn ? 'system.reactionPoints.value' : 'system.actionPoints.value']: pool.value - cost });
  return `<div class="sksk-roll-${offTurn ? 'rp' : 'ap'}-cost"><strong>${game.i18n.localize(offTurn ? 'SKSK.Spell.RPCost' : 'SKSK.Spell.APCost')}:</strong> ${cost}</div>`;
}

/**
 * Remove one rune (by its position among the active runes).
 * @param {Actor} actor
 * @param {{time: number, spellId: string}} rune
 * @return {Promise<void>}
 */
async function removeRune(actor, rune) {
  const slots = actor.system.runes.slots.map(entry => ({ ...entry }));
  const index = slots.findIndex(entry => entry.time === rune.time && entry.spellId === rune.spellId);
  if (index < 0) return;
  slots.splice(index, 1);
  await actor.update({ 'system.runes.slots': slots });
}

/**
 * Click on a rune: choose how to use it.
 * @param {Actor} actor
 * @param {number} slotIndex
 * @return {Promise<void>}
 */
export async function useRune(actor, slotIndex) {
  const rune = getActiveRunes(actor)[slotIndex];
  if (!rune) return;
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: game.i18n.format('SKSK.Runes.UseTitle', { name: rune.name }) },
    content: `<p>${game.i18n.format('SKSK.Runes.UseHint', { name: foundry.utils.escapeHTML(rune.name), level: rune.level })}</p>`,
    buttons: [
      { action: 'weapon', label: game.i18n.localize('SKSK.Runes.EnchantWeapon') },
      { action: 'armor', label: game.i18n.localize('SKSK.Runes.EnchantArmor') },
      { action: 'echo', label: game.i18n.localize('SKSK.Runes.Echo') },
      { action: 'load', label: game.i18n.localize('SKSK.Runes.Load') },
      { action: 'discard', label: game.i18n.localize('SKSK.Runes.Discard') },
    ],
    rejectClose: false,
  });
  if (!choice) return;

  if (choice === 'discard') {
    await removeRune(actor, rune);
    return;
  }
  if (choice === 'echo') return echoRune(actor, rune);

  const costs = { weapon: 1, armor: 1, load: 3 };
  const costLine = await payAp(actor, costs[choice]);
  if (costLine === null) return;
  let resultHTML = '';
  if (choice === 'weapon') {
    await placeEnchantment(actor, rune, 'weapon');
    resultHTML = `<div class="sksk-roll-line">${game.i18n.format('SKSK.Runes.WeaponEnchanted', { bonus: rune.level })}</div>`;
  } else if (choice === 'armor') {
    await placeEnchantment(actor, rune, 'armor');
    const element = rune.element ? game.i18n.localize(CONFIG.SKSK.damageTypes[rune.element] ?? rune.element) : '—';
    resultHTML = `<div class="sksk-roll-line">${game.i18n.format('SKSK.Runes.ArmorEnchanted', { reduction: rune.level, element })}</div>`;
  } else {
    resultHTML = `<div class="sksk-roll-line">${game.i18n.format('SKSK.Runes.Loaded', { name: foundry.utils.escapeHTML(rune.name) })}</div>`;
  }
  await removeRune(actor, rune);
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="sksk-chat-card sksk-action-card">${formatRollCardHeading(game.i18n.format('SKSK.Runes.UsedHeading', { name: rune.name }))}${costLine}${resultHTML}</div>`,
  });
}

/**
 * Temporäre Verzauberung as an Active Effect on the user: a weapon's +damage lasts until the next attack, an
 * armor's damage reduction for the rest of the rune's lifetime.
 * @param {Actor} actor
 * @param {{name: string, level: number, element: string, time: number}} rune
 * @param {"weapon"|"armor"} kind
 * @return {Promise<void>}
 */
async function placeEnchantment(actor, rune, kind) {
  const level = String(rune.level);
  const lifetime = (actor.system.runes.lifetimeRounds ?? 0) * ROUND_SECONDS;
  const remaining = Math.max(ROUND_SECONDS, lifetime - (game.time.worldTime - rune.time));
  let changes;
  let duration;
  if (kind === 'weapon') {
    changes = [{ key: 'system.extraDamage.weapons', mode: CONST.ACTIVE_EFFECT_MODES.OVERRIDE, value: level }];
    duration = { value: 1, units: 'minutes', expiry: EXTRA_DAMAGE_USE_EVENT };
  } else {
    // No element (a spell without damage): the reduction applies to every damage type.
    const key = rune.element ? `system.damageReduction.${rune.element}` : 'system.damageReductionAll';
    changes = [{ key, mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: level }];
    duration = { value: remaining, units: 'seconds' };
  }
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: game.i18n.format(kind === 'weapon' ? 'SKSK.Runes.WeaponEffect' : 'SKSK.Runes.ArmorEffect', { name: rune.name, level: rune.level }),
    img: 'icons/svg/aura.svg', disabled: false, transfer: false, changes, duration,
    flags: { sksk: { [FLAG]: { spell: rune.name } } },
  }]);
}

/**
 * Echowirkung: cast the rune's spell once more, for 2 AP and without Mana.
 * @param {Actor} actor
 * @param {{spellId: string, name: string, time: number}} rune
 * @return {Promise<void>}
 */
async function echoRune(actor, rune) {
  const spell = actor.items.get(rune.spellId);
  if (!spell) {
    ui.notifications.warn(game.i18n.format('SKSK.Runes.SpellGone', { name: rune.name }));
    return;
  }
  const { rollSpellItem } = await import('./spell-rolls.mjs');
  const { payAbilityCost } = await import('./abilityRolls.mjs');
  await rollSpellItem(spell, 0, 0, -1, [], null, 1, {
    name: game.i18n.format('SKSK.Runes.EchoName', { name: rune.name }),
    pay: () => payAbilityCost(actor, 2, 0, 0),
    onPaid: () => removeRune(actor, rune),
  });
}
