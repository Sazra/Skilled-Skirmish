/**
 * The abilities that change rolls made by anyone, after the fact (package 6 of the advanced classes):
 *
 * - Omen (Meister der Wahrsagung): a remembered d20 value replaces the d20 of any roll, each value once.
 * - Dumm gelaufen! (Schicksalsweber): a luck charge rolls a d20 that is taken off another creature's roll.
 * - A critical failure of an ally is rolled again with disadvantage (Glück gehabt!, some times per day and ally).
 * - Glück gehabt!: a luck charge keeps an ally that would fall to 0 Life at 1.
 * - Weber der Schicksale: a luck charge is given to another creature.
 * - Spells on the roller (effect flags.sksk.rollGift): Leitung ("guidance") adds 1d4 to one attribute or skill check;
 *   Gunst des Glücks ("favor") rolls a second d20 to choose, after an own roll or for 2 RP after another's attack. The
 *   effect ends with its use.
 *
 * The tools appear as icons next to every d20 roll in the chat, only for users who have something to use them with.
 * A roll whose damage was already applied (dimmed buttons of an automatically resolved attack) cannot be changed.
 */
import { replaceDie, subtractFromDie } from './fateRules.mjs';
import { getCriticalType, getNaturalD20, wrapCriticalBlock } from './criticalRolls.mjs';
import { rollAttackPair, renderAttackPairHTML } from './attackRolls.mjs';
import { getAllyTokens } from './tokenDistance.mjs';
import { registerGmRelayAction, requestGmAction } from './gmRelay.mjs';
import { payPlainAbility, renderAbilityNote } from './abilityRolls.mjs';
import { postActionChatCard } from './actions.mjs';
import { grantHeroPointOnCritical } from './heroPoints.mjs';
import { isCombatActive } from './statusEffects.mjs';

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
const note = text => `<div class="sksk-roll-line sksk-fate-note">${text}</div>`;
const GENERIC = Object.freeze({ success: 20, failure: 1 });
const FAVOR_RP = 2;

/* -------------------------------------------- */
/*  Who can do what                             */
/* -------------------------------------------- */

/** The actors this user controls: world actors and the actors of the scene's tokens. */
function ownActors() {
  const list = new Set(game.actors.filter(actor => actor.isOwner));
  for (const token of canvas?.tokens?.placeables ?? []) if (token.actor?.isOwner) list.add(token.actor);
  return [...list];
}

const hasLuckCharge = actor => (actor.system.luckCharges?.value ?? 0) >= 1 && (actor.system.luckCharges?.max ?? 0) >= 1;
const omenHolders = () => ownActors().filter(actor => (actor.system.omenValues?.length ?? 0) > 0);
const giftOf = (actor, kind) => actor?.effects?.find(effect => !effect.disabled && effect.flags?.sksk?.rollGift === kind) ?? null;
const favorHolders = roller => ownActors().filter(actor => actor !== roller && giftOf(actor, 'favor'));
const saboteurs = roller => ownActors().filter(actor => actor !== roller && (actor.system.luckSabotage ?? 0) > 0 && hasLuckCharge(actor));

/** How many critical failures per day a creature may repeat: the best of its allies' abilities. */
function fumbleLimit(roller) {
  return Math.max(0, ...getAllyTokens(roller).map(token => Number(token.actor.system.allyFumbleReroll) || 0));
}
const canRepeatFumble = roller => !!roller && (roller.isOwner || game.user.isGM) && (roller.system.fumbleRerollsUsed ?? 0) < fumbleLimit(roller);

/* -------------------------------------------- */
/*  Changing a roll                             */
/* -------------------------------------------- */

/** A copy of a roll whose d20 shows another value. */
function forceRoll(roll, natural, total) {
  const copy = Roll.fromData(roll.toJSON());
  for (const result of copy.dice[0].results) result.result = natural;
  copy._total = total;
  return copy;
}

