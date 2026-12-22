import { evaluateD20WithMode, wrapCriticalBlock, resolveCheckSuccess } from './criticalRolls.mjs';
import { applyVariantFumbleIgnored, variantNotesHTML } from './skillVariants.mjs';
import { grantSkillUsageFp, formatSkillFpGrantLine } from './skillFp.mjs';
import { formatRollCardHeading } from './rollCard.mjs';
import { rollAttackPair, renderAttackPairHTML } from './attackRolls.mjs';
import { renderAttributeRerollButton } from './attributeReroll.mjs';
import { isWorseRoll } from './fateRules.mjs';

/**
 * Glück's own Reroll mechanic: a small icon next to a D20 roll's own name
 * (see renderRerollButton below) lets the rolling player spend 1 Luck
 * charge (system.luckCharges.value) to redo that exact roll - never any
 * AP/RP, and never the "just made this roll" FP that already got granted
 * once for the original roll (skillCheck/weaponAttack/flankAttack/
 * offHandAttack/attributeRoll - all outcome-independent, so re-granting
 * them on a reroll would be a pure duplicate). Only outcome-DEPENDENT FP
 * (Luck's own criticalRoll/doubleCriticalRoll bonus, and - for an
 * Angriffswurf, once Evaluate/Apply Damage are used against the REROLLED
 * pair - the normal hit/kill FP) is ever granted for the reroll, computed
 * fresh from the new result only. Two "kind"s exist:
 * - "generic" (skill checks - helpers/skillRolls.mjs#rollSkillCheck;
 *   attribute checks - sheets/actor-sheet.mjs's own roll handler): the
 *   entire original chat card IS the roll, so a reroll simply deletes it
 *   and posts a fresh one.
 * - "attack" (weapon/Martial Arts/spell Angriffswürfe - see
 *   helpers/attackRolls.mjs#renderAttackPairHTML, the sole place this
 *   button is actually rendered for that kind): the original card also
 *   carries an already-rolled damage roll and Apply Damage button that
 *   have nothing to do with the D20 itself and must survive untouched, so
 *   a reroll instead replaces just that one rendered pair's own uniquely-
 *   id'd "sksk-attack-block" region of that SAME message in place (see
 *   redoAttackPairRoll - a multi-attack spell renders more than one such
 *   block into a single message, hence the id).
 *
 * Deliberately never offered at all once an attack has already been
 * auto-resolved against a targeted token (see helpers/attackRolls.mjs#
 * autoResolveAttackForTargets) - by then the original roll's damage may
 * already be applied to a real target's Life, which a reroll has no way
 * to walk back, so helpers/attackRolls.mjs strips this button from that
 * card entirely (see stripRerollButton) rather than ever letting it be
 * clicked in that state.
 *
 * helpers/attributeReroll.mjs is a free/no-charge sibling (a per-attribute
 * switch instead of a Luck charge) of BOTH kinds above, sharing this
 * file's own redoGenericD20Roll/redoAttackPairRoll/wrapRerollIcons so both
 * icons can appear together on the same card, left (attribute) to right
 * (Luck) - the two mechanisms only ever differ in their own eligibility
 * check/cost, never in how a given kind's own roll actually gets redone.
 */

/**
 * Whether actor qualifies for the Reroll feature at all - Character-only,
 * same as every other Luck/FP mechanic (see helpers/skillFp.mjs) - with the
 * Luck skill at least 1 (luckCharges.max is 0 until then, see
 * helpers/generalResources.mjs#computeMaxLuckCharges) and at least one Luck
 * charge left.
 * @param {Actor|null} actor
 * @return {boolean}
 */
function qualifiesForReroll(actor) {
  if (!actor || actor.type !== 'character') return false;
  // A luck charge another creature gave (Weber der Schicksale) works without the Luck skill.
  if ((actor.system.luckGift ?? 0) > 0) return true;
  return actor.system.luckCharges.max >= 1 && actor.system.luckCharges.value >= 1;
}

/**
 * Show the Luck Reroll icons of the given chat markup only while their owner
 * still has a Luck charge: a card rendered while charges were left must not
 * keep offering the reroll once they are spent (and shows it again after
 * they came back).
 * @param {ParentNode} root
 * @return {void}
 */
