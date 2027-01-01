/**
 * What the fire spells need beyond the generic spell data: the Hitze bonuses, cauterized Wounds, Energie gewinnen,
 * Wärme kontrollieren, Hitzewirken, Lebende Flamme, the Feuerschild, Grausame Hand, burning areas and the flames of
 * Einäschern. The numbers come from the spell (data/spell.mjs#rules/heat/variants); the pure rules are in
 * fireRules.mjs, the temperature itself in temperature.mjs.
 */
import {
  cauterizationValue, woundConversion, heatedWoundDamage, harvestPlan, cruelHandTier, CRUEL_HAND, burnShrinkCost,
  fireShieldFormula, vapourSteps,
} from './fireRules.mjs';
import {
  temperatureOf, temperatureAtPoint, createHeatZones, removeHeatZones, tokenOf, centreOf, pixelsPerMetre, heatOf,
} from './temperature.mjs';
import { applyElementalDefense, getEquippedArmorSkillKeys } from './defense.mjs';
import { applyResolvedDamageEntries, resolveClickDefender } from './damageApplication.mjs';
import {
  applyCauterization, getStatusInstances, increaseStatusStacks, isStatusBlocked, payManaCost,
} from './statusEffects.mjs';
import { getActorSkillLevel } from './skills.mjs';
import { getSpellSchool, computeDamageBonus, computeSavingThrowValue } from './spells.mjs';
import { evaluateResourceFormula } from './resourceDefinitions.mjs';
import { computePassiveManaRegenPerSegment } from './rest.mjs';
import { chooseGenericRollMode } from './criticalRolls.mjs';
import { recommendSaveMode } from './rollRecommendation.mjs';
import { resolveAndRollSavingThrow } from './spell-rolls.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { getActorCreatureCategories } from './weaponProperties.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.Fire.${key}`, data) : game.i18n.localize(`SKSK.Fire.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;
const card = html => `<div class="sksk-chat-card sksk-action-card">${html}</div>`;
const encode = data => encodeURIComponent(JSON.stringify(data));
const decode = element => JSON.parse(decodeURIComponent(element.dataset.fire));
const button = (action, data, label) => `<button type="button" class="sksk-roll-hit-eval" data-action="${action}" data-fire="${encode(data)}">${label}</button>`;

export const isFireSpell = item => item?.type === 'spell' && getSpellSchool(item.system) === 'fire';

async function post(actor, html, extra = {}) {
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: card(html), ...extra });
}

/* -------------------------------------------- */
/*  Heat                                        */
/* -------------------------------------------- */

/** Grund-AC: the own armour of the body without anything worn. */
export const baseArmorClassOf = actor => (actor?.system.baseArmorClass ?? 10) + (actor?.system.attributes?.con?.mod ?? 0);

/** The creature a Hitze condition at the target looks at. */
const heatTarget = actor => resolveClickDefender(actor) ?? actor;

/**
 * The indexes of the Hitze variants of a spell whose temperature is reached now.
 * @param {Item} item
 * @return {number[]}
 */
export function heatVariantsReached(item) {
  const actor = item.actor;
  if (!actor) return [];
  const result = [];
  for (const [index, variant] of (item.system.variants ?? []).entries()) {
    if (!variant.heatMin || variant.scope === 'next') continue;
    const where = variant.heatAt === 'target' ? heatTarget(actor) : actor;
    const needed = evaluateResourceFormula(String(variant.heatMin).replace('@targetAc', String(baseArmorClassOf(where))), actor);
    if (temperatureOf(where) >= needed) result.push(index);
  }
  return result;
}

/** A line about the temperature for the cast dialog and the card. */
export function temperatureLine(actor) {
  const target = resolveClickDefender(actor);
  const own = temperatureOf(actor);
  return target && target !== actor
    ? L('TemperatureBoth', { own, target: temperatureOf(target), name: escape(target.name) })
    : L('Temperature', { own });
}

