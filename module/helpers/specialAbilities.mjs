/**
 * Abilities of the type "once" that came with the Blutlinien of Elves and Orks - any Class/Species/Talent/Blutlinie
 * ability can use them (data/resourceUse.mjs):
 * - "selfStatus": the user gets status effects (Mantel der Toten).
 * - "shiftAttribute": permanent changes of an attribute, paid with charges (Metamorphosis).
 * - "revive": a dead creature gets its Life back, for a while or for good (Totenquelle).
 * - "spellStorage": spells stored in runes, released without cost and reloaded for their Mana (Gashaks Vorbereitung).
 * The ability's own AP/RP, Mana, charges and resource price are paid as usual.
 */
import { payAbilityCost, payPlainAbility, evaluateAbilityFormula, renderAbilityNote, onceAbilityCostLines } from './abilityRolls.mjs';
import { postActionChatCard } from './actions.mjs';
import { getChargeState, changeCharges, startChargeClocks } from './abilityCharges.mjs';
import { setStatusStacks, getStatusStacks, getStatusEffectName, isActorsOwnTurn, isCombatActive } from './statusEffects.mjs';
import { computeSpellManaCost, computeSpellApCost } from './spells.mjs';
import { isAbilitySpellCopy } from './abilitySpell.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { addAttributeShift, isDeadCreature, runeCapacity, storeRune, parseStatusList } from './specialRules.mjs';

const SHIFT_FLAG = 'shiftedAttributes';
const STORAGE_FLAG = 'spellStorage';
const LOCK_FLAG = 'lockedUntil';
const DAY = 86400;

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

/** The single targeted creature, undefined without a target, null (with a warning) with several. */
function targetedActor() {
  const targets = Array.from(game.user.targets ?? []);
  if (targets.length > 1) {
    ui.notifications.warn(L('SKSK.SpecialAbility.OneTarget'));
    return null;
  }
  return targets[0]?.actor;
}

/**
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useSelfStatusAbility(actor, item, ability) {
  const statuses = String(ability.resourceUse.cures ?? '').split(',').map(id => id.trim()).filter(Boolean);
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  let html = '';
  for (const status of statuses) {
    if (!getStatusStacks(actor, status)) await setStatusStacks(actor, status, 1);
    html += line(L('SKSK.SpecialAbility.StatusGained', { name: esc(actor.name), status: esc(getStatusEffectName(status)) }));
  }
  return postCard(actor, ability.name, costLines.join('') + html + renderAbilityNote(ability.resourceUse.note, actor) + await descriptionHTML(item, ability));
}

/* -------------------------------------------- */
/*  Removing statuses                           */
/* -------------------------------------------- */

/**
 * Freiheit: the user and up to `count` targeted creatures lose the statuses of `cures` ("prone, charmed"), are immune
 * against them for `rate` rounds, and the ones written with rounds ("crippled:5") do not act that long.
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useRemoveStatusAbility(actor, item, ability) {
  const use = ability.resourceUse;
  const { remove, suppress } = parseStatusList(use.cures);
  const max = Math.max(0, Math.floor(evaluateAbilityFormula(use.count || '0', actor)));
  // An ability for its user alone (count 0) does not care who is targeted.
  const others = max ? [...new Set(Array.from(game.user.targets ?? []).map(token => token.actor).filter(other => other && other !== actor))] : [];
  if (others.length > max) return ui.notifications.warn(L('SKSK.SpecialAbility.TooManyTargets', { name: ability.name, max }));
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;

  const data = { name: ability.name, img: item.img, remove, suppress, rounds: Math.max(0, Math.floor(evaluateAbilityFormula(use.rate || '0', actor))) };
  const targets = [actor, ...others];
  for (const target of targets) {
    if (target.isOwner) await applyStatusRemoval(target, data);
    else if (!requestGmAction('removeStatuses', { uuid: target.uuid, ...data })) ui.notifications.warn(L('SKSK.SpecialAbility.NoGm', { name: target.name }));
  }

  const names = ids => ids.map(id => esc(getStatusEffectName(id))).join(', ');
  let html = costLines.join('') + line(L('SKSK.SpecialAbility.StatusesRemoved', { targets: targets.map(target => esc(target.name)).join(', '), statuses: names(remove), rounds: data.rounds }));
  for (const entry of suppress) html += line(L('SKSK.SpecialAbility.StatusSuppressed', { status: names([entry.id]), rounds: entry.rounds }));
  return postCard(actor, ability.name, html + renderAbilityNote(use.note, actor) + await descriptionHTML(item, ability));
}

const roundsDuration = rounds => (isCombatActive()
  ? { value: rounds, units: 'rounds', expiry: 'turnStart' }
  : { value: rounds * 6, units: 'seconds' });

async function applyStatusRemoval(target, { name, img, remove, suppress, rounds }) {
  const gone = target.effects.filter(effect => remove.some(id => effect.statuses.has(id))).map(effect => effect.id);
  if (gone.length) await target.deleteEmbeddedDocuments('ActiveEffect', gone);
  const effects = [];
  // Immune against all the named statuses, the suppressed ones too: who does not have one yet cannot get it.
  const immune = [...remove, ...suppress.map(entry => entry.id)];
  if (rounds > 0 && immune.length) {
    effects.push({
      name, img, origin: target.uuid, duration: roundsDuration(rounds), flags: { sksk: { statusDuration: true } },
      changes: immune.map(id => ({ key: `system.statusImmunity.${id}`, mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: '1' })),
    });
  }
  for (const entry of suppress) {
    if (!target.effects.some(effect => effect.statuses.has(entry.id))) continue;
    effects.push({
      name: `${name}: ${getStatusEffectName(entry.id)}`, img, origin: target.uuid, duration: roundsDuration(entry.rounds),
      flags: { sksk: { statusDuration: true, suppressStatuses: [entry.id] } },
    });
  }
  if (effects.length) await target.createEmbeddedDocuments('ActiveEffect', effects);
}

registerGmRelayAction('removeStatuses', async ({ uuid, ...data }) => {
  const target = await fromUuid(uuid);
  if (target) await applyStatusRemoval(target, data);
});

/**
 * Whether a status effect on an actor does not act because another effect there suppresses its status for a while.
 * @param {ActiveEffect} effect
 * @return {boolean}
 */
