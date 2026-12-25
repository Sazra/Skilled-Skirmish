/**
 * Gestaltwandel (shapeshifting): an actor takes the form of an NPC sheet.
 *
 * The shape is an ActiveEffect on the actor (helpers/shapeRules.mjs) with the options and a snapshot of the NPC's
 * values at the shifter's level. The actor's own data stays as it is: attributes, skills, size, speeds, natural armour
 * and martial arts attacks are read from the snapshot while the effect exists. Weapons, armour, talents, techniques
 * and spells of the NPC come along as temporary copies, the own equipment is put away (unless keepGear), and the
 * actor's tokens get the look and size of the NPC's prototype token. Ending the shape (or deleting the effect) undoes
 * all of it.
 *
 * Used by abilities (resourceUse.kind "shapeshift", data/resourceUse.mjs) and by the GM from the actor sheet.
 */
import {
  getShape, shapeAttributeValue, shapeLife, parseFormList, parseAttributeBonus, SHAPE_ATTRIBUTE_GROUPS,
  SHAPE_DEFAULTS,
} from './shapeRules.mjs';
import { getActorSkillLevel, isActorSkillUnlocked, getSkillStacks } from './skills.mjs';
import { computeFormLifeBase } from './life.mjs';
import { computeMovementSpeeds, getActorSizeCategory } from './movement.mjs';
import { grantBarrier, getBarrierTotal } from './barrier.mjs';
import { postActionChatCard } from './actions.mjs';
import { payAbilityCost, evaluateAbilityFormula } from './abilityRolls.mjs';
import { getChargeState, changeCharges, startChargeClocks } from './abilityCharges.mjs';
import { increaseStatusStacks } from './statusEffects.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';

/** The fields of a token a shape changes. */
const LOOK_KEYS = ['width', 'height', 'depth', 'texture', 'ring', 'sight', 'detectionModes'];
/** The NPC's item types that come along. */
const COPIED_TYPES = ['weapon', 'armor', 'technique', 'talent', 'spell'];
/** Active Effect keys the snapshot already covers - copied effects must not apply them a second time. */
const COVERED_KEYS = /^system\.(attributes|attributeBonuses|naturalModifierBonus|skillLevel|movement|baseArmorClass|naturalMaterialBonus|life|lifePerLevelBonus|sizeCategory)/;

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = text => `<div class="sksk-roll-line">${text}</div>`;
const pick = data => Object.fromEntries(LOOK_KEYS.filter(key => key in data).map(key => [key, data[key]]));

/* -------------------------------------------- */
/*  Snapshot                                    */
/* -------------------------------------------- */

/**
 * The values of a form for an actor.
 * @param {Actor} actor     The shifter, not currently shaped.
 * @param {Actor} form      The NPC.
 * @param {object} options  SHAPE_DEFAULTS plus level ("own": the form is computed at the shifter's level, "form": at its own).
 * @return {object}
 */
