/**
 * The demonic magic (Kombinierte Magie "demomancy"): the warnings of its requirements, demonic corruption, the soul
 * spells (Seelenfalle, Seelensklave, Seelenbrecher), the save after Dämonische Einsicht, the Infusion, the extra turn of
 * Dämonisches Adrenalin, the curse that takes maximum Life, countdowns and the Dämonische Domäne. What of it follows
 * from data alone (damage, saves, areas, curses) runs through the general spell code.
 */
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { registerPendingSaveKind, offerPendingSave } from './pendingSaves.mjs';
import { onSpellEvent } from './spellEvents.mjs';
import { recommendSaveMode } from './rollRecommendation.mjs';
import { evaluateD20WithMode } from './criticalRolls.mjs';
import { getActorSkillLevel, getSkillPointThreshold } from './skills.mjs';
import { getActorCreatureCategories } from './weaponProperties.mjs';
import { collectActorLanguages, getLanguageName } from './languages.mjs';
import { getActorDeitySlots, getActorPatrons } from './religion.mjs';
import { addStatusInstance } from './statusEffects.mjs';
import { measureTokenDistance } from './tokenDistance.mjs';
import { tokenOf } from './spaceSpells.mjs';
import { grantBarrier } from './barrier.mjs';
import { metresPerUnit } from './ongoingRules.mjs';
import { applyOngoing, getOngoing, getActorsInPlay } from './ongoing.mjs';
import {
  CORRUPTION_STAGES, corruptionStage, corruptionPoints, targetTier, durationDc, tierHolds, noteUse, extraTurnCost,
  darkvisionMetres, parseDelays, DOMAIN_RANKS,
} from './demonRules.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.Demon.${key}`, data) : game.i18n.localize(`SKSK.Demon.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;
const DAY = 86400;

const post = (actor, html) => ChatMessage.create({
  speaker: ChatMessage.getSpeaker({ actor }),
  content: `<div class="sksk-chat-card sksk-action-card">${html}</div>`,
});

const button = (data, label) => `<button type="button" class="sksk-roll-hit-eval" data-action="demon" data-demon="${encodeURIComponent(JSON.stringify(data))}">${label}</button>`;

const skillLevel = (actor, skill) => getActorSkillLevel(actor, skill);
const attributeValue = (actor, key) => actor?.system.attributes?.[key]?.value ?? 0;
const levelOf = actor => actor?.system.resources?.level?.value ?? 1;
const targetedActors = () => [...(game.user.targets ?? [])].map(token => token.actor).filter(Boolean);
const nameOf = actor => actor?.getActiveTokens?.()[0]?.name ?? actor?.name ?? '?';
const speciesNames = actor => actor.items.filter(item => item.type === 'species').map(item => item.name).join(' ');

/** Do it here if this client may write the actor, else the GM does. */
async function onActor(action, actor, data, run) {
  if (actor.isOwner) return run(data);
  if (!requestGmAction(action, data)) ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
}

/* -------------------------------------------- */
/*  Requirements (warnings only)                */
/* -------------------------------------------- */

const DEMON = /d[äa]mon/i;

/** Demon blood, the worship of a demon or a pact with one. */
export function hasDemonKinship(actor) {
  if (getActorCreatureCategories(actor).has('demon')) return true;
  if (actor.items.some(item => item.type === 'bloodline' && /dämonisch/i.test(item.name))) return true;
  const deities = [...getActorDeitySlots(actor), ...getActorPatrons(actor)].map(slot => slot.deity).filter(Boolean);
  return deities.some(deity => DEMON.test(deity.name));
}

/** The lines of the card for what the caster lacks. */
export function demonWarnings(actor, item, rule) {
  if (!actor) return '';
  const lines = [];
  if (rule?.kin === 'demon' && !hasDemonKinship(actor)) lines.push(line(`<em>${L('NoKinship', { name: escape(actor.name) })}</em>`));
  const language = item.system.rules?.needsLanguage;
  if (language && !collectActorLanguages(actor).some(entry => entry.id === language) && !spokenByEffect(actor, language)) {
    lines.push(line(`<em>${L('NoLanguage', { name: escape(actor.name), language: escape(getLanguageName(language)) })}</em>`));
  }
  return lines.join('');
}

/** A language an effect lends (Dämonische Einsicht). */
const spokenByEffect = (actor, id) => actor.effects.some(effect => !effect.disabled && (effect.flags?.sksk?.languages ?? []).includes(id));

/* -------------------------------------------- */
/*  Demonic corruption                          */
/* -------------------------------------------- */

export const getCorruption = actor => actor?.effects.find(effect => effect.flags?.sksk?.corruption) ?? null;

const thresholds = () => Array.from({ length: CORRUPTION_STAGES }, (_, index) => getSkillPointThreshold(index + 1, 5));

/** Demons, Diera, Dracos and Draken do not corrupt. */
export function isCorruptionImmune(actor) {
  const categories = getActorCreatureCategories(actor);
  if (['demon', 'diera', 'drake'].some(key => categories.has(key))) return true;
  return /drac|drak|diera|dämon/i.test(speciesNames(actor));
}

const corruptionName = points => L('Corruption', { stage: corruptionStage(points, thresholds()), points });

