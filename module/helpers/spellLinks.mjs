/**
 * What a spell holds on a creature: the effects and statuses it put there, so that they can be taken back when the
 * caster's Concentration or Unterhalt ends, the caster (or an ally) harms a charmed creature, an invisible one acts, or
 * the duration runs out. The links are stored on the creature (flag sksk.spellLinks).
 */
import { getStatusStacks, setStatusStacks } from './statusEffects.mjs';
import { noteMomentBreak } from './timeSpells.mjs';
import { releaseConcentrationSoon } from './concentration.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { getActorsInPlay } from './ongoing.mjs';
import { getSpellUpkeep } from './spells.mjs';
import { halvedStealth, noteBreakOnLink, sameAction } from './spellLinkRules.mjs';

const FLAG = 'spellLinks';
const STEALTH_KEY = 'system.skillRollBonus.stealth';

const L = (key, data) => data ? game.i18n.format(`SKSK.SpellLink.${key}`, data) : game.i18n.localize(`SKSK.SpellLink.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));

export const getSpellLinks = actor => actor?.getFlag('sksk', FLAG) ?? [];
const setLinks = (actor, links) => (links.length ? actor.setFlag('sksk', FLAG, links) : actor.unsetFlag('sksk', FLAG));
const changesOf = effect => foundry.utils.deepClone(effect.system?.changes ?? []);

async function card(actor, html, { whisper = null } = {}) {
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="sksk-chat-card sksk-action-card">${html}</div>`,
    ...(whisper ? { whisper } : {}),
  });
}

/**
 * Remember what a spell just put on a creature. Runs where the creature can be written to.
 * @param {Item} item   The spell as cast.
 * @param {Actor} target
 * @param {object} what
 * @param {string[]} what.effects   The ids of the created effects.
 * @param {Array<{id: string, stacks: number}>} what.statuses
 * @param {string|null} [what.casterUuid]   Another creature than the spell's owner holds it (a turned charm).
 */
export async function linkSpellEffects(item, target, { effects = [], statuses = [], casterUuid = null }) {
  if (!effects.length && !statuses.length) return;
  const system = item.system;
  const rules = system.rules ?? {};
  const link = {
    id: foundry.utils.randomID(),
    casterUuid: casterUuid ?? item.actor?.uuid ?? null,
    itemUuid: item.uuid,
    name: item.name,
    effects,
    statuses,
    concentration: !!system.castingMethods?.concentration,
    upkeep: getSpellUpkeep(system) > 0 || system.upkeep > 0 || !!system.upkeepVariable || (!!system.manaCostPerRound && !rules.song),
    charm: !!rules.endsOnDamage,
    immunityMinutes: rules.immunityMinutes ?? 0,
    breaksOnAttack: !!rules.breaksOnAttack,
    breaksOnSpell: !!rules.breaksOnSpell,
    breaksOnAp: rules.breaksOnAp ?? 0,
    breakCount: rules.breakCount || 1,
    halveStealth: !!rules.halveStealth,
  };
  await setLinks(target, [...getSpellLinks(target), link]);
  for (const id of effects) await target.effects.get(id)?.setFlag('sksk', 'linkId', link.id);
  await applyStealthHalving(target);
}

/** While a creature is Unerkannt, its other stealth bonuses from spells count half. */
async function applyStealthHalving(actor) {
  const links = getSpellLinks(actor);
  const halving = links.filter(link => link.halveStealth);
  for (const link of links) {
    const halve = halving.some(other => other.id !== link.id) && !link.halveStealth;
    for (const id of link.effects) {
      const effect = actor.effects.get(id);
      if (!effect) continue;
      const full = effect.getFlag('sksk', 'fullStealth');
      if (!halve && full === undefined) continue;
      const changes = changesOf(effect);
      const row = changes.find(change => change.key === STEALTH_KEY);
      if (!row) continue;
      const original = full ?? row.value;
      const next = halve ? halvedStealth(original) : original;
      if (String(row.value) === String(next) && (halve || full === undefined)) continue;
      row.value = next;
      await effect.update({ 'system.changes': changes, 'flags.sksk.fullStealth': original });
    }
  }
}