export function buildShapeValues(actor, form, options) {
  const ownLevel = actor.system.resources?.level?.value ?? 1;
  const level = options.level === 'form' ? (form.system.resources?.level?.value ?? 1) : ownLevel;
  const clone = form.clone({ 'system.resources.level.value': level }, { keepId: true });

  const attributes = Object.fromEntries(SHAPE_ATTRIBUTE_GROUPS.all.map(key => [key, clone.system.attributes[key]?.value ?? 10]));
  const attributeBonus = Object.fromEntries(Object.entries(parseAttributeBonus(options.attributeBonus))
    .map(([key, formula]) => [key, Math.floor(evaluateAbilityFormula(formula, actor))]));

  const skills = {};
  const unlocked = {};
  const stacks = {};
  for (const category of Object.values(CONFIG.SKSK.skills)) {
    for (const [key, def] of Object.entries(category)) {
      if (def.stackable) {
        const count = getSkillStacks(clone, key);
        if (count) stacks[key] = count;
      } else if (def.maxLevel === 1) {
        if (isActorSkillUnlocked(clone, key)) unlocked[key] = true;
      } else {
        const skillLevel = getActorSkillLevel(clone, key);
        if (skillLevel) skills[key] = skillLevel;
      }
    }
  }

  // The maximum Life of the form: its own Life plus Constitution, Health and Tenacity as they are in the shape.
  const takesCon = (SHAPE_ATTRIBUTE_GROUPS[options.attributes] ?? []).includes('con');
  const ownCon = actor.system.attributes?.con?.value ?? 10;
  const con = takesCon
    ? shapeAttributeValue({ form: attributes.con, own: ownCon, mode: options.attributeMode, bonus: attributeBonus.con })
    : ownCon;
  const skillInShape = key => (options.skills === 'form' ? (skills[key] ?? 0) : getActorSkillLevel(actor, key, { own: true }));
  const life = shapeLife({
    ...computeFormLifeBase(clone), level, conMod: Math.floor((con - 10) / 2), health: skillInShape('health'),
    tenacity: skillInShape('tenacity'), tenacityFactor: actor.system.tenacityEffectFactor ?? 1,
  });

  const token = form.prototypeToken.toObject();
  const look = pick(token);
  // A random token image cannot be resolved here - the portrait stands in.
  if (token.randomImg && look.texture) look.texture = { ...look.texture, src: form.img };

  return {
    attributes, attributeBonus, skills, unlocked, stacks, life, look,
    sizeCategory: getActorSizeCategory(clone),
    movement: computeMovementSpeeds(clone),
    attacks: clone.system.toObject().martialArtsAttacks ?? [],
    baseArmorClass: clone.system.baseArmorClass ?? 10,
    materialAdjustment: clone.system.naturalMaterialBonus?.adjustment ?? 0,
  };
}

/* -------------------------------------------- */
/*  Start and end                               */
/* -------------------------------------------- */

/** The copy of an item or effect of the form without the changes the snapshot already covers. */
function stripCovered(effect) {
  const system = effect.system;
  if (Array.isArray(system?.changes)) system.changes = system.changes.filter(change => !COVERED_KEYS.test(change.key));
  if (Array.isArray(effect.changes)) effect.changes = effect.changes.filter(change => !COVERED_KEYS.test(change.key));
  delete effect._id;
  return effect;
}

/**
 * Take the form of an NPC. Costs are not handled here (useShapeshiftAbility).
 * @param {Actor} actor
 * @param {Actor} form      The NPC.
 * @param {object} [choice] SHAPE_DEFAULTS values, plus level, abilityKey ("itemId:abilityIndex") and lines (chat).
 * @return {Promise<boolean>}
 */