export async function startCorruption(actor, source = '') {
  if (!actor || getCorruption(actor)) return;
  if (isCorruptionImmune(actor)) return post(actor, line(L('CorruptionImmune', { name: escape(nameOf(actor)) })));
  const run = async () => {
    if (getCorruption(actor)) return;
    await actor.createEmbeddedDocuments('ActiveEffect', [{ name: corruptionName(0), img: 'icons/svg/skull.svg', flags: { sksk: { corruption: { points: 0 } } } }]);
    await post(actor, line(L('CorruptionStarts', { name: escape(nameOf(actor)), source: escape(source) })));
  };
  await onActor('demonStartCorruption', actor, { actorUuid: actor.uuid, source }, run);
}
registerGmRelayAction('demonStartCorruption', async ({ actorUuid, source }) => {
  const actor = await fromUuid(actorUuid);
  if (actor) await startCorruption(actor, source);
});

async function addCorruption({ actorUuid, points }) {
  const actor = await fromUuid(actorUuid);
  const effect = actor ? getCorruption(actor) : null;
  if (!effect || !(points > 0)) return;
  const before = effect.flags.sksk.corruption.points ?? 0;
  const total = before + points;
  await effect.update({ name: corruptionName(total), 'flags.sksk.corruption.points': total });
  const stage = corruptionStage(total, thresholds());
  let html = line(L('CorruptionGain', { name: escape(nameOf(actor)), points, total, stage }));
  if (stage >= CORRUPTION_STAGES && corruptionStage(before, thresholds()) < CORRUPTION_STAGES) {
    html += line(`<strong>${L('Reborn', { name: escape(nameOf(actor)) })}</strong>`);
    // The curse that started it ends by itself.
    const curses = actor.effects.filter(other => getOngoing(other)?.startsCorruption && getOngoing(other).curse).map(other => other.id);
    if (curses.length) await actor.deleteEmbeddedDocuments('ActiveEffect', curses);
  }
  await post(actor, html);
}
registerGmRelayAction('demonAddCorruption', addCorruption);

const CORRUPTION_RANGE = 10;

const tokensOf = actor => (actor?.getActiveTokens?.() ?? []).filter(token => token.scene?.id === canvas.scene?.id);
const near = (a, b) => tokensOf(a).some(first => tokensOf(b).some(second => first === second || measureTokenDistance(first, second) <= CORRUPTION_RANGE));

/**
 * A dark or demonic spell was cast: every corrupted creature that casts it, is a target of it or stands within 10 m of
 * the caster or of a target takes points.
 */
export async function spreadCorruption({ actor, item, manaCost, schools }) {
  if (!actor || !schools.some(school => school === 'dark' || school === 'demomancy')) return;
  const points = corruptionPoints(manaCost);
  if (!points) return;
  const targets = targetedActors();
  for (const bearer of getActorsInPlay().filter(getCorruption)) {
    const touched = bearer === actor || targets.includes(bearer) || near(bearer, actor) || targets.some(target => near(bearer, target));
    if (!touched) continue;
    const data = { actorUuid: bearer.uuid, points };
    await onActor('demonAddCorruption', bearer, data, addCorruption);
  }
}
onSpellEvent('spellCast', spreadCorruption);

// Dunkler Kuss: the same creature five times within two weeks.
onSpellEvent('spellSave', async ({ item, saver }) => {
  const [count, days] = String(item.system.rules?.repeatCorrupts ?? '').split(':').map(Number);
  if (!(count > 0) || !saver) return;
  const data = { actorUuid: saver.uuid, name: item.name, count, days };
  await onActor('demonNoteUse', saver, data, noteRepeat);
});

async function noteRepeat({ actorUuid, name, count, days }) {
  const actor = await fromUuid(actorUuid);
  if (!actor) return;
  const key = name.slugify({ strict: true });
  const { uses, reached } = noteUse(actor.getFlag('sksk', `repeatUses.${key}`), game.time.worldTime, { count, days });
  await actor.setFlag('sksk', `repeatUses.${key}`, uses);
  if (reached) await startCorruption(actor, name);
}
registerGmRelayAction('demonNoteUse', noteRepeat);

// The curse of corruption starts it the moment it lies on a creature.
onSpellEvent('ongoingApplied', async ({ actor, data }) => {
  if (data.startsCorruption) await startCorruption(actor, data.name);
});

/* -------------------------------------------- */
/*  Maximum Life taken as a curse               */
/* -------------------------------------------- */

/**
 * Damage also takes maximum Life: it piles up on one curse of the spell that is broken or redirected with
 * Zauberkontrolle. Returns the chat line.
 * @param {Actor} actor
 * @param {{spellUuid: string, name: string, img: string, breakMana: number, redirectMana: number}} curse
 * @param {number} amount
 */