export function isEffectOfSuppressedStatus(effect) {
  const actor = effect.parent;
  if (actor?.documentName !== 'Actor' || !effect.statuses?.size) return false;
  return actor.effects.some(other => other !== effect && !other.disabled && !other.duration?.expired
    && (other.flags?.sksk?.suppressStatuses ?? []).some(id => effect.statuses.has(id)));
}

/* -------------------------------------------- */
/*  Permanent attribute changes                 */
/* -------------------------------------------- */

/**
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useShiftAttributeAbility(actor, item, ability) {
  const use = ability.resourceUse;
  const name = ability.name;
  const targeted = targetedActor();
  if (targeted === null) return;
  const target = targeted ?? actor;
  const keys = String(use.cures || 'str,dex,con,per,app').split(',').map(key => key.trim()).filter(key => target.system.attributes?.[key]);
  const cost = Math.max(1, Math.floor(evaluateAbilityFormula(use.count || '2', actor)));

  const options = [`<option value="">${esc(L('SKSK.SpecialAbility.LooksOnly'))}</option>`];
  for (const key of keys) {
    const attribute = esc(L(CONFIG.SKSK.attributes[key]));
    for (const delta of [1, -1]) {
      options.push(`<option value="${key}:${delta}">${attribute} ${delta > 0 ? '+1' : '−1'} (${esc(L('SKSK.SpecialAbility.ChargeCost', { cost }))})</option>`);
    }
  }
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: esc(name) },
    content: `<div class="form-group"><label>${esc(L('SKSK.SpecialAbility.ShiftTarget', { name: target.name }))}</label><select name="shift">${options.join('')}</select></div>`,
    buttons: [{ action: 'ok', label: L('SKSK.ResourceUse.Confirm'), default: true, callback: (event, button) => button.form.elements.shift.value }],
    rejectClose: false,
  });
  if (choice === null || choice === undefined || choice === 'ok') return;
  const [key, text] = choice ? choice.split(':') : ['', '0'];
  const delta = Number(text);

  // Within the normal limits of the attribute.
  const attribute = key ? target.system.attributes[key] : null;
  if (delta > 0 && attribute.totalUnclamped >= attribute.max) return ui.notifications.warn(L('SKSK.SpecialAbility.AtMaximum', { name: target.name }));
  if (delta < 0 && attribute.baseValue <= 1) return ui.notifications.warn(L('SKSK.SpecialAbility.AtMinimum', { name: target.name }));

  const need = key ? cost : 1;
  const charges = getChargeState(actor, ability);
  if (charges.has && !ability.substitute && charges.current < need) {
    return ui.notifications.warn(L('SKSK.SpecialAbility.NotEnoughCharges', { name, need, current: charges.current }));
  }
  const paid = await payAbilityCost(actor, ability.apCost, ability.rpCost, ability.manaCost, ability.resourceCost);
  if (paid === null) return;
  if (charges.has) {
    await changeCharges(actor, ability, -need);
    if (charges.used === 0) await startChargeClocks(ability);
  }
  const offTurn = isCombatActive() && !isActorsOwnTurn(actor);
  let html = onceAbilityCostLines(ability, offTurn).join('') + paid.join('');
  if (charges.has) {
    const after = getChargeState(actor, ability);
    html += line(L('SKSK.Ability.Charges.Remaining', { current: after.current, max: after.max }));
  }

  // Another creature: the user has to succeed, or the change fails.
  if (target !== actor && String(use.saveDc ?? '').trim()) {
    const saveKey = use.saveAttribute || 'aur';
    const dc = Math.floor(evaluateAbilityFormula(use.saveDc, actor, { target: { attributes: target.system.attributes } }));
    const bonus = Number(actor.system.attributeRollBonus?.[saveKey] ?? 0) || 0;
    const roll = await new Roll(`1d20 + @attributes.${saveKey}.mod${bonus ? ` + ${bonus}` : ''}`, actor.getRollData()).evaluate();
    const success = roll.total >= dc;
    html += `${await roll.render()}${line(L(success ? 'SKSK.SpecialAbility.ShiftSuccess' : 'SKSK.SpecialAbility.ShiftFailed', { total: roll.total, dc, name: esc(target.name) }))}`;
    if (!success) return postCard(actor, name, html);
  }

  if (key) {
    const data = { actorUuid: target.uuid, key, delta, label: name, img: item.img };
    if (target.isOwner) await applyAttributeShift(target, data);
    else requestGmAction('shiftAttribute', data);
    html += line(L('SKSK.SpecialAbility.Shifted', { name: esc(target.name), attribute: esc(L(CONFIG.SKSK.attributes[key])), delta: delta > 0 ? '+1' : '−1' }));
  } else {
    html += line(L('SKSK.SpecialAbility.LooksChanged', { name: esc(target.name) }));
  }
  return postCard(actor, name, html + await descriptionHTML(item, ability));
}

/** One effect on the target holds all its changes, as a genuine (Base) bonus - so the attribute maximum still applies. */
async function applyAttributeShift(target, { key, delta, label, img }) {
  const effect = target.effects.find(entry => entry.getFlag('sksk', SHIFT_FLAG));
  const { totals, changes } = addAttributeShift(effect?.getFlag('sksk', SHIFT_FLAG), key, delta);
  if (effect) {
    if (!changes.length) return effect.delete();
    return effect.update({ 'system.changes': changes, [`flags.sksk.${SHIFT_FLAG}`]: totals });
  }
  if (!changes.length) return;
  return target.createEmbeddedDocuments('ActiveEffect', [{
    name: label, img: img || 'icons/svg/aura.svg', type: 'base', transfer: false, disabled: false,
    system: { changes }, flags: { sksk: { [SHIFT_FLAG]: totals } },
  }]);
}