export async function startShapeshift(actor, form, choice = {}) {
  const options = { ...SHAPE_DEFAULTS, level: 'own', ...choice };
  if (getShape(actor)) await endShapeshift(actor, { reason: 'replaced' });

  const values = buildShapeValues(actor, form, options);
  const rounds = Math.max(0, Math.floor(evaluateAbilityFormula(String(options.rounds || '0'), actor)));
  if (options.life === 'barrier' && getBarrierTotal(actor) >= values.life) {
    ui.notifications.warn(L('SKSK.Shape.BarrierTooStrong', { barrier: getBarrierTotal(actor), life: values.life }));
    return false;
  }

  const equipped = options.keepGear ? [] : actor.items.filter(item => item.system.equipped === true).map(item => item.id);
  const data = {
    name: form.name,
    sourceUuid: form.uuid,
    abilityKey: options.abilityKey ?? '',
    options: {
      attributes: options.attributes, attributeMode: options.attributeMode, skills: options.skills, life: options.life,
      canEnd: options.canEnd !== false, endApCost: Number(options.endApCost) || 0, keepGear: !!options.keepGear,
      exhaustionOnZero: Number(options.exhaustionOnZero) || 0,
    },
    values,
    own: { life: actor.system.life.value, negativeLife: actor.system.negativeLife.value, equipped },
    rounds,
    endsAt: rounds ? game.time.worldTime + rounds * 6 : null,
  };
  const [effect] = await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: L('SKSK.Shape.EffectName', { form: form.name }), img: form.img, origin: actor.uuid,
    flags: { sksk: { shape: data } },
  }]);

  if (equipped.length) await actor.updateEmbeddedDocuments('Item', equipped.map(id => ({ _id: id, 'system.equipped': false })));
  const items = form.items.filter(item => COPIED_TYPES.includes(item.type)).map(item => {
    const copy = item.toObject();
    delete copy._id;
    copy.effects = (copy.effects ?? []).map(stripCovered);
    // With the own equipment in use, the form's armour stays unworn (only one armour at a time).
    if (options.keepGear && copy.type === 'armor') copy.system.equipped = false;
    foundry.utils.setProperty(copy, 'flags.sksk.shapeItem', effect.id);
    return copy;
  });
  if (items.length) await actor.createEmbeddedDocuments('Item', items);
  // The form's own effects (senses, immunities ...), without its conditions.
  const effects = form.effects.filter(entry => !entry.statuses?.size && !entry.flags?.sksk?.barrier && !entry.flags?.sksk?.shape)
    .map(entry => {
      const copy = stripCovered(entry.toObject());
      foundry.utils.setProperty(copy, 'flags.sksk.shapeEffect', effect.id);
      return copy;
    });
  if (effects.length) await actor.createEmbeddedDocuments('ActiveEffect', effects);

  if (options.life === 'form') await actor.update({ 'system.life.value': values.life });
  if (options.life === 'barrier') {
    await grantBarrier(actor, {
      amount: values.life, stackable: false, duration: rounds ? { value: rounds, units: 'rounds' } : null,
      name: form.name, origin: effect.uuid,
    });
  }
  await updateShapeTokens(actor, values.look);

  const lines = [...(options.lines ?? []), line(L('SKSK.Shape.Takes', { actor: esc(actor.name), form: esc(form.name) }))];
  if (options.life === 'form') lines.push(line(L('SKSK.Shape.LifePool', { life: values.life })));
  if (options.life === 'barrier') lines.push(line(L('SKSK.Shape.LifeBarrier', { life: values.life })));
  if (rounds) lines.push(line(L('SKSK.Shape.Lasts', { rounds })));
  await postActionChatCard(actor, L('SKSK.Shape.Title'), null, 0, lines.join(''));
  return true;
}

/** Actors whose shape is being ended right now (two triggers may come at once). */
const ending = new Set();

/**
 * End the running shape of an actor.
 * @param {Actor} actor
 * @param {object} [context]
 * @param {"ended"|"time"|"life"|"barrier"|"replaced"} [context.reason]
 * @return {Promise<void>}
 */
export async function endShapeshift(actor, { reason = 'ended' } = {}) {
  const shape = getShape(actor);
  if (!shape || ending.has(actor.uuid)) return;
  ending.add(actor.uuid);
  try {
    // "handled": the deletion hook leaves the clean up to this call, so it is finished when this returns.
    await actor.deleteEmbeddedDocuments('ActiveEffect', [shape.effectId], { sksk: { handled: true } });
    await cleanUp(actor, shape, shape.effectId, reason);
  } finally {
    ending.delete(actor.uuid);
  }
}

/** Undo everything a shape did besides the values the effect itself carried. */
async function cleanUp(actor, shape, effectId, reason) {
  const items = actor.items.filter(item => item.flags?.sksk?.shapeItem === effectId).map(item => item.id);
  if (items.length) await actor.deleteEmbeddedDocuments('Item', items);
  const layerOrigin = `${actor.uuid}.ActiveEffect.${effectId}`;
  const effects = actor.effects.filter(effect => effect.flags?.sksk?.shapeEffect === effectId
    || (effect.flags?.sksk?.barrier && effect.origin === layerOrigin)).map(effect => effect.id);
  if (effects.length) await actor.deleteEmbeddedDocuments('ActiveEffect', effects);

  const equipped = (shape.own?.equipped ?? []).filter(id => actor.items.get(id)).map(id => ({ _id: id, 'system.equipped': true }));
  if (equipped.length) await actor.updateEmbeddedDocuments('Item', equipped);
  // The own Life returns (the form's pool is gone with the effect).
  if (shape.options.life === 'form') {
    await actor.update({
      'system.life.value': Math.min(shape.own.life, actor.system.life.max),
      'system.negativeLife.value': shape.own.negativeLife,
    });
  }
  await updateShapeTokens(actor, null);

  if (reason === 'replaced') return;
  const lines = [line(L(`SKSK.Shape.Ended.${reason}`, { actor: esc(actor.name), form: esc(shape.name) }))];
  if (reason === 'life' && shape.options.exhaustionOnZero > 0) {
    await increaseStatusStacks(actor, 'exhaustion', shape.options.exhaustionOnZero);
    lines.push(line(L('SKSK.Shape.Exhaustion', { amount: shape.options.exhaustionOnZero })));
  }
  await postActionChatCard(actor, L('SKSK.Shape.Title'), null, 0, lines.join(''));
}