export async function addMaxLifeCurse(actor, curse, amount) {
  if (!(amount > 0)) return '';
  const old = actor.effects.find(effect => getOngoing(effect)?.maxLifeOf === curse.spellUuid);
  const total = (old ? getOngoing(old).maxLifeTaken ?? 0 : 0) + amount;
  const changes = [{ key: 'system.life.bonus', value: String(-total) }];
  let html = line(L('MaxLifeTaken', { name: escape(actor.name), amount, total }));
  if (old) {
    await old.update({ 'flags.sksk.ongoing.maxLifeTaken': total, 'flags.sksk.ongoing.changes': changes, 'system.changes': changes.map(change => ({ ...change, type: 'add', phase: 'initial', priority: 20 })) });
  } else {
    html += await applyOngoing(actor, {
      name: curse.name, label: L('MaxLifeLabel'), img: curse.img, spellUuid: curse.spellUuid, casterUuid: null, entries: [], statuses: [],
      save: null, repeatSave: 'none', timing: 'turnStart', remaining: null, changes, maxLifeOf: curse.spellUuid, maxLifeTaken: total,
      curse: { breakMana: curse.breakMana, redirectMana: curse.redirectMana, dc: 0, testAttributes: {}, testSkills: [], immunityMinutes: 0, noRepeat: true },
    });
  }
  if ((actor.system.life?.max ?? 1) <= 0) html += line(`<strong>${L('Reborn', { name: escape(actor.name) })}</strong>`);
  return html;
}

// What damageApplication.mjs found: damage of a weapon spell that also takes maximum Life.
onSpellEvent('maxLifeTaken', async ({ defender, curse, amount, lines }) => {
  const html = await addMaxLifeCurse(defender, curse, amount);
  if (html) lines.push(html);
});

/* -------------------------------------------- */
/*  Price by the target (Seelenfalle, -sklave)  */
/* -------------------------------------------- */

/**
 * Mana and Unterhalt of a soul spell: the level of the one target times the factor of its tier.
 * @return {{mana: number, upkeep: number, html: string}|null}   null: the cast does not happen.
 */
export function planSoulCost(actor, item) {
  const rules = item.system.rules;
  const targets = targetedActors().filter(other => other !== actor);
  if (targets.length !== 1) {
    ui.notifications.warn(game.i18n.format('SKSK.Water.NeedTarget', { name: item.name }));
    return null;
  }
  const [target] = targets;
  const level = levelOf(target);
  const price = text => level * (targetTier(text, key => attributeValue(target, key))?.factor ?? 0);
  const mana = price(rules.targetTiers);
  const upkeep = price(rules.upkeepTiers);
  let html = line(L(rules.upkeepTiers ? 'SoulCostUpkeep' : 'SoulCost', { target: escape(nameOf(target)), mana, upkeep }));
  if (rules.needsSoulTrap && !isSoulBound(target, actor)) html += line(`<em>${L('NoSoulTrap', { target: escape(nameOf(target)) })}</em>`);
  return { mana, upkeep, html };
}

const soulTraps = actor => actor.effects.filter(effect => effect.flags?.sksk?.soulTrap);
const isSoulBound = (target, caster) => soulTraps(target).length > 0
  || caster.items.some(item => item.flags?.sksk?.soul === target.uuid);

// Who carries a Seelenfalle and loses the body saves again; the GM's client offers it.
async function offerSoulSave(actor) {
  for (const trap of soulTraps(actor)) {
    const spell = trap.origin ? await fromUuid(trap.origin) : null;
    const caster = spell?.actor;
    if (!caster) continue;
    const dc = attributeValue(caster, 'wil');
    const html = await offerPendingSave(actor, 'soulTrap', { casterUuid: caster.uuid, dc, name: spell.name }, { label: L('SoulSave', { dc }) });
    await post(actor, line(L('BodyLost', { name: escape(nameOf(actor)), spell: escape(spell.name) })) + html);
  }
}

const auraSave = (actor, extra = {}) => ({ testAttributes: { aur: true, ...extra }, testSkills: [], getSkillLevel: key => skillLevel(actor, key), fromSpell: true });

/** One d20 save with the chosen mode. */
async function rollSave(actor, bonus, dc, mode, label) {
  const { roll, criticalType } = await evaluateD20WithMode(`1d20 + ${bonus}`, actor.getRollData(), mode ?? 'neutral');
  const success = criticalType === 'success' || (criticalType !== 'failure' && roll.total >= dc);
  const html = line(`${escape(label)} (DC ${dc}): ${game.i18n.localize(success ? 'SKSK.Spell.Roll.Success' : 'SKSK.Spell.Roll.Failure')}`) + await roll.render();
  return { success, total: roll.total, html };
}

const saveBonus = (actor, attribute) => (actor.system.attributes?.[attribute]?.mod ?? 0)
  + (actor.system.saveBonusVsMagic ?? 0) + (actor.system.saveBonusAll ?? 0);

registerPendingSaveKind('soulTrap', {
  suggest: actor => recommendSaveMode(actor, auraSave(actor)),
  resolve: async (actor, { casterUuid, dc, name }, mode) => {
    const save = await rollSave(actor, saveBonus(actor, 'aur'), dc, mode, name);
    let html = save.html;
    if (save.success) html += line(L('SoulFree', { name: escape(nameOf(actor)) }));
    else {
      const data = { casterUuid, soulUuid: actor.uuid, soulName: actor.name };
      const caster = await fromUuid(casterUuid);
      if (caster) await onActor('demonSoulStone', caster, data, createSoulStone);
      html += line(L('SoulTrapped', { name: escape(nameOf(actor)) }));
    }
    return { html, done: true };
  },
});

async function createSoulStone({ casterUuid, soulUuid, soulName }) {
  const caster = await fromUuid(casterUuid);
  if (!caster) return;
  await caster.createEmbeddedDocuments('Item', [{
    name: L('SoulStone', { name: soulName }), type: 'item', img: 'icons/commodities/gems/gem-rounded-cushion-purple.webp',
    system: { weight: 1, quantity: 1 }, flags: { sksk: { soul: soulUuid } },
  }]);
}
registerGmRelayAction('demonSoulStone', createSoulStone);