/** The new roll of a change (kind "omen", "subtract" or "fumble" - the last one is rolled with disadvantage). */
async function changedRoll(roll, change) {
  const natural = getNaturalD20(roll);
  if (change.kind === 'fumble') {
    return new Roll(roll.formula.replace(/\d*d20(k[hl]\d*)?/, '2d20kl1')).evaluate();
  }
  if (change.kind === 'add') return forceRoll(roll, natural, roll.total + change.value);
  const next = change.kind === 'omen' || change.kind === 'favor' ? replaceDie(natural, roll.total, change.value)
    : subtractFromDie(natural, roll.total, change.value);
  return forceRoll(roll, next.natural, next.total);
}

/** The line that says what happened to a roll. */
function changeLine(change, before, after) {
  return L(`SKSK.Fate.Changed.${change.kind}`, {
    name: esc(change.by), value: change.value ?? '', from: before.natural, to: after.natural, total: after.total,
  });
}

/** Change a generic d20 card (attribute, skill and saving throw rolls): the card's own roll. */
async function changeGenericCard(message, change) {
  const roll = message.rolls?.[0];
  if (!roll) return;
  const before = { natural: getNaturalD20(roll), total: roll.total };
  const next = await changedRoll(roll, change);
  const after = { natural: getNaturalD20(next), total: next.total };
  const critical = getCriticalType(after.natural, GENERIC);

  const doc = new DOMParser().parseFromString(message.content, 'text/html');
  const dice = doc.body.querySelector('.dice-roll');
  if (dice) {
    const host = /sksk-critical-(success|failure)/.test(dice.parentElement?.className ?? '') ? dice.parentElement : dice;
    const holder = doc.createElement('div');
    holder.innerHTML = wrapCriticalBlock(await next.render(), critical);
    host.replaceWith(...holder.childNodes);
  }
  // A saving throw or check with a DC: say how it goes now. What already happened because of the old result stays.
  let extra = note(changeLine(change, before, after));
  const dc = Number(`${message.flavor ?? ''} ${doc.body.textContent}`.match(/DC\s*(\d+)/)?.[1]);
  if (Number.isFinite(dc) && dc > 0) {
    const success = critical === 'success' || (critical !== 'failure' && after.total >= dc);
    extra += note(`<strong>${L(success ? 'SKSK.Fate.NowSuccess' : 'SKSK.Fate.NowFailure', { dc })}</strong>`);
  }
  const card = doc.body.querySelector('.sksk-chat-card') ?? doc.body;
  card.insertAdjacentHTML('beforeend', extra);
  await message.update({ content: doc.body.innerHTML, rolls: [JSON.stringify(next.toJSON())] });

  if (critical === 'success' && before.natural !== 20) {
    await grantHeroPointOnCritical(ChatMessage.getSpeakerActor(message.speaker));
  }
}

/** Change one attack block: both d20 of the pair, then the block is rendered anew (not yet evaluated). */
async function changeAttackBlock(message, blockId, change) {
  const start = message.content.indexOf(`<div class="sksk-attack-block" data-block-id="${blockId}">`);
  const endMarker = `<span class="sksk-attack-block-end" data-block-id="${blockId}"></span>`;
  const end = message.content.indexOf(endMarker);
  if (start === -1 || end === -1) return;
  const doc = new DOMParser().parseFromString(message.content.slice(start, end), 'text/html');
  const button = doc.body.querySelector('.sksk-roll-hit-eval');
  if (!button) return;
  const payload = JSON.parse(decodeURIComponent(button.dataset.payload || '{}'));
  const attacker = button.dataset.attackerUuid ? await fromUuid(button.dataset.attackerUuid) : null;
  const naturals = [Number(button.dataset.naturalA), Number(button.dataset.naturalB)];
  const totals = [Number(button.dataset.rollA), Number(button.dataset.rollB)];

  let rolls = await rollAttackPair(payload.bonus, attacker);
  if (change.kind === 'fumble') {
    const second = await rollAttackPair(payload.bonus, attacker);
    const lower = rolls.map((roll, index) => (second[index].total < roll.total ? second[index] : roll));
    // With disadvantage both dice of the pair count as the lower ones.
    rolls = lower;
  } else {
    rolls = rolls.map((roll, index) => {
      const next = change.kind === 'omen' || change.kind === 'favor' ? replaceDie(naturals[index], totals[index], change.value)
        : subtractFromDie(naturals[index], totals[index], change.value);
      return forceRoll(roll, next.natural, next.total);
    });
  }
  const block = await renderAttackPairHTML(rolls, payload.comparisonType, attacker, { ...payload });
  const line = note(changeLine(change,
    { natural: naturals.join(' / '), total: totals.join(' / ') },
    { natural: rolls.map(getNaturalD20).join(' / '), total: rolls.map(roll => roll.total).join(' / ') }));
  await message.update({ content: message.content.slice(0, start) + block + line + message.content.slice(end + endMarker.length) });
}