/**
 * End the shape by the actor's own will (sheet, Actions window, the ability again): not if it cannot be ended
 * (only the GM can then), for its AP cost.
 * @param {Actor} actor
 * @return {Promise<void>}
 */
export async function requestEndShapeshift(actor) {
  const shape = getShape(actor);
  if (!shape) return;
  if (!shape.options.canEnd && !game.user.isGM) return ui.notifications.warn(L('SKSK.Shape.CannotEnd', { form: shape.name }));
  if (shape.options.endApCost > 0 && (await payAbilityCost(actor, shape.options.endApCost, 0, 0)) === null) return;
  return endShapeshift(actor);
}

/* -------------------------------------------- */
/*  Tokens                                      */
/* -------------------------------------------- */

/** The tokens showing an actor: every linked token on every scene, or the token of an unlinked actor. */
function tokensOf(actor) {
  if (actor.isToken) return actor.token ? [actor.token] : [];
  return game.scenes.contents.flatMap(scene => scene.tokens.filter(token => token.actorLink && token.actorId === actor.id));
}

/** Update data that replaces the given look fields as a whole. */
function replacing(look) {
  const Replace = foundry.data.operators.ForcedReplacement;
  return Object.fromEntries(Object.entries(look).map(([key, value]) => [key, value && typeof value === 'object' ? Replace.create(value) : value]));
}

/** Give a token the look of a form, or (look null) its own again. */
async function setTokenLook(token, look) {
  const original = token.flags?.sksk?.shapeOriginal;
  if (look) {
    await token.update({ ...replacing(look), 'flags.sksk.shapeOriginal': original ?? pick(token.toObject()) }, { animate: false });
  } else if (original) {
    await token.update(replacing(original), { animate: false });
    await token.unsetFlag('sksk', 'shapeOriginal');
  }
}

/** All tokens of an actor; a player without the right to change tokens lets the GM do it. */
async function updateShapeTokens(actor, look) {
  const tokens = tokensOf(actor);
  if (!tokens.length) return;
  if (!game.user.isGM && requestGmAction('shapeTokens', { actorUuid: actor.uuid, look })) return;
  for (const token of tokens) await setTokenLook(token, look);
}

registerGmRelayAction('shapeTokens', async ({ actorUuid, look }) => {
  const actor = await fromUuid(actorUuid);
  if (actor) for (const token of tokensOf(actor)) await setTokenLook(token, look);
});

/* -------------------------------------------- */
/*  Abilities and dialog                        */
/* -------------------------------------------- */

/** The NPCs of a form list (names or uuids of world actors); blank = every NPC for the GM. */
export function findForms(text) {
  const entries = parseFormList(text);
  if (!entries.length) return game.user.isGM ? game.actors.filter(actor => actor.type === 'npc') : [];
  return entries.map(entry => (entry.startsWith('Actor.') ? game.actors.get(entry.slice(6)) : null)
    ?? game.actors.find(actor => actor.type === 'npc' && actor.name === entry)).filter(Boolean);
}

const optionTags = (choices, selected) => Object.entries(choices)
  .map(([value, label]) => `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`).join('');
const group = (label, field) => `<div class="form-group"><label>${L(label)}</label><div class="form-fields">${field}</div></div>`;
const choicesOf = (prefix, keys) => Object.fromEntries(keys.map(key => [key, L(`${prefix}.${key}`)]));