/** The order of a Seelensklave: the enslaved may resist it. */
async function orderSoul(item) {
  const targets = targetedActors().filter(target => target.effects.some(effect => effect.origin === item.uuid));
  if (!targets.length) return ui.notifications.warn(L('NoSlave'));
  for (const target of targets) {
    const data = { actorUuid: target.uuid, itemUuid: item.uuid };
    await onActor('demonOrderSoul', target, data, offerOrderSave);
  }
}

async function offerOrderSave({ actorUuid, itemUuid }) {
  const actor = await fromUuid(actorUuid);
  const item = await fromUuid(itemUuid);
  if (!actor || !item?.actor) return;
  const dc = attributeValue(item.actor, 'wil');
  const html = await offerPendingSave(actor, 'soulOrder', { itemUuid, dc, name: item.name }, { label: L('OrderSave', { dc }) });
  await post(actor, line(L('Ordered', { name: escape(nameOf(actor)) })) + html);
}
registerGmRelayAction('demonOrderSoul', offerOrderSave);

registerPendingSaveKind('soulOrder', {
  suggest: actor => recommendSaveMode(actor, { ...auraSave(actor), testAttributes: { wil: true } }),
  resolve: async (actor, { itemUuid, dc, name }, mode) => {
    const save = await rollSave(actor, saveBonus(actor, 'wil'), dc, mode, name);
    let html = save.html;
    if (save.success) {
      // A living creature is freed from the Seelenfalle as well.
      const gone = actor.effects.filter(effect => effect.origin === itemUuid || effect.flags?.sksk?.soulTrap).map(effect => effect.id);
      if (gone.length) await actor.deleteEmbeddedDocuments('ActiveEffect', gone);
      html += line(L('OrderResisted', { name: escape(nameOf(actor)) }));
    } else html += line(L('OrderFollowed', { name: escape(nameOf(actor)) }));
    return { html, done: true };
  },
});

/* -------------------------------------------- */
/*  Seelenbrecher                               */
/* -------------------------------------------- */

const naturalModifiers = actor => Object.values(actor.system.attributes ?? {}).reduce((sum, entry) => sum + (entry?.baseMod ?? 0), 0);
const SOULLESS_PROOF = /drac|dämonenkönig|hohe[rn]? diera/i;

async function crushSoul(item) {
  const caster = item.actor;
  const [target] = targetedActors().filter(other => other !== caster);
  if (!caster || !target) return ui.notifications.warn(game.i18n.format('SKSK.Water.NeedTarget', { name: item.name }));
  const name = escape(nameOf(target));
  if (SOULLESS_PROOF.test(`${target.name} ${speciesNames(target)}`)) return post(caster, line(L('SoulImmune', { name })));
  const dc = naturalModifiers(target);
  const save = await rollSave(caster, caster.system.attributes?.wil?.mod ?? 0, dc, 'neutral', item.name);
  let html = save.html;
  if (!save.success) return post(caster, html + line(L('SoulHolds', { name })));
  const immortal = skillLevel(target, 'corpusImmortalis');
  if (immortal > 0) {
    const days = await new Roll(`1d100 - ${immortal * 8}`).evaluate();
    const total = Math.max(0, days.total);
    html += await days.render() + line(L('SoulShattered', { name, days: total, double: total * 2 }));
    return post(caster, html);
  }
  const demon = getActorCreatureCategories(target).has('demon');
  html += line(L(demon ? 'SoulDemon' : 'SoulDestroyed', { name }));
  await onActor('demonSoulGone', target, { actorUuid: target.uuid, demon, spell: item.name, img: item.img }, applySoulLoss);
  return post(caster, html);
}

async function applySoulLoss({ actorUuid, demon, spell, img }) {
  const actor = await fromUuid(actorUuid);
  if (!actor) return;
  const effect = demon
    ? {
      name: `${spell}: ${L('HalfLife')}`, img,
      system: { changes: [{ key: 'system.life.bonus', type: 'add', value: String(-Math.floor((actor.system.life?.max ?? 0) / 2)), phase: 'initial', priority: 20 }] },
      flags: { sksk: { restRecovery: { perHour: 1 } } },
    }
    : { name: `${spell}: ${L('Catatonic')}`, img, statuses: ['unconscious'] };
  await actor.createEmbeddedDocuments('ActiveEffect', [effect]);
}
registerGmRelayAction('demonSoulGone', applySoulLoss);

/* -------------------------------------------- */
/*  Dämonische Einsicht: the save afterwards    */
/* -------------------------------------------- */

/** The effect of the running insight, put on by the cast. */
export async function startInsight(item) {
  const actor = item.actor;
  const old = actor.effects.filter(effect => effect.flags?.sksk?.insight).map(effect => effect.id);
  if (old.length) await actor.deleteEmbeddedDocuments('ActiveEffect', old, { skskNoAftermath: true });
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: item.name, img: item.img, origin: item.uuid,
    flags: { sksk: { languages: ['daemonisch'], insight: { itemUuid: item.uuid, since: game.time.worldTime, dcs: item.system.rules.insightDcs } } },
  }]);
}