/**
 * Apply a change to a roll of the chat, by the GM's client if this user may not write the message.
 * @param {{messageId: string, blockId: string|null, kind: "omen"|"subtract"|"fumble", value?: number, by: string}} change
 * @return {Promise<void>}
 */
async function applyChange(change) {
  const message = game.messages.get(change.messageId);
  if (!message) return;
  if (!message.canUserModify(game.user, 'update')) {
    if (!requestGmAction('fateChange', change)) ui.notifications.warn(L('SKSK.Fate.NoGm'));
    return;
  }
  if (change.blockId) await changeAttackBlock(message, change.blockId, change);
  else await changeGenericCard(message, change);
}
registerGmRelayAction('fateChange', applyChange);

/* -------------------------------------------- */
/*  The icons on the rolls                      */
/* -------------------------------------------- */

async function pickOne(title, prompt, options) {
  const content = `<p>${esc(prompt)}</p><div class="form-group"><select name="choice">${
    options.map((option, index) => `<option value="${index}">${esc(option.label)}</option>`).join('')}</select></div>`;
  const value = await foundry.applications.api.DialogV2.prompt({
    window: { title: esc(title) },
    content,
    ok: { label: L('SKSK.ResourceUse.Confirm'), callback: (event, button) => button.form.elements.choice.value },
    rejectClose: false,
  });
  return value === null || value === undefined ? null : options[Number(value)] ?? null;
}

async function useOmen(roll) {
  const options = omenHolders().flatMap(actor => actor.system.omenValues.map((value, index) => ({ actor, index, value, label: `${value} (${actor.name})` })));
  const choice = options.length ? await pickOne(L('SKSK.Fate.OmenTitle'), L('SKSK.Fate.OmenPrompt'), options) : null;
  if (!choice) return;
  const values = [...choice.actor.system.omenValues];
  values.splice(choice.index, 1);
  await choice.actor.update({ 'system.omenValues': values });
  await applyChange({ ...roll, kind: 'omen', value: choice.value, by: choice.actor.name });
}

async function useSabotage(roll, roller) {
  const options = saboteurs(roller).map(actor => ({ actor, label: `${actor.name} (${actor.system.luckCharges.value})` }));
  if (!options.length) return;
  const choice = options.length === 1 ? options[0] : await pickOne(L('SKSK.Fate.SabotageTitle'), L('SKSK.Fate.SabotagePrompt'), options);
  if (!choice) return;
  await choice.actor.update({ 'system.luckCharges.value': choice.actor.system.luckCharges.value - 1 });
  const die = await new Roll('1d20').evaluate();
  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor: choice.actor }),
    flavor: L('SKSK.Fate.SabotageTitle'),
    content: `<div class="sksk-chat-card sksk-action-card">${await die.render()}${note(L('SKSK.Fate.SabotageRolled', { value: die.total }))}</div>`,
    rolls: [die],
    flags: { sksk: { noFateTools: true } },
  };
  ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
  await ChatMessage.create(messageData);
  await applyChange({ ...roll, kind: 'subtract', value: die.total, by: choice.actor.name });
}