/** The immunity a creature keeps after a spell (Suggestion). */
export async function addSpellImmunity(actor, name, minutes) {
  if (!(minutes > 0)) return;
  const old = actor.effects.filter(effect => effect.getFlag('sksk', 'immuneTo') === name);
  if (old.length) await actor.deleteEmbeddedDocuments('ActiveEffect', old.map(effect => effect.id));
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: L('ImmunityName', { name }), img: 'icons/svg/holy-shield.svg',
    duration: { value: minutes * 60, units: 'seconds' }, flags: { sksk: { immuneTo: name } },
  }]);
}

export const isSpellImmune = (actor, name) => actor.effects.some(effect => effect.getFlag('sksk', 'immuneTo') === name && !effect.duration?.expired);

/**
 * Take back what one link holds.
 * @param {Actor} actor
 * @param {string} linkId
 * @param {object} [options]
 * @param {string} [options.reason]   The key of the chat line (SKSK.SpellLink.*).
 */
export async function endLink(actor, linkId, { reason = 'Ended' } = {}) {
  const links = getSpellLinks(actor);
  const link = links.find(entry => entry.id === linkId);
  if (!link) return;
  // Taken off the list first: deleting the effects calls the hook again.
  await setLinks(actor, links.filter(entry => entry.id !== linkId));
  const effects = link.effects.filter(id => actor.effects.has(id));
  if (effects.length) await actor.deleteEmbeddedDocuments('ActiveEffect', effects);
  for (const { id, stacks } of link.statuses) {
    const have = getStatusStacks(actor, id);
    if (have > 0) await setStatusStacks(actor, id, Math.max(0, have - stacks));
  }
  await addSpellImmunity(actor, link.name, link.immunityMinutes);
  await applyStealthHalving(actor);
  if (link.concentration) releaseConcentrationSoon(link.casterUuid, link.name);
  await card(actor, `<div class="sksk-roll-line">${L(reason, { name: escape(link.name), target: escape(actor.name) })}</div>`);
}

async function endMatching(filter, reason) {
  for (const actor of getActorsInPlay()) {
    for (const link of getSpellLinks(actor).filter(filter)) await endLink(actor, link.id, { reason });
  }
}

/** The caster lost its Concentration (GM client). */
export const endConcentrationLinks = caster => endMatching(link => link.concentration && link.casterUuid === caster.uuid, 'ConcentrationLost');

/** The caster stopped paying the Unterhalt of a spell (GM client). */
const endUpkeepLinks = item => endMatching(link => link.upkeep && link.itemUuid === item.uuid, 'UpkeepEnded');

/** Whether an invisibility of a spell holds the creature's Tarnung. */
export const holdsConcealment = actor => getSpellLinks(actor)
  .some(link => (link.breaksOnAttack || link.breaksOnSpell) && link.statuses.some(status => status.id === 'concealed'));

const disposition = actor => actor?.getActiveTokens?.()[0]?.document.disposition ?? actor?.prototypeToken?.disposition ?? 0;

/** Damage by the one who charmed or their allies ends the charm. Runs where the defender can be written to. */
export async function endCharmLinks(attacker, defender) {
  if (!attacker || attacker === defender) return;
  for (const link of getSpellLinks(defender).filter(link => link.charm)) {
    const caster = link.casterUuid ? await fromUuid(link.casterUuid) : null;
    if (!caster || caster === defender) continue;
    if (attacker.uuid === caster.uuid || disposition(attacker) === disposition(caster)) await endLink(defender, link.id, { reason: 'Harmed' });
  }
}

/**
 * An attack, a spell or an action of the creature: an invisibility may end by it.
 * @param {Actor} actor
 * @param {"attack"|"spell"|"action"} kind
 * @param {number} [ap]
 * @param {string} [key]   Tells one attack apart from the next: the same key counts only once.
 * @return {Promise<boolean>}   Whether a concealment that would end by this still holds.
 */