async function offerInsightSave(actor, insight, name) {
  const dc = durationDc(insight.dcs, game.time.worldTime - insight.since);
  const minutes = Math.floor((game.time.worldTime - insight.since) / 60);
  const html = await offerPendingSave(actor, 'insight', { dc, name }, { label: L('InsightSave', { dc }) });
  await post(actor, line(L('InsightEnds', { name: escape(actor.name), minutes })) + html);
}

registerPendingSaveKind('insight', {
  suggest: actor => recommendSaveMode(actor, { ...auraSave(actor), testAttributes: { wil: true } }),
  resolve: async (actor, { dc, name }, mode) => {
    const save = await rollSave(actor, saveBonus(actor, 'wil'), dc, mode, name);
    let html = save.html;
    if (save.success) return { html: html + line(L('InsightSafe', { name: escape(actor.name) })), done: true };
    const difference = Math.max(1, dc - save.total);
    const { applyResolvedDamageEntries } = await import('./damageApplication.mjs');
    const { lines } = await applyResolvedDamageEntries(actor, null, [{ damageType: 'mental', amount: difference * 3 }], null, null, 0, { noSpecials: true, noMitigation: true, attackKind: 'spell' });
    html += lines.filter(Boolean).join('');
    await actor.createEmbeddedDocuments('ActiveEffect', [{
      name: `${name}: ${L('WilLoss', { amount: difference })}`, img: 'icons/svg/downgrade.svg',
      system: { changes: [{ key: 'system.attributeBonuses.wil.base', type: 'add', value: String(-difference), phase: 'initial', priority: 20 }] },
      flags: { sksk: { restRecovery: { step: 1, tier: 'genesung' } } },
    }]);
    html += line(L('WilLost', { name: escape(actor.name), amount: difference }));
    if (attributeValue(actor, 'wil') <= 0) html += line(`<strong>${L('InsightDeath', { name: escape(actor.name) })}</strong>`);
    return { html, done: true };
  },
});

/* -------------------------------------------- */
/*  Dämonische Infusion                         */
/* -------------------------------------------- */

const INFUSION_ROUNDS = 600;
const CORRUPTING_SECONDS = 600;

async function applyInfusion({ itemUuid, targetUuid, mana }) {
  const item = await fromUuid(itemUuid);
  const target = await fromUuid(targetUuid);
  const caster = item?.actor;
  if (!item || !target || !caster) return;
  const life = skillLevel(caster, 'life');
  const barrier = mana >= 150 ? life * 10 : 0;
  const held = [...item.effects].filter(effect => tierHolds(effect.flags?.sksk?.tier, mana));
  const changes = held.flatMap(effect => (effect.system?.changes ?? effect.changes ?? []).map(({ key, value }) => ({ key, value })));
  if (mana >= 240 && barrier) changes.push({ key: 'system.barrierTurnStart', value: String(barrier) });
  let html = await applyOngoing(target, {
    name: item.name, label: `${mana} Mana`, img: item.img, spellUuid: item.uuid, casterUuid: caster.uuid, entries: [], statuses: [], save: null,
    repeatSave: 'none', timing: 'turnStart', remaining: INFUSION_ROUNDS, group: 'demonInfusion', changes,
    corruptAt: game.time.worldTime + CORRUPTING_SECONDS,
  });
  if (barrier) await grantBarrier(target, { amount: barrier, name: item.name, origin: item.uuid, duration: { value: 1, units: 'hours' } });
  const vision = darkvisionMetres(target.system.attributes?.per?.mod ?? 0, skillLevel(target, 'observation'));
  html += line(L('Darkvision', { name: escape(target.name), metres: vision }));
  if (barrier) html += line(L('Barrier', { name: escape(target.name), amount: barrier }));
  await post(target, html);
}
registerGmRelayAction('demonInfusion', applyInfusion);