async function useFumbleRepeat(roll, roller) {
  if (!canRepeatFumble(roller)) return ui.notifications.warn(L('SKSK.Fate.NoFumbleLeft'));
  const used = (roller.system.fumbleRerollsUsed ?? 0) + 1;
  if (roller.isOwner) await roller.update({ 'system.fumbleRerollsUsed': used });
  else if (!requestGmAction('fateFumbleUsed', { actorUuid: roller.uuid, used })) return ui.notifications.warn(L('SKSK.Fate.NoGm'));
  await applyChange({ ...roll, kind: 'fumble', by: roller.name });
}
registerGmRelayAction('fateFumbleUsed', async (data) => {
  const actor = await fromUuid(data.actorUuid);
  if (actor) await actor.update({ 'system.fumbleRerollsUsed': data.used });
});

/** A die of a spell, shown to all (without tools of its own). */
async function postGiftDie(actor, title, die, text) {
  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: title,
    content: `<div class="sksk-chat-card sksk-action-card">${await die.render()}${note(text)}</div>`,
    rolls: [die],
    flags: { sksk: { noFateTools: true } },
  };
  ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
  await ChatMessage.create(messageData);
}

/** Leitung: 1d4 on top of a check of the creature. */
async function useGuidance(roll, roller) {
  const effect = giftOf(roller, 'guidance');
  if (!effect || !roller.isOwner) return;
  const die = await new Roll('1d4').evaluate();
  const name = effect.name;
  await effect.delete();
  await postGiftDie(roller, name, die, L('SKSK.Fate.GuidanceRolled', { name: esc(name), value: die.total }));
  await applyChange({ ...roll, kind: 'add', value: die.total, by: name });
}

/** Gunst des Glücks: a second d20; its owner keeps the old result or takes the new one. */
async function useFavor(roll, roller, holder) {
  const effect = giftOf(holder, 'favor');
  if (!effect || !holder.isOwner) return;
  const other = holder !== roller;
  if (other && isCombatActive()) {
    const points = holder.system.reactionPoints?.value ?? 0;
    if (points < FAVOR_RP) return ui.notifications.warn(L('SKSK.Fate.NotEnoughRp', { rp: FAVOR_RP }));
    await holder.update({ 'system.reactionPoints.value': points - FAVOR_RP });
  }
  const die = await new Roll('1d20').evaluate();
  const name = effect.name;
  await effect.delete();
  await postGiftDie(holder, name, die, L('SKSK.Fate.FavorRolled', { name: esc(name), value: die.total }));
  const take = await foundry.applications.api.DialogV2.confirm({
    window: { title: esc(name) },
    content: `<p>${L('SKSK.Fate.FavorAsk', { value: die.total })}</p>`,
    rejectClose: false,
  });
  if (take) await applyChange({ ...roll, kind: 'favor', value: die.total, by: name });
}

function icon(action, glyph, titleKey) {
  const element = document.createElement('a');
  element.className = 'sksk-fate-icon';
  element.dataset.fateAction = action;
  element.title = L(titleKey);
  element.innerHTML = `<i class="fas ${glyph}"></i>`;
  return element;
}