function syncLuckRerollIcons(root) {
  for (const icon of root.querySelectorAll('.sksk-reroll-luck[data-actor-uuid]:not([data-free])')) {
    // An actor that cannot be resolved right now (e.g. an unlinked token's) keeps its icon.
    const actor = fromUuidSync(icon.dataset.actorUuid);
    if (!actor) continue;
    icon.style.display = qualifiesForReroll(actor) ? '' : 'none';
  }
}

/**
 * Keep every Luck Reroll icon in the chat in step with its owner's charges
 * (on render, and whenever an actor's Luck charges change).
 * @return {void}
 */
export function registerLuckRerollSync() {
  Hooks.on('renderChatMessageHTML', (message, html) => syncLuckRerollIcons(html));
  Hooks.on('updateActor', (actor, changes) => {
    if (foundry.utils.getProperty(changes, 'system.luckCharges') === undefined && foundry.utils.getProperty(changes, 'system.luckGift') === undefined) return;
    syncLuckRerollIcons(document.getElementById('chat') ?? document);
  });
}

/**
 * Spend 1 Luck charge, warning (and returning false) if none are left.
 * @param {Actor} actor
 * @return {Promise<boolean>}
 */
async function spendLuckCharge(actor) {
  // A charge another creature gave is used up first.
  if ((actor.system.luckGift ?? 0) > 0) {
    await actor.update({ 'system.luckGift': actor.system.luckGift - 1 });
    return true;
  }
  const charges = actor.system.luckCharges.value;
  // No Luck skill (max 0) means no usable charge, even a stale leftover one.
  if (charges < 1 || actor.system.luckCharges.max < 1) {
    ui.notifications.warn(game.i18n.localize('SKSK.Luck.NotEnoughCharges'));
    return false;
  }
  await actor.update({ 'system.luckCharges.value': charges - 1 });
  return true;
}

/**
 * The small Reroll icon rendered next to a D20 roll's own name (see
 * formatRollCardHeading's own extraHTML param, and helpers/attackRolls.mjs#
 * renderAttackPairHTML for the "attack" kind). Rendered only for a
 * Character with the Luck skill (level 1+) who still has a Luck charge
 * (registerLuckRerollSync hides it again once the charges are gone); a click
 * still re-checks the charge (see handleRerollFromChat). Renders nothing for
 * an NPC or null actor.
 * @param {Actor|null} actor
 * @param {"generic"|"attack"} kind
 * @param {object} payload   Everything redoGenericD20Roll/redoAttackPairRoll
 *   below need to redo this exact roll - see their own doc comments.
 * @return {string}
 */
export function renderRerollButton(actor, kind, payload) {
  // A free repeat (Unnatürliches Schicksal) is offered without a charge.
  if (!payload.free && !qualifiesForReroll(actor)) return '';
  const data = encodeURIComponent(JSON.stringify(payload));
  return `<a class="sksk-reroll-luck${payload.free ? ' sksk-reroll-free' : ''}" data-action="rerollLuck" data-actor-uuid="${actor.uuid}"
    data-kind="${kind}" data-payload="${data}"${payload.free ? ' data-free="true"' : ''} title="${game.i18n.localize(payload.free ? 'SKSK.Luck.RepeatTooltip' : 'SKSK.Luck.RerollTooltip')}">
    <i class="fas fa-clover"></i>
  </a>`;
}

/**
 * Wraps one or more rendered reroll icons (this file's own
 * renderRerollButton, helpers/attributeReroll.mjs#renderAttributeRerollButton)
 * in the shared positioning container that pins the whole group to its
 * heading's own right edge, in the order given (helpers/attributeReroll.mjs's
 * icon first/left, this one second/right, per its own doc comment) - '' if
 * none of them rendered anything, so an empty group never leaves behind an
 * empty (but still absolutely-positioned) span.
 * @param {string} iconsHTML
 * @return {string}
 */
export function wrapRerollIcons(iconsHTML) {
  return iconsHTML ? `<span class="sksk-reroll-icons">${iconsHTML}</span>` : '';
}

