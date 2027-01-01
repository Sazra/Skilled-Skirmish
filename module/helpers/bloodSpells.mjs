/**
 * Blutmagie: what its spells do beside damage, statuses and effects. The numbers are in bloodRules.mjs, which spells do
 * what is data (data/spell.mjs#rules, the flags of their effects).
 */
import {
  addictionAfter, addictionStage, autophagy, bloodBinding, draconicLockRounds, isBloodlessCreature, lifeblood,
  manaSiphon, marginSteps, spilledMana, tappedLife, woundSteps,
} from './bloodRules.mjs';
import {
  applyLifeChange, getStatusStacks, setStatusStacks, increaseStatusStacks, addStatusInstance, getStatusInstancesTotal, isCombatActive,
  isActorsOwnTurn,
} from './statusEffects.mjs';
import { cappedMana, gainedMana, manaCostWith } from './deathRules.mjs';
import { findResource, changeResource } from './resourceUse.mjs';
import { applyLongevityDelta } from './longevity.mjs';
import { applyWounds } from './wounds.mjs';
import { getActorCreatureCategories } from './weaponProperties.mjs';
import { applyElementalDefense } from './defense.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { getActorToken, measureTokenDistance } from './tokenDistance.mjs';
import { applyResolvedDamageEntries, applySpellEffectGroup } from './damageApplication.mjs';
import { resolveAndRollSavingThrow, rollSpellItem } from './spell-rolls.mjs';
import { chooseGenericRollMode } from './criticalRolls.mjs';
import { recommendSaveMode } from './rollRecommendation.mjs';
import { getActorSkillLevel } from './skills.mjs';
import { computeSpellManaCost, getSpellSchool } from './spells.mjs';
import { hasEffect } from './bloodlines.mjs';
import { postActionChatCard } from './actions.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.Blood.${key}`, data) : game.i18n.localize(`SKSK.Blood.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;
const button = (action, data, label) => `<div class="sksk-roll-line"><button type="button" class="sksk-roll-save" data-action="${action}" data-blood="${encodeURIComponent(JSON.stringify(data))}">${label}</button></div>`;
const decode = element => JSON.parse(decodeURIComponent(element.dataset.blood));
const post = (actor, title, html) => postActionChatCard(actor, title, null, 0, html);
const warn = (key, data) => { ui.notifications.warn(L(key, data)); return null; };

const attributeMod = (actor, key) => Number(actor?.system.attributes?.[key]?.mod) || 0;
const targetedActors = () => [...(game.user.targets ?? [])].map(token => token.actor).filter(Boolean);

const actorsInPlay = () => {
  const actors = new Map(game.actors.contents.map(actor => [actor.uuid, actor]));
  for (const scene of game.scenes) for (const token of scene.tokens) if (token.actor) actors.set(token.actor.uuid, token.actor);
  return [...actors.values()];
};

const ask = (title, content, read) => foundry.applications.api.DialogV2.prompt({
  window: { title },
  content,
  ok: { label: game.i18n.localize('SKSK.TalentChoice.Confirm'), callback: (event, ok) => read(ok.form.elements) },
  rejectClose: false,
});
const field = (label, input) => `<div class="form-group"><label>${label}</label>${input}</div>`;
const numberInput = (name, value = 0) => `<input type="number" name="${name}" value="${value}" min="0" step="1" />`;
const checkbox = name => `<input type="checkbox" name="${name}" />`;
const select = (name, options) => `<select name="${name}">${options.map(([value, label]) => `<option value="${escape(value)}">${escape(label)}</option>`).join('')}</select>`;
const count = value => Math.max(0, Math.floor(Number(value) || 0));

/** Run what writes on other creatures where that is allowed: here for a GM, else on the GM's client. */
function asGm(action, data, handler) {
  if (game.user.isGM) return handler(data);
  if (!requestGmAction(action, data)) ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  return '';
}

/* -------------------------------------------- */
/*  Blood and Blutpunkte                        */
/* -------------------------------------------- */

export const isBloodless = actor => isBloodlessCreature(getActorCreatureCategories(actor), actor?.system.bloodless);

const bloodPoints = actor => findResource(actor, 'BP');

/** Blutpunkte for who can collect them; the line for the chat, or ''. */
export async function gainBlood(actor, amount) {
  const value = count(amount);
  if (!value || !actor || !bloodPoints(actor)) return '';
  if (!actor.isOwner) {
    requestGmAction('bloodGain', { actorUuid: actor.uuid, amount: value });
    return line(L('PointsRelayed', { name: escape(actor.name), amount: value }));
  }
  const result = await changeResource(actor, 'BP', value);
  return line(L('Points', { name: escape(actor.name), amount: result.to - result.from, total: result.to }));
}
registerGmRelayAction('bloodGain', async ({ actorUuid, amount }) => gainBlood(await fromUuid(actorUuid), amount));

async function gainMana(actor, amount) {
  const pool = actor.system.mana;
  const value = cappedMana(pool, gainedMana(actor, amount));
  if (value !== pool.value) await actor.update({ 'system.mana.value': value });
  return value - pool.value;
}

/* -------------------------------------------- */
/*  What is asked before a cast is paid         */
/* -------------------------------------------- */

const ownLines = actor => actor.items.filter(item => item.type === 'bloodline' && hasEffect(item.system.share));

const generationLabel = generation => (generation === 1 ? L('Progenitor') : generation > 0 ? L('Generation', { generation }) : L('GenerationUnknown'));

async function askLife(item, actor) {
  const life = actor.system.life.value;
  if (life <= 1) return warn('NoLife');
  const modes = [['mana', L('ToMana')], ...(bloodPoints(actor) ? [['bp', L('ToPoints')]] : [])];
  return ask(item.name, field(L('LifeAmount', { max: life - 1 }), numberInput('amount')) + field(L('Into'), select('mode', modes)),
    form => (count(form.amount.value) ? { amount: count(form.amount.value), mode: form.mode.value } : null));
}