/** Add the icons of everything this user could do to one roll. */
function addIcons(host, roll, roller, failed, check = false) {
  const bar = document.createElement('span');
  bar.className = 'sksk-fate-icons';
  if (check && roller?.isOwner && giftOf(roller, 'guidance')) bar.append(icon('guidance', 'fa-compass', 'SKSK.Fate.GuidanceTitle'));
  if (roller?.isOwner && giftOf(roller, 'favor')) bar.append(icon('favor', 'fa-clover', 'SKSK.Fate.FavorTitle'));
  // Another's attack roll, for Reaction Points.
  const holders = roll.blockId ? favorHolders(roller) : [];
  if (holders.length) bar.append(icon('favorOther', 'fa-clover', 'SKSK.Fate.FavorOtherTitle'));
  if (omenHolders().length) bar.append(icon('omen', 'fa-eye', 'SKSK.Fate.OmenTitle'));
  if (saboteurs(roller).length) bar.append(icon('sabotage', 'fa-hand-sparkles', 'SKSK.Fate.SabotageTitle'));
  if (failed && canRepeatFumble(roller)) bar.append(icon('fumble', 'fa-dice', 'SKSK.Fate.FumbleTitle'));
  if (!bar.childElementCount) return;
  bar.addEventListener('click', async (event) => {
    const target = event.target.closest('[data-fate-action]');
    if (!target) return;
    event.preventDefault();
    if (target.dataset.fateAction === 'omen') await useOmen(roll);
    else if (target.dataset.fateAction === 'sabotage') await useSabotage(roll, roller);
    else if (target.dataset.fateAction === 'guidance') await useGuidance(roll, roller);
    else if (target.dataset.fateAction === 'favor') await useFavor(roll, roller, roller);
    else if (target.dataset.fateAction === 'favorOther') {
      const options = favorHolders(roller).map(actor => ({ actor, label: actor.name }));
      const choice = options.length === 1 ? options[0] : await pickOne(L('SKSK.Fate.FavorOtherTitle'), L('SKSK.Fate.FavorPrompt'), options);
      if (choice) await useFavor(roll, roller, choice.actor);
    }
    else await useFumbleRepeat(roll, roller);
  });
  host.append(bar);
}

function decorate(message, html) {
  if (message.flags?.sksk?.noFateTools || message.flags?.sksk?.damageApplied) return;
  const blocks = html.querySelectorAll('.sksk-attack-block');
  for (const block of blocks) {
    const button = block.querySelector('.sksk-roll-hit-eval:not(.sksk-manual-eval-dimmed)');
    if (!button || button.dataset.naturalA === undefined) continue;
    const roller = button.dataset.attackerUuid ? fromUuidSync(button.dataset.attackerUuid) : null;
    const failed = button.dataset.critA === 'failure' || button.dataset.critB === 'failure';
    const host = block.querySelector('.sksk-roll-attack');
    if (host) addIcons(host, { messageId: message.id, blockId: block.dataset.blockId }, roller, failed);
  }
  if (blocks.length || html.querySelector('.sksk-attack-block')) return;
  const roll = message.rolls?.[0];
  if (roll?.terms?.[0]?.faces !== 20) return;
  const roller = ChatMessage.getSpeakerActor(message.speaker);
  const host = html.querySelector('.message-content') ?? html;
  addIcons(host, { messageId: message.id, blockId: null }, roller, getCriticalType(getNaturalD20(roll), GENERIC) === 'failure', !!message.flags?.sksk?.checkRoll);
}

/* -------------------------------------------- */
/*  Glück gehabt!                               */
/* -------------------------------------------- */

/** The creatures that can keep this one at 1 Life: itself and its allies with the ability and a luck charge. */
function fateSavers(target) {
  const near = getAllyTokens(target).map(token => token.actor);
  return [...new Set([target, ...near])].filter(actor => (Number(actor.system.fateSave) || 0) > 0 && hasLuckCharge(actor));
}

async function offerFateSave(target, negativeBefore) {
  if (!fateSavers(target).length) return;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: target }),
    content: `<div class="sksk-chat-card sksk-action-card">${note(L('SKSK.Fate.SaveOffer', { name: esc(target.name) }))
    }<button type="button" data-fate-save data-target-uuid="${target.uuid}" data-negative="${negativeBefore}">${L('SKSK.Fate.SaveButton')}</button></div>`,
  });
}