export async function noteBreak(actor, kind, ap = 0, key = '') {
  if (!actor?.isOwner) return false;
  await noteMomentBreak(actor, kind);
  let holds = false;
  for (const link of getSpellLinks(actor)) {
    const { counts, left } = noteBreakOnLink(link, kind, ap);
    if (!counts) continue;
    if (sameAction(link, key)) {
      holds = true;
      continue;
    }
    if (left <= 0) await endLink(actor, link.id, { reason: 'Revealed' });
    else {
      holds = true;
      await setLinks(actor, getSpellLinks(actor).map(entry => (entry.id === link.id ? { ...entry, breakCount: left, lastBreakKey: key } : entry)));
      await card(actor, `<div class="sksk-roll-line">${L('BreakCounted', { name: escape(link.name), left })}</div>`, { whisper: ownerIds(actor) });
    }
  }
  return holds;
}

const ownerIds = (...actors) => game.users.filter(user => user.isGM || actors.some(actor => actor?.testUserPermission(user, 'OWNER'))).map(user => user.id);

/** A sustained spell's effects no longer run out. */
async function makeLasting(actor, link) {
  for (const id of link.effects) {
    const effect = actor.effects.get(id);
    if (effect?.duration?.value) await effect.update({ 'duration.value': null, 'duration.expired': false });
  }
}

/**
 * Durations may have run out (GM client, on time passing): an extendable spell asks whether it is sustained, any other
 * takes its statuses back.
 */
export async function checkSpellLinks(actors = getActorsInPlay()) {
  for (const actor of actors) {
    for (const link of getSpellLinks(actor)) {
      if (!link.effects.length) continue;
      const effects = link.effects.map(id => actor.effects.get(id)).filter(Boolean);
      if (effects.length && !effects.every(effect => effect.duration?.expired)) continue;
      const item = link.itemUuid ? await fromUuid(link.itemUuid) : null;
      if (!effects.length || !link.upkeep || !item) {
        await endLink(actor, link.id, { reason: 'Expired' });
      } else if (item.system.sustaining) {
        await makeLasting(actor, link);
      } else if (!link.prompted) {
        await setLinks(actor, getSpellLinks(actor).map(entry => (entry.id === link.id ? { ...entry, prompted: true } : entry)));
        const button = (keep, label) => `<button type="button" class="sksk-roll-hit-eval" data-action="spellSustain" data-actor-uuid="${actor.uuid}" data-link-id="${link.id}" data-keep="${keep}">${label}</button>`;
        const caster = item.actor;
        await card(caster ?? actor, `<div class="sksk-roll-line">${L('RunsOut', { name: escape(link.name), target: escape(actor.name), upkeep: getSpellUpkeep(item.system) || item.system.upkeep })}</div>${button(1, L('Sustain'))}${button(0, L('LetEnd'))}`, { whisper: ownerIds(caster) });
      }
    }
  }
}

async function answerSustain({ actorUuid, linkId, keep }) {
  const actor = await fromUuid(actorUuid);
  const link = getSpellLinks(actor).find(entry => entry.id === linkId);
  if (!link) return;
  if (!keep) return endLink(actor, linkId);
  await makeLasting(actor, link);
  await card(actor, `<div class="sksk-roll-line">${L('Sustained', { name: escape(link.name), target: escape(actor.name) })}</div>`);
}
registerGmRelayAction('answerSustain', answerSustain);

/**
 * The buttons of the "runs out" card.
 * @param {HTMLElement} button
 * @param {(item: Item, sustaining: boolean) => Promise<boolean>} setSustaining   helpers/spell-rolls.mjs#setSpellSustaining
 */