async function askAutophagy(item, actor) {
  const points = bloodPoints(actor);
  const content = field(L('Days'), numberInput('days')) + (points ? field(L('DaysByPoints'), checkbox('daysByBp'))
    + field(L('ManaByPoints'), checkbox('manaByBp')) + field(L('OnlyPoints', { resource: points.value }), numberInput('only')) : '');
  const answer = await ask(item.name, content, form => ({
    days: count(form.days.value), daysByBp: !!form.daysByBp?.checked, manaByBp: !!form.manaByBp?.checked, only: count(form.only?.value),
  }));
  if (!answer || (!answer.days && !answer.only)) return null;
  const cost = answer.only || autophagy(answer).bp;
  if (cost && cost > (points?.value ?? 0)) return warn('NotEnoughPoints', { cost });
  // The Mana is what the cast costs; Blutpunkte take its place.
  return { ...answer, mana: answer.only || answer.manaByBp ? 0 : answer.days };
}

async function askLifeblood(item, actor) {
  const points = bloodPoints(actor);
  const amount = await ask(item.name, field(points ? L('LifebloodPoints', { resource: points.value }) : L('LifebloodDays'), numberInput('amount')),
    form => count(form.amount.value));
  if (!amount) return null;
  if (points && amount > points.value) return warn('NotEnoughPoints', { cost: amount });
  return { amount, byDays: !points };
}

async function askSpilled(item, actor) {
  const target = targetedActors().find(other => other !== actor);
  if (!target) return warn('NeedTarget', { name: item.name });
  if (isBloodless(target)) return warn('NoBlood', { name: target.name });
  // Blood that boils in the air cannot be used (Bluttoxizität).
  if (getStatusStacks(target, 'bloodToxicity') >= 1) return warn('BoilingBlood', { name: target.name });
  const modes = [['mana', L('ToMana')], ...(bloodPoints(actor) ? [['bp', L('ToPoints')]] : [])];
  return ask(item.name, field(L('SpilledAmount', { name: escape(target.name) }), numberInput('amount', target.getFlag('sksk', 'lastDamage') ?? 0))
    + field(L('Into'), select('mode', modes)),
    form => (count(form.amount.value) ? { amount: count(form.amount.value), mode: form.mode.value } : null));
}

const EXCHANGES = { life: askLife, autophagy: askAutophagy, lifeblood: askLifeblood, spilled: askSpilled };

async function askBinding(item, actor) {
  const lines = ownLines(actor);
  const sources = [
    ...lines.map(entry => [entry.id, `${entry.name} (${generationLabel(entry.system.generation)})`]),
    ['medium', L('Medium')],
  ];
  const answer = await ask(item.name, field(L('BloodFrom'), select('source', sources)) + field(L('MediumLine'), '<input type="text" name="lineName" />')
    + field(L('MediumGeneration'), numberInput('medium')),
    form => ({ source: form.source.value, lineName: form.lineName.value.trim(), medium: count(form.medium.value) }));
  if (!answer) return null;
  const own = lines.find(entry => entry.id === answer.source);
  const name = own?.name ?? answer.lineName;
  const target = targetedActors().find(other => other !== actor);
  const targetGeneration = target?.items.find(entry => entry.type === 'bloodline' && entry.name === name)?.system.generation ?? 0;
  const bound = bloodBinding({
    casterGeneration: own?.system.generation ?? 0, mediumGeneration: own ? null : answer.medium, targetGeneration,
  });
  if (!bound.allowed) return warn('BindProgenitor', { name: target?.name ?? '' });
  return { lineName: name, days: bound.days, manaFactor: bound.manaFactor };
}

async function askLineGift(item, actor) {
  const target = targetedActors().find(other => other !== actor);
  if (!target) return warn('NeedTarget', { name: item.name });
  if (isBloodless(target)) return warn('NoBlood', { name: target.name });
  const lines = ownLines(actor);
  if (!lines.length) return warn('NoLine');
  const answer = await ask(item.name, field(L('GiftLine'), select('line', lines.map(entry => [entry.id, entry.name])))
    + field(L('GiftShare', { name: escape(target.name) }), numberInput('share')),
    form => ({ lineId: form.line.value, share: count(form.share.value) }));
  if (!answer) return null;
  if (answer.share > (target.system.mana?.value ?? 0)) return warn('NotEnoughTargetMana', { name: target.name });
  return { lineId: answer.lineId, targetUuid: target.uuid, manaShare: answer.share };
}

const isDraken = actor => actor.items.some(entry => entry.type === 'species' && /drak/i.test(entry.name));

/** The creatures of an area spell: the targeted ones, else those within its reach of the caster (a scene's tokens). */
function areaActors(item, { allies = false } = {}) {
  const targeted = targetedActors();
  if (targeted.length) return targeted;
  const own = getActorToken(item.actor);
  if (!own) return [];
  const ranges = item.system.ranges ?? [];
  const radius = (ranges.find(range => ['radius', 'sphere'].includes(range.indicator)) ?? ranges[0])?.distance || 20;
  return canvas.tokens.placeables
    .filter(token => token.actor && !token.document.hidden && token !== own && measureTokenDistance(own, token) <= radius
      && (!allies || token.document.disposition === own.document.disposition))
    .map(token => token.actor);
}

async function askDragonBlood(item, actor) {
  const targets = [...new Map([actor, ...areaActors(item, { allies: true })].filter(other => !isBloodless(other)).map(other => [other.uuid, other])).values()];
  let lock = false;
  if (isDraken(actor)) {
    const medium = await foundry.applications.api.DialogV2.confirm({
      window: { title: item.name },
      content: `<p>${L('UseMedium', { count: targets.length, amount: Math.ceil(targets.length / 5) * 500, rounds: draconicLockRounds(targets.length) })}</p>`,
      rejectClose: false,
    });
    if (medium === null || medium === undefined) return null;
    lock = !medium;
  }
  return { targetUuids: targets.map(other => other.uuid), lock };
}

/**
 * Before a Blutmagie cast is paid: what it has to ask.
 * @return {Promise<object|null|undefined>}   undefined: nothing to ask; null: the cast is given up.
 */