async function saveFromFate(button) {
  const target = await fromUuid(button.dataset.targetUuid);
  if (!target) return;
  if (target.system.life.value > 0) return ui.notifications.warn(L('SKSK.Fate.NotFallen'));
  const options = fateSavers(target).filter(actor => actor.isOwner).map(actor => ({ actor, label: `${actor.name} (${actor.system.luckCharges.value})` }));
  if (!options.length) return ui.notifications.warn(L('SKSK.Fate.NoSaver'));
  const choice = options.length === 1 ? options[0] : await pickOne(L('SKSK.Fate.SaveButton'), L('SKSK.Fate.SavePrompt'), options);
  if (!choice) return;
  const data = { actorUuid: target.uuid, negative: Number(button.dataset.negative) };
  if (!target.isOwner && !game.users.activeGM) return ui.notifications.warn(L('SKSK.Fate.NoGm'));
  await choice.actor.update({ 'system.luckCharges.value': choice.actor.system.luckCharges.value - 1 });
  if (target.isOwner) await keepAlive(target, data.negative);
  else requestGmAction('fateKeepAlive', data);
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: choice.actor }),
    content: `<div class="sksk-chat-card sksk-action-card">${note(L('SKSK.Fate.Saved', { saver: esc(choice.actor.name), name: esc(target.name) }))}</div>`,
  });
}

/** 1 Life, and the Negative Life as it was before the blow. */
async function keepAlive(target, negative) {
  await target.update({ 'system.life.value': 1, 'system.negativeLife.value': Math.min(target.system.negativeLife.max, negative) });
}
registerGmRelayAction('fateKeepAlive', async (data) => {
  const target = await fromUuid(data.actorUuid);
  if (target) await keepAlive(target, data.negative);
});

/* -------------------------------------------- */
/*  Weber der Schicksale                        */
/* -------------------------------------------- */

/**
 * Give one of the user's luck charges to the targeted creature (resourceUse kind "giveLuck"); it can hold one.
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useGiveLuckAbility(actor, item, ability) {
  const name = ability.name;
  const target = Array.from(game.user.targets ?? [])[0]?.actor ?? null;
  if (!target || target === actor) return ui.notifications.warn(L('SKSK.AttackRoll.NoDefender'));
  if ((target.system.luckGift ?? 0) > 0) return ui.notifications.warn(L('SKSK.Fate.AlreadyHasGift', { name: target.name }));
  if (!hasLuckCharge(actor)) return ui.notifications.warn(L('SKSK.Luck.NotEnoughCharges'));
  if (!target.isOwner && !game.users.activeGM) return ui.notifications.warn(L('SKSK.Fate.NoGm'));
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  await actor.update({ 'system.luckCharges.value': actor.system.luckCharges.value - 1 });
  if (target.isOwner) await target.update({ 'system.luckGift': 1 });
  else requestGmAction('fateGiftLuck', { actorUuid: target.uuid });
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0, costLines.join('')
    + note(L('SKSK.Fate.LuckGiven', { name: esc(target.name) })) + renderAbilityNote(ability.resourceUse.note, actor));
}
registerGmRelayAction('fateGiftLuck', async (data) => {
  const actor = await fromUuid(data.actorUuid);
  if (actor) await actor.update({ 'system.luckGift': 1 });
});

/* -------------------------------------------- */
/*  Hooks                                       */
/* -------------------------------------------- */

/** Register once at init (see sksk.mjs). */
export function registerFateHooks() {
  Hooks.on('renderChatMessageHTML', (message, html) => decorate(message, html));
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-fate-save]');
    if (!button) return;
    event.preventDefault();
    saveFromFate(button);
  });
  // Remember the Negative Life of a creature that is about to fall, and offer "Glück gehabt!" afterwards.
  Hooks.on('preUpdateActor', (actor, changes, options) => {
    const next = foundry.utils.getProperty(changes, 'system.life.value');
    if (next === 0 && actor.system.life.value > 0) options.skskFallen = { negative: actor.system.negativeLife.value };
  });
  Hooks.on('updateActor', (actor, changes, options, userId) => {
    if (!options.skskFallen) return;
    const responsible = game.users.activeGM ? game.user === game.users.activeGM : game.user.id === userId;
    if (responsible) offerFateSave(actor, options.skskFallen.negative);
  });
}
