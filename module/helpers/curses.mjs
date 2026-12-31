/**
 * The curses of Death magic and what goes with them. A curse is an after-effect (helpers/ongoing.mjs, flags.sksk.ongoing
 * with "curse"): it can be broken or redirected with Zauberkontrolle, its save is repeated after a Genesungspause, Pein
 * grows weaker with the days and Hexfluch adds necrotic damage to hits. Also: creatures that feel no pain.
 */
import { getActorCreatureCategories } from './weaponProperties.mjs';
import { addSpellImmunity } from './spellLinks.mjs';
import { getOngoing, endOngoing } from './ongoing.mjs';
import { payManaCost, getStatusStacks, setStatusStacks } from './statusEffects.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { registerPendingSaveKind, offerPendingSave } from './pendingSaves.mjs';
import { recommendSaveMode, saveScore, automaticRollMode } from './rollRecommendation.mjs';
import { evaluateD20WithMode } from './criticalRolls.mjs';
import { getActorSkillLevel } from './skills.mjs';
import { manaPrice, decayPeriods } from './deathRules.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.Curse.${key}`, data) : game.i18n.localize(`SKSK.Curse.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;
const DAY_SECONDS = 86400;

const post = (actor, html) => ChatMessage.create({
  speaker: ChatMessage.getSpeaker({ actor }),
  content: `<div class="sksk-chat-card sksk-action-card">${html}</div>`,
});

/** Undead, constructs and creatures with the key system.painImmunity feel no pain. */
export function isPainImmune(actor) {
  if ((Number(actor?.system?.painImmunity) || 0) > 0) return true;
  const categories = getActorCreatureCategories(actor);
  return categories.has('undead') || categories.has('construct');
}

/** The running curses on a creature. */
export const getCurses = actor => [...(actor?.effects ?? [])].filter(effect => getOngoing(effect)?.curse);

/* -------------------------------------------- */
/*  Break and redirect (Zauberkontrolle)        */
/* -------------------------------------------- */

const button = (action, data, label) => `<button type="button" class="sksk-roll-hit-eval" data-action="${action}" data-spell="${encodeURIComponent(JSON.stringify(data))}">${label}</button>`;
const decode = element => JSON.parse(decodeURIComponent(element.dataset.spell));

/** The buttons under a curse that was just laid. */
export function curseButtons(actor, effect) {
  const curse = getOngoing(effect)?.curse;
  if (!curse) return '';
  const data = { actorUuid: actor.uuid, effectId: effect.id };
  return (curse.breakMana > 0 ? button('curseBreak', data, L('Break', { mana: curse.breakMana })) : '')
    + (curse.redirectMana > 0 ? button('curseRedirect', data, L('Redirect', { mana: curse.redirectMana })) : '');
}

/**
 * Pay the Zauberkontrolle and ask how the contest went. The one who uses it: the selected token, else the own character.
 * @return {Promise<{effect: ActiveEffect, actor: Actor, user: Actor, won: boolean}|null>}
 */
async function controlCurse(element, manaKey) {
  const { actorUuid, effectId } = decode(element);
  const actor = await fromUuid(actorUuid);
  const effect = actor?.effects.get(effectId);
  const data = effect ? getOngoing(effect) : null;
  if (!data?.curse) return ui.notifications.warn(L('Gone')) ?? null;
  const user = canvas.tokens?.controlled[0]?.actor ?? game.user.character;
  if (!user?.isOwner) return ui.notifications.warn(L('NoController')) ?? null;
  const price = manaPrice(user, data.curse[manaKey]);
  if (price === null) return null;
  if ((user.system.mana?.value ?? 0) < price) return ui.notifications.warn(L('NotEnoughMana', { name: user.name, mana: price })) ?? null;
  const outcome = await foundry.applications.api.DialogV2.wait({
    window: { title: escape(effect.name) },
    content: `<p>${L('ControlPrompt', { name: escape(user.name), mana: price })}</p>`,
    buttons: [{ action: 'won', label: L('Won') }, { action: 'lost', label: L('Lost') }, { action: 'cancel', label: game.i18n.localize('Cancel') }],
    rejectClose: false,
  });
  if (outcome !== 'won' && outcome !== 'lost') return null;
  await payManaCost(user, price);
  return { effect, actor, user, won: outcome === 'won' };
}