export async function askBloodCast(item, actor) {
  const rules = item.system.rules ?? {};
  let asked;
  if (EXCHANGES[rules.bloodExchange]) asked = await EXCHANGES[rules.bloodExchange](item, actor);
  else if (rules.bloodBinding) asked = await askBinding(item, actor);
  else if (rules.lineGift) asked = await askLineGift(item, actor);
  else if (rules.dragonBlood) asked = await askDragonBlood(item, actor);
  else return undefined;
  if (!asked) return null;
  // The cast of a binding keeps what it found for the moment the effect is put on.
  if (rules.bloodBinding) await item.setFlag('sksk', 'binding', { days: asked.days });
  return asked;
}

/* -------------------------------------------- */
/*  What a paid cast does                       */
/* -------------------------------------------- */

async function runLife(item, actor, { amount, mode }) {
  const { life, gain } = tappedLife(amount, actor.system.life.value, mode);
  if (!life) return '';
  await applyLifeChange(actor, -life, { cost: true });
  let html = line(L('LifeGiven', { name: escape(actor.name), amount: life }));
  if (mode === 'bp') return html + await gainBlood(actor, gain);
  html += line(L('ManaGained', { name: escape(actor.name), amount: await gainMana(actor, gain) }));
  return html;
}

async function runAutophagy(item, actor, asked) {
  const conMod = attributeMod(actor, 'con');
  const health = getActorSkillLevel(actor, 'health');
  const result = asked.only
    ? { days: 0, bp: asked.only, heal: Math.floor(asked.only / 5) * Math.max(0, conMod + health) }
    : autophagy({ ...asked, conMod, health });
  let html = '';
  if (result.days) {
    if (actor.system.longevity?.initialized) {
      await applyLongevityDelta(actor, -result.days);
      html += line(L('DaysLost', { name: escape(actor.name), days: result.days }));
    } else html += line(L('DaysByHand', { name: escape(actor.name), days: result.days }));
  }
  if (result.bp) {
    await changeResource(actor, 'BP', -result.bp);
    html += line(L('PointsPaid', { amount: result.bp }));
  }
  if (result.heal) {
    const { lifeDelta } = await applyLifeChange(actor, result.heal);
    html += line(L('Healed', { name: escape(actor.name), amount: lifeDelta }));
  }
  return html;
}

async function runLifeblood(item, actor, { amount, byDays }) {
  let html = '';
  if (!byDays) {
    await changeResource(actor, 'BP', -amount);
    html += line(L('PointsPaid', { amount }));
  } else if (actor.system.longevity?.initialized) {
    await applyLongevityDelta(actor, -amount);
    html += line(L('DaysLost', { name: escape(actor.name), days: amount }));
  } else html += line(L('DaysByHand', { name: escape(actor.name), days: amount }));
  const { lifeDelta } = await applyLifeChange(actor, lifeblood(amount, byDays));
  return html + line(L('Healed', { name: escape(actor.name), amount: lifeDelta }));
}

async function runSpilled(item, actor, { amount, mode }) {
  if (mode === 'bp') return gainBlood(actor, Math.floor(amount * 1.5));
  const pool = actor.system.mana;
  const result = spilledMana(gainedMana(actor, amount), pool.value, pool.max);
  if (result.gained) await actor.update({ 'system.mana.value': result.value });
  let html = line(L('ManaGained', { name: escape(actor.name), amount: result.gained }));
  html += line(L('ContestHint'));
  if (result.dc) html += button('bloodSpillSave', { itemUuid: item.uuid, dc: result.dc }, L('SpillSave', { dc: result.dc }));
  return html;
}

const RUNS = { life: runLife, autophagy: runAutophagy, lifeblood: runLifeblood, spilled: runSpilled };

/** After the cast is paid: the card lines of what it does. */
export async function runBloodCast(item, actor, asked) {
  const rules = item.system.rules ?? {};
  let html = '';
  if (rules.bpPerBloodline > 0) html += await gainBlood(actor, rules.bpPerBloodline * ownLines(actor).length);
  if (rules.redCloud) html += line(L('CloudHint'));
  if (asked && RUNS[rules.bloodExchange]) html += await RUNS[rules.bloodExchange](item, actor, asked);
  if (asked && rules.bloodBinding) {
    html += line(asked.days === null ? L('BindPermanent') : L('BindDays', { days: asked.days }));
  }
  if (asked && rules.lineGift) html += await asGm('bloodLineGift', { casterUuid: actor.uuid, ...asked }, giveLine);
  if (asked && rules.dragonBlood) {
    html += await asGm('bloodSpread', { itemUuid: item.uuid, targetUuids: asked.targetUuids }, spread);
    if (asked.lock) html += await lockDraconic(item, actor, asked.targetUuids.length);
  }
  if (rules.burningBlood) {
    const targets = areaActors(item).filter(other => other !== actor && !isBloodless(other));
    html += targets.length
      ? await asGm('bloodSpread', { itemUuid: item.uuid, targetUuids: targets.map(other => other.uuid) }, spread)
      : line(L('NoTargets'));
  }
  if (rules.lineCurse) html += button('bloodKill', { itemUuid: item.uuid }, L('KillTargets'));
  if (rules.powerChain) html += chainsAtLimit(item, actor);
  return html;
}

/** Put the effects of a spell on several creatures (Drachenblut, Brennendes Blut). */
async function spread({ itemUuid, targetUuids }) {
  let html = '';
  for (const uuid of targetUuids) {
    const target = await fromUuid(uuid);
    if (target) html += await applySpellEffectGroup(itemUuid, 'unconditional', null, target);
  }
  return html;
}
registerGmRelayAction('bloodSpread', async data => {
  const html = await spread(data);
  const item = await fromUuid(data.itemUuid);
  if (html && item) await post(item.actor, item.name, html);
});