async function infuse(data) {
  const item = await fromUuid(data.itemUuid);
  const caster = item?.actor;
  if (!caster?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const target = targetedActors()[0] ?? caster;
  if (target !== caster) {
    const willing = await foundry.applications.api.DialogV2.wait({
      window: { title: item.name },
      content: `<p>${L('WillingPrompt', { name: escape(target.name) })}</p>`,
      buttons: [{ action: 'yes', label: L('Willing') }, { action: 'no', label: L('Unwilling') }],
      rejectClose: false,
    });
    if (!willing) return;
    if (willing === 'no') {
      const dc = 10 + skillLevel(caster, 'life');
      const request = { actorUuid: target.uuid, itemUuid: item.uuid, mana: data.mana, dc };
      return onActor('demonUnwilling', target, request, offerInfusionSave);
    }
  }
  await onActor('demonInfusion', target, { itemUuid: item.uuid, targetUuid: target.uuid, mana: data.mana }, applyInfusion);
}

async function offerInfusionSave({ actorUuid, itemUuid, mana, dc }) {
  const actor = await fromUuid(actorUuid);
  if (!actor) return;
  const html = await offerPendingSave(actor, 'infusion', { itemUuid, mana, dc }, { label: L('InfusionSave', { dc }) });
  await post(actor, html);
}
registerGmRelayAction('demonUnwilling', offerInfusionSave);

registerPendingSaveKind('infusion', {
  suggest: actor => recommendSaveMode(actor, auraSave(actor)),
  resolve: async (actor, { itemUuid, mana, dc }, mode) => {
    const save = await rollSave(actor, saveBonus(actor, 'aur'), dc, mode, L('Infusion'));
    if (!save.success) await applyInfusion({ itemUuid, targetUuid: actor.uuid, mana });
    return { html: save.html, done: true };
  },
});

/** Ten minutes under the Infusion start corruption. */
async function checkInfusions(actor) {
  for (const effect of actor.effects) {
    const data = getOngoing(effect);
    if (!data?.corruptAt || data.corruptAt > game.time.worldTime) continue;
    await effect.update({ 'flags.sksk.ongoing.corruptAt': 0 });
    await startCorruption(actor, data.name);
  }
}

/* -------------------------------------------- */
/*  Dämonisches Adrenalin                       */
/* -------------------------------------------- */

/** The cast grants the extra turn: full AP now, what the caster had before comes back afterwards. */
export async function startExtraTurn(item) {
  const actor = item.actor;
  const points = actor.system.actionPoints;
  await actor.setFlag('sksk', 'extraTurn', { previous: points.value, full: points.max, itemUuid: item.uuid });
  await actor.update({ 'system.actionPoints.value': points.max });
  return line(L('ExtraTurn', { name: escape(actor.name), ap: points.max })) + button({ kind: 'endTurn', actorUuid: actor.uuid }, L('EndExtraTurn'));
}

async function endExtraTurn({ actorUuid }) {
  const actor = await fromUuid(actorUuid);
  if (!actor?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const turn = actor.getFlag('sksk', 'extraTurn');
  if (!turn) return ui.notifications.warn(L('NoExtraTurn'));
  const item = await fromUuid(turn.itemUuid);
  const used = turn.full - actor.system.actionPoints.value;
  const charges = actor.system.adrenalinCharges?.value ?? 0;
  const cost = extraTurnCost(used, charges, item?.system.rules?.extraTurnMana ?? 5);
  await actor.unsetFlag('sksk', 'extraTurn');
  await actor.update({
    'system.actionPoints.value': turn.previous,
    'system.adrenalinCharges.value': charges - cost.points,
    'system.mana.value': Math.max(0, (actor.system.mana?.value ?? 0) - cost.mana),
  });
  if (cost.life > 0) await addStatusInstance(actor, 'maxLifeDamage', cost.life);
  let html = line(L('ExtraTurnPaid', { name: escape(actor.name), points: cost.points, mana: cost.mana, life: cost.life }));
  if (cost.short) html += line(`<em>${L('ExtraTurnShort', { points: cost.points })}</em>`);
  await post(actor, html);
}

/* -------------------------------------------- */
/*  Countdown (Dämonische Korruption)           */
/* -------------------------------------------- */

const delayButtons = (effect, countdown) => parseDelays(countdown.delays)
  .map(delay => button({ kind: 'delay', effectUuid: effect.uuid, days: delay.days }, L('Delay', { label: escape(delay.label), days: delay.days }))).join('');

async function startCountdown(effect) {
  const countdown = effect.flags.sksk.countdown;
  if (countdown.until || !(countdown.days > 0)) return;
  await effect.update({ 'flags.sksk.countdown.until': game.time.worldTime + countdown.days * DAY });
  await post(effect.parent, line(L('Countdown', { name: escape(effect.parent.name), effect: escape(effect.name), days: countdown.days })) + delayButtons(effect, countdown));
}

async function delayCountdown({ effectUuid, days }) {
  const effect = await fromUuid(effectUuid);
  const countdown = effect?.flags?.sksk?.countdown;
  if (!countdown?.until || countdown.done) return ui.notifications.warn(L('CountdownOver'));
  if (!effect.parent.isOwner) {
    if (!requestGmAction('demonDelay', { effectUuid, days })) ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
    return;
  }
  const until = countdown.until + days * DAY;
  await effect.update({ 'flags.sksk.countdown.until': until });
  await post(effect.parent, line(L('Delayed', { effect: escape(effect.name), days, left: Math.ceil((until - game.time.worldTime) / DAY) })));
}
registerGmRelayAction('demonDelay', delayCountdown);

async function checkCountdowns(actor) {
  for (const effect of actor.effects) {
    const countdown = effect.flags?.sksk?.countdown;
    if (!countdown?.until || countdown.done || countdown.until > game.time.worldTime) continue;
    await effect.update({ 'flags.sksk.countdown.done': true });
    await post(actor, line(`<strong>${L('CountdownDone', { name: escape(actor.name), effect: escape(effect.name) })}</strong>`));
  }
}

/* -------------------------------------------- */
/*  Dämonische Domäne                           */
/* -------------------------------------------- */

const rankOf = id => DOMAIN_RANKS.find(rank => rank.id === id) ?? DOMAIN_RANKS[0];
const rankName = id => L(`Rank.${id}`);

/**
 * The rank the domain is cast with: it sets radius, Unterhalt and what it does. Demon blood without being a demon
 * counts as a lesser demon.
 * @return {Promise<{html: string}|null>}   null if the dialog was closed.
 */
export async function chooseDomainRank(item) {
  const actor = item.actor;
  const demon = getActorCreatureCategories(actor).has('demon');
  const ranks = demon ? DOMAIN_RANKS : DOMAIN_RANKS.slice(0, 1);
  const options = ranks.map(rank => `<option value="${rank.id}">${escape(rankName(rank.id))} (${rank.radius} m, ${rank.upkeep} Mana)</option>`).join('');
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: item.name },
    content: `<div class="form-group"><label>${L('DomainRank')}</label><select name="rank" autofocus>${options}</select></div>`,
    ok: { callback: (event, ok) => ok.form.elements.rank.value },
    rejectClose: false,
  });
  if (!picked) return null;
  await item.update({ 'system.variableUpkeepPaid': rankOf(picked).upkeep });
  await item.setFlag('sksk', 'domainRank', picked);
  return { html: line(L('DomainCast', { rank: rankName(picked), radius: rankOf(picked).radius, upkeep: rankOf(picked).upkeep })) };
}