/** Ask for a form; with "full" also for every option. Resolves to {form, ...options} or null. */
async function promptShape(title, forms, { full = false } = {}) {
  const sorted = [...forms].sort((a, b) => a.name.localeCompare(b.name));
  let content = group('SKSK.Shape.Form', `<select name="form">${optionTags(Object.fromEntries(sorted.map(f => [f.uuid, f.name])), sorted[0].uuid)}</select>`);
  if (full) {
    const select = (name, prefix, keys, selected) => `<select name="${name}">${optionTags(choicesOf(prefix, keys), selected)}</select>`;
    content += group('SKSK.Shape.Attributes', select('attributes', 'SKSK.Shape.AttributeGroup', Object.keys(SHAPE_ATTRIBUTE_GROUPS), 'physical'))
      + group('SKSK.Shape.AttributeMode', select('attributeMode', 'SKSK.Shape.Mode', ['replace', 'add'], 'replace'))
      + group('SKSK.Shape.Skills', select('skills', 'SKSK.Shape.SkillMode', ['own', 'form'], 'own'))
      + group('SKSK.Shape.Life', select('life', 'SKSK.Shape.LifeMode', ['own', 'barrier', 'form'], 'form'))
      + group('SKSK.Shape.Level', select('level', 'SKSK.Shape.LevelMode', ['own', 'form'], 'own'))
      + group('SKSK.Shape.Rounds', '<input type="number" name="rounds" min="0" step="1" value="0">')
      + group('SKSK.Shape.KeepGear', '<input type="checkbox" name="keepGear">')
      + group('SKSK.Shape.CanEnd', '<input type="checkbox" name="canEnd" checked>');
  }
  const result = await foundry.applications.api.DialogV2.wait({
    window: { title },
    content,
    rejectClose: false,
    buttons: [
      {
        action: 'shift', label: L('SKSK.Shape.Transform'), default: true,
        callback: (event, button) => Object.fromEntries([...button.form.elements].filter(el => el.name)
          .map(el => [el.name, el.type === 'checkbox' ? el.checked : el.value])),
      },
      { action: 'cancel', label: L('SKSK.Shape.Cancel') },
    ],
  });
  if (!result || typeof result !== 'object') return null;
  const form = sorted.find(entry => entry.uuid === result.form);
  return form ? { ...result, form } : null;
}

/**
 * The sheet's button: ends a running shape, else (GM) asks for an NPC and the options.
 * @param {Actor} actor
 * @return {Promise<void>}
 */
export async function openShapeshiftDialog(actor) {
  if (getShape(actor)) return requestEndShapeshift(actor);
  if (!game.user.isGM) return ui.notifications.warn(L('SKSK.Shape.OnlyGM'));
  const forms = game.actors.filter(entry => entry.type === 'npc' && entry.id !== actor.id);
  if (!forms.length) return ui.notifications.warn(L('SKSK.Shape.NoNpc'));
  const choice = await promptShape(L('SKSK.Shape.Title'), forms, { full: true });
  if (choice) await startShapeshift(actor, choice.form, choice);
}

/**
 * Kind "shapeshift": choose one of the ability's forms, pay, take it. A running shape has to end first - another
 * ability must not get rid of a form that cannot be ended.
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<void>}
 */
export async function useShapeshiftAbility(actor, item, ability) {
  const running = getShape(actor);
  if (running) return ui.notifications.warn(L('SKSK.Shape.AlreadyShaped', { form: running.name }));
  const config = { ...SHAPE_DEFAULTS, ...ability.resourceUse.shape };
  const forms = findForms(config.forms);
  if (!forms.length) return ui.notifications.warn(L('SKSK.Shape.NoForm', { name: ability.name, forms: config.forms || '-' }));
  const choice = await promptShape(ability.name, forms);
  if (!choice) return;

  // Checked before anything is paid: a Barrier form needs a Barrier stronger than what is already there.
  if (config.life === 'barrier') {
    const { life } = buildShapeValues(actor, choice.form, { ...config, level: 'own' });
    if (getBarrierTotal(actor) >= life) return ui.notifications.warn(L('SKSK.Shape.BarrierTooStrong', { barrier: getBarrierTotal(actor), life }));
  }
  const charges = getChargeState(actor, ability);
  const lines = await payAbilityCost(actor, ability.apCost, ability.rpCost, ability.manaCost, ability.resourceCost);
  if (lines === null) return;
  if (charges.has) {
    await changeCharges(actor, ability, -1);
    if (charges.used === 0) await startChargeClocks(ability);
  }
  await startShapeshift(actor, choice.form, { ...config, level: 'own', abilityKey: `${item.id}:${ability.index ?? ''}`, lines });
}