/** The zones of a spell with the values of this cast worked out. */
function heatValues(item, { rolled = 0, overcharge = 0 } = {}) {
  const actor = item.actor;
  const values = { rolled, overcharge, fireLevel: actor ? getActorSkillLevel(actor, 'fire') : 0 };
  const result = [];
  for (const entry of item.system.heat ?? []) {
    const text = String(entry.value ?? '').trim();
    if (!text || !actor) continue;
    const value = evaluateResourceFormula(text, actor, values);
    if (!value) continue;
    const rounds = String(entry.rounds ?? '').trim() ? Math.max(1, evaluateResourceFormula(entry.rounds, actor, values)) : null;
    result.push({
      shape: entry.shape, radius: entry.radius, padding: entry.padding, tied: entry.tied,
      zone: {
        name: item.name, value, mode: entry.mode, rounds, casterUuid: actor.uuid,
        concentration: !!item.system.castingMethods?.concentration && !entry.tied && !rounds,
      },
    });
  }
  return result;
}

/** The zones that go with the template of a spell (its button places them). */
export const templateHeat = (item, cast) => heatValues(item, cast).filter(entry => entry.shape === 'template');

/** A circle around the token of a creature. */
export function circleAt(actor, metres) {
  const token = tokenOf(actor);
  if (!token?.parent) return null;
  const { x, y } = centreOf(token);
  return { sceneId: token.parent.id, tokenId: token.id, shape: { type: 'circle', x, y, radius: metres * pixelsPerMetre(token.parent) } };
}

/** One zone around a creature. */
export async function heatAround(actor, metres, zone, { attach = false } = {}) {
  const circle = circleAt(actor, metres);
  if (!circle) return;
  await createHeatZones(circle.sceneId, [{ zone, shape: circle.shape, attachment: attach ? circle.tokenId : null }]);
}

/** The zones of a cast around the caster or its target. */
export async function placeCastHeat(item, cast = {}) {
  const lines = [];
  for (const entry of heatValues(item, cast)) {
    if (entry.shape === 'template') continue;
    const where = entry.shape === 'target' ? heatTarget(item.actor) : item.actor;
    await heatAround(where, entry.radius, entry.zone);
    lines.push(line(L('HeatAround', { value: entry.zone.value > 0 ? `+${entry.zone.value}` : entry.zone.value, radius: entry.radius, name: escape(where.name) })));
  }
  return lines.join('');
}

/* -------------------------------------------- */
/*  Cauterized Wounds                           */
/* -------------------------------------------- */

/** Remember what fire damage of one cast reached a creature (helpers/damageApplication.mjs). */
export async function noteFireTaken(defender, key, amount) {
  if (!key || !defender.isOwner) return;
  await defender.setFlag('sksk', 'fireTaken', { key, amount });
}

/** The fire (or acid) damage of a cast as it would reach the creature. */
function defendedFire(defender, amount, type = 'fire') {
  if (!(amount > 0)) return 0;
  const result = applyElementalDefense(defender, type, amount);
  return result.healing ? 0 : result.amount;
}

/**
 * Cauterized Wounds of a fire or acid spell: half the damage that reached the creature, for every Wound.
 * @param {Actor} defender
 * @param {object} [options]
 * @param {string} [options.key]   Of the cast (noteFireTaken).
 * @param {number} [options.rolled=0]   The damage the cast rolled, if it has not been applied yet.
 * @param {number} [options.wounds=1]
 * @param {string} [options.type='fire']   The damage type of the rolled amount.
 * @param {number} [options.taken]   What has reached the creature already, if the caller knows it.
 * @return {Promise<string>}   The chat line.
 */
export async function cauterize(defender, { key = '', rolled = 0, wounds = 1, type = 'fire', taken = null } = {}) {
  if (isStatusBlocked(defender, 'cauterization')) return line(L('CauterizeImmune', { name: escape(defender.name) }));
  const noted = defender.getFlag('sksk', 'fireTaken');
  const damage = taken ?? (key && noted?.key === key ? noted.amount : defendedFire(defender, rolled, type));
  const value = cauterizationValue(damage, wounds);
  if (!value) return line(L('CauterizeNone', { name: escape(defender.name) }));
  await applyCauterization(defender, value);
  return line(L('Cauterized', { name: escape(defender.name), value }));
}

/** How many cauterized Wounds a spell gives at once. */
export const cauterWounds = item => {
  const formula = String(item.system.rules?.cauterWounds ?? '').trim();
  return formula && item.actor ? Math.max(1, evaluateResourceFormula(formula, item.actor)) : 1;
};