async function giveLine({ casterUuid, targetUuid, lineId }) {
  const caster = await fromUuid(casterUuid);
  const target = await fromUuid(targetUuid);
  const source = caster?.items.get(lineId);
  if (!source || !target) return '';
  let html = '';
  if (target.items.some(entry => entry.type === 'bloodline' && entry.name === source.name)) {
    html += line(L('HasLine', { name: escape(target.name), line: escape(source.name) }));
  } else {
    const data = source.toObject();
    delete data._id;
    data.system.share = 20;
    data.system.generation = source.system.generation > 0 ? source.system.generation + 1 : 0;
    await target.createEmbeddedDocuments('Item', [data]);
    html += line(L('LineGiven', { name: escape(target.name), line: escape(source.name) }));
  }
  await increaseStatusStacks(caster, 'exhaustion', 4);
  for (const actor of [caster, target]) html += await addToxicity(actor, 90);
  return html;
}
registerGmRelayAction('bloodLineGift', async data => {
  const html = await giveLine(data);
  const caster = await fromUuid(data.casterUuid);
  if (html && caster) await post(caster, L('LineTitle'), html);
});

/* -------------------------------------------- */
/*  Effects the spells put on                   */
/* -------------------------------------------- */

/**
 * Before an effect of a spell is created on a creature: what is only known now is written into it.
 * @param {Item} item   The spell.
 * @param {Actor} defender
 * @param {object} data   The effect to be created (changed in place).
 */
export function prepareBloodEffect(item, defender, data) {
  const flags = data.flags?.sksk;
  const caster = item.actor;
  if (!flags || !caster) return;
  if (flags.redCloud) {
    const rules = item.system.rules ?? {};
    flags.redCloud = {
      formula: Roll.replaceFormulaData(rules.redCloud || '3d6', caster.getRollData(), { missing: '0' }),
      type: rules.redCloudType || 'death', casterUuid: caster.uuid,
    };
  }
  if (flags.burningBlood) flags.burningBlood = { casterUuid: caster.uuid };
  if (flags.powerChain) flags.powerChain = { casterUuid: caster.uuid };
  if (flags.binding) {
    const days = item.getFlag?.('sksk', 'binding')?.days;
    data.duration = days ? { value: days * 86400, units: 'seconds' } : {};
  }
}

/** The effects with a flag of this kind on a creature. */
const flagged = (actor, key) => [...(actor?.effects ?? [])].filter(effect => effect.flags?.sksk?.[key] && !effect.disabled && !effect.duration?.expired);

/* -------------------------------------------- */
/*  Damage                                      */
/* -------------------------------------------- */

const NO_DAMAGE = ['barrier', 'manaRestore', 'manaLoss', 'kill', 'hitDice', 'negativeLife', 'life'];
const harms = entry => !NO_DAMAGE.includes(entry.damageType);

/**
 * What blood magic and Blood-rage do to the damage of a hit before anything takes it.
 * @param {Actor} defender
 * @param {Actor|null} attacker
 * @param {object[]} entries
 * @param {object} context
 * @param {number} context.woundValue   The Wound value of the defender before the hit.
 * @param {boolean} context.weaponHit   A hit with a weapon or Kampfkunst.
 * @return {{entries: object[], wounds: number}}   wounds: how many the hit inflicts on top.
 */
export function bloodDamage(defender, attacker, entries, { woundValue = 0, weaponHit = false } = {}) {
  const bloodless = isBloodless(defender);
  const vulnerable = Number(defender.system.bloodMagicVulnerability) || 0;
  let result = entries.filter(entry => !(bloodless && entry.needsBlood));
  result = result.filter(entry => !entry.onlyWounded || (entry.onlyWounded.wounded?.includes(defender.uuid)
    || (woundValue > 0 && !entry.onlyWounded.unwounded?.includes(defender.uuid))));
  result = result.map(entry => {
    let amount = entry.amount;
    if (entry.woundSteps) amount *= woundSteps(woundValue, entry.woundSteps);
    if (entry.woundBonus) {
      const { step, per, base, percent } = entry.woundBonus;
      amount = Math.floor((base + per * woundSteps(woundValue, step)) * percent / 100);
    }
    if (vulnerable && entry.school === 'blood' && harms(entry)) amount = Math.floor(amount * (100 + vulnerable) / 100);
    return amount === entry.amount ? entry : { ...entry, amount };
  });
  let wounds = 0;
  if (weaponHit && attacker && result.some(entry => harms(entry) && entry.amount > 0)) {
    wounds = count(attacker.system.weaponHitWounds);
    const bonus = count(attacker.system.woundTenDamage) * woundSteps(woundValue);
    if (bonus) {
      const first = result.findIndex(entry => harms(entry) && entry.amount > 0);
      result = result.map((entry, index) => (index === first ? { ...entry, amount: entry.amount + bonus } : entry));
    }
  }
  return { entries: result, wounds };
}

/**
 * Antikes Blut: asked when damage would arrive. As much Mana as the damage (after Resistances, before any Barrier)
 * turns it into healing; an instant death is answered with full Life and Mana and no statuses.
 * @return {Promise<string>}   The card lines if it was used, else ''.
 */
export async function offerBloodWard(defender, entries) {
  const spell = defender.items.find(item => item.type === 'spell' && item.system.rules?.bloodWard);
  if (!spell || !defender.isOwner || isBloodless(defender)) return '';
  const rp = spell.system.apCost ?? 0;
  if (!isCombatActive() || isActorsOwnTurn(defender) || (defender.system.reactionPoints?.value ?? 0) < rp) return '';
  const kill = entries.some(entry => entry.damageType === 'kill');
  const damage = Math.ceil(entries.filter(harms).reduce((sum, entry) => {
    const defended = applyElementalDefense(defender, entry.damageType, entry.amount);
    return sum + (defended.healing ? 0 : defended.amount ?? entry.amount);
  }, 0));
  if (damage <= 0 && !kill) return '';
  const price = computeSpellManaCost(spell.system, defender, 0, 0, [], damage).cost;
  if (price > (defender.system.mana?.value ?? 0)) return '';
  const answer = await ask(spell.name, `<p>${L('WardPrompt', { name: escape(defender.name), damage, mana: price, rp })}</p>`
    + field(L('InstantDeath'), `<input type="checkbox" name="death" ${kill ? 'checked' : ''} />`), form => ({ death: form.death.checked }));
  if (!answer) return '';
  // Only a cast that posted its card counts: a refused one answers with a notice.
  const cast = await rollSpellItem(spell, 0, 0, -1, [], damage);
  if (cast?.documentName !== 'ChatMessage') return '';
  if (answer.death) {
    const ids = defender.effects.filter(effect => effect.statuses.size).map(effect => effect.id);
    if (ids.length) await defender.deleteEmbeddedDocuments('ActiveEffect', ids);
    await defender.update({ 'system.life.value': defender.system.life.max, 'system.mana.value': Math.max(defender.system.mana.value, defender.system.mana.max) });
    return line(L('WardFull', { name: escape(defender.name) }));
  }
  const { lifeDelta } = await applyLifeChange(defender, damage);
  return line(L('WardHealed', { name: escape(defender.name), amount: lifeDelta }));
}