/* -------------------------------------------- */
/*  Time, Life and documents                    */
/* -------------------------------------------- */

/**
 * At the start of the actor's turn: the rounds of its shape run down.
 * @param {Actor} actor
 * @return {Promise<string[]>}   Description lines of the turn start card.
 */
export async function handleShapeTurnStart(actor) {
  const shape = getShape(actor);
  if (!shape || !(shape.rounds > 0)) return [];
  if (shape.rounds > 1) {
    await actor.effects.get(shape.effectId).update({ 'flags.sksk.shape.rounds': shape.rounds - 1 });
    return [];
  }
  await endShapeshift(actor, { reason: 'time' });
  return [];
}

const inStartedCombat = actor => game.combats.some(combat => combat.started && combat.combatants.some(c => c.actor?.uuid === actor.uuid));

/** The hooks of the shapes (once, at init). */
export function registerShapeHooks() {
  // Outside combat the duration runs with the world time.
  Hooks.on('updateWorldTime', async worldTime => {
    if (game.user !== game.users.activeGM) return;
    const unlinked = canvas?.tokens?.placeables.filter(token => !token.document.actorLink).map(token => token.actor) ?? [];
    for (const actor of [...game.actors, ...unlinked]) {
      const shape = getShape(actor);
      if (shape?.endsAt && worldTime >= shape.endsAt && !inStartedCombat(actor)) await endShapeshift(actor, { reason: 'time' });
    }
  });

  // The form's Life falling to 0 ends the shape instead of bringing the actor down.
  Hooks.on('preUpdateActor', (actor, changes, context) => {
    const next = foundry.utils.getProperty(changes, 'system.life.value');
    if (next === undefined || next > 0) return;
    const shape = getShape(actor);
    if (shape?.options.life !== 'form') return;
    foundry.utils.setProperty(changes, 'system.life.value', shape.own.life);
    foundry.utils.setProperty(changes, 'system.negativeLife.value', shape.own.negativeLife);
    context.skskShapeDown = true;
  });
  Hooks.on('updateActor', (actor, changes, context, userId) => {
    if (context.skskShapeDown && userId === game.user.id) endShapeshift(actor, { reason: 'life' });
  });

  Hooks.on('deleteActiveEffect', (effect, context, userId) => {
    const actor = effect.parent;
    if (userId !== game.user.id || !(actor instanceof Actor)) return;
    const own = effect.flags?.sksk?.shape;
    if (own) {
      // Removed by hand (effects list) instead of through endShapeshift.
      if (!context.sksk?.handled) cleanUp(actor, own, effect.id, 'ended');
      return;
    }
    // The Barrier of a Barrier form is used up or replaced by a stronger one.
    const shape = effect.flags?.sksk?.barrier ? getShape(actor) : null;
    if (shape && effect.origin === `${actor.uuid}.ActiveEffect.${shape.effectId}`) endShapeshift(actor, { reason: 'barrier' });
  });

  // Switching the effect off is ending the shape.
  Hooks.on('updateActiveEffect', (effect, changes, context, userId) => {
    if (userId === game.user.id && changes.disabled && effect.flags?.sksk?.shape && effect.parent instanceof Actor) effect.delete();
  });

  // A token placed while the actor is shaped looks like the form.
  Hooks.on('preCreateToken', token => {
    if (!token.actorLink) return;
    const shape = getShape(game.actors.get(token.actorId));
    if (!shape) return;
    token.updateSource({ ...replacing(shape.values.look), 'flags.sksk.shapeOriginal': pick(token.toObject()) });
  });
}
