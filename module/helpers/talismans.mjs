/**
 * Talismankrieger (Onmyoji): the ability (resourceUse kind "drawTalisman") draws a talisman from one paper into the
 * inventory; using the item casts its spell and uses it up. The list of talismans is data: the ability's `cures` lines
 * "Name | spell UUID(+UUID), spell or summon | skill=level | curse" (helpers/package11Rules.mjs#parseTalismanList), the
 * paper is the item named by `rate`.
 *
 * - elemental talismans (a spell UUID): 1 AP and 20 Mana, only for who can draw talismans and has the skill;
 * - "spell": stores a spell of the drawer with its Überladungen and extra cost steps; the Mana is paid when drawing,
 *   using it costs 1 AP, anyone with Magiekontrolle can;
 * - "summon": 2 AP, the summoned creature is played by hand (Shikigami).
 * A talisman item carries flags.sksk.talisman.
 */

import { payAbilityCost, payPlainAbility, onceAbilityCostLines } from './abilityRolls.mjs';
import { postActionChatCard } from './actions.mjs';
import { ensureAbilitySpell, isAbilitySpellCopy } from './abilitySpell.mjs';
import { holdsAbilityList, isAbilityAvailable } from './abilityChoice.mjs';
import {
  checkSimpleOrAdvancedSpellPrerequisite, checkCombinedSpellPrerequisite, getCombinedSchoolOverrideLevel,
  computeSpellManaCost, computeMaxOverchargeCount,
} from './spells.mjs';
import { getActorSkillLevel } from './skills.mjs';
import { isActorsOwnTurn, isCombatActive } from './statusEffects.mjs';
import { parseTalismanList, isTalismanCurse } from './package11Rules.mjs';

const ELEMENT_AP = 1;
const ELEMENT_MANA = 20;
const SPELL_AP = 1;
const SUMMON_AP = 2;

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const line = text => `<div class="sksk-roll-line">${text}</div>`;
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));

/** The talisman ability of an actor, if it has one available. */
function talismanAbility(actor) {
  for (const item of actor.items.filter(holdsAbilityList)) {
    const index = (item.system.abilities ?? []).findIndex((ability, position) => ability.resourceUse?.kind === 'drawTalisman' && isAbilityAvailable(actor, item, position));
    if (index >= 0) return item.system.abilities[index];
  }
  return null;
}

/**
 * Whether the actor meets "skill=level": "a/b+c" = a, or b and c; a combined school counts its granted level.
 * @param {Actor} actor
 * @param {{skill: string, level: number}} entry
 * @return {boolean}
 */
export function meetsTalismanSkill(actor, { skill, level }) {
  if (!skill || level <= 0) return true;
  return skill.split('/').some((alternative) => {
    if (alternative in (CONFIG.SKSK.combinedMagicSchools ?? {})) return (getCombinedSchoolOverrideLevel(actor, alternative) ?? 0) >= level;
    return alternative.split('+').every(key => getActorSkillLevel(actor, key.trim()) >= level);
  });
}

/** A spell the actor masters or has all prerequisites for. */
function commands(actor, spell) {
  if (spell.system.spellType === 'combined') return checkCombinedSpellPrerequisite(spell.system, actor).castable;
  if (spell.system.spellType === 'simple' || spell.system.spellType === 'advanced') {
    const check = checkSimpleOrAdvancedSpellPrerequisite(spell.system, actor);
    return check.castable && check.diff === 0;
  }
  return true;
}

const ownSpells = actor => actor.items.filter(item => item.type === 'spell' && !isAbilitySpellCopy(item) && commands(actor, item))
  .sort((a, b) => a.name.localeCompare(b.name));

async function ask(title, content) {
  return foundry.applications.api.DialogV2.wait({
    window: { title: esc(title) },
    content,
    buttons: [
      { action: 'ok', label: L('SKSK.Talisman.Confirm'), default: true, callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object },
      { action: 'cancel', label: L('SKSK.Talisman.Cancel'), callback: () => null },
    ],
    rejectClose: false,
  });
}

const select = (name, label, options) => `<div class="form-group"><label>${label}</label><select name="${name}">${
  options.map(option => `<option value="${esc(option.value)}">${esc(option.label)}</option>`).join('')}</select></div>`;