export async function curseBreakFromChat(element) {
  const result = await controlCurse(element, 'breakMana');
  if (!result) return;
  const { effect, actor, user, won } = result;
  if (!won) return post(user, line(L('Failed', { name: escape(user.name), curse: escape(effect.name) })));
  const payload = { actorUuid: actor.uuid, effectId: effect.id };
  if (actor.isOwner) await endCurse(payload);
  else if (!requestGmAction('endCurse', payload)) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  await post(user, line(L('Broken', { name: escape(user.name), curse: escape(effect.name), target: escape(actor.name) })));
}

export async function curseRedirectFromChat(element) {
  const { actorUuid, effectId } = decode(element);
  const target = [...(game.user.targets ?? [])].map(token => token.actor).find(other => other && other.uuid !== actorUuid);
  if (!target) return ui.notifications.warn(L('NoRedirectTarget'));
  const result = await controlCurse(element, 'redirectMana');
  if (!result) return;
  const { effect, actor, user, won } = result;
  if (!won) return post(user, line(L('Failed', { name: escape(user.name), curse: escape(effect.name) })));
  const payload = { actorUuid, effectId, targetUuid: target.uuid };
  if (actor.isOwner && target.isOwner) await moveCurse(payload);
  else if (!requestGmAction('moveCurse', payload)) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  await post(user, line(L('Redirected', { name: escape(user.name), curse: escape(effect.name), target: escape(target.name) })));
}

async function endCurse({ actorUuid, effectId }) {
  const actor = await fromUuid(actorUuid);
  const effect = actor?.effects.get(effectId);
  // What the curse put on the creature goes with it (Dunkler Speer: the restraint).
  if (effect) await endOngoing(actor, effect, getOngoing(effect) ?? {});
}
registerGmRelayAction('endCurse', endCurse);

async function moveCurse({ actorUuid, effectId, targetUuid }) {
  const actor = await fromUuid(actorUuid);
  const target = await fromUuid(targetUuid);
  const effect = actor?.effects.get(effectId);
  if (!effect || !target) return;
  const data = effect.toObject();
  delete data._id;
  const [created] = await target.createEmbeddedDocuments('ActiveEffect', [data]);
  await effect.delete();
  if (created) await post(target, line(L('Cursed', { curse: escape(created.name), target: escape(target.name) })) + curseButtons(target, created));
}
registerGmRelayAction('moveCurse', moveCurse);

/* -------------------------------------------- */
/*  The save after a Genesungspause             */
/* -------------------------------------------- */

const repeatOptions = (actor, data) => ({
  testAttributes: data.curse.testAttributes, testSkills: data.curse.testSkills, statuses: [], fromSpell: true, spellName: data.name,
  getSkillLevel: skill => getActorSkillLevel(actor, skill),
});

/** One button per curse for the Pause card. */
export async function offerCurseRepeats(actor) {
  const lines = [];
  for (const effect of getCurses(actor)) {
    const data = getOngoing(effect);
    // Geas: no new save after a Pause.
    if (data.curse.noRepeat) continue;
    lines.push(await offerPendingSave(actor, 'curseRepeat', { effectId: effect.id }, {
      label: L('RepeatButton', { curse: escape(effect.name), dc: data.curse.dc }),
    }));
  }
  return lines;
}

registerPendingSaveKind('curseRepeat', {
  suggest: (actor, { effectId }) => {
    const data = getOngoing(actor.effects.get(effectId) ?? { getFlag: () => null });
    return data?.curse ? recommendSaveMode(actor, repeatOptions(actor, data)) : null;
  },
  resolve: async (actor, { effectId }, mode) => {
    const effect = actor.effects.get(effectId);
    const data = effect ? getOngoing(effect) : null;
    if (!data?.curse) return { html: '', done: true };
    const options = repeatOptions(actor, data);
    const values = Object.entries(data.curse.testAttributes ?? {}).filter(([, on]) => on).map(([key]) => actor.system.attributes?.[key]?.mod ?? 0);
    values.push(...(data.curse.testSkills ?? []).map(skill => getActorSkillLevel(actor, skill)));
    const bonus = (values.length ? Math.max(...values) : 0) + (actor.system.saveBonusVsMagic ?? 0) + (actor.system.saveBonusAll ?? 0);
    const { roll, criticalType } = await evaluateD20WithMode(`1d20 + ${bonus}`, actor.getRollData(), mode ?? automaticRollMode(actor, saveScore(actor, options)));
    const success = criticalType === 'success' || (criticalType !== 'failure' && roll.total >= data.curse.dc);
    let html = line(L('RepeatRoll', { curse: escape(effect.name), dc: data.curse.dc })) + await roll.render();
    if (success) {
      await effect.delete();
      await addSpellImmunity(actor, data.name, data.curse.immunityMinutes);
      html += line(L('Lifted', { curse: escape(effect.name), target: escape(actor.name) }));
    } else html += line(game.i18n.localize('SKSK.Spell.Roll.Failure'));
    return { html, done: true };
  },
});