/** Put the domain around its caster: the targeted creatures stay out of it. */
async function unfoldDomain(item) {
  const actor = item.actor;
  const token = tokenOf(actor);
  if (!token) return ui.notifications.warn(L('NoToken'));
  const rank = rankOf(item.getFlag('sksk', 'domainRank'));
  const max = Math.max(0, (actor.system.attributes?.wil?.mod ?? 0) + levelOf(actor));
  const targets = targetedActors().filter(target => target !== actor);
  const excluded = targets.slice(0, max);
  const effect = [...item.effects].find(entry => entry.flags?.sksk?.domainRank === rank.id);
  const dc = attributeValue(actor, 'wil') + skillLevel(actor, 'magicControl');
  const [{ buildOngoingPayloads }, { sendArea }] = await Promise.all([import('./ongoing.mjs'), import('./spellArea.mjs')]);
  const payloads = buildOngoingPayloads(item, { damages: item.system.damages }).map(payload => ({ ...payload.data, failEffectId: effect?.id ?? '' }));
  const scene = token.parent;
  const size = token.parent.grid.size;
  const radius = rank.radius * size / (scene.grid.distance * metresPerUnit(scene.grid.units));
  // An old domain of this caster gives way to the new one.
  await sendArea({
    sceneId: scene.id, attachment: token.id, selfAura: true, itemUuid: item.uuid, payloads, area: null,
    region: { shapes: [{ type: 'circle', x: token.x + token.width * size / 2, y: token.y + token.height * size / 2, radius }], color: '#3b0a45' },
    extra: { concentration: true, domain: { dc, rank: rank.id }, excluded: excluded.map(target => target.uuid) },
  });
  // Greater demons and nobles send an attack on them back as Aether damage.
  const old = actor.effects.filter(entry => entry.flags?.sksk?.domainReflect).map(entry => entry.id);
  if (old.length) await actor.deleteEmbeddedDocuments('ActiveEffect', old);
  if (rank.reflect) {
    await actor.createEmbeddedDocuments('ActiveEffect', [{ name: `${item.name}: ${L('Reflect')}`, img: item.img, origin: item.uuid, flags: { sksk: { domainReflect: true } } }]);
  }
  let html = line(L('DomainStands', { name: escape(actor.name), rank: rankName(rank.id), radius: rank.radius }));
  if (excluded.length) html += line(L('DomainExcluded', { names: escape(excluded.map(nameOf).join(', ')), max }));
  await post(actor, html);
}

/** The end of the turn of a creature in a domain: a save, or Mana as high as its DC, keeps it off for a round. */
export async function domainOffer(actor, { sceneId, regionId, group, dc, name }) {
  const data = { sceneId, regionId, group, dc, name };
  const choice = foundry.utils.randomID();
  const save = await offerPendingSave(actor, 'domainSave', data, { label: L('DomainSave', { dc }), group: choice });
  const pay = (actor.system.mana?.value ?? 0) >= dc
    ? await offerPendingSave(actor, 'domainPay', data, { label: L('DomainPay', { mana: dc }), group: choice }) : '';
  return line(`<strong>${escape(name)}</strong>`) + save + pay;
}

async function freeFromDomain({ actorUuid, sceneId, regionId, group }) {
  const actor = await fromUuid(actorUuid);
  const region = game.scenes.get(sceneId)?.regions.get(regionId);
  if (!actor || !region) return;
  const token = game.scenes.get(sceneId).tokens.find(other => other.actor?.uuid === actorUuid);
  if (token) await region.setFlag('sksk', `area.freed.${token.id}`, (game.combat?.round ?? 0) + 1);
  const { releaseHeld } = await import('./ongoing.mjs');
  await releaseHeld(actor, group);
}
registerGmRelayAction('demonFree', freeFromDomain);

async function leaveDomain(actor, data) {
  const request = { actorUuid: actor.uuid, ...data };
  if (game.user.isGM) await freeFromDomain(request);
  else requestGmAction('demonFree', request);
  return line(L('DomainFreed', { name: escape(nameOf(actor)) }));
}

registerPendingSaveKind('domainSave', {
  suggest: actor => recommendSaveMode(actor, auraSave(actor)),
  resolve: async (actor, data, mode) => {
    // Nobody chose: the creature does not try.
    if (mode === null) return { html: '', done: true };
    const bonus = saveBonus(actor, 'aur') + (actor.system.attributes?.con?.mod ?? 0);
    const save = await rollSave(actor, bonus, data.dc, mode, data.name);
    return { html: save.html + (save.success ? await leaveDomain(actor, data) : ''), done: true };
  },
});