/**
 * Draw a talisman.
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useDrawTalismanAbility(actor, item, ability) {
  const name = ability.name;
  const paperName = String(ability.resourceUse.rate || 'Talismanpapier').trim();
  const paper = actor.items.find(entry => entry.type === 'item' && entry.name === paperName && entry.system.quantity > 0);
  if (!paper) return ui.notifications.warn(L('SKSK.Talisman.NoPaper', { paper: paperName }));
  const list = parseTalismanList(ability.resourceUse.cures).filter(entry => meetsTalismanSkill(actor, entry));
  if (!list.length) return ui.notifications.warn(L('SKSK.Talisman.NoneAvailable'));

  const picked = await ask(name, select('type', L('SKSK.Talisman.Type'), list.map(entry => ({ value: entry.name, label: entry.name }))));
  const entry = list.find(candidate => candidate.name === picked?.type);
  if (!entry) return;

  const talisman = { kind: entry.kind, spells: entry.uuid ? entry.uuid.split('+') : [], skill: entry.skill, level: entry.level };
  let label = entry.name;
  let mana = 0;

  if (entry.curse) {
    const curses = ownSpells(actor).filter(spell => isTalismanCurse({ name: spell.name, magicSchool: spell.system.magicSchool }));
    if (!curses.length) return ui.notifications.warn(L('SKSK.Talisman.NoCurse'));
    const chosen = await ask(entry.name, select('curse', L('SKSK.Talisman.Curse'), curses.map(spell => ({ value: spell.id, label: spell.name }))));
    const curse = actor.items.get(chosen?.curse);
    if (!curse) return;
    talisman.stored = curse.toObject();
    label = `${entry.name} (${curse.name})`;
  }

  if (entry.kind === 'spell') {
    const spells = ownSpells(actor);
    if (!spells.length) return ui.notifications.warn(L('SKSK.Talisman.NoSpell'));
    const max = computeMaxOverchargeCount(actor);
    const chosen = await ask(entry.name, select('spell', L('SKSK.Talisman.Spell'), spells.map(spell => ({ value: spell.id, label: `${spell.name} (${spell.system.manaCost})` })))
      + `<div class="form-group"><label>${L('SKSK.Talisman.Overcharge')}</label><input type="number" name="overcharge" value="0" min="0" max="${max}" /></div>`
      + `<div class="form-group"><label>${L('SKSK.Talisman.ExtraTier')}</label><input type="number" name="tier" value="0" min="0" /></div>`);
    const spell = actor.items.get(chosen?.spell);
    if (!spell) return;
    talisman.overcharge = Math.max(0, Math.min(max, Math.floor(Number(chosen.overcharge) || 0)));
    talisman.extraCostTier = Math.max(0, Math.min((spell.system.extraManaCosts ?? []).length, Math.floor(Number(chosen.tier) || 0)));
    talisman.stored = spell.toObject();
    mana = computeSpellManaCost(spell.system, actor, talisman.overcharge, talisman.extraCostTier).cost;
    label = `${entry.name}: ${spell.name}${talisman.overcharge ? ` +${talisman.overcharge}` : ''}`;
  }

  const costLines = await payPlainAbility(actor, ability, mana);
  if (costLines === null) return;
  await paper.update({ 'system.quantity': paper.system.quantity - 1 });
  await addTalisman(actor, label, talisman);
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0,
    costLines.join('') + line(L('SKSK.Talisman.Drawn', { name: esc(label), paper: esc(paperName), left: paper.system.quantity })));
}

/** Put a talisman into the inventory; an identical one is stacked. */
async function addTalisman(actor, name, talisman) {
  const signature = JSON.stringify([talisman.kind, talisman.spells, talisman.overcharge ?? 0, talisman.extraCostTier ?? 0, talisman.stored?._id ?? '']);
  const data = { ...talisman, signature };
  const existing = actor.items.find(item => item.type === 'item' && item.name === name && item.getFlag('sksk', 'talisman')?.signature === signature);
  if (existing) return existing.update({ 'system.quantity': existing.system.quantity + 1 });
  return actor.createEmbeddedDocuments('Item', [{
    name, type: 'item', img: 'icons/sundries/scrolls/scroll-runed-brown.webp',
    system: { quantity: 1, consumable: true },
    flags: { sksk: { talisman: data } },
  }]);
}

