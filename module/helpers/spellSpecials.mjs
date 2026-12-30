/**
 * The special things some spells do (data/spell.mjs#rules): conjured weapons, duplicates (Spiegelbild), noted rolls of
 * changed memories, Simulacra, ending a Nickerchen and damage that splashes around the target. The card carries a
 * button for each.
 */
import { manaPrice } from './deathRules.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { getActorsInPlay } from './ongoing.mjs';
import { conjureAttributes, mirrorThreshold, parseConjure } from './spellLinkRules.mjs';
import { getActorSkillLevel } from './skills.mjs';
import { evaluateResourceFormula } from './resourceDefinitions.mjs';
import { applyResolvedDamageEntries, resolveClickDefender } from './damageApplication.mjs';
import { applyLifeChange, payManaCost, isCombatActive } from './statusEffects.mjs';
import { metresPerUnit } from './ongoingRules.mjs';

const L = (key, data) => data ? game.i18n.format(`SKSK.SpellSpecial.${key}`, data) : game.i18n.localize(`SKSK.SpellSpecial.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;
const encode = data => encodeURIComponent(JSON.stringify(data));
const decode = text => JSON.parse(decodeURIComponent(text));
const gmIds = () => game.users.filter(user => user.isGM).map(user => user.id);
const noPermission = () => ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));

async function card(actor, flavor, html, { whisper = null } = {}) {
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }), flavor,
    content: `<div class="sksk-chat-card sksk-action-card">${html}</div>`,
    ...(whisper ? { whisper } : {}),
  });
}

const button = (action, data, label) => `<button type="button" class="sksk-apply-damage" data-action="${action}" data-spell="${encode(data)}">${escape(label)}</button>`;

/* -------------------------------------------- */
/*  Conjured weapons                            */
/* -------------------------------------------- */

export function renderConjureButton(item) {
  if (!item.actor || !parseConjure(item.system.rules?.conjure).length) return '';
  return button('conjureWeapon', { actorUuid: item.actor.uuid, itemUuid: item.uuid, name: item.name, img: item.img, conjure: item.system.rules.conjure, note: item.system.rules.conjureNote ?? '' }, L('Conjure'));
}

export async function conjureFromChat(element) {
  const data = decode(element.dataset.spell);
  const actor = await fromUuid(data.actorUuid);
  if (!actor?.isOwner) return noPermission();
  const options = parseConjure(data.conjure);
  const skills = Object.entries(CONFIG.SKSK.skills.weapons);
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: escape(data.name) },
    content: `<div class="form-group"><label>${L('Weapon')}</label><select name="option">${options.map((option, i) => `<option value="${i}">${escape(option.label)} (${escape(option.formula)})</option>`).join('')}</select></div>
      <div class="form-group"><label>${L('WeaponSkill')}</label><select name="skill">${skills.map(([key, skill]) => `<option value="${key}">${game.i18n.localize(skill.label)}</option>`).join('')}</select></div>`,
    ok: { callback: (event, ok) => ({ option: Number(ok.form.elements.option.value), skill: ok.form.elements.skill.value }) },
    rejectClose: false,
  });
  if (!picked) return;
  await removeConjured(actor, weapon => weapon.getFlag('sksk', 'conjured').spellUuid === data.itemUuid);
  const option = options[picked.option];
  const attributes = conjureAttributes(option, picked.skill);
  const weapon = {
    name: `${data.name} (${option.label})`, type: 'weapon', img: data.img,
    system: {
      weaponType: picked.skill,
      weight: 0,
      equipped: true,
      diceOverride: option.formula,
      damageTypeOverride: { enabled: true, damageType: option.damageType },
      attributeOverride: { enabled: true, attributes: Object.fromEntries(attributes.map(key => [key, true])) },
      propertyOverrides: option.properties.map(entry => ({ ...entry, mode: 'add' })),
      description: data.note,
    },
    flags: { sksk: { conjured: { spellUuid: data.itemUuid, at: game.time.worldTime, combat: game.combat?.id ?? null, round: game.combat?.round ?? 0 } } },
  };
  await actor.createEmbeddedDocuments('Item', Array.from({ length: option.count }, () => foundry.utils.deepClone(weapon)));
  await card(actor, data.name, `${line(L('Conjured', { count: option.count, weapon: escape(weapon.name) }))}${data.note ? line(escape(data.note)) : ''}`);
}

async function removeConjured(actor, filter = () => true) {
  const ids = actor.items.filter(item => item.type === 'weapon' && item.getFlag('sksk', 'conjured') && filter(item)).map(item => item.id);
  if (!ids.length) return;
  await actor.deleteEmbeddedDocuments('Item', ids);
  await card(actor, '', line(L('ConjuredGone', { name: escape(actor.name) })));
}

/** A conjured weapon lasts a minute: ten rounds of its Combat, or 60 seconds of world time. */
export async function expireConjured(actors = getActorsInPlay()) {
  for (const actor of actors) {
    // The scythe of Tod's Sense stays as long as the spell holds.
    const scythes = actor.items.filter(item => item.type === 'weapon' && item.getFlag('sksk', 'scythe')
      && !actor.effects.some(effect => effect.origin === item.getFlag('sksk', 'scythe').spellUuid && !effect.duration?.expired));
    if (scythes.length) await actor.deleteEmbeddedDocuments('Item', scythes.map(item => item.id));
    await removeConjured(actor, item => {
      const flag = item.getFlag('sksk', 'conjured');
      if (flag.combat && game.combat?.id === flag.combat) return game.combat.round - flag.round >= 10;
      return game.time.worldTime - flag.at >= 60;
    });
  }
}

/* -------------------------------------------- */
/*  Duplicates (Spiegelbild)                    */
/* -------------------------------------------- */

export const getMirror = actor => actor?.effects.find(effect => !effect.disabled && !effect.duration?.expired && (effect.getFlag('sksk', 'mirror')?.count ?? 0) > 0) ?? null;

async function destroyDuplicate({ effectUuid }) {
  const effect = await fromUuid(effectUuid);
  if (!effect) return;
  const count = (effect.getFlag('sksk', 'mirror')?.count ?? 0) - 1;
  if (count <= 0) await effect.delete();
  else await effect.setFlag('sksk', 'mirror.count', count);
}
registerGmRelayAction('destroyDuplicate', destroyDuplicate);

/**
 * An attack against a creature with duplicates: a d20 decides whether it goes to one of them instead.
 * @param {Actor} defender
 * @param {object} attack
 * @param {number} attack.total
 * @param {string|null} attack.criticalType
 * @param {boolean} attack.isMagic
 * @param {boolean} attack.isArea
 * @param {(total: number, target: number, critical: string|null) => boolean} attack.succeeds
 * @return {Promise<{redirected: boolean, html: string}>}
 */
export async function tryMirror(defender, { total, criticalType, isMagic, isArea, succeeds }) {
  const effect = getMirror(defender);
  if (!effect || isArea) return { redirected: false, html: '' };
  const mirror = effect.getFlag('sksk', 'mirror');
  const roll = await new Roll('1d20').evaluate();
  const threshold = mirrorThreshold(mirror.count);
  if (roll.total < threshold) return { redirected: false, html: line(L('MirrorMissed', { roll: roll.total, threshold })) };
  const value = isMagic ? mirror.mr : mirror.ac;
  const hit = succeeds(total, value + 1, criticalType);
  let html = line(L('MirrorTaken', { roll: roll.total, threshold, total, value }));
  html += line(L(hit ? 'MirrorDestroyed' : 'MirrorStays', { left: hit ? mirror.count - 1 : mirror.count }));
  if (hit) {
    if (effect.parent.isOwner) await destroyDuplicate({ effectUuid: effect.uuid });
    else requestGmAction('destroyDuplicate', { effectUuid: effect.uuid });
  }
  return { redirected: true, html };
}

/* -------------------------------------------- */
/*  Changed memories                            */
/* -------------------------------------------- */

/** The caster's roll is noted for the GM only; the later Aura roll against it undoes the change. */
export async function noteMemory({ casterName, spellName, targetUuid, total }) {
  const target = await fromUuid(targetUuid);
  if (!target) return;
  const id = foundry.utils.randomID();
  await target.setFlag('sksk', 'memories', [...(target.getFlag('sksk', 'memories') ?? []), { id, casterName, spellName, total }]);
  const data = { targetUuid, id };
  await card(target, spellName, `${line(L('MemoryNoted', { caster: escape(casterName), target: escape(target.name), total }))}${button('memoryAura', data, L('MemoryRoll'))}`, { whisper: gmIds() });
}
registerGmRelayAction('noteMemory', noteMemory);

export async function memoryAuraFromChat(element) {
  if (!game.user.isGM) return noPermission();
  const { targetUuid, id } = decode(element.dataset.spell);
  const target = await fromUuid(targetUuid);
  const memory = (target?.getFlag('sksk', 'memories') ?? []).find(entry => entry.id === id);
  if (!memory) return ui.notifications.warn(L('MemoryGone'));
  const roll = await new Roll(`1d20 + ${target.system.attributes?.aur?.mod ?? 0}`).evaluate();
  const success = roll.total >= memory.total;
  if (success) await target.setFlag('sksk', 'memories', target.getFlag('sksk', 'memories').filter(entry => entry.id !== id));
  await card(target, memory.spellName, `${await roll.render()}${line(L(success ? 'MemoryBroken' : 'MemoryHolds', { target: escape(target.name), total: memory.total }))}`, { whisper: gmIds() });
}

/* -------------------------------------------- */
/*  Simulacrum                                  */
/* -------------------------------------------- */

const EQUIPMENT = ['weapon', 'armor', 'shield', 'item'];
const simulacraOf = casterUuid => game.actors.filter(actor => actor.getFlag('sksk', 'simulacrum')?.casterUuid === casterUuid);

export function renderSimulacrumButtons(item) {
  if (!item.system.rules?.simulacrum || !item.actor) return '';
  const data = { casterUuid: item.actor.uuid, name: item.name, manaRegen: !!item.system.rules.simulacrumManaRegen };
  return button('simulacrumCreate', data, L('SimulacrumCreate')) + button('simulacrumRepair', data, L('SimulacrumRepair'));
}

export async function createSimulacrumFromChat(element) {
  if (!game.user.isGM) return ui.notifications.warn(L('GmOnly'));
  const data = decode(element.dataset.spell);
  const caster = await fromUuid(data.casterUuid);
  const target = [...game.user.targets][0]?.actor;
  if (!caster || !target) return ui.notifications.warn(L('SimulacrumTarget'));
  const max = Math.floor((getActorSkillLevel(caster, 'trickery') + getActorSkillLevel(caster, 'magicControl')) / 4);
  if (max <= 0) return ui.notifications.warn(L('SimulacrumNone'));
  const existing = simulacraOf(data.casterUuid).sort((a, b) => a.getFlag('sksk', 'simulacrum').at - b.getFlag('sksk', 'simulacrum').at);
  while (existing.length >= max) {
    const oldest = existing.shift();
    const confirmed = await foundry.applications.api.DialogV2.confirm({
      window: { title: escape(data.name) }, content: `<p>${L('SimulacrumReplace', { name: escape(oldest.name), max })}</p>`, rejectClose: false,
    });
    if (!confirmed) return;
    await oldest.delete();
  }
  const copy = target.toObject();
  delete copy._id;
  copy.name = L('SimulacrumName', { name: target.name });
  copy.items = copy.items.filter(entry => !EQUIPMENT.includes(entry.type));
  copy.effects = [];
  copy.ownership = foundry.utils.deepClone(caster.ownership);
  copy.prototypeToken = { ...copy.prototypeToken, name: copy.name, actorLink: true, disposition: caster.prototypeToken.disposition };
  foundry.utils.setProperty(copy, 'flags.sksk', { simulacrum: { casterUuid: data.casterUuid, at: game.time.worldTime, manaRegen: data.manaRegen } });
  const actor = await Actor.create(copy);
  const half = max => ({ type: 'add', value: String(-(max - Math.floor(max / 2))), phase: 'initial', priority: 20 });
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: data.name, img: 'icons/svg/mystery-man.svg',
    system: { changes: [{ key: 'system.life.bonus', ...half(actor.system.life.max) }, { key: 'system.mana.bonus', ...half(actor.system.mana.max) }] },
  }]);
  await actor.update({
    'system.life.value': actor.system.life.max, 'system.mana.value': actor.system.mana.max, 'system.negativeLife.value': 0,
    'system.regenerationCharges.value': 0, 'system.meditationCharges.value': 0,
  });
  await card(caster, data.name, line(L('SimulacrumCreated', { name: escape(actor.name), life: actor.system.life.max, mana: actor.system.mana.max })));
}

export async function repairSimulacrumFromChat(element) {
  const data = decode(element.dataset.spell);
  const caster = await fromUuid(data.casterUuid);
  if (!caster?.isOwner) return noPermission();
  const target = [...game.user.targets][0]?.actor;
  if (target?.getFlag('sksk', 'simulacrum')?.casterUuid !== data.casterUuid) return ui.notifications.warn(L('SimulacrumNotYours'));
  const missing = target.system.life.max - target.system.life.value;
  if (missing <= 0) return ui.notifications.warn(L('SimulacrumWhole'));
  const amount = await foundry.applications.api.DialogV2.prompt({
    window: { title: escape(data.name) },
    content: `<div class="form-group"><label>${L('SimulacrumAmount')}</label><input type="number" name="amount" value="${missing}" min="1" max="${missing}" autofocus /></div>`,
    ok: { callback: (event, ok) => Math.max(0, Math.min(missing, Math.floor(Number(ok.form.elements.amount.value) || 0))) },
    rejectClose: false,
  });
  if (!amount) return;
  if (isCombatActive()) {
    if (caster.system.actionPoints.value < 6) return ui.notifications.warn(game.i18n.localize('SKSK.Ongoing.NoAp'));
    await caster.update({ 'system.actionPoints.value': caster.system.actionPoints.value - 6 }, { skskSpell: true });
  }
  const price = manaPrice(caster, amount * 4);
  if (price === null) return;
  await payManaCost(caster, price);
  const payload = { uuid: target.uuid, amount };
  if (target.isOwner) await healActor(payload);
  else if (!requestGmAction('healSimulacrum', payload)) return noPermission();
  await card(caster, data.name, line(L('SimulacrumRepaired', { name: escape(target.name), amount, mana: amount * 4 })));
}

async function healActor({ uuid, amount }) {
  const actor = await fromUuid(uuid);
  if (actor) await applyLifeChange(actor, amount);
}
registerGmRelayAction('healSimulacrum', healActor);

/* -------------------------------------------- */
/*  Nickerchen                                  */
/* -------------------------------------------- */

export function renderNapButton(item) {
  if (!(item.system.rules?.napMinutes > 0)) return '';
  return button('finishNap', { itemUuid: item.uuid, name: item.name }, L('NapEnd'));
}

const napEffects = actor => actor.effects.filter(effect => effect.getFlag('sksk', 'nap'));

/** A creature that slept through gets an Erholungspause - as often as the spell allows until its next Anpassungspause. */
async function finishNap(actor, effect) {
  const nap = effect.getFlag('sksk', 'nap');
  await effect.delete();
  const used = actor.getFlag('sksk', 'napUses')?.[nap.name] ?? 0;
  if (used >= nap.uses) return card(actor, nap.name, line(L('NapUsedUp', { name: escape(actor.name) })));
  const { applyRest } = await import('./rest.mjs');
  await actor.setFlag('sksk', 'napUses', { ...(actor.getFlag('sksk', 'napUses') ?? {}), [nap.name]: used + 1 });
  await applyRest(actor, { segments: 2, isBreak: true });
}

export async function finishNapFromChat(element) {
  if (!game.user.isGM) return ui.notifications.warn(L('GmOnly'));
  const { itemUuid } = decode(element.dataset.spell);
  let count = 0;
  for (const actor of getActorsInPlay()) {
    for (const effect of napEffects(actor).filter(effect => effect.getFlag('sksk', 'nap').itemUuid === itemUuid)) {
      await finishNap(actor, effect);
      count += 1;
    }
  }
  if (!count) ui.notifications.info(L('NapNobody'));
}

/** The minutes passed in the world: whoever still sleeps wakes rested (GM client). */
async function finishNapsByTime() {
  for (const actor of getActorsInPlay()) {
    for (const effect of napEffects(actor)) {
      const nap = effect.getFlag('sksk', 'nap');
      if (game.time.worldTime - nap.at >= nap.minutes * 60) await finishNap(actor, effect);
    }
  }
}

/** Harm wakes a sleeper. */
export async function wakeSleeper(actor) {
  const effects = napEffects(actor);
  if (!effects.length) return;
  await actor.deleteEmbeddedDocuments('ActiveEffect', effects.map(effect => effect.id));
  await card(actor, '', line(L('NapWoken', { name: escape(actor.name) })));
}

/* -------------------------------------------- */
/*  Damage around the target                    */
/* -------------------------------------------- */

export function renderSplashButton(item, total) {
  const rules = item.system.rules;
  const amount = Math.floor(total * (rules?.splashPercent ?? 0) / 100);
  if (!(amount > 0) || !(rules.splashRadius > 0) || !item.actor) return '';
  const data = { casterUuid: item.actor.uuid, name: item.name, amount, damageType: rules.splashType, radius: rules.splashRadius };
  return button('spellSplash', data, L('Splash', { amount, type: game.i18n.localize(CONFIG.SKSK.damageTypes[data.damageType] ?? data.damageType), radius: data.radius }));
}

async function applySplash({ casterUuid, amount, damageType, targetUuids, name }) {
  const caster = await fromUuid(casterUuid);
  for (const uuid of targetUuids) {
    const target = await fromUuid(uuid);
    if (!target) continue;
    const { lines } = await applyResolvedDamageEntries(target, caster, [{ damageType, amount }], null);
    await card(target, name, lines.join(''));
  }
}
registerGmRelayAction('applySplash', applySplash);

export async function splashFromChat(element) {
  const data = decode(element.dataset.spell);
  const caster = await fromUuid(data.casterUuid);
  const primary = resolveClickDefender(caster);
  const center = primary?.getActiveTokens()[0];
  if (!center) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoDefender'));
  const { grid } = canvas.scene;
  const radius = data.radius / metresPerUnit(grid.units) / grid.distance * grid.size;
  const targetUuids = [...new Set(canvas.tokens.placeables
    .filter(token => token.actor && token !== center && token.actor.uuid !== primary.uuid
      && Math.hypot(token.center.x - center.center.x, token.center.y - center.center.y) <= radius + 1)
    .map(token => token.actor.uuid))];
  if (!targetUuids.length) return ui.notifications.info(L('SplashNobody'));
  if (game.user.isGM) return applySplash({ ...data, targetUuids });
  if (!requestGmAction('applySplash', { ...data, targetUuids })) noPermission();
}

/** A formula of the caster, for values noted when a spell takes hold. */
export const casterValue = (formula, caster) => (formula ? evaluateResourceFormula(formula, caster) : 0);

export function registerSpellSpecialHooks() {
  Hooks.on('updateWorldTime', async () => {
    if (game.user.id !== game.users.activeGM?.id) return;
    await finishNapsByTime();
    await expireConjured();
  });
  Hooks.on('updateCombat', async (combat, changes) => {
    if (game.user.id !== game.users.activeGM?.id || !('round' in changes)) return;
    await expireConjured();
  });
}