/* -------------------------------------------- */
/*  Kauterisiere Wunden                         */
/* -------------------------------------------- */

/** The damage value of all Wounds of a creature. */
export const woundValueOf = actor => getStatusInstances(actor, 'wound').reduce((sum, effect) => sum + (effect.getFlag('sksk', 'value') ?? 0), 0);

/** All Wounds of the creature become a cauterized Wound; the fire hurts. */
export async function cauterizeWounds(target, data) {
  const total = woundValueOf(target);
  if (!total) return [line(L('NoWounds', { name: escape(target.name) }))];
  const damage = data.heated ? heatedWoundDamage(data.modifier, total) : Math.max(0, data.modifier);
  const lines = [];
  if (damage > 0) {
    const caster = data.casterUuid ? await fromUuid(data.casterUuid) : null;
    const applied = await applyResolvedDamageEntries(target, caster, [{ damageType: 'fire', amount: damage, school: 'fire' }], null, null, 0, { noSpecials: true, noMitigation: true, attackKind: 'spell' });
    lines.push(...applied.lines);
  }
  const wounds = getStatusInstances(target, 'wound');
  if (wounds.length) await target.deleteEmbeddedDocuments('ActiveEffect', wounds.map(effect => effect.id));
  const { value } = woundConversion(total);
  if (isStatusBlocked(target, 'cauterization')) lines.push(line(L('CauterizeImmune', { name: escape(target.name) })));
  else await applyCauterization(target, value);
  lines.push(line(L('WoundsCauterized', { name: escape(target.name), total, value })));
  return lines;
}

/* -------------------------------------------- */
/*  Energie gewinnen                            */
/* -------------------------------------------- */

/**
 * Before the cast: how much to draw out of the air.
 * @return {Promise<object|null>}   null: not possible or cancelled.
 */
export async function prepareHarvest(item, overcharge) {
  const actor = item.actor;
  const temperature = temperatureOf(actor);
  const fireLevel = getActorSkillLevel(actor, 'fire');
  const most = harvestPlan({ temperature, fireLevel, overcharge });
  if (!most.possible) {
    ui.notifications.warn(L('HarvestImpossible', { temperature }));
    return null;
  }
  const wanted = await foundry.applications.api.DialogV2.prompt({
    window: { title: escape(item.name) },
    content: `<p>${L('HarvestHint', { temperature, max: most.max })}</p><div class="form-group"><label>${L('HarvestAmount')}</label>
      <input type="number" name="amount" value="${most.max}" min="10" max="${most.max}" step="1" autofocus /></div>`,
    ok: { callback: (event, ok) => Number(ok.form.elements.amount.value) },
    rejectClose: false,
  });
  if (wanted === null || wanted === undefined || Number.isNaN(wanted)) return null;
  return harvestPlan({ temperature, fireLevel, overcharge, wanted });
}

/** After the cast: the Mana, the cold spot, the fire in the caster's veins and the Constitution save. */
export async function doHarvest(item, plan, overcharge) {
  const actor = item.actor;
  const mana = actor.system.mana;
  const restored = Math.max(0, Math.min(mana.max, mana.value + plan.mana) - mana.value);
  if (restored) await actor.update({ 'system.mana.value': mana.value + restored });
  const radius = (item.system.rules.harvestRadius ?? 2) + 2 * overcharge;
  await heatAround(actor, radius, { name: item.name, value: -plan.reduction, mode: 'add', rounds: null, casterUuid: actor.uuid });
  const parts = [line(L('Harvested', { mana: plan.mana, restored, degrees: plan.reduction, radius }))];
  const key = `${item.uuid}|${foundry.utils.randomID()}`;
  if (plan.dice > 0) {
    const roll = await new Roll(`${plan.dice}d6`).evaluate();
    parts.push(await roll.render());
    const applied = await applyResolvedDamageEntries(actor, null, [{ damageType: 'fire', amount: roll.total, school: 'fire', fireKey: key }], null, null, 0, { noSpecials: true, noMitigation: true, attackKind: 'spell' });
    parts.push(...applied.lines);
  }
  const save = { label: L('HarvestSave'), testAttributes: { con: true }, testSkills: [] };
  const mode = await chooseGenericRollMode(recommendSaveMode(actor, { testAttributes: save.testAttributes, fromSpell: true, spellName: item.name, getSkillLevel: skill => getActorSkillLevel(actor, skill) }), { allowFail: true }) ?? 'neutral';
  const result = await resolveAndRollSavingThrow(actor, item, save, 0, 0, mode, false, plan.dc);
  parts.push(line(`${escape(result.saveLabel)} DC ${plan.dc}: ${result.outcome}`), await result.roll.render());
  if (!result.success) parts.push(await cauterize(actor, { key }));
  return parts.join('');
}