/** One talisman less; the last one disappears. */
async function consume(item) {
  const left = item.system.quantity - 1;
  if (left > 0) await item.update({ 'system.quantity': left });
  else await item.delete();
}

/** The hidden copy of a spell stored in a talisman (its chat buttons need an owned item). */
async function storedSpell(actor, stored) {
  const key = `talisman:${stored._id}`;
  const data = foundry.utils.deepClone(stored);
  delete data._id;
  delete data.folder;
  delete data.sort;
  delete data.ownership;
  data.flags = foundry.utils.mergeObject(data.flags ?? {}, { sksk: { abilitySpell: key } });
  data.system.sustaining = false;
  const existing = actor.items.find(item => item.getFlag('sksk', 'abilitySpell') === key);
  // The same copy again: the buttons of an earlier card keep working.
  if (existing) {
    await existing.update({ name: data.name, img: data.img, system: data.system });
    return existing;
  }
  const [copy] = await actor.createEmbeddedDocuments('Item', [data], { keepEmbeddedIds: true });
  return copy;
}

/** A further spell of a talisman (the curse, Schwächendes Licht): cast along, without a price of its own. */
async function castFollowUp(spell, name) {
  const { rollSpellItem } = await import('./spell-rolls.mjs');
  return rollSpellItem(spell, 0, 0, -1, [], null, 1, { name, pay: async () => [], onPaid: async () => {} });
}

/**
 * Use a talisman item.
 * @param {Item} item
 * @return {Promise<ChatMessage|void>}
 */
export async function useTalisman(item) {
  const actor = item.actor;
  const talisman = item.getFlag('sksk', 'talisman');
  const name = item.name;
  if (talisman.kind === 'spell') {
    if (getActorSkillLevel(actor, 'magicControl') < 1) return ui.notifications.warn(L('SKSK.Talisman.NeedsControl'));
  } else {
    if (!talismanAbility(actor)) return ui.notifications.warn(L('SKSK.Talisman.OnlyOnmyoji'));
    if (!meetsTalismanSkill(actor, talisman)) return ui.notifications.warn(L('SKSK.Talisman.MissingSkill'));
  }

  const apCost = talisman.kind === 'summon' ? SUMMON_AP : (talisman.kind === 'spell' ? SPELL_AP : ELEMENT_AP);
  const manaCost = talisman.kind === 'element' ? ELEMENT_MANA : 0;
  const offTurn = isCombatActive() && !isActorsOwnTurn(actor);
  const pay = async () => {
    const paid = await payAbilityCost(actor, apCost, apCost, manaCost);
    return paid === null ? null : [...onceAbilityCostLines({ apCost, rpCost: apCost, manaCost }, offTurn), ...paid];
  };

  if (talisman.kind === 'summon') {
    const lines = await pay();
    if (lines === null) return;
    await consume(item);
    return postActionChatCard(actor, name, null, 0, lines.join('') + line(L('SKSK.Talisman.Summoned')));
  }

  // The spells first: nothing is paid for a talisman whose spell is gone.
  const spells = [];
  if (talisman.kind === 'spell') spells.push(await storedSpell(actor, talisman.stored));
  else {
    for (const uuid of talisman.spells) spells.push(await ensureAbilitySpell(actor, uuid));
    if (talisman.stored) spells.push(await storedSpell(actor, talisman.stored));
  }
  if (!spells.length || spells.some(spell => !spell)) return ui.notifications.warn(L('SKSK.Ability.EffectSpellMissing', { name }));

  const [first, ...rest] = spells;
  let paid = false;
  const { rollSpellItem } = await import('./spell-rolls.mjs');
  const card = await rollSpellItem(first, talisman.overcharge ?? 0, talisman.extraCostTier ?? 0, -1, [], null, 1, {
    name, pay, keepOvercharge: true,
    onPaid: async () => {
      paid = true;
      await consume(item);
    },
  });
  if (paid) for (const spell of rest) await castFollowUp(spell, `${name}: ${spell.name}`);
  return card;
}
