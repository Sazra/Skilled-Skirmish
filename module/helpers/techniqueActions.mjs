/**
 * The game side of Technique automation (helpers/techniqueRules.mjs, data/technique.mjs#automation): the values that
 * hold for one use, what happens at once when a Technique is used, what a prepared Technique adds to the attack or
 * spell that consumes it, and what a hit does to the target.
 */

import { gainedMana } from './deathRules.mjs';
import { resolveAutomation, flag, splitPair, splitConversion, stanceDurationFactor, multiplies } from './techniqueRules.mjs';
import { getActorSkillLevel } from './skills.mjs';
import { getStatusStacks, setStatusStacks, increaseStatusStacks, applyLifeChange, applyCauterization, isCombatActive, isStatusBlocked, getStatusEffectDefinitions } from './statusEffects.mjs';
import { patronElements } from './manaBoost.mjs';
import { resolveClickDefender, renderApplyDamageButton } from './damageApplication.mjs';
import { rollMeditation, rollRegeneration } from './actions.mjs';
import { applyWounds } from './wounds.mjs';
import { getPatronGunstLevel } from './religion.mjs';
import { isMarkedBy } from './marks.mjs';

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const line = text => `<div class="sksk-roll-line">${text}</div>`;
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
const typeLabel = type => L(CONFIG.SKSK.damageTypes[type] ?? type);
const statusName = id => getStatusEffectDefinitions().find(def => def.id === id)?.name ?? id;
const list = values => [values ?? []].flat().flatMap(value => String(value).split(',')).map(value => value.trim()).filter(Boolean);

/** The names of the Haltungen the actor is in. */
export function activeStanceNames(actor) {
  return (actor?.items ?? []).filter(item => item.type === 'technique' && item.system.category === 'stand' && item.system.active).map(item => item.name);
}

/**
 * A formula with the actor's roll data and the variables of one use (@input, @mainSkill, ...), rounded down.
 * @return {number}   0 for an invalid formula.
 */
export function evaluateValue(formula, actor, vars = {}) {
  try {
    const roll = new Roll(String(formula).replace(/\bL\b/g, '@lvl'), { life: actor.system.life, actionPoints: actor.system.actionPoints, ...actor.getRollData(), ...vars });
    const total = roll.evaluateSync({ strict: false }).total;
    return Number.isFinite(total) ? Math.floor(total + 1e-9) : 0;
  } catch (error) {
    console.warn(`sksk | invalid formula in a Technique: ${formula}`, error);
    return 0;
  }
}

const equippedWeapons = actor => actor.items.filter(item => item.type === 'weapon' && item.system.equipped);

/** The variables the formulas of a Technique may use besides the actor's own roll data. */
function techniqueVars(actor, weapon = null) {
  const [main, ...others] = equippedWeapons(actor);
  const used = weapon ?? main ?? null;
  return {
    input: 0,
    consumed: 0,
    marked: 0,
    lastDamage: Number(actor.getFlag('sksk', 'lastDamage')) || 0,
    mainSkill: main ? getActorSkillLevel(actor, main.system.weaponType) : 0,
    offhandDagger: others.some(item => item.system.weaponType === 'dagger') ? getActorSkillLevel(actor, 'dagger') : 0,
    material: Number(used?.system?.materialAttackBonus) || 0,
    gunst: getPatronGunstLevel(actor, 'patron'),
    stanceRounds: actor.items.find(item => item.type === 'technique' && item.system.category === 'stand' && item.system.active)?.system.roundsRemaining ?? 0,
  };
}

/** The element of the actor's Patron a "[patron]" damage deals - asked for when there are several. */
async function choosePatronElement(actor) {
  const elements = patronElements(actor) ?? [];
  if (elements.length <= 1) return elements[0] ?? '';
  const options = elements.map(type => `<option value="${type}">${typeLabel(type)}</option>`).join('');
  const chosen = await foundry.applications.api.DialogV2.prompt({
    window: { title: L('SKSK.Technique.PatronElement') },
    content: `<div class="form-group"><label>${L('SKSK.Technique.PatronElement')}</label><select name="element">${options}</select></div>`,
    ok: { callback: (event, button) => button.form.elements.element.value },
    rejectClose: false,
  });
  return chosen ?? elements[0];
}

