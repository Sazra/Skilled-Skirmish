/**
 * What a spell grants beyond its cast (data/spell.mjs#actions): buttons on its card (Luftspeer's explosion) and
 * temporary actions in the Actions window while it holds (Investitur des Windes, Tornado, Kontrolliere die Winde).
 * A temporary action is offered while the caster carries an effect of that spell - its own effect, or the one the
 * area of the spell put there (helpers/spellArea.mjs). Also the check some spells ask for.
 */
import { pickArea, moveArea, setAreaMode, lowerArea, detonate } from './spellArea.mjs';
import { reinforceShield, shieldTargetOf } from './fireSpells.mjs';
import { reinforceStormShield, stormShieldOf } from './stormShield.mjs';
import { actionApCost, parseModes } from './spellActionRules.mjs';
import { getActorSkillLevel, getSkillLabel } from './skills.mjs';
import { isActorsOwnTurn, isCombatActive, payManaCost } from './statusEffects.mjs';
import { evaluateResourceFormula } from './resourceDefinitions.mjs';
import { chooseGenericRollMode, evaluateD20WithMode } from './criticalRolls.mjs';
import { postSpellActionCard, postSpellAttackCard, rollSpellItem } from './spell-rolls.mjs';
import { conjureScythe } from './deathSpells.mjs';
import { getActorsInPlay, getOngoing, endOngoing } from './ongoing.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { detectAgain, releaseChains, chainActions, chainSaveAction } from './lightSpells.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.SpellAction.${key}`, data) : game.i18n.localize(`SKSK.SpellAction.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;

/** What an action costs this actor, as it is shown. */
function costOf(actor, action) {
  const ap = actionApCost(action, action.fastSkill ? getActorSkillLevel(actor, action.fastSkill) : 0);
  return { ap, rp: action.rpCost };
}

export function actionCostLabel({ ap, rp }) {
  return [ap ? `${ap} AP` : null, rp ? `${rp} RP` : null].filter(Boolean).join(' / ');
}

/**
 * The temporary actions an actor has right now.
 * @return {Array<{effectId: string, index: number, label: string, spell: string, img: string, cost: string, note: string}>}
 */
export function getTemporaryActions(actor) {
  const bySpell = new Map();
  for (const effect of actor?.effects ?? []) {
    if (effect.disabled || effect.duration?.expired || !effect.origin) continue;
    let item = null;
    try {
      item = fromUuidSync(effect.origin);
    } catch {
      continue;
    }
    // Only the caster's own spells: a creature someone else's spell lies on gets nothing from it.
    if (item?.type !== 'spell' || item.actor?.uuid !== actor.uuid) continue;
    const area = effect.getFlag('sksk', 'spellActions');
    if (bySpell.has(item.uuid) && !area) continue;
    bySpell.set(item.uuid, { effect, item, area });
  }
  // Himmelskettensiegel: a chained creature rolls its save from here as well.
  const result = chainActions(actor);
  for (const { effect, item, area } of bySpell.values()) {
    for (const [index, action] of (item.system.actions ?? []).entries()) {
      if (action.where !== 'temporary' || (['move', 'mode', 'lower'].includes(action.kind) && !area)) continue;
      // Only after a cast with (or without) a variant: Blitzhagel charged casts Sturmschrot instead.
      if (action.onlyVariant && (castOf(item).variants ?? []).includes(Math.abs(action.onlyVariant) - 1) !== action.onlyVariant > 0) continue;
      const cost = [actionCostLabel(costOf(actor, action)), action.manaCost ? `${action.manaCost} Mana` : ''].filter(Boolean).join(' / ');
      result.push({
        effectId: effect.id, index, spell: item.name, img: item.img, label: action.label || item.name,
        cost, note: action.note,
      });
    }
  }
  return result;
}