const isDead = actor => (actor.system.life?.value ?? 0) <= 0 && (actor.system.negativeLife?.value ?? 0) <= 0;

/** What follows once the damage has arrived: Beißende Wut drinks, a burning creature that died bursts. */
export async function bloodAfterDamage(defender, attacker, dealt, { wasDead = false } = {}) {
  const lines = [];
  const percent = Number(attacker?.system.lifeStealPercent) || 0;
  if (percent > 0 && dealt > 0 && attacker !== defender && attacker.isOwner && !getActorCreatureCategories(defender).has('object')) {
    const { lifeDelta } = await applyLifeChange(attacker, Math.floor(dealt * percent / 100));
    if (lifeDelta > 0) lines.push(line(L('Drinks', { name: escape(attacker.name), amount: lifeDelta })));
  }
  if (!wasDead && isDead(defender)) lines.push(burstButton(defender));
  return lines.filter(Boolean);
}

/* -------------------------------------------- */
/*  Rote Wolke                                  */
/* -------------------------------------------- */

/** A melee attack against the bearer of the cloud, whether it hits or not. */
export function redCloudStrike(attacker, defender) {
  if (!attacker || attacker === defender || !flagged(defender, 'redCloud').length) return;
  asGm('bloodCloud', { attackerUuid: attacker.uuid, defenderUuid: defender.uuid }, cloud);
}

async function cloud({ attackerUuid, defenderUuid }) {
  const attacker = await fromUuid(attackerUuid);
  const defender = await fromUuid(defenderUuid);
  if (!attacker || !defender) return '';
  for (const effect of flagged(defender, 'redCloud')) {
    const data = effect.flags.sksk.redCloud;
    const roll = await new Roll(data.formula).evaluate();
    const result = await applyResolvedDamageEntries(attacker, null, [{ damageType: data.type, amount: roll.total, school: 'blood' }], null);
    const lines = [line(L('CloudHits', { name: escape(attacker.name), amount: roll.total })), ...result.lines.filter(Boolean)];
    const caster = await fromUuid(data.casterUuid);
    if (caster && result.damageDealt > 0) {
      const { lifeDelta } = await applyLifeChange(caster, Math.floor(result.damageDealt / 2));
      lines.push(line(L('Healed', { name: escape(caster.name), amount: lifeDelta })), await gainBlood(caster, Math.floor(lifeDelta / 4)));
    }
    await postActionChatCard(defender, effect.name, roll, 0, lines.join(''));
  }
  return '';
}
registerGmRelayAction('bloodCloud', cloud);

/* -------------------------------------------- */
/*  Brennendes Blut                             */
/* -------------------------------------------- */

function burstButton(actor) {
  if (!flagged(actor, 'burningBlood').length) return '';
  return button('bloodBurst', { actorUuid: actor.uuid, amount: actor.system.life.max }, L('Burst', { name: escape(actor.name), amount: actor.system.life.max }));
}

/** The start of a burning creature's turn: Life is lost and Concentration breaks. */
export async function handleBurningBloodTurnStart(actor) {
  const none = { damage: 0, descriptionLines: [], extraSections: [] };
  const [effect] = flagged(actor, 'burningBlood');
  if (!effect) return none;
  const wasDead = isDead(actor);
  const descriptionLines = [];
  if (getStatusStacks(actor, 'concentration') > 0) {
    await setStatusStacks(actor, 'concentration', 0);
    descriptionLines.push(line(L('ConcentrationBroken', { name: escape(actor.name) })));
  }
  const loss = 5 * Math.max(0, attributeMod(actor, 'con'));
  let damage = 0;
  if (loss) {
    const { lifeDelta, negativeLifeDelta } = await applyLifeChange(actor, -loss);
    damage = Math.abs(lifeDelta) + Math.abs(negativeLifeDelta);
    descriptionLines.push(line(L('Burning', { name: escape(actor.name), amount: loss })));
  }
  if (!wasDead && isDead(actor)) descriptionLines.push(burstButton(actor));
  return { damage, descriptionLines, extraSections: [] };
}

export async function burstFromChat(element) {
  if (!game.user.isGM) return warn('GmOnly');
  const { actorUuid, amount } = decode(element);
  const actor = await fromUuid(actorUuid);
  const own = getActorToken(actor);
  if (!own) return warn('NoToken');
  const lines = [];
  for (const token of canvas.tokens.placeables) {
    if (token === own || !token.actor || token.document.hidden || measureTokenDistance(own, token) > 10) continue;
    const result = await applyResolvedDamageEntries(token.actor, null, [{ damageType: 'fire', amount }], null);
    lines.push(line(`<strong>${escape(token.actor.name)}</strong>`), ...result.lines.filter(Boolean));
  }
  await post(actor, L('BurstTitle'), lines.join('') || line(L('NoTargets')));
}

/* -------------------------------------------- */
/*  Bluttoxizität                               */
/* -------------------------------------------- */

/** One stage more; `period` days until a stage passes (half as long after a Linienweihe). */
export async function addToxicity(actor, period = 180) {
  const stage = Math.min(4, getStatusStacks(actor, 'bloodToxicity') + 1);
  await setStatusStacks(actor, 'bloodToxicity', stage);
  const effect = actor.effects.find(entry => entry.statuses.has('bloodToxicity'));
  await effect?.setFlag('sksk', 'toxicity', { period, days: 0 });
  return line(L('Toxicity', { name: escape(actor.name), stage }));
}