async function promptInput(item, label, max) {
  return foundry.applications.api.DialogV2.prompt({
    window: { title: item.name },
    content: `<div class="form-group"><label>${esc(label)} (0–${max})</label><input type="number" name="value" value="${max}" min="0" max="${max}" step="1" autofocus /></div>`,
    ok: { callback: (event, button) => Math.min(max, Math.max(0, Math.floor(Number(button.form.elements.value.value)) || 0)) },
    rejectClose: false,
  });
}

/**
 * The values of one use of a Technique: what its automation says right now, the number the user enters (if it asks for
 * one) and the costs.
 * @param {Actor} actor
 * @param {Item} item
 * @return {Promise<object|null>}   null if the user cancelled.
 */
export async function resolveUse(actor, item) {
  const spec = resolveAutomation(item.system.automation, activeStanceNames(actor));
  const vars = techniqueVars(actor);
  if (spec.input) {
    const max = Math.max(0, evaluateValue(spec.input, actor, vars));
    const value = await promptInput(item, spec.inputLabel || L('SKSK.Technique.InputLabel'), max);
    if (value === null || value === undefined) return null;
    vars.input = value;
  }
  vars.patron = JSON.stringify(spec).includes('[patron]') ? await choosePatronElement(actor) : '';

  const number = (key, fallback) => (spec[key] === undefined ? fallback : Math.max(0, evaluateValue(spec[key], actor, vars)));
  let durationRounds = number('durationRounds', item.system.durationRounds ?? 0);
  // Haltungen last one minute; the Technik skill stretches that to 5 (level 3) and 20 minutes (level 5).
  if (item.system.category === 'stand') durationRounds = (durationRounds || 10) * stanceDurationFactor(getActorSkillLevel(actor, 'technique'));
  return {
    spec,
    vars,
    apCost: number('apCost', item.system.apCost ?? 0),
    rpCost: number('rpCost', item.system.rpCost ?? 0),
    manaCost: number('manaCost', item.system.manaCost ?? 0),
    cooldownRounds: spec.cooldownRounds === undefined ? null : number('cooldownRounds', 0),
    durationRounds,
    lifeCost: spec.inputPaysLife ? Math.max(0, evaluateValue(spec.inputPaysLife, actor, vars) * vars.input) : 0,
  };
}

/** Keep what a use said on the Technique, for the attack that consumes it later. */
export function storedUse(use) {
  return JSON.stringify({ spec: use.spec, vars: use.vars });
}

/** What the Technique's last use said; without one, what it says now. */
function readUse(actor, item) {
  try {
    const stored = JSON.parse(item.flags?.sksk?.use || 'null');
    if (stored?.spec) return stored;
  } catch (error) {
    console.warn('sksk | unreadable use of a Technique', error);
  }
  return { spec: resolveAutomation(item.system.automation, activeStanceNames(actor)), vars: techniqueVars(actor) };
}

/** A damage formula "expression[type]"; the type may be "patron". Dice are rolled. */
async function rollDamageFormula(text, actor, vars, defaultType, { maximize = false } = {}) {
  const match = String(text).trim().match(/^(.*)\[([^\]]+)\]$/);
  const expression = match ? match[1] : String(text);
  const wanted = match?.[2]?.trim();
  const type = wanted === 'patron' ? (vars.patron || defaultType) : (wanted && CONFIG.SKSK.damageTypes[wanted] ? wanted : defaultType);
  try {
    const roll = await new Roll(expression.replace(/\bL\b/g, '@lvl'), { ...actor.getRollData(), ...vars }).evaluate({ maximize });
    return { type, roll, amount: Math.max(0, Math.floor(roll.total + 1e-9)) };
  } catch (error) {
    console.warn(`sksk | invalid damage formula in a Technique: ${text}`, error);
    return null;
  }
}