registerGmRelayAction('shiftAttribute', async (data) => {
  const found = await fromUuid(data.actorUuid);
  const target = found?.actor ?? found;
  if (target) await applyAttributeShift(target, data);
});

/* -------------------------------------------- */
/*  Revive                                      */
/* -------------------------------------------- */

/**
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useReviveAbility(actor, item, ability) {
  const name = ability.name;
  const lockKey = `${LOCK_FLAG}.${ability.index ?? 0}`;
  const lockedUntil = Number(item.getFlag('sksk', lockKey)) || 0;
  const now = game.time.worldTime;
  if (lockedUntil > now) {
    const days = Math.ceil((lockedUntil - now) / DAY);
    const text = L('SKSK.SpecialAbility.Locked', { name, days });
    // The GM may lift the lock (the world time does not always run).
    if (!game.user.isGM) return ui.notifications.warn(text);
    const anyway = await foundry.applications.api.DialogV2.confirm({ window: { title: esc(name) }, content: `<p>${esc(text)} ${esc(L('SKSK.SpecialAbility.UseAnyway'))}</p>`, rejectClose: false });
    if (!anyway) return;
  }
  const target = targetedActor();
  if (target === null) return;
  if (!target || target === actor) return ui.notifications.warn(L('SKSK.SpecialAbility.NeedTarget'));
  if (!isDeadCreature(target.system, [...target.statuses])) return ui.notifications.warn(L('SKSK.SpecialAbility.NotDead', { name: target.name }));

  const mode = await foundry.applications.api.DialogV2.wait({
    window: { title: esc(name) },
    content: `<p>${esc(L('SKSK.SpecialAbility.ReviveHint', { name: target.name }))}</p>`,
    buttons: [
      { action: 'temporary', label: L('SKSK.SpecialAbility.Temporary'), default: true },
      { action: 'permanent', label: L('SKSK.SpecialAbility.Permanent') },
    ],
    rejectClose: false,
  });
  if (mode !== 'temporary' && mode !== 'permanent') return;
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;

  const data = { actorUuid: target.uuid, temporary: mode === 'temporary', label: name, img: item.img };
  if (target.isOwner) await applyRevive(target, data);
  else requestGmAction('revive', data);

  let html = line(L(mode === 'temporary' ? 'SKSK.SpecialAbility.RevivedTemporary' : 'SKSK.SpecialAbility.RevivedPermanent', { name: esc(target.name) }));
  if (mode === 'permanent') {
    const days = Math.max(0, Math.floor(evaluateAbilityFormula(ability.resourceUse.count || '7', actor)));
    await item.setFlag('sksk', lockKey, now + days * DAY);
    if (days) html += line(L('SKSK.SpecialAbility.NowLocked', { days }));
  }
  return postCard(actor, name, costLines.join('') + html + await descriptionHTML(item, ability));
}

async function applyRevive(target, { temporary, label, img }) {
  const ended = target.effects.filter(effect => !effect.transfer && (effect.statuses.has('unconscious') || effect.statuses.has('dead')));
  if (ended.length) await target.deleteEmbeddedDocuments('ActiveEffect', ended.map(effect => effect.id));
  await target.update({ 'system.life.value': target.system.life.max, 'system.negativeLife.value': target.system.negativeLife.max });
  if (!temporary) return;
  await target.createEmbeddedDocuments('ActiveEffect', [{
    name: L('SKSK.SpecialAbility.ReviveMarker', { name: label }), img: img || 'icons/svg/aura.svg', type: 'base',
    transfer: false, disabled: false, duration: { value: 120, units: 'minutes' },
  }]);
}

registerGmRelayAction('revive', async (data) => {
  const found = await fromUuid(data.actorUuid);
  const target = found?.actor ?? found;
  if (target) await applyRevive(target, data);
});

/* -------------------------------------------- */
/*  Spell storage (runes)                       */
/* -------------------------------------------- */

