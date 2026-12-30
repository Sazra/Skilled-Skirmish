/**
 * What a spell grants beyond its cast (data/spell.mjs#actions): buttons on its card (Luftspeer's explosion) and
 * temporary actions in the Actions window while it holds (Investitur des Windes, Tornado, Kontrolliere die Winde).
 * A temporary action is offered while the caster carries an effect of that spell - its own effect, or the one the
 * area of the spell put there (helpers/spellArea.mjs). Also the check some spells ask for.
 */
import { pickArea, moveArea, setAreaMode } from './spellArea.mjs';
import { actionApCost, parseModes } from './spellActionRules.mjs';
import { getActorSkillLevel, getSkillLabel } from './skills.mjs';
import { isActorsOwnTurn, isCombatActive } from './statusEffects.mjs';
import { evaluateResourceFormula } from './resourceDefinitions.mjs';
import { chooseGenericRollMode, evaluateD20WithMode } from './criticalRolls.mjs';
import { postSpellActionCard, postSpellAttackCard } from './spell-rolls.mjs';
import { conjureScythe } from './deathSpells.mjs';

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
  const result = [];
  for (const { effect, item, area } of bySpell.values()) {
    for (const [index, action] of (item.system.actions ?? []).entries()) {
      if (action.where !== 'temporary' || (['move', 'mode'].includes(action.kind) && !area)) continue;
      result.push({
        effectId: effect.id, index, spell: item.name, img: item.img, label: action.label || item.name,
        cost: actionCostLabel(costOf(actor, action)), note: action.note,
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
  const effect = actor.effects.get(effectId);
  const item = effect ? await fromUuid(effect.origin) : null;
  const action = item?.system.actions?.[index];
  if (!action) return ui.notifications.warn(L('Gone'));
  if (action.kind === 'mode') return chooseMode(actor, item, effect, action);
  if (action.kind === 'move') {
    const max = action.moveDistance ? evaluateResourceFormula(action.moveDistance, actor) : 0;
    // Paid once the area stands: a cancelled or too far placement costs nothing.
    if (!canPay(actor, action)) return;
    if (!(await moveArea(actor, effect, max))) return;
    const paid = await payAction(actor, action);
    return post(actor, item, line(L('Moved', { name: escape(actor.name) })) + (paid ? line(paid) : ''));
  }
  if (action.kind === 'attack' || action.kind === 'scythe') {
    if (!canPay(actor, action)) return;
    const paid = await payAction(actor, action);
    if (paid === null) return;
    if (action.kind === 'attack') return postSpellAttackCard(item, castOf(item), paid);
    return post(actor, item, await conjureScythe(actor, item) + (paid ? line(paid) : ''));
  }
  return rollAction(actor, item, action, index, castOf(item));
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

async function rollAction(actor, item, action, index, cast) {
  if (!canPay(actor, action)) return;
  if (action.indicator && action.distance > 0) {
    const picked = await pickArea(`${item.name}: ${action.label}`, action.indicator, action.distance, null, actor.uuid);
    if (!picked) return;
  }
  const paid = await payAction(actor, action);
  if (paid === null) return;
  return postSpellActionCard(item, index, cast, paid);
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
  const { itemUuid, index, cast } = decode(element);
  const item = await fromUuid(itemUuid);
  const action = item?.system.actions?.[index];
  if (!action || !item.actor) return ui.notifications.warn(L('Gone'));
  if (!item.actor.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  return rollAction(item.actor, item, action, index, cast);
}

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
  });
}