/* -------------------------------------------- */
/*  At once, when the Technique is used          */
/* -------------------------------------------- */

/**
 * Everything a use does right away (healing, Mana, dice, statuses on oneself, buttons for a target).
 * @return {Promise<string>}   The lines for the card.
 */
export async function runImmediate(actor, item, use) {
  const { spec, vars } = use;
  const value = key => Math.max(0, evaluateValue(spec[key], actor, vars));
  const lines = [];

  if (spec.adrenalin) {
    const charges = actor.system.adrenalinCharges;
    const gained = Math.max(0, Math.min(charges.max - charges.value, value('adrenalin')));
    if (gained) await actor.update({ 'system.adrenalinCharges.value': charges.value + gained });
    lines.push(line(L('SKSK.Technique.Auto.Adrenalin', { amount: gained })));
  }
  if (spec.gainAp) {
    const amount = value('gainAp');
    await actor.update({ 'system.actionPoints.value': actor.system.actionPoints.value + amount });
    lines.push(line(L('SKSK.Technique.Auto.ActionPoints', { amount })));
  }
  if (spec.removeStatus) {
    const keep = new Set(list(spec.keepStatus));
    const removed = [];
    for (const id of list(spec.removeStatus)) {
      if (keep.has(id) || !(getStatusStacks(actor, id) > 0)) continue;
      await setStatusStacks(actor, id, 0);
      removed.push(statusName(id));
    }
    lines.push(line(removed.length ? L('SKSK.Technique.Auto.Removed', { list: removed.join(', ') }) : L('SKSK.Technique.Auto.NothingRemoved')));
  }
  if (spec.heal) {
    const amount = value('heal');
    if (amount) await applyLifeChange(actor, amount);
    lines.push(line(L('SKSK.Technique.Auto.Healed', { amount })));
  }
  if (spec.restoreMana) {
    const mana = actor.system.mana;
    const amount = Math.max(0, Math.min(mana.max - mana.value, gainedMana(actor, value('restoreMana'))));
    if (amount) await actor.update({ 'system.mana.value': mana.value + amount });
    lines.push(line(L('SKSK.Technique.Auto.Mana', { amount })));
  }
  if (spec.meditation) {
    let factor = 1;
    if (spec.meditationFactor) {
      try {
        factor = new Roll(spec.meditationFactor, { ...actor.getRollData(), ...vars }).evaluateSync({ strict: false }).total || 1;
      } catch (error) {
        factor = 1;
      }
    }
    await rollMeditation(actor, { count: Math.max(1, value('meditation')), apCost: 0, factor });
    // Manakosten, die nicht gezahlt werden konnten, gehen vom Ergebnis ab (Schnelle Meditation).
    if (use.manaOwed) await actor.update({ 'system.mana.value': Math.max(0, actor.system.mana.value - use.manaOwed) });
  }
  if (spec.regeneration) await rollRegeneration(actor, { count: Math.max(1, value('regeneration')), apCost: 0 });

  for (const entry of spec.selfStatus ?? []) {
    const { name: id, rest } = splitPair(entry);
    const stacks = rest ? Math.max(0, evaluateValue(rest, actor, vars)) : 1;
    if (!stacks) continue;
    if (isStatusBlocked(actor, id)) continue;
    if (id === 'wound') lines.push(await applyWounds(actor, stacks));
    else await increaseStatusStacks(actor, id, stacks);
    lines.push(line(L('SKSK.Technique.StatusEffectApplied', { name: statusName(id), target: actor.name })));
  }
  if (spec.endStatus && !item.system.durationRounds) {
    lines.push(...await scheduleEndStatus(actor, item, list(spec.endStatus)));
  }
  for (const entry of list(spec.capCooldown)) {
    const { name, rest } = splitPair(entry);
    const rounds = Math.max(0, evaluateValue(rest, actor, vars));
    for (const other of actor.items.filter(i => i.type === 'technique' && i.id !== item.id && !i.system.active)) {
      if (!other.name.toLowerCase().endsWith(name.toLowerCase()) || !(other.system.roundsRemaining > rounds)) continue;
      await other.update({ 'system.roundsRemaining': rounds });
      lines.push(line(L('SKSK.Technique.CooldownRemaining', { name: other.name, rounds })));
    }
  }

  if (spec.roll) {
    const rolled = await rollDamageFormula(spec.roll, actor, vars, '');
    if (rolled) {
      lines.push(await rolled.roll.render());
      if (rolled.type) lines.push(renderApplyDamageButton(actor, [{ damageType: rolled.type, amount: rolled.amount }], null));
    }
  }
  if (spec.targetHeal) lines.push(renderApplyDamageButton(actor, [{ damageType: 'life', amount: value('targetHeal') }], null));
  if (spec.allyBarrier) {
    lines.push(renderApplyDamageButton(actor, [{ damageType: 'barrier', amount: value('allyBarrier'), barrier: { name: item.name, origin: item.uuid } }], null));
  }
  return lines.join('');
}