/**
 * Redo a "generic" (skill/attribute check) D20 roll: re-evaluates the
 * exact same formula/mode, grants only the outcome-dependent Luck FP fresh
 * (never the original "made this check" FP a second time - same rule that
 * already applied to the very first roll, regardless of which reroll
 * mechanism is asking), and posts a brand new card carrying fresh Reroll/
 * Attribute-Reroll icons (whichever still qualify) - replacing the
 * original message entirely. Shared by this file's own
 * handleRerollFromChat and helpers/attributeReroll.mjs#
 * handleAttributeRerollFromChat - each spends/checks its own cost
 * (1 Luck charge vs. a free per-attribute switch) before calling this.
 * @param {Actor} actor
 * @param {{formula: string, mode: string, label: string, attributeKeys?: string[]}} payload
 * @param {string} noteKey   Localization key for the "rerolled via ..." line -
 *   distinct per mechanism (SKSK.Luck.RerolledNote/SKSK.AttributeReroll.RerolledNote).
 * @return {Promise<ChatMessage>}
 */
export async function redoGenericD20Roll(actor, payload, noteKey, { advantage = false, repeatBelow = null } = {}) {
  const { formula, label } = payload;
  const mode = advantage ? 'advantage' : payload.mode;
  const result = await evaluateD20WithMode(formula, actor.getRollData(), mode);
  const { roll, doubleCritical } = result;
  const fumble = applyVariantFumbleIgnored(actor, payload.variant ?? null, result.criticalType);
  const criticalType = fumble.criticalType;
  // Unnatürliches Schicksal: a reroll worse than the first may be repeated once for free.
  const repeat = repeatBelow !== null && isWorseRoll([repeatBelow], [roll.total]);
  const iconPayload = { formula, mode: payload.mode, label, attributeKeys: payload.attributeKeys, ...(repeat ? { free: true } : {}),
    ...(payload.variant ? { variant: payload.variant } : {}), ...(payload.dc ? { dc: payload.dc } : {}) };

  let extraHTML = `<div class="sksk-roll-line sksk-reroll-note">${game.i18n.localize(noteKey)}</div>`
    + fumble.note + variantNotesHTML(actor, payload.variant ?? null);
  // A roll against a fixed DC (Schlangenzunge).
  if (payload.dc) {
    extraHTML += `<div class="sksk-roll-line">${game.i18n.format('SKSK.Rogue.SaleRerollLine', { dc: payload.dc,
      outcome: game.i18n.localize(resolveCheckSuccess(roll.total, payload.dc, criticalType) ? 'SKSK.Spell.Roll.Success' : 'SKSK.Spell.Roll.Failure') })}</div>`;
  }
  if (criticalType === 'success') {
    extraHTML += formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'luck', 'criticalRoll'));
  }
  if (doubleCritical) {
    extraHTML += formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'luck', 'doubleCriticalRoll'));
  }

  const icons = renderAttributeRerollButton(actor, payload.attributeKeys ?? [], 'generic', iconPayload) + renderRerollButton(actor, 'generic', iconPayload);
  const content = `<div class="sksk-chat-card sksk-action-card">`
    + formatRollCardHeading(label, wrapRerollIcons(icons))
    + wrapCriticalBlock(await roll.render(), criticalType)
    + extraHTML
    + `</div>`;
  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: label,
    content,
    rolls: [roll],
  };
  ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
  return ChatMessage.create(messageData);
}

/**
 * Redo just the D20 half of an Angriffswurf: rerolls the same two-d20
 * pair (same flat bonus), re-renders it through renderAttackPairHTML (a
 * fresh Evaluate button, and this same Reroll button again for a further
 * reroll), and splices that fresh "sksk-attack-block" region into the
 * ORIGINAL message's content in place - its already-rolled damage roll
 * and Apply Damage button, entirely unrelated to which D20 counts, are
 * left completely untouched. Exported (unlike this file's own private
 * qualifiesForReroll/spendLuckCharge) since helpers/attributeReroll.mjs#
 * handleAttributeRerollFromChat shares this exact redo for its own free
 * "attack" kind - the two mechanisms differ only in cost/eligibility,
 * never in how the D20 pair itself gets redone.
 * @param {Actor} actor
 * @param {{blockId: string, bonus: number, comparisonType: "armorClass"|"magicResistance",
 *   damageDice: Array, killSkillKey: string|null, flanking: boolean,
 *   label: string, attributeKeys?: string[]}} payload
 * @param {string|null} messageId
 * @return {Promise<void>}
 */