/** Stage 3: every time Life is gained, a Constitution save (DC 16) against 1d4 Constitution damage. */
export async function toxicityOnHeal(actor) {
  if (getStatusStacks(actor, 'bloodToxicity') !== 3) return;
  await post(actor, L('ToxicityTitle'), button('bloodToxicitySave', { actorUuid: actor.uuid }, L('ToxicitySave', { name: escape(actor.name) })));
}

export async function toxicitySaveFromChat(element) {
  const actor = await fromUuid(decode(element).actorUuid);
  if (!actor?.isOwner) return warn('NotYours');
  const mode = await chooseGenericRollMode(recommendSaveMode(actor, {
    testAttributes: { con: true }, getSkillLevel: key => getActorSkillLevel(actor, key),
  }), { allowFail: true });
  if (!mode) return;
  const roll = await new Roll(`1d20 + ${attributeMod(actor, 'con') + (actor.system.saveBonusAll ?? 0)}`).evaluate();
  const passed = mode !== 'fail' && roll.total >= 16;
  let html = line(L(passed ? 'SavePassed' : 'SaveFailed', { total: roll.total, dc: 16 }));
  if (!passed) {
    const damage = await new Roll('1d4').evaluate();
    html += await addConDamage(actor, damage.total);
  }
  await postActionChatCard(actor, L('ToxicityTitle'), roll, 0, html);
}

const conDamageEffect = actor => actor.effects.find(effect => effect.flags?.sksk?.conDamage);

async function setConDamage(actor, value, days = 0) {
  const effect = conDamageEffect(actor);
  if (value <= 0) return effect?.delete();
  const data = {
    name: L('ConDamage', { amount: value }), img: 'icons/svg/poison.svg', flags: { sksk: { conDamage: value, conDays: days } },
    system: { changes: [{ key: 'system.attributeBonuses.con.special', type: 'add', value: String(-value), phase: 'initial', priority: 20 }] },
  };
  if (effect) return effect.update(data);
  return actor.createEmbeddedDocuments('ActiveEffect', [data]);
}

async function addConDamage(actor, amount) {
  await setConDamage(actor, (conDamageEffect(actor)?.flags.sksk.conDamage ?? 0) + amount, conDamageEffect(actor)?.flags.sksk.conDays ?? 0);
  let html = line(L('ConDamaged', { name: escape(actor.name), amount }));
  if ((actor.system.attributes?.con?.value ?? 1) <= 0) {
    await actor.update({ 'system.life.value': 0, 'system.negativeLife.value': 0 });
    html += line(L('ConDeath', { name: escape(actor.name) }));
  }
  return html;
}

/** Stage 4: as much damage as the level, every round. */
export async function handleToxicityTurnStart(actor) {
  const none = { damage: 0, descriptionLines: [], extraSections: [] };
  if (getStatusStacks(actor, 'bloodToxicity') < 4) return none;
  const level = actor.system.resources?.level?.value ?? 1;
  const { lifeDelta, negativeLifeDelta } = await applyLifeChange(actor, -level);
  return { damage: Math.abs(lifeDelta) + Math.abs(negativeLifeDelta), descriptionLines: [line(L('ToxicityDamage', { name: escape(actor.name), amount: level }))], extraSections: [] };
}

/* -------------------------------------------- */
/*  Manavampirismus                             */
/* -------------------------------------------- */

const cravingEffect = actor => actor.effects.find(effect => effect.flags?.sksk?.craving !== undefined);

async function setCraving(actor, points) {
  const effect = cravingEffect(actor);
  if (points <= 0) return effect?.delete();
  const stage = addictionStage(points);
  const data = {
    name: `${L('Craving')} (${points}${stage ? `, ${L(`Craving_${stage}`)}` : ''})`, img: 'icons/svg/stoned.svg', flags: { sksk: { craving: points } },
  };
  if (effect) return effect.update(data);
  return actor.createEmbeddedDocuments('ActiveEffect', [data]);
}

/** After the save of Manavampirismus: what is drawn out of the target and into the caster. */
export function siphonMana(item, target, passed) {
  return asGm('bloodSiphon', { casterUuid: item.actor.uuid, targetUuid: target.uuid, passed, name: item.name }, siphon);
}

async function siphon({ casterUuid, targetUuid, passed }) {
  const caster = await fromUuid(casterUuid);
  const target = await fromUuid(targetUuid);
  if (!caster || !target) return '';
  const dice = Math.max(0, getActorSkillLevel(caster, 'blood') + attributeMod(caster, 'wil'));
  if (!dice) return '';
  const roll = await new Roll(`${dice}d10`).evaluate();
  const mana = target.system.mana;
  const taken = manaSiphon(roll.total, passed, mana.value, mana.max);
  await target.update({ 'system.mana.value': mana.value - taken.mana, 'system.mana.damage': (target.system.mana.damage ?? 0) + taken.max });
  let html = await roll.render() + line(L('Siphoned', { name: escape(target.name), mana: taken.mana, max: taken.max }));
  let craving = 0;
  if (taken.stability) {
    await target.update({ 'system.auraStability.bonus': (target._source.system.auraStability?.bonus ?? 0) - 1 });
    await caster.update({ 'system.mana.gained': (caster.system.mana.gained ?? 0) + 1 });
    craving += 10;
    html += line(L('StabilityTaken', { name: escape(target.name) }));
    if ((target.system.auraStability?.max ?? 1) <= 0) {
      await target.update({ 'system.life.value': 0, 'system.negativeLife.value': 0 });
      html += line(L('StabilityDeath', { name: escape(target.name) }));
    }
  }
  const gained = await gainMana(caster, taken.gained);
  html += line(L('ManaGained', { name: escape(caster.name), amount: gained }));
  craving += Math.floor(gained / 20);
  if (craving) {
    await setCraving(caster, (cravingEffect(caster)?.flags.sksk.craving ?? 0) + craving);
    html += line(L('CravingGained', { name: escape(caster.name), amount: craving }));
  }
  return html;
}
registerGmRelayAction('bloodSiphon', async data => {
  const html = await siphon(data);
  const caster = await fromUuid(data.casterUuid);
  if (html && caster) await post(caster, data.name, html);
});

/* -------------------------------------------- */
/*  Innblutstachel                              */
/* -------------------------------------------- */