export async function sustainFromChat(button, setSustaining) {
  const data = { actorUuid: button.dataset.actorUuid, linkId: button.dataset.linkId, keep: button.dataset.keep === '1' };
  const actor = await fromUuid(data.actorUuid);
  const link = getSpellLinks(actor).find(entry => entry.id === data.linkId);
  if (!link) return ui.notifications.warn(L('Gone'));
  const item = await fromUuid(link.itemUuid);
  if (!item?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  if (data.keep && !item.system.sustaining && !(await setSustaining(item, true))) return;
  if (game.user.isGM) return answerSustain(data);
  if (!requestGmAction('answerSustain', data)) ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
}

/** The card button that passes the Concentration on to the creature the spell lies on (Fliegen). */
export function renderTransferButton(item) {
  if (!item.system.rules?.transferConcentration || !item.actor) return '';
  return `<button type="button" class="sksk-roll-hit-eval" data-action="spellTransfer" data-item-uuid="${item.uuid}">${L('Transfer')}</button>`;
}

/** The creatures (not the caster) the caster holds this spell on by Concentration. */
const heldTargets = (itemUuid, caster) => getActorsInPlay().filter(actor => actor.uuid !== caster.uuid
  && getSpellLinks(actor).some(link => link.itemUuid === itemUuid && link.casterUuid === caster.uuid && link.concentration));

export async function transferFromChat(button) {
  const itemUuid = button.dataset.itemUuid;
  const item = await fromUuid(itemUuid);
  const caster = item?.actor;
  if (!caster?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  if (getStatusStacks(caster, 'concentration') <= 0) return ui.notifications.warn(L('NotHeld', { name: item.name }));
  const [target] = heldTargets(itemUuid, caster);
  if (!target) return ui.notifications.warn(L('NoHolder', { name: item.name }));
  const data = { itemUuid, casterUuid: caster.uuid, targetUuid: target.uuid };
  if (game.user.isGM) return transferConcentration(data);
  if (!requestGmAction('transferConcentration', data)) ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
}

async function transferConcentration({ itemUuid, casterUuid, targetUuid }) {
  const [caster, target] = await Promise.all([fromUuid(casterUuid), fromUuid(targetUuid)]);
  if (!caster || !target) return;
  // The links change hands first: the caster giving up Concentration must not end them.
  await setLinks(target, getSpellLinks(target).map(link => (link.itemUuid === itemUuid && link.casterUuid === casterUuid
    ? { ...link, casterUuid: targetUuid } : link)));
  if (getStatusStacks(target, 'concentration') <= 0) await setStatusStacks(target, 'concentration', 1);
  await setStatusStacks(caster, 'concentration', 0);
  const [link] = getSpellLinks(target).filter(entry => entry.itemUuid === itemUuid);
  await card(target, `<div class="sksk-roll-line">${L('Transferred', { name: escape(link?.name ?? ''), target: escape(target.name) })}</div>`);
}
registerGmRelayAction('transferConcentration', transferConcentration);

/** A linked effect was removed by hand: its statuses go with the last one. */
export function registerSpellLinkHooks() {
  Hooks.on('deleteActiveEffect', async effect => {
    if (game.user.id !== game.users.activeGM?.id) return;
    const actor = effect.parent;
    const linkId = effect.getFlag?.('sksk', 'linkId');
    if (!(actor instanceof Actor) || !linkId) return;
    const link = getSpellLinks(actor).find(entry => entry.id === linkId);
    if (link && !link.effects.some(id => actor.effects.has(id))) await endLink(actor, linkId);
  });
  Hooks.on('updateWorldTime', () => {
    if (game.user.id === game.users.activeGM?.id) checkSpellLinks();
  });
  Hooks.on('updateItem', (item, changes) => {
    if (game.user.id === game.users.activeGM?.id && item.type === 'spell' && changes.system?.sustaining === false) endUpkeepLinks(item);
  });
  // An action of so many AP counts against an invisibility; spells are counted when they are cast.
  Hooks.on('preUpdateActor', (actor, changes, options) => {
    const next = changes.system?.actionPoints?.value;
    if (next === undefined || options.skskSpell) return;
    const spent = actor.system.actionPoints.value - next;
    if (spent > 0 && getSpellLinks(actor).some(link => link.breaksOnAp > 0)) options.skskApSpent = spent;
  });
  Hooks.on('updateActor', (actor, changes, options, userId) => {
    if (game.user.id === userId && options.skskApSpent) noteBreak(actor, 'action', options.skskApSpent);
  });
}