/** Pay AP, or RP outside the own turn - only in Combat. Returns the chat line, or null if it cannot be paid. */
async function payAction(actor, action) {
  const { ap, rp } = costOf(actor, action);
  // An action without a cost (Luftspeer's explosion) says nothing about paying.
  if (!ap && !rp) return '';
  if (!isCombatActive()) return game.i18n.localize('SKSK.Action.FreeOutsideCombat');
  const offTurn = !isActorsOwnTurn(actor);
  const useRp = offTurn && rp > 0;
  const pool = useRp ? 'reactionPoints' : 'actionPoints';
  const cost = useRp ? rp : ap;
  const points = actor.system[pool].value;
  if (points < cost) {
    ui.notifications.warn(game.i18n.localize(useRp ? 'SKSK.Ongoing.NoRp' : 'SKSK.Ongoing.NoAp'));
    return null;
  }
  if (cost) await actor.update({ [`system.${pool}.value`]: points - cost });
  return L('Paid', { cost: `${cost} ${useRp ? 'RP' : 'AP'}` });
}

async function post(actor, item, html) {
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="sksk-chat-card sksk-action-card">${line(`<strong>${escape(item.name)}</strong>`)}${html}</div>`,
  });
}

/** What the cast of this spell was made with (Überladung and the like), noted on the spell. */
const castOf = item => item.getFlag('sksk', 'actionCast') ?? {};

/** Use a temporary action (Actions window). */
export async function useTemporaryAction(actor, effectId, index) {
  if (index === -1) return chainSaveAction(actor, effectId);
  const effect = actor.effects.get(effectId);
  const item = effect ? await fromUuid(effect.origin) : null;
  const action = item?.system.actions?.[index];
  if (!action) return ui.notifications.warn(L('Gone'));
  const stamp = `${item.id}-${index}`;
  if (action.oncePerRound && isCombatActive()) {
    const used = actor.getFlag('sksk', `actionRound.${stamp}`);
    if (used?.combat === game.combat.id && used.round === game.combat.round) return ui.notifications.warn(L('OncePerRound'));
  }
  if (action.manaCost > actor.system.mana.value) return ui.notifications.warn(game.i18n.format('SKSK.Fire.NotEnoughMana', { cost: action.manaCost }));
  /** The Mana and the once-a-round mark, once the action has really happened. */
  const spend = async () => {
    if (action.manaCost) await payManaCost(actor, action.manaCost);
    if (action.oncePerRound && isCombatActive()) await actor.setFlag('sksk', `actionRound.${stamp}`, { combat: game.combat.id, round: game.combat.round });
    return action.manaCost ? ` ${action.manaCost} Mana.` : '';
  };
  if (action.kind === 'mode') return chooseMode(actor, item, effect, action);
  if (action.kind === 'release') return releaseChains(actor, item);
  if (action.kind === 'dismiss') return dismissSpell(actor, item, action);
  if (action.kind === 'detect') {
    if (!canPay(actor, action)) return;
    const paid = await payAction(actor, action);
    if (paid === null) return;
    await spend();
    return detectAgain(actor, effect);
  }
  if (action.kind === 'control') return controlCreature(actor, item, action, spend);
  if (action.kind === 'move') {
    const max = action.moveDistance ? evaluateResourceFormula(action.moveDistance, actor) : 0;
    // Paid once the area stands: a cancelled or too far placement costs nothing.
    if (!canPay(actor, action)) return;
    const moved = await moveArea(actor, effect, max);
    if (!moved) return;
    const paid = (await payAction(actor, action) ?? '') + await spend();
    // Feuerwand: who it is dragged over takes its damage (card with the save).
    if (action.savingThrowIndex !== null && action.savingThrowIndex !== undefined) {
      return postSpellActionCard(item, index, { ...castOf(item), moved: Math.round(moved.metres) }, paid);
    }
    return post(actor, item, line(L('Moved', { name: escape(actor.name) })) + (paid ? line(paid) : ''));
  }
  if (['lower', 'explode', 'reinforce', 'cast'].includes(action.kind)) {
    if (!canPay(actor, action)) return;
    // "cast": another spell of the caster for free (Investitur: Hitzestrahl).
    const spell = action.kind === 'cast' ? castableSpell(actor, action, item) : null;
    if (action.kind === 'cast' && !spell) return ui.notifications.warn(L('SpellMissing', { name: action.spell }));
    const paid = await payAction(actor, action);
    if (paid === null) return;
    const all = paid + await spend();
    if (action.kind === 'cast') return rollSpellItem(spell, 0, 0, -1, [], null, 1, null, { name: item.name }, false, false, false, true);
    if (action.kind === 'lower') {
      await lowerArea(effect);
      return post(actor, item, line(escape(action.label)) + (all ? line(all) : ''));
    }
    if (action.kind === 'explode') {
      await detonate(item.uuid);
      return post(actor, item, line(escape(action.label)) + (all ? line(all) : ''));
    }
    const target = await shieldTargetOf(actor, effect) ?? actor;
    const grown = stormShieldOf(target) ? await reinforceStormShield(target) : await reinforceShield(target);
    return post(actor, item, grown + (all ? line(all) : ''));
  }
  if (action.kind === 'attack' || action.kind === 'scythe') {
    if (!canPay(actor, action) || !await aim(actor, item, action)) return;
    let paid = await payAction(actor, action);
    if (paid === null) return;
    paid += await spend();
    if (action.kind === 'attack') return postSpellAttackCard(item, castOf(item), paid, action.savingThrowIndex);
    return post(actor, item, await conjureScythe(actor, item) + (paid ? line(paid) : ''));
  }
  return rollAction(actor, item, action, index, castOf(item), spend);
}

/**
 * The spell an action casts: the caster's own, otherwise the world's (Blitzhagel casts what its caster need not know);
 * with the dice of the action instead of its own. An action with a saving throw gives its DC to the saves of the cast
 * spell (Blitzhagel: 16).
 */
function castableSpell(actor, action, caller) {
  const named = other => other.type === 'spell' && other.name === action.spell;
  const own = actor.items.find(named);
  const source = own ?? game.items.find(named);
  const save = caller.system.savingThrows?.[action.savingThrowIndex ?? -1];
  const dc = save ? save.baseValue + (castOf(caller).dcBonus?.[action.savingThrowIndex] ?? 0) : 0;
  if (!source || (own && !action.formula && !dc)) return source ?? null;
  let system = source.system;
  if (action.formula || dc) {
    const data = source.system.toObject();
    if (action.formula) for (const damage of data.damages) damage.formula = action.formula;
    if (dc) data.rules.castDc = dc;
    system = new source.system.constructor(data, { parent: source });
  }
  return new Proxy(source, {
    get(target, prop) {
      if (prop === 'actor') return actor;
      if (prop === 'system') return system;
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

/** An attack with a template of its own (Sturmrufen's bolt): place it, which targets who stands in it. */
async function aim(actor, item, action) {
  if (!action.indicator || !(action.distance > 0)) return true;
  return !!await pickArea(`${item.name}: ${action.label}`, action.indicator, action.distance, null, actor.uuid);
}

/** Whether the AP (or RP) for an action are there, without taking them. */
function canPay(actor, action) {
  if (!isCombatActive()) return true;
  const { ap, rp } = costOf(actor, action);
  const useRp = !isActorsOwnTurn(actor) && rp > 0;
  const enough = actor.system[useRp ? 'reactionPoints' : 'actionPoints'].value >= (useRp ? rp : ap);
  if (!enough) ui.notifications.warn(game.i18n.localize(useRp ? 'SKSK.Ongoing.NoRp' : 'SKSK.Ongoing.NoAp'));
  return enough;
}

async function rollAction(actor, item, action, index, cast, spend = null) {
  if (!canPay(actor, action)) return;
  if (action.indicator && action.distance > 0) {
    const picked = await pickArea(`${item.name}: ${action.label}`, action.indicator, action.distance, null, actor.uuid);
    if (!picked) return;
  }
  const paid = await payAction(actor, action);
  if (paid === null) return;
  return postSpellActionCard(item, index, cast, paid + (spend ? await spend() : ''));
}

async function chooseMode(actor, item, effect, action) {
  const modes = parseModes(action.modes);
  const current = effect.getFlag('sksk', 'spellActions')?.mode ?? '';
  const options = [...modes, { id: 'stopped', label: L('Stopped') }]
    .map(mode => `<option value="${escape(mode.id)}" ${mode.id === current ? 'selected' : ''}>${escape(mode.label)}</option>`).join('');
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: `${item.name}: ${action.label}` },
    content: `<div class="form-group"><label>${L('Mode')}</label><select name="mode">${options}</select></div>`,
    ok: { callback: (event, button) => button.form.elements.mode.value },
    rejectClose: false,
  });
  if (!picked || picked === current) return;
  const paid = await payAction(actor, action);
  if (paid === null) return;
  await setAreaMode(actor, effect, picked);
  const label = modes.find(mode => mode.id === picked)?.label ?? L('Stopped');
  return post(actor, item, line(L('ModeSet', { mode: escape(label) })) + line(paid));
}

/**
 * Puppenspieler: an action of the creature held by the spell. The caster pays AP or RP, the creature its own AP, and it
 * may get an effect (Stillhalten).
 */
async function controlCreature(actor, item, action, spend) {
  const target = getActorsInPlay().find(other => other.effects.some(effect => getOngoing(effect)?.spellUuid === item.uuid
    && getOngoing(effect).casterUuid === actor.uuid));
  if (!target) return ui.notifications.warn(game.i18n.format('SKSK.Water.NoControlled', { name: item.name }));
  const targetAp = isCombatActive() ? action.targetApCost : 0;
  if (targetAp > target.system.actionPoints.value) return ui.notifications.warn(game.i18n.format('SKSK.Water.NoTargetAp', { target: target.name }));
  if (!canPay(actor, action)) return;
  const paid = await payAction(actor, action);
  if (paid === null) return;
  const request = { targetUuid: target.uuid, ap: targetAp, itemUuid: item.uuid, effectId: action.targetEffectId };
  if (target.isOwner) await applyControl(request);
  else requestGmAction('controlCreature', request);
  return post(actor, item, line(`${escape(action.label)}: ${escape(target.name)}`) + (action.note ? line(escape(action.note)) : '')
    + (targetAp ? line(game.i18n.format('SKSK.Water.ControlPaid', { target: escape(target.name), ap: targetAp })) : '')
    + line(paid + (spend ? await spend() : '')));
}

async function applyControl({ targetUuid, ap, itemUuid, effectId }) {
  const target = await fromUuid(targetUuid);
  if (!target) return;
  if (ap) await target.update({ 'system.actionPoints.value': Math.max(0, target.system.actionPoints.value - ap) });
  const item = effectId ? await fromUuid(itemUuid) : null;
  const source = item?.effects.get(effectId)?.toObject();
  if (!source) return;
  delete source._id;
  source.origin = itemUuid;
  source.transfer = false;
  const old = target.effects.filter(effect => effect.origin === itemUuid && effect.name === source.name).map(effect => effect.id);
  if (old.length) await target.deleteEmbeddedDocuments('ActiveEffect', old);
  await target.createEmbeddedDocuments('ActiveEffect', [source]);
}
registerGmRelayAction('controlCreature', applyControl);

/* ---------------------------------------- Card buttons ---------------------------------------- */

const button = (action, data, label) => `<button type="button" class="sksk-roll-hit-eval" data-action="${action}" data-spell="${encodeURIComponent(JSON.stringify(data))}">${label}</button>`;
const decode = element => JSON.parse(decodeURIComponent(element.dataset.spell));

/** The buttons of the actions that sit on the cast card. */
export function renderCardActions(item, cast) {
  return (item.system.actions ?? []).map((action, index) => {
    if (action.where !== 'card') return '';
    const cost = actionCostLabel(costOf(item.actor, action));
    return (action.note ? line(escape(action.note)) : '')
      + button('spellCardAction', { itemUuid: item.uuid, index, cast }, `${escape(action.label)}${cost ? ` (${cost})` : ''}`);
  }).join('');
}

export async function cardActionFromChat(element) {
  const { itemUuid, index, cast, upkeep } = decode(element);
  const item = await fromUuid(itemUuid);
  const action = item?.system.actions?.[index];
  if (!action || !item.actor) return ui.notifications.warn(L('Gone'));
  if (!item.actor.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  if (action.kind === 'dismiss') return dismissSpell(item.actor, item, action);
  if (action.kind === 'attack') {
    // Lebendreich: the attack of the cast is paid with the spell, the one of every further turn costs its Mana.
    const mana = upkeep ? action.manaCost : 0;
    if (mana > item.actor.system.mana.value) return ui.notifications.warn(game.i18n.format('SKSK.Fire.NotEnoughMana', { cost: action.manaCost }));
    if (!canPay(item.actor, action) || !await aim(item.actor, item, action)) return;
    let paid = await payAction(item.actor, action);
    if (paid === null) return;
    if (mana) {
      await payManaCost(item.actor, mana);
      paid += ` ${mana} Mana.`;
    }
    return postSpellAttackCard(item, cast, paid, action.savingThrowIndex);
  }
  return rollAction(item.actor, item, action, index, cast);
}

/** The caster lifts the spell from the targeted creatures (Geas). */
async function dismissSpell(actor, item, action) {
  const held = target => target.effects.filter(effect => getOngoing(effect)?.spellUuid === item.uuid);
  const targets = [...(game.user.targets ?? [])].map(token => token.actor).filter(target => target && held(target).length);
  if (!targets.length) return ui.notifications.warn(L('NothingToDismiss'));
  const paid = await payAction(actor, action);
  if (paid === null) return;
  for (const target of targets) {
    if (target.isOwner) await endSpellOn({ actorUuid: target.uuid, spellUuid: item.uuid });
    else if (!requestGmAction('dismissSpell', { actorUuid: target.uuid, spellUuid: item.uuid })) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  }
  return post(actor, item, line(L('Dismissed', { names: escape(targets.map(target => target.name).join(', ')) })) + (paid ? line(paid) : ''));
}

async function endSpellOn({ actorUuid, spellUuid }) {
  const actor = await fromUuid(actorUuid);
  for (const effect of actor?.effects.filter(effect => getOngoing(effect)?.spellUuid === spellUuid) ?? []) {
    await endOngoing(actor, effect, getOngoing(effect));
  }
}
registerGmRelayAction('dismissSpell', endSpellOn);

/** The button of the check a spell asks its caster for (Luft kontrollieren: Wasser zurückdrängen). */
export function renderCheckButton(item) {
  const rules = item.system.rules ?? {};
  if (!(rules.checkDc > 0)) return '';
  const data = { itemUuid: item.uuid, dc: rules.checkDc, label: rules.checkLabel, attribute: rules.checkAttribute, skill: rules.checkSkill };
  const parts = [CONFIG.SKSK.attributes[rules.checkAttribute], rules.checkSkill ? getSkillLabel(rules.checkSkill) : null]
    .filter(Boolean).map(part => game.i18n.localize(part));
  return button('spellCheck', data, `${escape(rules.checkLabel)} (DC ${rules.checkDc}${parts.length ? `, ${parts.join(' + ')}` : ''})`);
}

export async function spellCheckFromChat(element) {
  const { itemUuid, dc, label, attribute, skill } = decode(element);
  const item = await fromUuid(itemUuid);
  const actor = item?.actor;
  if (!actor?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const mode = await chooseGenericRollMode();
  if (!mode) return;
  const attributeMod = attribute ? actor.system.attributes?.[attribute]?.mod ?? 0 : 0;
  const skillLevel = skill ? getActorSkillLevel(actor, skill) : 0;
  const { roll } = await evaluateD20WithMode(`1d20 + ${attributeMod} + ${skillLevel}`, actor.getRollData(), mode);
  const success = roll.total >= dc;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="sksk-chat-card sksk-action-card">${line(`<strong>${escape(label)}</strong> (DC ${dc})`)}${await roll.render()}${line(game.i18n.localize(success ? 'SKSK.Spell.Roll.Success' : 'SKSK.Spell.Roll.Failure'))}</div>`,
    rolls: [roll],
    flags: { sksk: { checkRoll: true } },
  });
}