registerPendingSaveKind('domainPay', {
  noMode: true,
  suggest: () => null,
  resolve: async (actor, data, mode) => {
    if (mode === null) return { html: '', done: true };
    const mana = actor.system.mana?.value ?? 0;
    if (mana < data.dc) return { html: line(game.i18n.localize('SKSK.Demon.NoMana')), done: true };
    await actor.update({ 'system.mana.value': mana - data.dc });
    return { html: line(L('DomainPaid', { name: escape(nameOf(actor)), mana: data.dc })) + await leaveDomain(actor, data), done: true };
  },
});

// An attack on a creature with a greater domain comes back as Aether damage.
onSpellEvent('damaged', async ({ defender, attacker, amount, lines }) => {
  if (!attacker || attacker === defender || !(amount > 0) || !defender.effects.some(effect => effect.flags?.sksk?.domainReflect)) return;
  const { applyResolvedDamageEntries } = await import('./damageApplication.mjs');
  const result = await applyResolvedDamageEntries(attacker, null, [{ damageType: 'aether', amount }], null, null, 0, { noSpecials: true, noMitigation: true, attackKind: 'spell' });
  lines.push(line(L('Reflected', { name: escape(nameOf(attacker)), amount })), ...result.lines.filter(Boolean));
});

/* -------------------------------------------- */
/*  Cards and hooks                             */
/* -------------------------------------------- */

/** The buttons a demon spell puts on its card. */
export function renderDemonButtons(item, { mana = 0 } = {}) {
  const rules = item.system.rules ?? {};
  const data = { itemUuid: item.uuid };
  let html = '';
  if (rules.soulCommand) html += button({ ...data, kind: 'order' }, L('OrderButton'));
  if (rules.soulCrush) html += button({ ...data, kind: 'crush' }, L('CrushButton'));
  if (rules.infusion) html += button({ ...data, kind: 'infuse', mana }, L('InfuseButton', { mana }));
  if (rules.insightDcs) html += button({ ...data, kind: 'endInsight' }, L('EndInsight'));
  if (rules.domain) html += button({ ...data, kind: 'domain' }, L('DomainButton'));
  return html;
}

async function endInsight(itemUuid) {
  const item = await fromUuid(itemUuid);
  const actor = item?.actor;
  if (!actor?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const effects = actor.effects.filter(effect => effect.flags?.sksk?.insight?.itemUuid === itemUuid).map(effect => effect.id);
  if (!effects.length) return ui.notifications.warn(L('NoInsight'));
  if (item.system.sustaining) {
    const { setSpellSustaining } = await import('./spell-rolls.mjs');
    await setSpellSustaining(item, false);
    return;
  }
  await actor.deleteEmbeddedDocuments('ActiveEffect', effects);
}

export async function demonFromChat(element) {
  const data = JSON.parse(decodeURIComponent(element.dataset.demon));
  if (data.kind === 'delay') return delayCountdown(data);
  if (data.kind === 'endTurn') return endExtraTurn(data);
  if (data.kind === 'endInsight') return endInsight(data.itemUuid);
  if (data.kind === 'infuse') return infuse(data);
  const item = await fromUuid(data.itemUuid);
  if (!item?.actor?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  if (data.kind === 'order') return orderSoul(item);
  if (data.kind === 'crush') return crushSoul(item);
  if (data.kind === 'domain') return unfoldDomain(item);
}

const isActiveGm = () => game.user.id === game.users.activeGM?.id;

export function registerDemonHooks() {
  Hooks.on('createActiveEffect', async (effect) => {
    if (!isActiveGm() || effect.parent?.documentName !== 'Actor') return;
    if (effect.statuses.has('dead')) await offerSoulSave(effect.parent);
    if (effect.flags?.sksk?.countdown) await startCountdown(effect);
  });
  Hooks.on('deleteActiveEffect', async (effect, options) => {
    if (!isActiveGm() || options.skskNoAftermath) return;
    const insight = effect.flags?.sksk?.insight;
    if (insight && effect.parent) await offerInsightSave(effect.parent, insight, effect.name);
    // The Infusion ends before its ten minutes are checked: what it lasted still counts.
    const data = effect.flags?.sksk?.ongoing;
    if (data?.corruptAt && data.corruptAt <= game.time.worldTime && effect.parent) await startCorruption(effect.parent, data.name);
  });
  // Einsicht kept up by its Unterhalt ends when that stops.
  Hooks.on('updateItem', async (item, changes) => {
    if (!isActiveGm() || foundry.utils.getProperty(changes, 'system.sustaining') !== false || !item.actor) return;
    const effects = item.actor.effects.filter(effect => effect.flags?.sksk?.insight?.itemUuid === item.uuid).map(effect => effect.id);
    if (effects.length) await item.actor.deleteEmbeddedDocuments('ActiveEffect', effects);
  });
  Hooks.on('updateWorldTime', async () => {
    if (!isActiveGm()) return;
    for (const actor of getActorsInPlay()) {
      await checkInfusions(actor);
      await checkCountdowns(actor);
      // Without Unterhalt the insight lasts one minute.
      for (const effect of actor.effects.filter(other => other.flags?.sksk?.insight)) {
        const insight = effect.flags.sksk.insight;
        const item = await fromUuid(insight.itemUuid);
        if (game.time.worldTime - insight.since >= 60 && !item?.system.sustaining) await effect.delete();
      }
    }
  });
}