/* -------------------------------------------- */
/*  Wärme kontrollieren                         */
/* -------------------------------------------- */

/** By how many degrees, and over which radius. */
export async function promptClimate(item) {
  const base = item.system.rules.climate;
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: escape(item.name) },
    content: `<p>${temperatureLine(item.actor)}</p>
      <div class="form-group"><label>${L('ClimateDegrees')}</label><input type="number" name="degrees" value="10" step="1" autofocus /></div>
      <div class="form-group"><label>${L('ClimateSteps', { base })}</label><input type="number" name="steps" value="0" min="0" step="1" /></div>`,
    ok: { callback: (event, ok) => ({ degrees: Math.trunc(Number(ok.form.elements.degrees.value) || 0), steps: Math.max(0, Math.floor(Number(ok.form.elements.steps.value) || 0)) }) },
    rejectClose: false,
  });
  if (!picked?.degrees) return null;
  const amount = Math.abs(picked.degrees);
  return { ...picked, radius: base + 5 * picked.steps, mana: amount * (1 + 2 * picked.steps), upkeep: amount * 3 };
}

/** The warm or cold air around the caster; a new cast takes the old one away. */
export async function doClimate(item, climate) {
  const actor = item.actor;
  const circle = circleAt(actor, climate.radius);
  if (!circle) return line(L('NoToken'));
  const scene = game.scenes.get(circle.sceneId);
  const old = scene.regions.filter(region => heatOf(region)?.casterUuid === actor.uuid && heatOf(region).name === item.name).map(region => region.id);
  await removeHeatZones(circle.sceneId, old);
  await heatAround(actor, climate.radius, { name: item.name, value: climate.degrees, mode: 'add', rounds: null, concentration: true, casterUuid: actor.uuid }, { attach: true });
  return line(L('Climate', { value: climate.degrees > 0 ? `+${climate.degrees}` : climate.degrees, radius: climate.radius, upkeep: climate.upkeep }));
}

/* -------------------------------------------- */
/*  Vaporisieren in the heat                    */
/* -------------------------------------------- */

/** The air around the caster cools to 40 °C, and the caster burns: 1d6 per 10 °C drawn off. */
export async function vapourCast(item) {
  const actor = item.actor;
  const temperature = temperatureOf(actor);
  const steps = vapourSteps(temperature);
  if (!steps) return '';
  await heatAround(actor, 6, { name: item.name, value: 40 - temperature, mode: 'add', rounds: null, casterUuid: actor.uuid });
  const roll = await new Roll(`${steps}d6`).evaluate();
  const applied = await applyResolvedDamageEntries(actor, null, [{ damageType: 'fire', amount: roll.total, school: 'fire' }], null, null, 0, { noSpecials: true, noMitigation: true, attackKind: 'spell' });
  return line(L('Vapour', { steps })) + await roll.render() + applied.lines.join('');
}

/* -------------------------------------------- */
/*  Hitzewirken                                 */
/* -------------------------------------------- */

const heatDrawOf = actor => actor?.effects.find(effect => effect.getFlag('sksk', 'heatDraw'));

export async function markHeatDraw(item) {
  const actor = item.actor;
  const old = heatDrawOf(actor);
  if (old) await old.delete();
  await actor.createEmbeddedDocuments('ActiveEffect', [{ name: item.name, img: item.img, flags: { sksk: { heatDraw: { radius: item.system.rules.heatDraw, spell: item.name } } } }]);
  return line(L('HeatDrawReady'));
}

/**
 * The heat around the caster pays a part of the next fire spell.
 * @return {Promise<{cost: number, line: string}>}
 */