/* -------------------------------------------- */
/*  Pein: the creature gets used to it          */
/* -------------------------------------------- */

/**
 * Weaken an after-effect with a decay (Pein) by 1d4 per period that passed. At the minimum the creature can hold its
 * Concentration again. Writes the effect and returns the chat lines; "data" is changed in place.
 */
export async function applyDecay(actor, effect, data) {
  const decay = data.decay;
  if (!decay) return [];
  const period = decay.days * DAY_SECONDS;
  const periods = decayPeriods(decay.since, game.time.worldTime, period);
  if (!periods) return [];
  const base = Number(data.entries?.[0]?.formula) || 0;
  if (base - (decay.reduction ?? 0) <= decay.min) {
    decay.since += periods * period;
    await effect.update({ 'flags.sksk.ongoing.decay': decay });
    return [];
  }
  const roll = await new Roll(`${Math.min(periods, 100)}d4`).evaluate();
  decay.since += periods * period;
  decay.reduction = (decay.reduction ?? 0) + roll.total;
  const amount = Math.max(decay.min, base - decay.reduction);
  const update = { 'flags.sksk.ongoing.decay': decay };
  const lines = [line(L('Decayed', { curse: escape(effect.name), target: escape(actor.name), amount }))];
  if (amount <= decay.min) {
    update['system.changes'] = foundry.utils.deepClone(effect.system?.changes ?? []).filter(change => change.key !== 'system.concentrationBlocked');
    lines.push(line(L('ConcentrationBack', { target: escape(actor.name) })));
  }
  await effect.update(update);
  return lines;
}

/** A creature that is cursed loses its Concentration when the curse forbids it. */
export async function breakBlockedConcentration(actor) {
  if (actor.system.concentrationBlocked && getStatusStacks(actor, 'concentration') > 0) await setStatusStacks(actor, 'concentration', 0);
}

/* -------------------------------------------- */
/*  Hexfluch                                    */
/* -------------------------------------------- */

/**
 * The extra necrotic damage dice a Hexfluch on the defender adds to this hit: 1d6 on an attack of the one who laid it or
 * a Death spell of someone else, 2d6 on a Death spell of the one who laid it. Nothing on damage over time.
 * @param {Actor} defender
 * @param {Actor|null} attacker
 * @param {Array<object>} entries   The damage entries of the hit.
 * @param {string|null} killSkillKey
 * @return {string}   A dice formula, or ''.
 */
export function hexDice(defender, attacker, entries, killSkillKey) {
  const hexes = getCurses(defender).map(effect => getOngoing(effect)).filter(data => data.curse.hex);
  if (!hexes.length) return '';
  const harmful = entries.filter(entry => entry.amount > 0 && !['barrier', 'manaRestore', 'manaLoss', 'kill', 'hitDice', 'negativeLife', 'life'].includes(entry.damageType));
  if (!harmful.length) return '';
  const death = harmful.some(entry => entry.school === 'death');
  const own = hexes.some(data => attacker && data.casterUuid === attacker.uuid);
  if (own && death) return '2d6';
  if (death) return '1d6';
  return own && (killSkillKey || harmful.some(entry => entry.attack)) ? '1d6' : '';
}

/** A cursed creature died: its curser may lay the Hexfluch on another one. */
export function recurseButtons(defender) {
  return getCurses(defender).map(effect => getOngoing(effect)).filter(data => data.curse.recurseRp > 0 && data.spellUuid)
    .map(data => button('curseRecurse', { itemUuid: data.spellUuid, rp: data.curse.recurseRp }, L('Recurse', { curse: escape(data.name), rp: data.curse.recurseRp })))
    .join('');
}