/** Statuses that come when this turn ends (at once outside a Combat). */
async function scheduleEndStatus(actor, item, ids) {
  if (!isCombatActive()) return applyEndStatus(actor, ids);
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: item.name, img: item.img || 'icons/svg/aura.svg', origin: item.uuid,
    flags: { sksk: { techniqueEndStatus: ids } },
  }]);
  return [line(L('SKSK.Technique.Auto.AtTurnEnd', { list: ids.map(statusName).join(', ') }))];
}

async function applyEndStatus(actor, ids) {
  const lines = [];
  for (const id of ids) {
    if (isStatusBlocked(actor, id)) continue;
    await increaseStatusStacks(actor, id, 1);
    lines.push(line(L('SKSK.Technique.StatusEffectApplied', { name: statusName(id), target: actor.name })));
  }
  return lines;
}

/** The end of a creature's turn: what Techniques left for it. */
export async function handleTechniqueTurnEnd(actor) {
  const lines = [];
  for (const effect of actor.effects.filter(entry => entry.getFlag('sksk', 'techniqueEndStatus'))) {
    lines.push(...await applyEndStatus(actor, effect.getFlag('sksk', 'techniqueEndStatus')));
    await effect.delete();
  }
  return lines;
}

/** A Technique whose duration ran out (Haltung: Wildbrand). */
export async function onTechniqueExpired(actor, item) {
  const { spec } = readUse(actor, item);
  return applyEndStatus(actor, list(spec.endStatus));
}

/** The changes a use puts on the Technique's own effect instead of the ones written on it; null = keep those. */
export function effectChangesFor(actor, use) {
  if (!use.spec.change?.length) return null;
  return use.spec.change.map(entry => {
    const { name: key, rest } = splitPair(entry);
    // "@gunst[patron]": extra damage keys keep their damage type.
    const match = rest.match(/^(.*)\[([^\]]+)\]$/);
    const value = evaluateValue(match ? match[1] : rest, actor, use.vars);
    const type = match?.[2] === 'patron' ? use.vars.patron : match?.[2];
    return { key, value: type ? `${value}[${type}]` : String(value), type: 'add' };
  });
}

/** Whether this Technique can be prepared along with another one (Erlegen). */
export function isCombinable(actor, item) {
  return flag(readUse(actor, item).spec.combinable);
}

/** The DC of the Technique's saving throw, as its last use set it (Stärke absorbieren in Haltung: Anrufung). */
export function saveDcOf(item) {
  const fallback = item.system.effectSavingThrowBaseValue ?? 10;
  if (!item.actor) return fallback;
  const { spec, vars } = readUse(item.actor, item);
  return spec.saveDc === undefined ? fallback : evaluateValue(spec.saveDc, item.actor, vars);
}

/* -------------------------------------------- */
/*  The attack or spell that consumes it         */
/* -------------------------------------------- */

