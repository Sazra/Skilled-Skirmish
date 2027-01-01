/**
 * The Wahrsagung spells, driven by switches of data/spell.mjs#rules and system.castOptions:
 *
 * - choices at the cast (familiarity, number of questions, spell level) that change Mana cost and DC;
 * - card buttons: read something about the targets, a GM answer only the caster sees, a spell to learn, a bearing to a
 *   creature, a sensor token the caster sees through;
 * - the consequences of casting Schnelles Begreifen again and again;
 * - effects with their own rules (flags.sksk): attackMark (Genauer Schlag), rollGift (Leitung, Gunst des Glücks,
 *   see helpers/fateRolls.mjs), untilRest.
 *
 * The pure rules are in divinationRules.mjs.
 */
import { optionTotals, unitTotals, falseChance, analysisTiers, sensorSight, parseAnswers } from './divinationRules.mjs';
import { registerGmRelayAction, requestGmAction } from './gmRelay.mjs';
import { getActorSkillLevel, getSkillLabel } from './skills.mjs';
import { setStatusStacks, getStatusStacks } from './statusEffects.mjs';
import { applyElementalDefense } from './defense.mjs';
import { compassDirection } from './lightRules.mjs';
import { pickSpot } from './earthSpells.mjs';
import { getSpellSchool } from './spells.mjs';
import { getActorsInPlay } from './ongoing.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.Divination.${key}`, data) : game.i18n.localize(`SKSK.Divination.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;
const button = (action, data, label) => `<button type="button" class="sksk-roll-hit-eval" data-action="${action}" data-payload="${encodeURIComponent(JSON.stringify(data))}">${label}</button>`;
const decode = element => JSON.parse(decodeURIComponent(element.dataset.payload));

const gmIds = () => ChatMessage.getWhisperRecipients('GM').map(user => user.id);
const ownerIds = actor => game.users.filter(user => user.isGM || actor.testUserPermission(user, 'OWNER')).map(user => user.id);
const noGm = () => ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));

