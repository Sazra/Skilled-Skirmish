/**
 * What a spell does that is neither damage nor a status it gives (data/spell.mjs#treatment and #createItems): curing
 * statuses and Wound damage, marks for later (Verschone die Sterbenden, Schutz gegen den Tod), bringing back the dead
 * and creating items. The cast card carries a button per effect.
 */
import { resolveClickDefender } from './damageApplication.mjs';
import { getStatusStacks, setStatusStacks, increaseStatusStacks, getStatusInstances, getStatusEffectDefinitions } from './statusEffects.mjs';
import { isDeadCreature } from './specialRules.mjs';
import { computePassiveManaRegenPerSegment } from './rest.mjs';
import { evaluateResourceFormula } from './resourceDefinitions.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { planCure, parseList, healCap, tierFormula } from './spellRules.mjs';
import { cauterizeWounds, woundValueOf } from './fireSpells.mjs';

const DAY = 86400;

const L = (key, data) => data ? game.i18n.format(`SKSK.Treatment.${key}`, data) : game.i18n.localize(`SKSK.Treatment.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;
const statusName = id => getStatusEffectDefinitions().find(def => def.id === id)?.name ?? id;
const encode = data => encodeURIComponent(JSON.stringify(data));

/* -------------------------------------------- */
/*  Computed Mana costs                         */
/* -------------------------------------------- */

/**
 * The Mana (and Unterhalt) of a "?" spell that is worked out from a formula (data/spell.mjs#manaFormula/rules.upkeepFormula):
 * "@targetLevel" and "@targetWil" come from every targeted creature, "@weight" (kg) and "@km" are asked for.
 * @return {Promise<{mana: number, upkeep: number|null, lines: string[]}|null>}   null: a value is missing.
 */
export async function computeFormulaMana(item, actor) {
  const formulas = [item.system.manaFormula, item.system.rules?.upkeepFormula ?? ''];
  const uses = token => formulas.some(formula => formula.includes(token));
  const asked = {};
  for (const [token, key, label] of [['@weight', 'weight', 'WeightAmount'], ['@km', 'km', 'DistanceAmount']]) {
    if (!uses(token)) continue;
    const value = await foundry.applications.api.DialogV2.prompt({
      window: { title: escape(item.name) },
      content: `<div class="form-group"><label>${L(label)}</label><input type="number" name="value" value="1" min="0" step="any" autofocus /></div>`,
      ok: { callback: (event, button) => Number(button.form.elements.value.value) },
      rejectClose: false,
    });
    if (value === null || value === undefined || Number.isNaN(value)) return null;
    asked[key] = Math.ceil(value);
  }
  const perTarget = uses('@targetLevel') || uses('@targetWil') || uses('@targetCon') || uses('@targetWounds');
  const targets = perTarget ? [...(game.user.targets ?? [])].map(token => token.actor).filter(target => target && target !== actor) : [null];
  if (!targets.length) {
    ui.notifications.warn(L('NeedTarget', { name: item.name }));
    return null;
  }
  let mana = 0;
  let upkeep = 0;
  const lines = [];
  for (const target of targets) {
    const level = target?.system.resources?.level?.value ?? 1;
    const wil = target?.system.attributes?.wil?.value ?? 0;
    const con = target?.system.attributes?.con?.value ?? 0;
    const values = {
      ...asked, targetLevel: level, targetWil: wil, targetCon: con, targetWounds: target ? woundValueOf(target) : 0,
      // Entspannende Melodie: the caster's own passive Mana regeneration.
      manaRegen: Math.max(0, computePassiveManaRegenPerSegment(actor)),
    };
    let cost = evaluateResourceFormula(tierFormula(item.system.manaFormula, level), actor, values);
    // Who died of a Schneidender Ton is dearer to revive (not by a spell that restores everything).
    const surcharge = item.system.treatment?.kind === 'revive' && !item.system.treatment.fullRestore
      ? Number(target?.getFlag('sksk', 'reviveSurcharge')) || 0 : 0;
    if (surcharge > 0) {
      cost = Math.ceil(cost * (100 + surcharge) / 100);
      lines.push(line(game.i18n.format('SKSK.Song.RevivalSurcharge', { name: escape(target.name), percent: surcharge })));
    }
    mana += cost;
    if (formulas[1]) upkeep += evaluateResourceFormula(formulas[1], actor, values);
    if (uses('@targetLevel')) {
      lines.push(line(L('TargetCost', { name: escape(target.name), level, mana: cost })));
      const hours = item.system.castHoursPerLevel;
      if (hours > 0) lines.push(line(L('CastingTime', { hours: hours * level })));
    } else if (uses('@targetWounds')) lines.push(line(L('TargetWoundCost', { name: escape(target.name), wounds: values.targetWounds, mana: cost })));
    else if (uses('@targetWil')) lines.push(line(L('TargetWilCost', { name: escape(target.name), wil, mana: cost })));
  }
  if (formulas[1]) lines.push(line(L('ComputedUpkeep', { upkeep })));
  return { mana, upkeep: formulas[1] ? upkeep : null, lines };
}

/** The most one cast of a healing treatment can heal, or null without a limit. */
export function treatmentCap(item, actor, overcharge = 0) {
  const formula = item.system.treatment?.maxPerCast;
  return formula ? healCap(evaluateResourceFormula(formula, actor), overcharge) : null;
}

/** Ask how much Wound damage to heal; the targeted creature's total is suggested. */
export async function promptHealAmount(item, actor, cap = null) {
  const target = resolveClickDefender(actor);
  const kind = item.system.treatment.kind;
  const suggested = target ? woundTotal(target, kind) : 0;
  const value = await foundry.applications.api.DialogV2.prompt({
    window: { title: escape(item.name) },
    content: `<div class="form-group"><label>${L(kind === 'cauterization' ? 'CauterizationAmount' : 'WoundAmount')}</label>
      <input type="number" name="amount" value="${cap === null ? suggested || 1 : Math.min(cap, suggested || 1)}" min="1"
        ${cap === null ? '' : `max="${cap}"`} step="1" autofocus /></div>${cap === null ? '' : `<p>${L('HealCap', { max: cap })}</p>`}`,
    ok: { callback: (event, button) => Number(button.form.elements.amount.value) },
    rejectClose: false,
  });
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  return Math.max(0, Math.floor(value));
}

/* -------------------------------------------- */
/*  Buttons on the cast card                    */
/* -------------------------------------------- */

/**
 * The button of a treatment, with everything of the cast frozen into it.
 * @param {Item} item   The spell as cast.
 * @param {object} cast
 * @param {number} cast.mana   The base Mana of a "?" cost spell.
 * @param {number} cast.extraTimes   How often the extra cost steps were paid.
 */
export function renderTreatmentButton(item, { mana = 0, extraTimes = 0 } = {}) {
  const rule = item.system.treatment;
  if (!rule?.kind || !item.actor) return '';
  const byDamage = rule.kind === 'woundDamage' || rule.kind === 'cauterization';
  // Überladen only costs more here and raises the limit of a cast (treatmentCap).
  const amount = byDamage ? Math.floor(mana / (rule.manaPerPoint || 1)) : 0;
  if (byDamage && amount <= 0) return '';
  const data = {
    kind: rule.kind, statuses: rule.statuses, count: rule.count + rule.perExtra * extraTimes, amount,
    exhaustion: rule.exhaustion, fullRestore: rule.fullRestore, casterUuid: item.actor.uuid, name: item.name, img: item.img,
    // Kauterisiere Wunden (helpers/fireSpells.mjs).
    ...(rule.kind === 'cauterizeWounds'
      ? { modifier: item.actor.system.attributes?.wil?.mod ?? 0, heated: !!item.system.rules?.heatedTreatment } : {}),
  };
  const label = L(`Button.${rule.kind}`, { amount, count: data.count });
  return `<button type="button" class="sksk-apply-damage" data-action="spellTreatment" data-treatment="${encode(data)}">${label}</button>`;
}

/** The button that puts the items of a spell into the caster's inventory. */
export async function renderCreateButton(item) {
  const rule = item.system.createItems;
  const names = parseList(rule?.names);
  if (!names.length || !item.actor) return '';
  // A count with dice (Gutbeeren: 1d4) is rolled with the cast and shown.
  let count;
  let rolled = '';
  if (/\d*d\d/.test(rule.count ?? '')) {
    const roll = await new Roll(rule.count, item.actor.getRollData()).evaluate();
    count = Math.floor(roll.total);
    rolled = await roll.render();
  } else count = evaluateResourceFormula(rule.count || '1', item.actor);
  if (count <= 0) return line(L('NothingCreated'));
  const data = { id: foundry.utils.randomID(), actorUuid: item.actor.uuid, names, count, weight: rule.weight, img: item.img, name: item.name,
    ...(item.system.rules?.berries ? { berries: true } : {}) };
  const label = names.length === 1 ? L('Button.create', { count, item: names[0] }) : L('Button.createChoice', { count });
  return `${rolled}<button type="button" class="sksk-apply-damage" data-action="spellCreateItems" data-create="${encode(data)}">${escape(label)}</button>`;
}

/* -------------------------------------------- */
/*  Treatments                                  */
/* -------------------------------------------- */

/** The damage value of a creature's Wounds or cauterized Wounds. */
function woundTotal(actor, kind) {
  const id = kind === 'cauterization' ? 'cauterization' : 'wound';
  return getStatusInstances(actor, id).reduce((sum, effect) => sum + (effect.getFlag('sksk', 'value') ?? 0), 0);
}

/** Take so much damage value off the Wounds (or cauterized Wounds); returns what was healed. */
async function healWoundValue(actor, kind, amount) {
  const id = kind === 'cauterization' ? 'cauterization' : 'wound';
  let budget = amount;
  for (const effect of getStatusInstances(actor, id)) {
    if (budget <= 0) break;
    const value = effect.getFlag('sksk', 'value') ?? 0;
    const taken = Math.min(value, budget);
    budget -= taken;
    const left = value - taken;
    if (left <= 0) {
      await effect.delete();
      continue;
    }
    const update = { name: `${statusName(id)} (${left})`, 'flags.sksk.value': left };
    // A cauterized Wound lowers the maximum Life by its value.
    if (id === 'cauterization') update.changes = [{ key: 'system.life.bonus', mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: String(-left) }];
    await effect.update(update);
  }
  return amount - budget;
}

async function removeStatusEffects(actor, ids) {
  const effects = actor.effects.filter(effect => ids.some(id => effect.statuses.has(id)));
  if (effects.length) await actor.deleteEmbeddedDocuments('ActiveEffect', effects.map(effect => effect.id));
}

async function cureStatus(target, data) {
  const plan = planCure(parseList(data.statuses), id => getStatusStacks(target, id), data.count);
  if (!plan.length) return [line(L('NothingToCure', { target: escape(target.name) }))];
  const lines = [];
  for (const { id, take, left } of plan) {
    if (left <= 0) await removeStatusEffects(target, [id]);
    else await setStatusStacks(target, id, left);
    lines.push(line(L('Cured', { status: escape(statusName(id)), count: take, target: escape(target.name) })));
  }
  return lines;
}

async function maxNegativeHealMark(target, data) {
  const old = target.effects.filter(effect => effect.getFlag('sksk', 'maxNegativeHeal'));
  if (old.length) await target.deleteEmbeddedDocuments('ActiveEffect', old.map(effect => effect.id));
  await target.createEmbeddedDocuments('ActiveEffect', [{ name: data.name, img: data.img, flags: { sksk: { maxNegativeHeal: true } } }]);
  return [line(L('Marked', { name: escape(data.name), target: escape(target.name) }))];
}

async function deathWard(target, data) {
  const old = target.effects.filter(effect => effect.getFlag('sksk', 'deathWard'));
  if (old.length) await target.deleteEmbeddedDocuments('ActiveEffect', old.map(effect => effect.id));
  const change = (key, value) => ({ key, type: 'add', value, phase: 'initial', priority: 20 });
  await target.createEmbeddedDocuments('ActiveEffect', [{
    name: data.name, img: data.img, duration: { value: 1, units: 'days' }, flags: { sksk: { deathWard: true } },
    system: { changes: [change('system.instantDeathImmunity', 'true'), change('system.deathWard', '1')] },
  }]);
  await target.setFlag('sksk', 'deathWardAt', game.time.worldTime);
  return [line(L('Warded', { name: escape(data.name), target: escape(target.name) }))];
}

async function revive(target, data) {
  if (!isDeadCreature(target.system, [...target.statuses])) return [line(L('NotDead', { target: escape(target.name) }))];
  // The effects that reduce the maximum Life go first, so that "full" is the full maximum.
  await removeStatusEffects(target, ['dead', 'unconscious', ...parseList(data.statuses)]);
  const update = { 'system.life.value': target.system.life.max, 'system.negativeLife.value': target.system.negativeLife.max };
  if (data.fullRestore) {
    for (const pool of ['mana', 'actionPoints', 'reactionPoints', 'regenerationCharges', 'meditationCharges']) {
      const max = target.system[pool]?.max;
      if (max !== undefined) update[`system.${pool}.value`] = max;
    }
  }
  await target.update(update);
  if (target.getFlag('sksk', 'reviveSurcharge')) await target.unsetFlag('sksk', 'reviveSurcharge');
  const lines = [line(L('Revived', { target: escape(target.name) }))];
  if (data.exhaustion > 0) {
    await increaseStatusStacks(target, 'exhaustion', data.exhaustion);
    lines.push(line(L('ReviveByHand', { count: data.exhaustion })));
  }
  return lines;
}

async function postTreatment(target, data) {
  let lines = [];
  if (data.kind === 'cureStatus') lines = await cureStatus(target, data);
  else if (data.kind === 'woundDamage' || data.kind === 'cauterization') {
    const healed = await healWoundValue(target, data.kind, data.amount);
    lines = [line(L(data.kind === 'cauterization' ? 'CauterizationHealed' : 'WoundHealed', { amount: healed, target: escape(target.name) }))];
  }
  else if (data.kind === 'maxNegativeHeal') lines = await maxNegativeHealMark(target, data);
  else if (data.kind === 'deathWard') lines = await deathWard(target, data);
  else if (data.kind === 'revive') lines = await revive(target, data);
  else if (data.kind === 'cauterizeWounds') lines = await cauterizeWounds(target, data);
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: target }),
    flavor: data.name,
    content: `<div class="sksk-chat-card sksk-action-card">${lines.join('')}</div>`,
  });
}
registerGmRelayAction('spellTreatment', async ({ uuid, data }) => {
  const target = await fromUuid(uuid);
  if (target) await postTreatment(target, data);
});

/** Schutz gegen den Tod works on a creature only once a day; the GM may lift that (the world time does not always run). */
async function allowDeathWard(target) {
  const at = target.getFlag('sksk', 'deathWardAt');
  if (at === undefined || at === null || game.time.worldTime - at >= DAY) return true;
  const text = L('WardLocked', { target: escape(target.name) });
  if (!game.user.isGM) {
    ui.notifications.warn(text);
    return false;
  }
  return !!await foundry.applications.api.DialogV2.confirm({
    window: { title: L('Button.deathWard') }, content: `<p>${text} ${L('UseAnyway')}</p>`, rejectClose: false,
  });
}

/** A click on a treatment button. Reviving works on every target at once. */
export async function treatFromChat(button) {
  const data = JSON.parse(decodeURIComponent(button.dataset.treatment));
  const caster = data.casterUuid ? await fromUuid(data.casterUuid) : null;
  let targets = data.kind === 'revive'
    ? [...(game.user.targets ?? [])].map(token => token.actor).filter(actor => actor && actor.uuid !== data.casterUuid) : [];
  if (!targets.length) targets = [resolveClickDefender(caster)].filter(Boolean);
  if (!targets.length) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoDefender'));
  for (const target of targets) {
    if (data.kind === 'deathWard' && !await allowDeathWard(target)) continue;
    if (target.isOwner) await postTreatment(target, data);
    else if (!requestGmAction('spellTreatment', { uuid: target.uuid, data })) {
      ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
    }
  }
}

/* -------------------------------------------- */
/*  Created items                               */
/* -------------------------------------------- */

/** How many of each of several kinds; together at most "count". */
async function promptSplit(names, count, title) {
  const rows = names.map((name, i) => `<div class="form-group"><label>${escape(name)}</label>
    <input type="number" name="n${i}" value="0" min="0" max="${count}" step="1" /></div>`).join('');
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title },
    content: `<p>${L('SplitHint', { count })}</p>${rows}`,
    ok: { callback: (event, button) => names.map((name, i) => Math.max(0, Math.floor(Number(button.form.elements[`n${i}`].value) || 0))) },
    rejectClose: false,
  });
  if (!picked) return null;
  const total = picked.reduce((sum, n) => sum + n, 0);
  if (total <= 0) return null;
  if (total > count) {
    ui.notifications.warn(L('SplitTooMany', { count }));
    return null;
  }
  return picked;
}

export async function createItemsFromChat(button) {
  const data = JSON.parse(decodeURIComponent(button.dataset.create));
  const actor = await fromUuid(data.actorUuid);
  if (!actor?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const done = actor.getFlag('sksk', 'createdCasts') ?? [];
  if (done.includes(data.id)) return ui.notifications.warn(L('AlreadyCreated'));
  const counts = data.names.length === 1 ? [data.count] : await promptSplit(data.names, data.count, escape(data.name));
  if (!counts) return;
  const lines = [];
  for (const [i, name] of data.names.entries()) {
    if (!counts[i]) continue;
    const existing = data.berries ? null : actor.items.find(item => item.type === 'item' && item.name === name);
    if (existing) await existing.update({ 'system.quantity': existing.system.quantity + counts[i] });
    else await actor.createEmbeddedDocuments('Item', [{
      name, type: 'item', img: data.img, system: { quantity: counts[i], weight: data.weight, ...(data.berries ? { consumable: true } : {}) },
      // Gutbeeren vanish after a day (helpers/natureSpells.mjs).
      ...(data.berries ? { flags: { sksk: { berry: { expires: game.time.worldTime + DAY } } } } : {}),
    }]);
    lines.push(line(L('Created', { count: counts[i], item: escape(name) })));
  }
  await actor.setFlag('sksk', 'createdCasts', [...done, data.id].slice(-30));
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }), flavor: data.name,
    content: `<div class="sksk-chat-card sksk-action-card">${lines.join('')}</div>`,
  });
}

/* -------------------------------------------- */
/*  Uses per day                                */
/* -------------------------------------------- */

const today = () => Math.floor(game.time.worldTime / DAY);

/**
 * Whether a spell with a number of uses per day may be cast again; the GM may cast it anyway.
 */
export async function checkDailyUses(actor, item) {
  const formula = item.system.createItems?.perDay;
  if (!formula) return true;
  const limit = evaluateResourceFormula(formula, actor);
  const state = actor.getFlag('sksk', 'spellUses')?.[item.id];
  const used = state?.day === today() ? state.count : 0;
  if (used < limit) return true;
  const text = L('NoUsesLeft', { name: escape(item.name), limit });
  if (!game.user.isGM) {
    ui.notifications.warn(text);
    return false;
  }
  return !!await foundry.applications.api.DialogV2.confirm({
    window: { title: escape(item.name) }, content: `<p>${text} ${L('UseAnyway')}</p>`, rejectClose: false,
  });
}

/** Count one use of today; returns the chat line. */
export async function recordDailyUse(actor, item) {
  const formula = item.system.createItems?.perDay;
  if (!formula) return '';
  const state = actor.getFlag('sksk', 'spellUses')?.[item.id];
  const count = (state?.day === today() ? state.count : 0) + 1;
  await actor.setFlag('sksk', `spellUses.${item.id}`, { day: today(), count });
  return line(L('UsesToday', { count, limit: evaluateResourceFormula(formula, actor) }));
}

/** A new day without a calendar (a Pause that settles one): the uses and the daily locks start over. */
export async function resetDailySpellState(actor) {
  await actor.unsetFlag('sksk', 'spellUses');
  await actor.unsetFlag('sksk', 'deathWardAt');
  await actor.unsetFlag('sksk', 'deathEnergy');
}