/**
 * A save missed by so much brings more dice and more Wounds.
 * @return {Promise<{html: string, entry: object}|null>}
 */
export async function marginWounds(item, defender, dc, total) {
  const rules = item.system.rules ?? {};
  const steps = marginSteps(dc, total, rules.marginStep);
  if (!steps || !rules.marginDice || (rules.needsBlood && isBloodless(defender))) return null;
  const [die, faces] = String(rules.marginDice).split('d').map(Number);
  const roll = await new Roll(`${steps * die}d${faces}`).evaluate();
  const first = item.system.damages?.[0];
  let html = line(L('MarginWounds', { steps })) + await roll.render() + await applyWounds(defender, steps);
  html += await gainBlood(item.actor, (rules.bpPerWound ?? 0) * steps);
  return {
    html, entry: {
      damageType: first?.damageType ?? 'piercing', amount: roll.total, school: getSpellSchool(item.system), onSave: 'none',
      ...(item.system.ignoresBarrier ? { ignoresBarrier: true } : {}),
    },
  };
}

/* -------------------------------------------- */
/*  Fluch der Machtketten                       */
/* -------------------------------------------- */

const chainsOf = caster => actorsInPlay().filter(actor => actor.effects.some(effect => effect.flags?.sksk?.powerChain?.casterUuid === caster.uuid));

/** Casting with all links taken: everyone bound may try to get free. */
function chainsAtLimit(item, caster) {
  const linked = chainsOf(caster);
  if (!linked.length || linked.length < Math.max(0, attributeMod(caster, 'aur'))) return '';
  return line(L('ChainsFull')) + linked.map(actor => button('bloodChainRetry', { itemUuid: item.uuid, actorUuid: actor.uuid }, L('ChainRetry', { name: escape(actor.name) }))).join('');
}

/** A passed save against the chains: the caster takes 2d10 Aether damage and loses as much maximum Life. */
export function chainRecoil(item) {
  return asGm('bloodRecoil', { casterUuid: item.actor.uuid, name: item.name }, recoil);
}

async function recoil({ casterUuid }) {
  const caster = await fromUuid(casterUuid);
  if (!caster) return '';
  const roll = await new Roll('2d10').evaluate();
  const result = await applyResolvedDamageEntries(caster, null, [{ damageType: 'aether', amount: roll.total }], null);
  await addStatusInstance(caster, 'maxLifeDamage', roll.total);
  return await roll.render() + line(L('Recoil', { name: escape(caster.name), amount: roll.total })) + result.lines.filter(Boolean).join('');
}
registerGmRelayAction('bloodRecoil', async data => {
  const html = await recoil(data);
  const caster = await fromUuid(data.casterUuid);
  if (html && caster) await post(caster, data.name, html);
});

export async function chainRetryFromChat(element) {
  const { itemUuid, actorUuid } = decode(element);
  const item = await fromUuid(itemUuid);
  const actor = await fromUuid(actorUuid);
  if (!item || !actor?.isOwner) return warn('NotYours');
  const passed = await rollBloodSave(item, actor);
  if (passed === null || !passed.success) return passed && post(actor, item.name, passed.html);
  // The chain itself and the curse that came with it.
  const ids = actor.effects.filter(effect => effect.flags?.sksk?.powerChain?.casterUuid === item.actor.uuid
    || effect.flags?.sksk?.ongoing?.spellUuid === item.uuid).map(effect => effect.id);
  await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
  await post(actor, item.name, passed.html + line(L('ChainBroken', { name: escape(actor.name) })) + await chainRecoil(item));
}

/** The first saving throw of a spell for a creature, rolled here. */
async function rollBloodSave(item, actor, dcBonus = 0) {
  const save = item.system.savingThrows?.[0];
  if (!save) return null;
  const mode = await chooseGenericRollMode(recommendSaveMode(actor, {
    testAttributes: save.testAttributes, testSkills: save.testSkills, getSkillLevel: key => getActorSkillLevel(actor, key),
  }), { allowFail: true });
  if (!mode) return null;
  const result = await resolveAndRollSavingThrow(actor, item, save, 0, 0, mode, false, null, dcBonus);
  return {
    success: result.success,
    html: `${await result.roll.render()}${line(`${escape(result.saveLabel)} (${escape(result.best.label)}) ${game.i18n.localize('SKSK.Spell.Roll.Vs')} DC ${result.dc}: ${result.outcome}`)}`,
  };
}

/** Vergossenes Blut: too much Mana is a fight against Manavergiftung. */
export async function spillSaveFromChat(element) {
  const { itemUuid, dc } = decode(element);
  const item = await fromUuid(itemUuid);
  const actor = item?.actor;
  if (!actor?.isOwner) return warn('NotYours');
  const save = item.system.savingThrows?.[0];
  if (!save) return;
  const base = Number(save.baseValue) || 15;
  const result = await rollBloodSave(item, actor, dc - base);
  if (!result) return;
  let html = result.html;
  if (!result.success) html += await applySpellEffectGroup(item.uuid, 'save', 0, actor);
  await post(actor, item.name, html);
}

/** Who pays the Mana of a spell: the caster, or a creature in its chains (Mana first, the rest from its Life). */
export async function payByChain(caster, cost) {
  if (cost <= 0) return null;
  const linked = chainsOf(caster);
  if (!linked.length) return null;
  const choice = await ask(L('ChainTitle'), field(L('ChainPayer', { mana: cost }), select('payer', [['', L('Self')], ...linked.map(actor => [actor.uuid, actor.name])])),
    form => form.payer.value);
  if (!choice) return null;
  asGm('bloodChainPay', { targetUuid: choice, cost }, chainPay);
  return linked.find(actor => actor.uuid === choice)?.name ?? '';
}

async function chainPay({ targetUuid, cost }) {
  const target = await fromUuid(targetUuid);
  if (!target) return '';
  const pool = target.system.mana;
  const fromMana = Math.min(Math.max(0, pool.value), cost);
  if (fromMana) await target.update({ 'system.mana.value': pool.value - fromMana });
  if (cost > fromMana) await applyLifeChange(target, -(cost - fromMana), { cost: true });
  return '';
}
registerGmRelayAction('bloodChainPay', chainPay);