/**
 * What a consumed Technique adds to the attack.
 * @param {Actor} actor
 * @param {Item} item
 * @param {Item|null} [weapon]
 * @return {object}
 */
export function buildAttackPlan(actor, item, weapon = null) {
  const { spec, vars } = readUse(actor, item);
  vars.material = Number(weapon?.system?.materialAttackBonus ?? vars.material) || 0;

  // Statuses of the target that this attack uses up (the poison bites) - they need exactly one target.
  const conversions = (spec.convert ?? []).map(splitConversion).filter(Boolean);
  const perStack = key => (spec[key] ?? []).map(entry => {
    const { name: id, rest } = splitPair(entry);
    return { id, rest };
  });
  const consumedIds = [...new Set([
    ...conversions.map(entry => entry.from), ...list(spec.remove),
    ...perStack('consumeDamage').map(entry => entry.id), ...perStack('consumePercent').map(entry => entry.id),
  ])];
  const clicked = resolveClickDefender();
  const defender = clicked && clicked !== actor ? clicked : null;
  const stacks = Object.fromEntries(['poisonMild', 'poisonMedium', 'poisonSevere', 'poisonDeadly', ...consumedIds]
    .map(id => [id, defender ? getStatusStacks(defender, id) : 0]));
  Object.assign(vars, stacks);
  // Genau zielen: more against the creature the user marked.
  vars.marked = isMarkedBy(actor, defender, 'hunterMark') ? 1 : 0;
  vars.consumed = consumedIds.reduce((sum, id) => sum + (stacks[id] ?? 0), 0);

  const value = key => (spec[key] === undefined ? 0 : evaluateValue(spec[key], actor, vars));
  const extraDamage = [...(spec.extraDamage ?? [])];
  for (const { id, rest } of perStack('consumeDamage')) {
    const match = rest.match(/^(.*?)(\[[^\]]+\])?$/);
    if (stacks[id] > 0) extraDamage.push(`(${match[1]}) * ${stacks[id]}${match[2] ?? ''}`);
  }
  const percent = perStack('consumePercent').reduce((sum, { id, rest }) => sum + (stacks[id] ?? 0) * evaluateValue(rest, actor, vars), 0);

  const statuses = (spec.status ?? []).map(entry => {
    const { name: id, rest } = splitPair(entry);
    return { id, stacks: rest ? evaluateValue(rest, actor, vars) : 1 };
  }).filter(entry => entry.stacks > 0);
  let cauterize = 0;
  for (const { from, to } of conversions) {
    const count = stacks[from] ?? 0;
    if (!count) continue;
    const { name: id, rest } = splitPair(to);
    if (id === 'cauterization') cauterize += count * (evaluateValue(rest || '1', actor, vars));
    else statuses.push({ id, stacks: count * (rest ? evaluateValue(rest, actor, vars) : 1) });
  }
  const changes = (spec.targetChange ?? []).map(entry => {
    const { name: key, rest } = splitPair(entry);
    return { key, value: String(evaluateValue(rest, actor, vars)), type: 'add' };
  }).filter(change => change.value !== '0');
  const remove = [...new Set([...list(spec.remove), ...conversions.map(entry => entry.from)])].filter(id => stacks[id] > 0);

  const saveKill = spec.saveKill ? splitPair(spec.saveKill) : null;
  const defense = (spec.ac || spec.acIgnore || spec.mrMax) ? { ac: spec.ac ?? '', acIgnore: value('acIgnore'), mrMax: value('mrMax') } : null;
  const scope = spec.multiplyScope ?? '';
  const mark = spec.markFactor ? splitPair(spec.markFactor) : null;

  return {
    name: item.name,
    origin: item.uuid,
    vars,
    needsTarget: !defender && (consumedIds.length > 0 || JSON.stringify(spec).includes('@poison')),
    typeFactors: (spec.typeFactor ? [splitPair(spec.typeFactor)] : []).map(({ name: type, rest }) => ({ type, factor: Number(rest) || 1 })),
    extraDamage,
    damageAs: (spec.damage ?? []).map(entry => { const { name: type, rest } = splitPair(entry); return { type, percent: evaluateValue(rest, actor, vars) }; }),
    multiplyScope: scope,
    bonusDamageAmount: spec.bonusDamageAmount === undefined ? null : Number(spec.bonusDamageAmount),
    hitBonusAmount: spec.hitBonusAmount === undefined ? null : value('hitBonusAmount'),
    consumePercent: percent,
    attacks: Math.max(1, value('attacks') || 1),
    noCrit: flag(spec.noCrit),
    autoHit: flag(spec.autoHit),
    maximize: flag(spec.maximize),
    crit: flag(spec.crit),
    defense,
    drain: value('drain'),
    barrierRounds: value('barrierFromDamage'),
    wounds: value('wounds'),
    saveKill: saveKill ? { attribute: saveKill.name, dc: evaluateValue(saveKill.rest || '10', actor, vars) } : null,
    damageSave: spec.damageSave ?? '',
    markFactor: mark ? { status: mark.name, factor: Number(mark.rest) || 1 } : null,
    target: statuses.length || changes.length || remove.length || cauterize
      ? { statuses, changes, rounds: value('targetRounds') || 1, until: spec.targetUntil ?? '', remove, cauterize }
      : null,
  };
}