export async function useHeatDraw(item, cost) {
  const actor = item.actor;
  const effect = heatDrawOf(actor);
  if (!effect || !isFireSpell(item) || item.system.rules?.heatDraw || !(cost > 0)) return { cost, line: '' };
  const { radius, spell } = effect.getFlag('sksk', 'heatDraw');
  const degrees = Math.min(cost, Math.max(0, temperatureOf(actor)));
  await effect.delete();
  if (!degrees) return { cost, line: line(L('HeatDrawNothing')) };
  await heatAround(actor, radius, { name: spell, value: -degrees, mode: 'add', rounds: null, casterUuid: actor.uuid });
  return { cost: cost - degrees, line: line(L('HeatDrawUsed', { degrees })) };
}

/* -------------------------------------------- */
/*  Lebende Flamme                              */
/* -------------------------------------------- */

const livingFlameOf = actor => actor?.appliedEffects.find(effect => effect.getFlag('sksk', 'livingFlame'));

/** After each fire spell of a caster in Lebende Flamme: Mana back, the same as fire damage, and the air warms. */
export async function livingFlameAfterCast(item) {
  const actor = item.actor;
  const effect = livingFlameOf(actor);
  if (!effect || !isFireSpell(item) || item.system.rules?.livingFlame) return '';
  const { flameHeat = 4, flameRadius = 6 } = effect.getFlag('sksk', 'livingFlame') ?? {};
  const mana = actor.system.mana;
  const gain = 10 + Math.max(0, computePassiveManaRegenPerSegment(actor));
  const restored = Math.max(0, Math.min(mana.max, mana.value + gain) - mana.value);
  const parts = [line(`<strong>${escape(effect.name)}</strong>: ${L('FlameMana', { amount: restored })}`)];
  if (restored) {
    await actor.update({ 'system.mana.value': mana.value + restored });
    const applied = await applyResolvedDamageEntries(actor, null, [{ damageType: 'fire', amount: restored }], null, null, 0, { noSpecials: true, noMitigation: true, attackKind: 'spell' });
    parts.push(...applied.lines);
  }
  await heatAround(actor, flameRadius, { name: effect.name, value: flameHeat, mode: 'add', rounds: null, casterUuid: actor.uuid });
  return parts.join('');
}

/* -------------------------------------------- */
/*  Feuerschild                                 */
/* -------------------------------------------- */

const shieldOf = actor => actor?.effects.find(effect => !effect.disabled && effect.getFlag('sksk', 'fireShield'));

function shieldChanges(state) {
  const change = (key, value) => ({ key, type: 'add', value, phase: 'initial', priority: 20 });
  return [
    change('system.retaliation.melee', `${fireShieldFormula(state)}[fire]`),
    change('system.skillLevelBonus.coldResistance', String(state.doubled ? 10 : 5)),
  ];
}