/**
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useSpellStorageAbility(actor, item, ability) {
  const name = ability.name;
  const flagKey = `${STORAGE_FLAG}.${ability.index ?? 0}`;
  const read = () => foundry.utils.deepClone(item.getFlag('sksk', flagKey) ?? []);
  const entries = read();
  const capacity = runeCapacity(
    Math.floor(evaluateAbilityFormula(ability.resourceUse.rate || '1', actor)),
    item.type === 'bloodline' ? actor.system.bloodlineBoost : null,
    item.type === 'bloodline' ? actor.system.bloodlineExtraCharges : 0,
  );
  const spells = actor.items.filter(spell => spell.type === 'spell' && !isAbilitySpellCopy(spell))
    .sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));

  const stateLabel = entry => L(`SKSK.SpecialAbility.Rune.${entry.state}`, { mana: entry.mana });
  const list = entries.length
    ? `<ul>${entries.map(entry => `<li><strong>${esc(entry.name)}</strong> – ${esc(entry.trigger || '–')} (${esc(stateLabel(entry))})</li>`).join('')}</ul>`
    : `<p>${esc(L('SKSK.SpecialAbility.NoRunes'))}</p>`;
  const entryOptions = entries.map(entry => `<option value="${entry.id}">${esc(entry.name)} (${esc(stateLabel(entry))})</option>`).join('');
  const spellOptions = spells.map(spell => `<option value="${spell.id}">${esc(spell.name)}</option>`).join('');
  const content = `<p>${esc(L('SKSK.SpecialAbility.RuneCount', { count: entries.length, max: capacity }))}</p>${list}
    ${entries.length ? `<div class="form-group"><label>${esc(L('SKSK.SpecialAbility.RuneEntry'))}</label><select name="entry">${entryOptions}</select></div>` : ''}
    <hr><div class="form-group"><label>${esc(L('SKSK.SpecialAbility.RuneSpell'))}</label><select name="spell">${spellOptions}</select></div>
    <div class="form-group"><label>${esc(L('SKSK.SpecialAbility.RuneTrigger'))}</label><input type="text" name="trigger"></div>`;

  const button = (action, label) => ({
    action, label: L(label),
    callback: (event, pressed) => ({
      action,
      entry: pressed.form.elements.entry?.value ?? '',
      spell: pressed.form.elements.spell?.value ?? '',
      trigger: pressed.form.elements.trigger?.value?.trim() ?? '',
    }),
  });
  const buttons = [button('store', 'SKSK.SpecialAbility.RuneStore')];
  if (entries.some(entry => entry.state === 'ready')) buttons.push(button('release', 'SKSK.SpecialAbility.RuneRelease'));
  if (entries.some(entry => entry.state === 'rested')) buttons.push(button('reload', 'SKSK.SpecialAbility.RuneReload'));
  if (entries.length) buttons.push(button('remove', 'SKSK.SpecialAbility.RuneRemove'));
  const picked = await foundry.applications.api.DialogV2.wait({ window: { title: esc(name) }, position: { width: 520 }, content, buttons, rejectClose: false });
  if (!picked?.action) return;

  const write = next => item.setFlag('sksk', flagKey, next);
  const entry = entries.find(candidate => candidate.id === picked.entry);

  if (picked.action === 'remove') {
    if (!entry) return;
    await write(entries.filter(candidate => candidate !== entry));
    return postCard(actor, name, line(L('SKSK.SpecialAbility.RuneRemoved', { spell: esc(entry.name) })));
  }

  if (picked.action === 'store') {
    const spell = actor.items.get(picked.spell);
    if (!spell) return ui.notifications.warn(L('SKSK.SpecialAbility.NoSpell'));
    if (capacity < 1) return ui.notifications.warn(L('SKSK.SpecialAbility.NoRuneRoom', { name }));
    const mana = Math.max(0, computeSpellManaCost(spell.system, actor, 0).cost);
    const paid = await payAbilityCost(actor, ability.apCost, ability.rpCost, mana, ability.resourceCost);
    if (paid === null) return;
    const stored = { id: foundry.utils.randomID(), spellId: spell.id, name: spell.name, trigger: picked.trigger, mana, state: 'ready' };
    const { entries: next, dropped } = storeRune(entries, stored, capacity);
    await write(next);
    const minutes = 3 * Math.max(0, computeSpellApCost(spell.system, actor, 0));
    let html = paid.join('') + line(L('SKSK.SpecialAbility.RuneStored', { spell: esc(spell.name), mana, trigger: esc(picked.trigger || '–') }));
    if (minutes) html += line(L('SKSK.SpecialAbility.RunePreparation', { minutes }));
    for (const old of dropped) html += line(L('SKSK.SpecialAbility.RuneRemoved', { spell: esc(old.name) }));
    return postCard(actor, name, html);
  }

  if (!entry) return;
  if (picked.action === 'reload') {
    if (entry.state !== 'rested') return ui.notifications.warn(L('SKSK.SpecialAbility.RuneNotReloadable', { spell: entry.name }));
    const paid = await payAbilityCost(actor, 0, 0, entry.mana);
    if (paid === null) return;
    await write(entries.map(candidate => (candidate === entry ? { ...candidate, state: 'ready' } : candidate)));
    return postCard(actor, name, paid.join('') + line(L('SKSK.SpecialAbility.RuneReloaded', { spell: esc(entry.name), mana: entry.mana })));
  }

  // Release: the spell is cast as a free action, without Mana and AP.
  if (entry.state !== 'ready') return ui.notifications.warn(L('SKSK.SpecialAbility.RuneNotReady', { spell: entry.name }));
  const spell = actor.items.get(entry.spellId);
  if (!spell) return ui.notifications.warn(L('SKSK.SpecialAbility.NoSpell'));
  const { rollSpellItem } = await import('./spell-rolls.mjs');
  return rollSpellItem(spell, 0, 0, -1, [], null, 1, {
    name,
    descriptionHTML: line(L('SKSK.SpecialAbility.RuneReleased', { trigger: esc(entry.trigger || '–') })),
    pay: async () => [],
    onPaid: async () => write(read().map(candidate => (candidate.id === entry.id ? { ...candidate, state: 'spent' } : candidate))),
  });
}

/**
 * A Pause (Erholungspause or better): released runes can be reloaded again.
 * @param {Actor} actor
 * @param {string|null} tier
 * @return {Promise<string[]>}   Chat lines.
 */
export async function restSpellStorage(actor, tier) {
  const lines = [];
  if (!tier) return lines;
  for (const item of actor.items) {
    for (const [index, entries] of Object.entries(item.getFlag('sksk', STORAGE_FLAG) ?? {})) {
      if (!entries.some(entry => entry.state === 'spent')) continue;
      await item.setFlag('sksk', `${STORAGE_FLAG}.${index}`, entries.map(entry => (entry.state === 'spent' ? { ...entry, state: 'rested' } : entry)));
      lines.push(L('SKSK.SpecialAbility.RunesRested', { name: item.system.abilities?.[index]?.name || item.name }));
    }
  }
  return lines;
}