/**
 * The plan's own damage, on top of the attack's: extra damage and damage as a percentage of the attack's.
 * @return {Promise<{html: string, entries: Array<{damageType: string, amount: number}>}>}
 */
export async function rollPlanDamage(actor, plan, mainTotal, mainType, { maximize = false, entryFlags = {} } = {}) {
  const result = { html: '', entries: [] };
  if (!plan) return result;
  const parts = [];
  for (const formula of plan.extraDamage) {
    const rolled = await rollDamageFormula(formula, actor, plan.vars, mainType, { maximize });
    if (!rolled || !rolled.amount) continue;
    result.entries.push({ damageType: rolled.type, amount: rolled.amount, ...entryFlags });
    parts.push(`${rolled.roll.dice.length ? await rolled.roll.render() : ''}${line(`${typeLabel(rolled.type)}: <strong>${rolled.amount}</strong>`)}`);
  }
  for (const { type, percent } of plan.damageAs) {
    const damageType = CONFIG.SKSK.damageTypes[type] ? type : mainType;
    const amount = Math.ceil(mainTotal * percent / 100);
    if (!amount) continue;
    result.entries.push({ damageType, amount, ...entryFlags });
    parts.push(line(`${typeLabel(damageType)}: <strong>${amount}</strong> (${percent} %)`));
  }
  if (parts.length) result.html = `<div class="sksk-roll-damage sksk-roll-extra-damage"><strong>${esc(plan.name)}</strong></div>${parts.join('')}`;
  for (const other of plan.combined ?? []) {
    const more = await rollPlanDamage(actor, other, mainTotal, mainType, { maximize, entryFlags });
    result.html += more.html;
    result.entries.push(...more.entries);
  }
  return result;
}

/**
 * The plan's changes to the damage that is already rolled: the multiplier for the other entries, the percentage for
 * used-up statuses, the drain and the Barrier that follow from the damage.
 * @param {object|null} plan
 * @param {Array<object>} entries   The damage entries, the attack's own first.
 * @param {object|null} technique   The consumed technique (helpers/technique-rolls.mjs#consumePrimedTechnique).
 */