/** Put the shield on the targeted creature (the caster without a target). */
export async function castFireShield(item, overcharge) {
  const actor = item.actor;
  const target = resolveClickDefender(actor) ?? actor;
  const hot = temperatureOf(target) >= 40;
  const state = {
    level: 0, overcharge, hot, casterUuid: actor.uuid, fireLevel: getActorSkillLevel(actor, 'fire'),
    doubled: !getEquippedArmorSkillKeys(target).some(key => key !== 'shield'), spellUuid: item.uuid,
  };
  const data = { targetUuid: target.uuid, casterUuid: actor.uuid, state, name: item.name, img: item.img, group: item.system.rules?.shieldGroup ?? '' };
  if (target.isOwner) await putShield(data);
  else if (!requestGmAction('fireShield', data)) return line(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  if (target !== actor) {
    // The caster keeps the action to reinforce it.
    const old = actor.effects.filter(effect => effect.getFlag('sksk', 'shieldTarget'));
    if (old.length) await actor.deleteEmbeddedDocuments('ActiveEffect', old.map(effect => effect.id));
    await actor.createEmbeddedDocuments('ActiveEffect', [{
      name: `${item.name} (${target.name})`, img: item.img, origin: item.uuid, duration: { value: 1, units: 'minutes' },
      flags: { sksk: { shieldTarget: target.uuid } },
    }]);
  }
  const parts = [line(L('ShieldUp', { name: escape(target.name), formula: fireShieldFormula(state) }))];
  if (hot) {
    await heatAround(target, 2, { name: item.name, value: -20, mode: 'add', rounds: null, casterUuid: actor.uuid });
    parts.push(line(L('ShieldHot')));
  }
  return parts.join('');
}

async function putShield({ targetUuid, state, name, img, group }) {
  const target = await fromUuid(targetUuid);
  if (!target) return;
  const old = target.effects.filter(effect => {
    if (effect.getFlag('sksk', 'fireShield')) return true;
    if (!group || !effect.origin) return false;
    try {
      return fromUuidSync(effect.origin)?.system?.rules?.shieldGroup === group;
    } catch {
      return false;
    }
  }).map(effect => effect.id);
  if (old.length) await target.deleteEmbeddedDocuments('ActiveEffect', old);
  await target.createEmbeddedDocuments('ActiveEffect', [{
    name, img, origin: state.spellUuid, duration: { value: 1, units: 'minutes' },
    flags: { sksk: { fireShield: state } }, system: { changes: shieldChanges(state) },
  }]);
}
registerGmRelayAction('fireShield', putShield);

/** One more level of the shield, and the air around it warms for 1d4 rounds. */
export async function reinforceShield(target) {
  const effect = shieldOf(target);
  if (!effect) return line(L('NoShield', { name: escape(target.name) }));
  if (!target.isOwner) {
    requestGmAction('fireShieldUp', { targetUuid: target.uuid });
    return line(L('ShieldRequested'));
  }
  const state = { ...effect.getFlag('sksk', 'fireShield') };
  state.level += 1;
  await effect.update({ 'flags.sksk.fireShield.level': state.level, 'system.changes': shieldChanges(state) });
  const rounds = (await new Roll('1d4').evaluate()).total;
  await heatAround(target, 2, { name: effect.name, value: 10 + state.overcharge, mode: 'add', rounds, casterUuid: state.casterUuid });
  return line(L('ShieldStronger', { name: escape(target.name), level: state.level, formula: fireShieldFormula(state), rounds }));
}
registerGmRelayAction('fireShieldUp', async ({ targetUuid }) => {
  const target = await fromUuid(targetUuid);
  if (target) await post(target, await reinforceShield(target));
});

/**
 * A fire spell weaker than the shield's maker: it does nothing and feeds the shield.
 * @return {Promise<boolean>}
 */
export async function shieldSwallows(defender, spellLevel) {
  const state = shieldOf(defender)?.getFlag('sksk', 'fireShield');
  if (!state || !(spellLevel > 0) || spellLevel >= state.fireLevel) return false;
  await post(defender, await reinforceShield(defender));
  return true;
}

/** Whom the reinforce action of a caster looks at. */
export const shieldTargetOf = async (actor, effect) => {
  const uuid = effect?.getFlag('sksk', 'shieldTarget');
  return uuid ? await fromUuid(uuid) : actor;
};

/* -------------------------------------------- */
/*  Grausame Hand                               */
/* -------------------------------------------- */

/** The button with the attack roll(s) of the hand. */
export function renderCruelHandButton(item, rolls) {
  const totals = [...new Set(rolls.map(roll => roll.total))];
  return line(L(item.system.rules?.againstBaseAc ? 'CruelHandBaseAc' : 'CruelHandHint'))
    + button('cruelHand', { itemUuid: item.uuid, totals, baseAc: !!item.system.rules?.againstBaseAc }, L('CruelHandButton', { total: totals.join(' / ') }));
}

const needsHeart = actor => !['undead', 'construct', 'elemental'].some(kind => getActorCreatureCategories(actor).has(kind));

async function chooseAttackTotal(totals) {
  if (totals.length === 1) return totals[0];
  return foundry.applications.api.DialogV2.prompt({
    window: { title: L('CruelHandRoll') },
    content: `<div class="form-group"><label>${L('CruelHandRoll')}</label><select name="total">${totals.map(total => `<option value="${total}">${total}</option>`).join('')}</select></div>`,
    ok: { callback: (event, ok) => Number(ok.form.elements.total.value) },
    rejectClose: false,
  });
}

async function save(defender, item, label, attribute, dc) {
  const test = { [attribute]: true };
  const mode = await chooseGenericRollMode(recommendSaveMode(defender, { testAttributes: test, fromSpell: true, spellName: item.name, getSkillLevel: skill => getActorSkillLevel(defender, skill) }), { allowFail: true });
  if (!mode) return null;
  return resolveAndRollSavingThrow(defender, item, { label, testAttributes: test, testSkills: [] }, 0, 0, mode, false, dc);
}

const saveLines = async (result, dc) => line(`${escape(result.saveLabel)} (${escape(result.best.label)}) DC ${dc}: ${result.outcome}`) + await result.roll.render();

/** Attack against the AC, Dexterity save against the attack roll, the damage by how badly it went, Constitution save. */
export async function cruelHandFromChat(element) {
  const { itemUuid, totals, baseAc } = decode(element);
  const item = await fromUuid(itemUuid);
  const caster = item?.actor;
  const defender = resolveClickDefender(caster ?? null);
  if (!item || !defender || defender === caster) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoDefender'));
  // The target's saves are rolled by who plays it.
  if (!defender.isOwner) return ui.notifications.warn(L('CruelHandNotOwner', { name: defender.name }));
  const attack = await chooseAttackTotal(totals);
  if (attack === null || attack === undefined) return;
  const armor = baseAc ? baseArmorClassOf(defender) : defender.system.armorClass;
  const parts = [line(`<strong>${escape(item.name)}</strong>: ${escape(defender.name)}`)];
  if (attack <= armor) return post(defender, parts.join('') + line(L('CruelHandMiss', { total: attack, ac: armor })));

  const dex = await save(defender, item, L('CruelHandDex'), 'dex', attack);
  if (!dex) return;
  parts.push(await saveLines(dex, attack));
  if (dex.criticalType === 'success') return post(defender, parts.join('') + line(L('CruelHandDodged', { name: escape(defender.name) })));

  const heart = dex.criticalType === 'failure';
  const row = CRUEL_HAND[heart ? 3 : (dex.success ? 0 : cruelHandTier(attack, dex.roll.total))];
  const request = { defenderUuid: defender.uuid, casterUuid: caster.uuid, key: `${item.uuid}|${foundry.utils.randomID()}`, amount: 0, kill: false, wounds: 0, statuses: [] };
  if (heart && needsHeart(defender)) {
    request.kill = true;
    parts.push(line(L('CruelHandHeart', { name: escape(defender.name) })));
  } else {
    const [base] = item.system.damages ?? [];
    const bonus = base ? computeDamageBonus(base, caster, item.system) : 0;
    const dice = heart ? 15 : row.dice;
    const roll = await new Roll(`${dice}d10${bonus ? ` + ${bonus}` : ''}`).evaluate();
    request.amount = roll.total;
    parts.push(await roll.render());
    let failed = false;
    if (!heart) {
      if (row.saveWound || row.saveCrippled) {
        const dc = computeSavingThrowValue(item.system.savingThrows?.[1] ?? { baseValue: 18 }, caster, 0, 0, item.system);
        const con = await save(defender, item, L('CruelHandCon'), 'con', dc);
        if (!con) return;
        parts.push(await saveLines(con, dc));
        failed = !con.success;
      }
      request.wounds = row.wounds + (failed ? row.saveWound : 0);
      if (row.crippled || (failed && row.saveCrippled)) request.statuses.push('crippled');
      if (row.blind) request.statuses.push('blind');
    }
  }
  parts.push(...await applyCruelHand(request));
  return post(defender, parts.join(''));
}

async function applyCruelHand({ defenderUuid, casterUuid, key, amount, kill, wounds, statuses }) {
  const defender = await fromUuid(defenderUuid);
  if (!defender) return [];
  const caster = await fromUuid(casterUuid);
  const entry = kill ? { damageType: 'kill', amount: 1 } : { damageType: 'fire', amount, school: 'fire', fireKey: key };
  const lines = [...(await applyResolvedDamageEntries(defender, caster, [entry], null, null, 0, { attackKind: 'spell' })).lines];
  if (wounds > 0) lines.push(await cauterize(defender, { key, wounds }));
  for (const id of statuses) {
    if (isStatusBlocked(defender, id)) continue;
    await increaseStatusStacks(defender, id, 1);
    lines.push(line(L('Status', { name: escape(defender.name), status: escape(CONFIG.statusEffects.find(status => status.id === id)?.name ? game.i18n.localize(CONFIG.statusEffects.find(status => status.id === id).name) : id) })));
  }
  return lines;
}

/* -------------------------------------------- */
/*  Burning areas                               */
/* -------------------------------------------- */

export function renderShrinkButton(sceneId, regionId) {
  return button('burnShrink', { sceneId, regionId }, L('BurnShrink'));
}

/** Zauberkontrolle on a burning area: a smaller circle, 5 Mana per m² put out. */
export async function burnShrinkFromChat(element) {
  const { sceneId, regionId } = decode(element);
  const scene = game.scenes.get(sceneId);
  const region = scene?.regions.get(regionId);
  if (!region) return ui.notifications.warn(L('BurnGone'));
  const actor = canvas.tokens.controlled[0]?.actor ?? game.user.character;
  if (!actor?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoCharacter'));
  const scale = pixelsPerMetre(scene);
  const radius = Math.round(region.shapes[0].radius / scale * 10) / 10;
  const next = await foundry.applications.api.DialogV2.prompt({
    window: { title: L('BurnShrink') },
    content: `<p>${L('BurnShrinkHint', { radius })}</p><div class="form-group"><label>${L('BurnRadius')}</label>
      <input type="number" name="radius" value="0" min="0" max="${radius}" step="0.5" autofocus /></div>`,
    ok: { callback: (event, ok) => Math.max(0, Number(ok.form.elements.radius.value) || 0) },
    rejectClose: false,
  });
  if (next === null || next === undefined || next >= radius) return;
  const cost = burnShrinkCost(radius, next);
  if (actor.system.mana.value < cost) return ui.notifications.warn(L('NotEnoughMana', { cost }));
  await payManaCost(actor, cost);
  const request = { sceneId, regionId, radius: next };
  if (game.user.isGM) await shrinkBurn(request);
  else if (!requestGmAction('burnShrink', request)) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  return post(actor, line(L('BurnShrunk', { cost, radius: next })));
}

async function shrinkBurn({ sceneId, regionId, radius }) {
  const scene = game.scenes.get(sceneId);
  const region = scene?.regions.get(regionId);
  if (!region) return;
  if (!(radius > 0)) return region.delete();
  const group = region.getFlag('sksk', 'area')?.group;
  const size = radius * pixelsPerMetre(scene);
  const updates = scene.regions.filter(other => other === region || (group && other.getFlag('sksk', 'heat')?.group === group))
    .map(other => ({ _id: other.id, shapes: other.toObject().shapes.map(shape => ({ ...shape, radius: size })) }));
  await scene.updateEmbeddedDocuments('Region', updates);
}
registerGmRelayAction('burnShrink', shrinkBurn);

/* -------------------------------------------- */
/*  Flames of Einäschern                        */
/* -------------------------------------------- */

export function renderDouseButton(effect, mana) {
  return button('douseFlames', { effectUuid: effect.uuid, mana }, L('Douse', { mana }));
}

export async function douseFlamesFromChat(element) {
  const { effectUuid, mana } = decode(element);
  const effect = await fromUuid(effectUuid);
  if (!effect) return ui.notifications.warn(L('BurnGone'));
  const actor = canvas.tokens.controlled[0]?.actor ?? game.user.character;
  if (!actor?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoCharacter'));
  if (actor.system.mana.value < mana) return ui.notifications.warn(L('NotEnoughMana', { cost: mana }));
  await payManaCost(actor, mana);
  if (effect.parent.isOwner) await effect.delete();
  else if (!requestGmAction('douseFlames', { effectUuid })) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  return post(actor, line(L('Doused', { name: escape(effect.parent.name), mana })));
}
registerGmRelayAction('douseFlames', async ({ effectUuid }) => (await fromUuid(effectUuid))?.delete());

/** A creature standing in the middle of a burning area that has cooled below 30 °C: it goes out. */
export function burnIsCold(region) {
  const [shape] = region.shapes;
  return temperatureAtPoint(region.parent, { x: shape.x, y: shape.y, elevation: region.elevation?.bottom ?? 0 }) < 30;
}