/** The part of a cost the target of a Linienweihe pays. */
export function payByTarget(targetUuid, cost) {
  asGm('bloodChainPay', { targetUuid, cost }, chainPay);
}

/* -------------------------------------------- */
/*  Drachenblut's price for a Draken            */
/* -------------------------------------------- */

const isDraconicSpell = item => item?.type === 'spell' && getSpellSchool(item.system) === 'drakomancy';

/** Whether a spell or a Blutlinie ability is closed to the creature for now. */
export function isDraconicLocked(actor, item) {
  if (!(Number(actor?.system.draconicLock) > 0)) return false;
  return isDraconicSpell(item) || (item?.type === 'bloodline' && item.system.exclusiveGroup === 'drakonisch');
}

async function lockDraconic(item, actor, targets) {
  const rounds = draconicLockRounds(targets);
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: L('Lock'), img: 'icons/svg/padlock.svg', origin: item.uuid, duration: { value: rounds + 1, units: 'rounds' },
    flags: { sksk: { draconicLock: true } },
    system: { changes: [{ key: 'system.draconicLock', type: 'add', value: '1', phase: 'initial', priority: 20 }] },
  }]);
  asGm('bloodPause', { casterUuid: actor.uuid, paused: true }, pauseDraconic);
  return line(L('Locked', { name: escape(actor.name), rounds }));
}

/** The effects of the draconic spells a caster keeps up rest while the lock holds (the upkeep goes on). */
async function pauseDraconic({ casterUuid, paused }) {
  for (const actor of actorsInPlay()) {
    for (const effect of [...actor.effects]) {
      if (paused) {
        if (effect.disabled || !effect.origin) continue;
        let source = null;
        try { source = await fromUuid(effect.origin); } catch { continue; }
        if (source?.actor?.uuid !== casterUuid || !isDraconicSpell(source) || !source.system.sustaining) continue;
        await effect.update({ disabled: true, 'flags.sksk.lockPaused': casterUuid });
      } else if (effect.flags?.sksk?.lockPaused === casterUuid) {
        await effect.update({ disabled: false, 'flags.sksk.lockPaused': null });
      }
    }
  }
}
registerGmRelayAction('bloodPause', pauseDraconic);

export function registerBloodHooks() {
  Hooks.on('deleteActiveEffect', effect => {
    if (game.user.id !== game.users.activeGM?.id || !effect.flags?.sksk?.draconicLock) return;
    if (effect.parent?.documentName === 'Actor') pauseDraconic({ casterUuid: effect.parent.uuid, paused: false });
  });
  // Halved maximum pools (Linienfluch): what is over the new maximum is gone.
  Hooks.on('createActiveEffect', (effect, options, userId) => {
    const actor = effect.parent;
    if (game.user.id !== userId || actor?.documentName !== 'Actor') return;
    if (effect.system?.changes?.some(change => change.key === 'system.maxPoolsHalved')) clampPools(actor);
  });
}

async function clampPools(actor) {
  const { life, mana } = actor.system;
  await actor.update({ 'system.life.value': Math.min(life.value, life.max), 'system.mana.value': Math.min(mana.value, mana.max) });
}

/** A lock that ran out at the start of the turn is taken off. */
export async function expireDraconicLock(actor) {
  const ids = actor.effects.filter(effect => effect.flags?.sksk?.draconicLock && effect.duration?.expired).map(effect => effect.id);
  if (ids.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
}

/* -------------------------------------------- */
/*  Linienfluch                                 */
/* -------------------------------------------- */

export async function killFromChat() {
  if (!game.user.isGM) return warn('GmOnly');
  const targets = targetedActors();
  if (!targets.length) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoDefender'));
  for (const actor of targets) {
    const result = await applyResolvedDamageEntries(actor, null, [{ damageType: 'kill', amount: 1 }], null);
    await post(actor, L('LineCurseTitle'), result.lines.filter(Boolean).join(''));
  }
}

/* -------------------------------------------- */
/*  Time passing                                */
/* -------------------------------------------- */

/** Days that went by (Calendaria): toxicity passes, Constitution and maximum Mana heal, the craving fades. */
export async function bloodDaysPassed(actor, days) {
  const toxic = actor.effects.find(effect => effect.statuses.has('bloodToxicity'));
  if (toxic) {
    const { period = 180, days: kept = 0 } = toxic.flags.sksk?.toxicity ?? {};
    const total = kept + days;
    const stage = Math.max(0, getStatusStacks(actor, 'bloodToxicity') - Math.floor(total / period));
    if (total >= period) await setStatusStacks(actor, 'bloodToxicity', stage);
    if (stage > 0) await actor.effects.find(effect => effect.statuses.has('bloodToxicity'))?.setFlag('sksk', 'toxicity', { period, days: total % period });
  }
  const damaged = conDamageEffect(actor);
  if (damaged) {
    const total = (damaged.flags.sksk.conDays ?? 0) + days;
    await setConDamage(actor, damaged.flags.sksk.conDamage - Math.floor(total / 7), total % 7);
  }
  const craving = cravingEffect(actor);
  if (craving) await setCraving(actor, addictionAfter(craving.flags.sksk.craving, attributeMod(actor, 'con'), attributeMod(actor, 'wil'), days));
  const damage = Number(actor.system.mana?.damage) || 0;
  if (damage > 0) {
    const total = (actor.getFlag('sksk', 'manaDamageDays') ?? 0) + days;
    await actor.update({ 'system.mana.damage': Math.max(0, damage - Math.floor(total / 6)), 'flags.sksk.manaDamageDays': total % 6 });
  }
}

export const bloodSpellActions = {
  bloodBurst: burstFromChat, bloodToxicitySave: toxicitySaveFromChat, bloodChainRetry: chainRetryFromChat,
  bloodSpillSave: spillSaveFromChat, bloodKill: killFromChat,
};

/** The Mana a spell of a fixed price costs after Manaverschwendung. */
export const bloodPrice = (actor, cost) => manaCostWith(actor?.system, cost);

/** The Wound value of a creature, for "per started 10". */
export const woundValue = actor => getStatusInstancesTotal(actor, 'wound');