function whisper(actor, title, html, recipients) {
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="sksk-chat-card sksk-action-card">${line(`<strong>${escape(title)}</strong>`)}${html}</div>`,
    whisper: recipients,
  });
}

/** Run on the GM's client: directly or by the relay. */
function asGm(action, handler, data) {
  if (game.user.isGM) return handler(data);
  if (!requestGmAction(action, data)) noGm();
}

/** The targeted creatures of this user (read only). */
const targetTokens = () => [...(game.user.targets ?? [])].filter(token => token.actor);

/* ---------------------------------------- The choices at a cast ---------------------------------------- */

async function promptOptions(item, options) {
  const groups = [...new Set(options.filter(option => !option.optional).map(option => option.group))];
  const signed = (value, unit) => (value ? ` (${value > 0 ? '+' : ''}${value} ${unit})` : '');
  const text = option => `${escape(option.label)}${signed(option.mana, 'Mana')}${signed(option.dc, 'DC')}`;
  const content = groups.map((group, at) => {
    const own = options.map((option, index) => ({ option, index })).filter(entry => !entry.option.optional && entry.option.group === group);
    return `<div class="form-group"><label>${escape(group)}</label><select name="group${at}">${own
      .map(entry => `<option value="${entry.index}" ${!entry.option.mana && !entry.option.dc ? 'selected' : ''}>${text(entry.option)}</option>`).join('')}</select></div>`;
  }).join('') + options.map((option, index) => (option.optional
    ? `<div class="form-group"><label>${text(option)}</label><input type="checkbox" name="option${index}"></div>` : '')).join('');
  return foundry.applications.api.DialogV2.prompt({
    window: { title: item.name },
    content,
    ok: {
      callback: (event, ok) => [
        ...groups.map((group, at) => Number(ok.form.elements[`group${at}`].value)),
        ...options.map((option, index) => (option.optional && ok.form.elements[`option${index}`]?.checked ? index : null)).filter(index => index !== null),
      ],
    },
    rejectClose: false,
  });
}

async function promptUnits(item, label, max) {
  return foundry.applications.api.DialogV2.prompt({
    window: { title: item.name },
    content: `<div class="form-group"><label>${escape(label)}</label><input type="number" name="units" value="1" min="1" ${max ? `max="${max}"` : ''} step="1"></div>`,
    ok: { callback: (event, ok) => Math.min(max || Infinity, Math.max(1, Math.floor(Number(ok.form.elements.units.value)) || 1)) },
    rejectClose: false,
  });
}

/**
 * Ask what a spell asks at its cast. What was chosen stays on the spell until its next cast (flag "cast").
 * @return {Promise<{extraMana: number, line: string}|null>}   null if a prompt was closed.
 */
export async function chooseDivinationOptions(actor, item) {
  const rules = item.system.rules ?? {};
  const options = item.system.castOptions ?? [];
  const targets = targetTokens();
  const self = rules.selfMana > 0 && targets.length > 0 && targets.every(token => token.actor.uuid === actor.uuid);
  let extraMana = 0;
  let dc = 0;
  let units = 1;
  const lines = [];
  if (self) {
    extraMana += rules.selfMana - (item.system.manaCost ?? 0);
    lines.push(line(L('SelfCast')));
  }
  if (options.length) {
    const picked = await promptOptions(item, options);
    if (!picked) return null;
    const totals = optionTotals(options, picked);
    extraMana += totals.mana;
    dc += totals.dc;
    lines.push(line(totals.labels.map(escape).join(', ')));
  }
  if (rules.unitMana > 0 || rules.unitDc > 0) {
    const count = await promptUnits(item, rules.unitLabel, rules.unitMax);
    if (!count) return null;
    const totals = unitTotals(count, rules.unitMana, rules.unitDc);
    units = totals.units;
    extraMana += totals.mana;
    dc += totals.dc;
    lines.push(line(`${escape(rules.unitLabel)}: ${units}`));
  }
  if (self || options.length || rules.unitMana > 0 || rules.unitDc > 0 || item.getFlag('sksk', 'cast')) {
    await item.setFlag('sksk', 'cast', { dc, units, self });
  }
  return { extraMana, line: lines.join('') };
}

export const castChoice = item => item.getFlag?.('sksk', 'cast') ?? { dc: 0, units: 1, self: false };

/* ---------------------------------------- The buttons of the card ---------------------------------------- */

/**
 * What a cast does beyond damage, saves and effects: buttons, and the consequences of casting it again.
 * @param {number} [tier]   The paid extra-cost step (the magic eye's sight).
 * @return {Promise<string>}
 */
export async function divinationCastParts(item, { tier = 0 } = {}) {
  const actor = item.actor;
  const rules = item.system.rules ?? {};
  if (!actor) return '';
  const choice = castChoice(item);
  const targets = targetTokens().map(token => token.document.uuid);
  const base = { itemUuid: item.uuid, targets };
  const parts = [];
  if (rules.reveal && (rules.reveal !== 'analysis' || choice.self)) parts.push(button('divineReveal', { ...base, kind: rules.reveal, self: !!choice.self }, L(`Reveal.${rules.reveal}`)));
  if (rules.gmAnswers) {
    let chance = 0;
    if (rules.falseStep > 0) {
      const casts = (actor.getFlag('sksk', 'prophecyCasts') ?? 0) + 1;
      await actor.setFlag('sksk', 'prophecyCasts', casts);
      chance = falseChance(casts, rules.falseStep);
    }
    parts.push(button('divineAnswer', { ...base, chance }, L('AnswerButton')));
  }
  if (rules.learnSpell) parts.push(button('divineLearn', { ...base, level: choice.units }, L('LearnButton')));
  if (rules.locate) parts.push(button('divineLocate', base, L('LocateButton')));
  if (rules.sensor) parts.push(button('divineSensor', { ...base, tier }, L('SensorButton')));
  if (rules.quickStudy) parts.push(await quickStudy(actor, item));
  return parts.join('');
}

/* ---------------------------------------- Reading ---------------------------------------- */

const allSkillKeys = () => Object.values(CONFIG.SKSK.skills).flatMap(category => Object.keys(category));

/** The lines of an analysis of one creature, by what the caster's level reaches. */
function analysisLines(target, level) {
  const system = target.system;
  const text = {
    level: () => [`${L('Analysis.Level')}: ${system.resources?.level?.value ?? 0}`],
    pools: () => [`${L('Analysis.Life')}: ${system.life.value} / ${system.life.max}`, `${L('Analysis.Mana')}: ${system.mana.value} / ${system.mana.max}`],
    defense: () => [`${L('Analysis.ArmorClass')}: ${system.armorClass}`, `${L('Analysis.MagicResistance')}: ${system.magicResistance}`],
    origin: () => {
      const names = type => target.items.filter(item => item.type === type).map(item => escape(item.name)).join(', ') || '—';
      return [`${L('Analysis.Classes')}: ${names('class')}`, `${L('Analysis.Species')}: ${names('species')}`];
    },
    attributes: () => [
      Object.entries(CONFIG.SKSK.attributes).map(([key, label]) => `${game.i18n.localize(label)} ${system.attributes?.[key]?.value ?? 0} (${system.attributes?.[key]?.mod ?? 0})`).join(', '),
      `${L('Analysis.Statuses')}: ${target.effects.filter(effect => !effect.disabled && effect.statuses.size).map(effect => escape(effect.name)).join(', ') || '—'}`,
    ],
    skills: () => [`${L('Analysis.Skills')}: ${allSkillKeys().map(key => [key, getActorSkillLevel(target, key)]).filter(([, value]) => value > 0)
      .map(([key, value]) => `${game.i18n.localize(getSkillLabel(key))} ${value}`).join(', ') || '—'}`],
  };
  return analysisTiers(level).flatMap(key => text[key]()).map(line).join('');
}

const analysisLevel = caster => Math.max(getActorSkillLevel(caster, 'divination'), getActorSkillLevel(caster, 'magicControl'));

/** Which damage types of a spell's cast (the entries its caster can make) the creature resists, ignores, fears. */
function defenceLines(target, caster, item) {
  const levels = key => getActorSkillLevel(caster, key);
  const types = [...new Set(item.system.damages.filter(damage => meets(damage.requiresSkills, levels)).map(damage => damage.damageType))];
  return types.map(type => {
    const { outcome } = applyElementalDefense(target, type, 100, caster);
    const label = game.i18n.localize(CONFIG.SKSK.damageTypes[type] ?? type);
    return line(`${escape(label)}: <strong>${L(`Defence.${outcome}`)}</strong>`);
  }).join('');
}

const meets = (text, levelOf) => String(text ?? '').split(',').map(part => part.trim()).filter(Boolean)
  .every(group => group.split('|').some(entry => { const [key, level] = entry.split(':'); return levelOf(key.trim()) >= (Number(level) || 1); }));

const effectLines = target => {
  const rows = target.effects.filter(effect => !effect.disabled).map(effect => {
    const origin = effect.origin ? fromUuidSync(effect.origin) : null;
    const school = origin?.type === 'spell' ? schoolLabel(origin.system) : '';
    return line(`${escape(effect.name)}${school ? ` (${escape(school)})` : ''}`);
  });
  return rows.join('') || line(L('NoEffects'));
};

function schoolLabel(system) {
  const school = getSpellSchool(system);
  const label = CONFIG.SKSK.simpleMagicSchools?.[school] ?? CONFIG.SKSK.advancedMagicSchools?.[school];
  return label ? game.i18n.localize(label) : '';
}

async function reveal({ itemUuid, targets, kind, self }) {
  const item = await fromUuid(itemUuid);
  const caster = item?.actor;
  if (!caster) return;
  const actors = self ? [caster] : (await Promise.all((targets ?? []).map(uuid => fromUuid(uuid)))).map(token => token?.actor).filter(Boolean);
  if (!actors.length) return whisper(caster, item.name, line(L('NoTarget')), gmIds());
  for (const target of actors) {
    const title = `${item.name}: ${target.name}`;
    if (kind === 'analysis') await whisper(caster, title, analysisLines(target, self ? 10 : analysisLevel(caster)), ownerIds(caster));
    else if (kind === 'resistances') await whisper(caster, title, defenceLines(target, caster, item), ownerIds(caster));
    else if (kind === 'mana') await whisper(caster, title, line(`${L('Analysis.Mana')}: ${target.system.mana.value} / ${target.system.mana.max}`), gmIds());
    else if (kind === 'effects') await whisper(caster, title, effectLines(target), gmIds());
  }
}
registerGmRelayAction('divineReveal', reveal);

export const revealFromChat = element => asGm('divineReveal', reveal, decode(element));

/** A failed save against an analysis tells its caster and the GM. */
export function noteAnalysisFailed(item, target) {
  if (item.system.rules?.reveal !== 'analysis' || !item.actor) return;
  return asGm('divineAnalysisFailed', analysisFailed, { itemUuid: item.uuid, targetUuid: target.uuid });
}
async function analysisFailed({ itemUuid, targetUuid }) {
  const item = await fromUuid(itemUuid);
  const target = await fromUuid(targetUuid);
  const caster = item?.actor;
  if (!caster || !target) return;
  await whisper(caster, `${item.name}: ${target.name}`, analysisLines(target, analysisLevel(caster)), ownerIds(caster));
}
registerGmRelayAction('divineAnalysisFailed', analysisFailed);

/* ---------------------------------------- GM answers ---------------------------------------- */

export async function answerFromChat(element) {
  if (!game.user.isGM) return ui.notifications.warn(L('OnlyGm'));
  const { itemUuid, chance } = decode(element);
  const item = await fromUuid(itemUuid);
  const caster = item?.actor;
  if (!caster) return;
  const answers = parseAnswers(item.system.rules?.gmAnswers);
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: item.name },
    content: `<div class="form-group"><label>${L('Answer')}</label><select name="answer">${answers.map(answer => `<option>${escape(answer)}</option>`).join('')}</select></div>
      <div class="form-group"><label>${L('OwnAnswer')}</label><input type="text" name="own"></div>`,
    ok: { callback: (event, ok) => ok.form.elements.own.value.trim() || ok.form.elements.answer.value },
    rejectClose: false,
  });
  if (!picked) return;
  let answer = picked;
  if (chance > 0) {
    const die = (await new Roll('1d100').evaluate()).total;
    const wrong = die <= chance;
    if (wrong) {
      const others = answers.filter(entry => entry !== picked);
      answer = others[Math.floor(Math.random() * others.length)] ?? picked;
    }
    await whisper(caster, item.name, line(L(wrong ? 'FalseOmen' : 'TrueOmen', { die, chance, answer: escape(answer) })), gmIds());
  }
  await whisper(caster, item.name, line(escape(answer)), ownerIds(caster));
}

/* ---------------------------------------- Learning a spell ---------------------------------------- */

export async function learnFromChat(element) {
  if (!game.user.isGM) return ui.notifications.warn(L('OnlyGm'));
  const { itemUuid, level } = decode(element);
  const item = await fromUuid(itemUuid);
  const caster = item?.actor;
  if (!caster) return;
  const known = new Set(caster.items.filter(other => other.type === 'spell').map(other => other.name));
  const pool = game.items.filter(other => other.type === 'spell' && !known.has(other.name)
    && (other.system.spellType === 'systemless' ? level >= 10 : other.system.spellLevel === level))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (!pool.length) return ui.notifications.warn(L('NoSpell', { level }));
  const id = await foundry.applications.api.DialogV2.prompt({
    window: { title: item.name },
    content: `<div class="form-group"><label>${L('SpellOfLevel', { level })}</label><select name="spell">${pool.map(spell => `<option value="${spell.id}">${escape(spell.name)}</option>`).join('')}</select></div>`,
    ok: { callback: (event, ok) => ok.form.elements.spell.value },
    rejectClose: false,
  });
  const spell = id ? game.items.get(id) : null;
  if (!spell) return;
  const data = game.items.fromCompendium(spell);
  data.system.mastered = true;
  await caster.createEmbeddedDocuments('Item', [data]);
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: caster }),
    content: `<div class="sksk-chat-card sksk-action-card">${line(L('Learned', { name: escape(caster.name), spell: escape(spell.name) }))}</div>`,
    whisper: ownerIds(caster),
  });
}

/* ---------------------------------------- Bearing ---------------------------------------- */

const tokenOf = actor => actor.token ?? canvas.scene?.tokens.find(token => token.actor?.uuid === actor.uuid) ?? null;
const middle = token => ({ x: token.x + token.width * token.parent.grid.size / 2, y: token.y + token.height * token.parent.grid.size / 2 });

export async function locateFromChat(element) {
  if (!game.user.isGM) return ui.notifications.warn(L('OnlyGm'));
  const { itemUuid } = decode(element);
  const item = await fromUuid(itemUuid);
  const caster = item?.actor;
  if (!caster) return;
  const own = tokenOf(caster);
  if (!own) return ui.notifications.warn(L('NoToken', { name: caster.name }));
  const tokens = own.parent.tokens.filter(token => token.id !== own.id && token.actor).sort((a, b) => a.name.localeCompare(b.name));
  const id = await foundry.applications.api.DialogV2.prompt({
    window: { title: item.name },
    content: `<div class="form-group"><label>${L('Sought')}</label><select name="token"><option value="">${L('NothingThere')}</option>${tokens.map(token => `<option value="${token.id}">${escape(token.name)}</option>`).join('')}</select></div>`,
    ok: { callback: (event, ok) => ok.form.elements.token.value },
    rejectClose: false,
  });
  if (id === null || id === undefined) return;
  const target = id ? own.parent.tokens.get(id) : null;
  let text = L('NothingFound');
  if (target) {
    const from = middle(own);
    const to = middle(target);
    const metres = Math.round(Math.hypot(to.x - from.x, to.y - from.y) * own.parent.grid.distance / own.parent.grid.size);
    const range = Math.max(0, ...(item.system.ranges ?? []).filter(entry => ['radius', 'sphere'].includes(entry.indicator)).map(entry => entry.distance));
    if (!range || metres <= range) {
      text = L('Bearing', { direction: game.i18n.localize(`SKSK.Light.Direction.${compassDirection(to.x - from.x, to.y - from.y)}`), metres });
    }
  }
  await whisper(caster, item.name, line(text), ownerIds(caster));
}

/* ---------------------------------------- Sensors ---------------------------------------- */

const SENSOR = 'sensor';
const sensorEffects = actor => [...(actor?.effects ?? [])].filter(effect => effect.flags?.sksk?.[SENSOR]);

/** "Bis zu 10 Minuten", "Bis zu eine Stunde" -> an effect duration. */
function durationOf(text) {
  const source = String(text ?? '');
  const amount = Number(source.match(/\d+/)?.[0]) || 1;
  if (/Stunde/i.test(source)) return { value: amount, units: 'hours' };
  if (/Minute/i.test(source)) return { value: amount, units: 'minutes' };
  return {};
}

async function createSensor({ sceneId, x, y, itemUuid, targetUuid, tier }) {
  const scene = game.scenes.get(sceneId);
  const item = await fromUuid(itemUuid);
  const caster = item?.actor;
  if (!scene || !caster) return;
  const kind = item.system.rules.sensor;
  const eye = kind === 'eye';
  // One sensor per spell: a new one replaces the old.
  const old = sensorEffects(caster).filter(effect => effect.flags.sksk[SENSOR].spellUuid === item.uuid).map(effect => effect.id);
  if (old.length) await caster.deleteEmbeddedDocuments('ActiveEffect', old);

  const sight = sensorSight(eye ? tier : 0, caster.system.attributes?.per?.mod, getActorSkillLevel(caster, 'observation'));
  const detectionModes = Object.fromEntries(sight.detection.map(id => [id, { enabled: true, range: sight.range }]));
  const token = {
    name: L(eye ? 'EyeName' : 'SensorName', { name: caster.name }), texture: { src: 'icons/svg/eye.svg' }, width: 0.5, height: 0.5,
    disposition: tokenOf(caster)?.disposition ?? 1, actorLink: true,
    sight: { enabled: true, range: sight.range, visionMode: sight.visionMode, angle: eye ? 140 : 360 }, detectionModes,
  };
  const actor = await Actor.implementation.create({
    name: token.name, type: 'npc', img: 'icons/svg/eye.svg', ownership: caster.ownership,
    flags: { sksk: { sensorActor: true } }, prototypeToken: token,
    effects: [
      { name: L('Unseen'), img: 'icons/svg/invisible.svg', statuses: ['concealed'] },
      ...(eye ? [{
        name: L('EyeBody'), img: 'icons/svg/eye.svg', system: { changes: [
          { key: 'system.armorClass', type: 'override', value: '12', phase: 'final' },
          { key: 'system.magicResistance', type: 'override', value: '12', phase: 'final' },
        ] },
      }] : []),
    ],
  });
  if (!actor) return;
  if (eye) await actor.update({ 'system.life.max': 10, 'system.life.value': 10 });
  const size = scene.grid.size;
  const [placed] = await scene.createEmbeddedDocuments('Token', [{ ...token, actorId: actor.id, x: Math.round(x - size / 4), y: Math.round(y - size / 4) }]);
  await caster.createEmbeddedDocuments('ActiveEffect', [{
    name: `${L('SensorEffect')}: ${item.name}`, img: item.img, origin: item.uuid, duration: durationOf(item.system.duration),
    flags: { sksk: { marker: true, [SENSOR]: {
      actorId: actor.id, tokenUuid: placed.uuid, spellUuid: item.uuid, follow: kind === 'follow' ? targetUuid ?? '' : '',
      concentration: !!item.system.castingMethods?.concentration,
    } } },
  }]);
}
registerGmRelayAction('divineSensor', createSensor);

export async function sensorFromChat(element) {
  const { itemUuid, targets, tier } = decode(element);
  const item = await fromUuid(itemUuid);
  const caster = item?.actor;
  if (!caster?.isOwner) return noGm();
  if (!canvas.scene) return;
  const kind = item.system.rules?.sensor;
  let spot = null;
  let targetUuid = null;
  if (kind === 'follow') {
    const target = targetTokens()[0]?.document ?? (targets?.[0] ? await fromUuid(targets[0]) : null);
    if (!target || target.parent.id !== canvas.scene.id) return ui.notifications.warn(L('NoTargetHere'));
    spot = middle(target);
    targetUuid = target.uuid;
  } else {
    spot = await pickSpot(item.name, 1, caster.uuid, false);
  }
  if (!spot) return;
  await asGm('divineSensor', createSensor, { sceneId: canvas.scene.id, x: spot.x, y: spot.y, itemUuid, targetUuid, tier });
}

/** The token and the actor of a sensor go with its effect. */
async function removeSensor({ actorId, tokenUuid }) {
  const token = await fromUuid(tokenUuid);
  if (token) await token.delete();
  const actor = game.actors.get(actorId);
  if (actor?.flags?.sksk?.sensorActor) await actor.delete();
}

/** Lost Concentration ends the sensors held by it. */
export async function removeConcentrationSensors(actor) {
  const ids = sensorEffects(actor).filter(effect => effect.flags.sksk[SENSOR].concentration).map(effect => effect.id);
  if (ids.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
}

async function followSensors(moved) {
  for (const actor of getActorsInPlay()) {
    for (const effect of sensorEffects(actor)) {
      const data = effect.flags.sksk[SENSOR];
      if (data.follow !== moved.uuid) continue;
      const sensor = await fromUuid(data.tokenUuid);
      if (!sensor) continue;
      const size = moved.parent.grid.size;
      await sensor.update({ x: Math.round(moved.x + size * (moved.width / 2 - 0.25)), y: Math.round(moved.y + size * (moved.height / 2 - 0.25)) }, { animate: false });
    }
  }
}

/* ---------------------------------------- Schnelles Begreifen ---------------------------------------- */

const untilRest = (name, img, tier, changes = []) => ({
  name, img, flags: { sksk: { untilRest: tier } }, system: { changes },
});

async function quickStudy(actor, item) {
  const uses = (actor.getFlag('sksk', 'quickStudyUses') ?? 0) + 1;
  await actor.setFlag('sksk', 'quickStudyUses', uses);
  const again = uses - 1;
  if (!again) return '';
  const exhaust = levels => setStatusStacks(actor, 'exhaustion', getStatusStacks(actor, 'exhaustion') + levels);
  if (again === 1) {
    const change = key => ({ key, type: 'add', value: '-1', phase: 'initial' });
    await actor.createEmbeddedDocuments('ActiveEffect', [untilRest(L('Study.Headache'), item.img, 'genesung', [
      change('system.attributeRollAdvantage.wil'), change('system.attributeRollAdvantage.per'), change('system.attributeRollAdvantage.cha'),
      change('system.skillRollAdvantage.concentration'),
    ])]);
  } else if (again === 2) await exhaust(1);
  else if (again === 3) {
    await exhaust(2);
    await actor.createEmbeddedDocuments('ActiveEffect', [untilRest(L('Study.AutoFail'), item.img, 'genesung')]);
  }
  return line(`<strong>${L(`Study.Step${Math.min(4, again)}`)}</strong>`);
}

/** What a pause ends: effects that last "until the next pause" and the counters of the casts. */
export async function restDivination(actor, tier) {
  const long = tier === 'anpassung' || tier === 'genesung';
  if (!long) return;
  const ends = effect => {
    const until = effect.flags?.sksk?.untilRest;
    return until === 'anpassung' || (until === 'genesung' && tier === 'genesung');
  };
  const ids = actor.effects.filter(ends).map(effect => effect.id);
  if (ids.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
  if (actor.getFlag('sksk', 'prophecyCasts')) await actor.unsetFlag('sksk', 'prophecyCasts');
  if (tier === 'genesung' && actor.getFlag('sksk', 'quickStudyUses')) await actor.unsetFlag('sksk', 'quickStudyUses');
}

/* ---------------------------------------- Effects with their own rules ---------------------------------------- */

const casterOf = effect => (effect.origin ? fromUuidSync(effect.origin)?.actor ?? null : null);

/** Genauer Schlag (the recommendation is in rollRecommendation.mjs): the mark is used by the attack: the GM's client takes it off the creatures the attacking user aimed at. */
async function consumeAttackMarks(message) {
  if (!message.content?.includes('sksk-attack-block')) return;
  const attackerUuid = message.content.match(/data-attacker-uuid="([^"]+)"/)?.[1];
  const attacker = attackerUuid ? await fromUuid(attackerUuid) : ChatMessage.getSpeakerActor(message.speaker);
  if (!attacker) return;
  for (const token of message.author?.targets ?? []) {
    const ids = token.actor?.effects.filter(effect => effect.flags?.sksk?.attackMark && casterOf(effect) === attacker).map(effect => effect.id) ?? [];
    if (ids.length) await token.actor.deleteEmbeddedDocuments('ActiveEffect', ids);
  }
}

/** Voraussicht: its effects stay on one creature only. */
async function keepOneActive(effect) {
  const spell = effect.origin ? fromUuidSync(effect.origin) : null;
  if (!spell?.system?.rules?.oneActive) return;
  for (const actor of getActorsInPlay()) {
    if (actor === effect.parent) continue;
    const ids = actor.effects.filter(other => other.origin === effect.origin && !other.flags?.sksk?.marker).map(other => other.id);
    if (ids.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
  }
}

/** Register once at init (see sksk.mjs). */
export function registerDivinationHooks() {
  const isGm = () => game.user.id === game.users.activeGM?.id;
  const warn = error => console.warn('SKSK | Wahrsagung', error);
  Hooks.on('createActiveEffect', effect => {
    if (isGm() && effect.parent instanceof Actor) keepOneActive(effect).catch(warn);
  });
  Hooks.on('deleteActiveEffect', effect => {
    const data = effect.flags?.sksk?.[SENSOR];
    if (data && isGm()) removeSensor(data).catch(warn);
  });
  // A sensor that expired with its duration ends.
  Hooks.on('updateActiveEffect', effect => {
    if (isGm() && effect.flags?.sksk?.[SENSOR] && effect.duration?.expired) effect.delete().catch(warn);
  });
  Hooks.on('updateToken', (token, changes) => {
    if (isGm() && (changes.x !== undefined || changes.y !== undefined)) followSensors(token).catch(warn);
  });
  Hooks.on('createChatMessage', message => {
    if (isGm()) consumeAttackMarks(message).catch(warn);
  });
}