export function finishEntries(plan, entries, technique) {
  if (!plan || !entries.length) return;
  // Tödlicher Biss: poison damage counts several times.
  for (const { type, factor: times } of plan.typeFactors ?? []) {
    for (const entry of entries) if (entry.damageType === type) entry.amount = Math.round(entry.amount * times);
  }
  const factor = technique?.bonusDamageMode === 'multiply' ? Number(technique.bonusDamageAmount) || 1 : 1;
  if (factor !== 1) {
    for (const entry of entries.slice(1)) {
      if (multiplies(plan.multiplyScope, entry.damageType, false)) entry.amount = Math.round(entry.amount * factor);
    }
  }
  if (plan.consumePercent) entries[0].amount = Math.ceil(entries[0].amount * (100 + plan.consumePercent) / 100);
  if (plan.drain > 0) for (const entry of entries) entry.drainPercent = Math.max(plan.drain, entry.drainPercent ?? 0);
  if (plan.barrierRounds > 0) entries[0].barrierRounds = plan.barrierRounds;
}

/** The hit evaluation needs these on the attack's first damage die. */
export function markAttackDice(plan, die) {
  if (!plan || !die) return;
  if (plan.crit) die.forceCrit = true;
  if (plan.defense) die.defense = plan.defense;
}

/** The saving throw of a Technique that kills (Tödlicher Angriff), for helpers/weaponAttack.mjs#renderWeaponSaveHTML. */
export function killSavePlan(plan) {
  if (!plan?.saveKill) return null;
  return { name: plan.name, attribute: plan.saveKill.attribute, dc: plan.saveKill.dc, failKills: true, successMultiplier: 1 };
}

/** The extra damage a successful save against the kill still takes (Taipoxin: half the physical damage as poison). */
export function addSaveDamage(plan, entries) {
  if (!plan?.damageSave || !entries.length) return;
  const { name: type, rest } = splitPair(plan.damageSave);
  const amount = Math.ceil(entries[0].amount * (Number(rest) || 0) / 100);
  if (amount > 0 && CONFIG.SKSK.damageTypes[type]) entries.push({ damageType: type, amount });
}

/* -------------------------------------------- */
/*  What the hit does to the target              */
/* -------------------------------------------- */

/**
 * @param {Item} item       The Technique that was consumed or used.
 * @param {Actor} defender
 * @return {Promise<string[]>}
 */
export async function applyTargetPlan(item, defender) {
  let target = null;
  try {
    target = JSON.parse(item.flags?.sksk?.target || 'null');
  } catch (error) {
    console.warn('sksk | unreadable target effects of a Technique', error);
  }
  if (!target) return [];
  const lines = [];
  for (const id of target.remove ?? []) {
    await setStatusStacks(defender, id, 0);
    lines.push(line(L('SKSK.Technique.Auto.Removed', { list: statusName(id) })));
  }
  for (const { id, stacks } of target.statuses ?? []) {
    if (id === 'wound') {
      lines.push(await applyWounds(defender, stacks));
      continue;
    }
    if (isStatusBlocked(defender, id)) {
      lines.push(line(L('SKSK.StatusEffect.StatusImmune', { name: defender.name, status: statusName(id) })));
      continue;
    }
    await increaseStatusStacks(defender, id, stacks);
    lines.push(`<div class="sksk-roll-line sksk-roll-status-effect">${L('SKSK.Technique.StatusEffectApplied', { name: `${statusName(id)} (${stacks})`, target: defender.name })}</div>`);
  }
  if (target.cauterize > 0) {
    await applyCauterization(defender, target.cauterize);
    lines.push(line(L('SKSK.Technique.StatusEffectApplied', { name: `${statusName('cauterization')} (${target.cauterize})`, target: defender.name })));
  }
  if (target.changes?.length) {
    await defender.createEmbeddedDocuments('ActiveEffect', [{
      name: item.name, img: item.img || 'icons/svg/aura.svg', origin: item.uuid,
      // "turnEnd": it ends with the target's next turn (a malus "in its turn"), else after so many rounds.
      ...(target.until === 'turnEnd' ? { flags: { sksk: { endsAtTurnEnd: 0 } } } : { duration: { value: target.rounds, units: 'rounds', expiry: 'turnStart' } }),
      changes: target.changes,
    }]);
    lines.push(line(L('SKSK.Technique.EffectApplied', { name: item.name, target: defender.name })));
  }
  return lines;
}