export async function redoAttackPairRoll(actor, payload, messageId, { advantage = false, repeatable = false } = {}) {
  const message = messageId ? game.messages.get(messageId) : null;
  if (!message) {
    console.warn('SKSK | Reroll: chat message not found', { messageId });
    ui.notifications.warn(game.i18n.localize('SKSK.Luck.RedoMessageMissing'));
    return;
  }

  const { blockId, bonus, comparisonType, damageDice, killSkillKey, flanking, label, attributeKeys, noFp, suggestedMode, noCrit, isArea, lineProjectile } = payload;
  // Find THIS specific block (not just the first one in the message) - a
  // multi-attack spell renders more than one into the same message, see
  // renderAttackPairHTML's own blockId doc comment. The end marker is a
  // real (empty) <span>, not an HTML comment - ChatMessage content
  // sanitization strips comments outright, which would silently break
  // this search.
  const blockStart = message.content.indexOf(`<div class="sksk-attack-block" data-block-id="${blockId}">`);
  const endMarker = `<span class="sksk-attack-block-end" data-block-id="${blockId}"></span>`;
  const markerIndex = message.content.indexOf(endMarker);
  if (blockStart === -1 || markerIndex === -1) {
    console.warn('SKSK | Reroll: attack block not found in the message', { messageId, blockId, blockStart, markerIndex });
    ui.notifications.warn(game.i18n.localize('SKSK.Luck.RedoBlockMissing'));
    return;
  }
  let rolls = await rollAttackPair(bonus, actor);
  if (advantage) {
    // With advantage: each of the two d20 is rolled twice and the better one counts.
    const second = await rollAttackPair(bonus, actor);
    rolls = rolls.map((roll, index) => (second[index].total > roll.total ? second[index] : roll));
  }
  const oldBlock = message.content.slice(blockStart, markerIndex);
  const oldTotals = ['a', 'b'].map(which => Number(oldBlock.match(new RegExp(`data-roll-${which}="(-?\\d+)"`))?.[1] ?? 0));
  const freeReroll = repeatable && isWorseRoll(oldTotals, rolls.map(roll => roll.total));
  const newBlock = await renderAttackPairHTML(rolls, comparisonType, actor, {
    damageDice, killSkillKey, flanking, bonus, label, attributeKeys, noFp, suggestedMode, noCrit, isArea, lineProjectile, freeReroll,
  });
  const newContent = message.content.slice(0, blockStart)
    + newBlock
    + message.content.slice(markerIndex + endMarker.length);
  await message.update({ content: newContent });
}

/**
 * Delegated click handler for the Reroll icon (see sksk.mjs) - resolves
 * and permission-checks the actor, spends the Luck charge, and dispatches
 * to the right redo implementation by kind.
 * @param {HTMLElement} button
 * @return {Promise<void>}
 */
export async function handleRerollFromChat(button) {
  const actor = button.dataset.actorUuid ? await fromUuid(button.dataset.actorUuid) : null;
  if (!actor) {
    console.warn('SKSK | Reroll: actor not found', { uuid: button.dataset.actorUuid });
    return ui.notifications.warn(game.i18n.localize('SKSK.Luck.RedoActorMissing'));
  }
  if (!actor.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.Luck.NotOwner'));
  const kind = button.dataset.kind;
  const payload = JSON.parse(decodeURIComponent(button.dataset.payload || '{}'));
  const messageId = button.closest('[data-message-id]')?.dataset.messageId ?? null;
  if (!payload.free && !(await spendLuckCharge(actor))) return;
  const advantage = (actor.system.luckRerollAdvantage ?? 0) > 0;
  const repeatable = !payload.free && (actor.system.luckRerollRepeat ?? 0) > 0;

  if (kind === 'attack') {
    await redoAttackPairRoll(actor, payload, messageId, { advantage, repeatable });
    return;
  }

  const oldTotal = messageId ? game.messages.get(messageId)?.rolls?.[0]?.total : null;
  const newMessage = await redoGenericD20Roll(actor, payload, 'SKSK.Luck.RerolledNote', {
    advantage, repeatBelow: repeatable && Number.isFinite(oldTotal) ? oldTotal : null,
  });
  if (newMessage && messageId) await game.messages.get(messageId)?.delete();
}
