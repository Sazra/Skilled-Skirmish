import { evaluateConditions } from './conditions.mjs';

/**
 * Three related damage-reroll mechanics (Tödliche Angriffe/Tödliche Magie/
 * Elementexperte, from the design spreadsheet's Talente tab), each
 * grantable from any of: a Talent's own single ability (data/talent.mjs#
 * damageRerollMode/damageRerollElement), a Class/Species ability array
 * entry (data/class.mjs, data/species.mjs - identical pair, per entry),
 * or directly via Active Effect (data/actor-base.mjs#
 * damageRerollTwiceWeapon/damageRerollTwiceSpell/damageRerollOnesElements)
 * - see hasRollTwiceWeapon/hasRollTwiceSpell/getRerollOnesElements below,
 * which union all three sources together.
 *
 * - "Roll twice, take the better total" (Tödliche Angriffe for weapon/
 *   Martial Arts damage, Tödliche Magie for spell damage) is fully
 *   automatic on every successful attack - no player choice, no icon -
 *   see rollPossiblyDoubledDamage, wired into helpers/actions.mjs#
 *   rollWeaponItem/rollMartialArtsAttack, helpers/spell-rolls.mjs's own
 *   attack-triggered damage loop, and helpers/attackRolls.mjs#
 *   rollCriticalBonusDamage's own critical bonus dice (the ability's own
 *   text explicitly doubles those too).
 * - "May reroll any natural 1" (Elementexperte, once per damage roll) IS
 *   player-optional - a small icon next to that one damage roll (see
 *   renderDamageRerollOnesIcon/handleDamageRerollOnesFromChat), free (no
 *   Luck charge, no AP/RP), gone from the card again once used (unlike
 *   helpers/luck.mjs's own D20 Reroll, which re-offers itself after every
 *   use) - a re-click after a natural 1 count of 0 just warns instead of
 *   doing nothing silently.
 */

/**
 * Every damageRerollMode-carrying array a Class/Species item exposes -
 * both share the exact same shape (see data/class.mjs's own doc comment).
 * @param {Item} item
 * @return {Array<{damageRerollMode: string, damageRerollElement: string}>}
 */
function abilityEntriesOf(item) {
  return (item.system.abilities ?? []).filter(isAbilityChosen);
}

/**
 * Whether any of actor's owned Talent/Class/Species items (or its own
 * direct Active Effect switch) grants the given damageRerollMode -
 * "rollTwiceWeapon"/"rollTwiceSpell" only ever need this boolean; see
 * getRerollOnesElements below for "rerollOnes", which also needs each
 * source's own chosen element.
 * @param {Actor|null} actor
 * @param {"rollTwiceWeapon"|"rollTwiceSpell"} mode
 * @return {boolean}
 */
function actorGrantsDamageRerollMode(actor, mode) {
  if (!actor) return false;
  for (const item of actor.items) {
    if (item.type === 'talent' && item.system.damageRerollMode === mode) return true;
    if (item.type === 'class' || item.type === 'species') {
      if (abilityEntriesOf(item).some(a => a.damageRerollMode === mode)) return true;
    }
  }
  return false;
}

/**
 * Tödliche Angriffe - see this file's own doc comment.
 * @param {Actor|null} actor
 * @return {boolean}
 */
export function hasRollTwiceWeapon(actor) {
  return !!actor?.system.damageRerollTwiceWeapon || actorGrantsDamageRerollMode(actor, 'rollTwiceWeapon');
}

/**
 * Tödliche Magie - see this file's own doc comment.
 * @param {Actor|null} actor
 * @return {boolean}
 */
export function hasRollTwiceSpell(actor) {
  return !!actor?.system.damageRerollTwiceSpell || actorGrantsDamageRerollMode(actor, 'rollTwiceSpell');
}

/**
 * Elementexperte - every CONFIG.SKSK.damageTypes key actor may reroll
 * natural 1s for, unioned across every source (see this file's own doc
 * comment) - a Character can plausibly hold more than one source for
 * different elements at once (Elementexperte's own ability text allows
 * taking it multiple times, once per element).
 * @param {Actor|null} actor
 * @return {Set<string>}
 */
export function getRerollOnesElements(actor) {
  const elements = new Set();
  if (!actor) return elements;
  for (const [key, enabled] of Object.entries(actor.system.damageRerollOnesElements ?? {})) {
    if (enabled) elements.add(key);
  }
  for (const item of actor.items) {
    if (item.type === 'talent' && item.system.damageRerollMode === 'rerollOnes' && item.system.damageRerollElement
      && evaluateConditions(actor, item.system.abilityConditions)) {
      elements.add(item.system.damageRerollElement);
    }
    if (item.type === 'class' || item.type === 'species') {
      for (const ability of abilityEntriesOf(item)) {
        if (ability.damageRerollMode === 'rerollOnes' && ability.damageRerollElement && evaluateConditions(actor, ability.conditions)) {
          elements.add(ability.damageRerollElement);
        }
      }
    }
  }
  return elements;
}

/**
 * The reroll a damage roll of this type may get: Elementexperte (every natural
 * 1 of the elements it was taken for) and every "rerollLow" ability (dice up to
 * a threshold, at most N of them, optionally only for one damage type), each
 * only while its conditions hold - with the attack's own context for the attack
 * checks. The strongest threshold wins; unlimited if any rule is.
 * @param {Actor|null} actor
 * @param {string} damageType
 * @param {object|null} [attackContext]   helpers/conditions.mjs#buildAttackContext
 * @return {{threshold: number, count: number}|null}   count 0 = every die up to the threshold; null = no reroll.
 */
export function getRerollRules(actor, damageType, attackContext = null) {
  if (!actor) return null;
  let threshold = 0;
  let maxCount = 0;
  let unlimited = false;
  const add = (limit, count) => {
    threshold = Math.max(threshold, limit);
    if (count > 0) maxCount = Math.max(maxCount, count);
    else unlimited = true;
  };
  if (getRerollOnesElements(actor).has(damageType)) add(1, 0);
  const consider = (entry, conditions) => {
    if (entry.damageRerollMode !== 'rerollLow') return;
    if (entry.damageRerollElement && entry.damageRerollElement !== damageType) return;
    if (!evaluateConditions(actor, conditions, { attack: attackContext })) return;
    add(Math.max(1, entry.damageRerollThreshold ?? 1), entry.damageRerollCount ?? 0);
  };
  for (const item of actor.items) {
    if (item.type === 'talent') consider(item.system, item.system.abilityConditions);
    else if (item.type === 'class' || item.type === 'species') {
      for (const ability of abilityEntriesOf(item)) consider(ability, ability.conditions);
    }
  }
  if (!threshold) return null;
  return { threshold, count: unlimited ? 0 : maxCount };
}

/**
 * Roll a damage formula once, or - if shouldDouble - twice, keeping
 * whichever total is higher (Tödliche Angriffe/Tödliche Magie). Renders
 * both rolls side by side (mirroring helpers/attackRolls.mjs#
 * renderAttackPairHTML's own Vorteil-style pair display) with the kept
 * one highlighted, rather than silently only showing one, so the player
 * can see the talent actually did something.
 * @param {string} formula
 * @param {object} rollData
 * @param {boolean} shouldDouble
 * @return {Promise<{total: number, html: string, rolls: Roll[], pickedRoll: Roll}>}
 *   pickedRoll is whichever of the (one or two) rolls actually counts -
 *   for renderDamageRerollOnesIcon's own natural-1 count, so Elementexperte
 *   correctly counts 1s on the roll that's actually being used.
 */
export async function rollPossiblyDoubledDamage(formula, rollData, shouldDouble, { maximize = false } = {}) {
  const rollA = await new Roll(formula, rollData).evaluate({ maximize });
  if (!shouldDouble || maximize) return { total: rollA.total, html: await rollA.render(), rolls: [rollA], pickedRoll: rollA };

  const rollB = await new Roll(formula, rollData).evaluate();
  const pickedB = rollB.total > rollA.total;
  const renderedA = await rollA.render();
  const renderedB = await rollB.render();
  const html = `
    <div class="sksk-roll-line">${game.i18n.localize('SKSK.DamageReroll.RollTwiceNote')}</div>
    <div class="sksk-attack-roll-pair">
      <div class="sksk-attack-roll-single ${pickedB ? '' : 'sksk-reroll-picked'}">${renderedA}</div>
      <div class="sksk-attack-roll-single ${pickedB ? 'sksk-reroll-picked' : ''}">${renderedB}</div>
    </div>`;
  return { total: pickedB ? rollB.total : rollA.total, html, rolls: [rollA, rollB], pickedRoll: pickedB ? rollB : rollA };
}

/**
 * The dice of a just-evaluated Roll that show at most the threshold (the ones a
 * reroll may replace), lowest first.
 * @param {Roll} roll
 * @param {number} threshold
 * @return {Array<{faces: number, value: number}>}
 */
function collectLowDice(roll, threshold) {
  const low = [];
  for (const die of roll.dice) {
    for (const result of die.results) {
      if (result.active && result.result <= threshold) low.push({ faces: die.faces, value: result.result });
    }
  }
  return low.sort((a, b) => a.value - b.value);
}

/**
 * The small Reroll icon next to one specific damage roll's own line (see
 * helpers/actions.mjs#rollWeaponItem/rollMartialArtsAttack, helpers/spell-rolls.mjs's
 * own attack-triggered damage loop) - '' unless getRerollRules gives this damage
 * roll a reroll. Free of charge; a re-check at click time (see
 * handleDamageRerollOnesFromChat) covers the rule having gone since this was rendered.
 * @param {Actor|null} actor
 * @param {string} damageType
 * @param {Roll} roll   The already-evaluated RAW damage roll (before any
 *   post-processing) this icon belongs to - the dice are counted off this
 *   roll directly, never off whatever the caller derives from it.
 * @param {string} blockId
 * @param {{type: "delta"|"multiplier", value: number}} [postAdjust]   How
 *   this damage's own final damageEntries amount was derived from roll.total
 *   - "delta" (the default, value 0) for a flat additive difference (e.g.
 *   a consumed Technique's own bonus, see helpers/technique-rolls.mjs#
 *   applyTechniqueBonusDamage); "multiplier" for Überladen's own
 *   floor(total * (1 + 0.5*count)) scaling (helpers/spell-rolls.mjs).
 *   Re-applied to the rerolled total the exact same way, so a multiplicative
 *   bonus doesn't get quietly flattened into an additive one on reroll.
 * @param {object|null} [attackContext]   The attack's context for the conditions of the rules.
 * @return {string}
 */
export function renderDamageRerollOnesIcon(actor, damageType, roll, blockId, postAdjust = { type: 'delta', value: 0 }, attackContext = null) {
  if (!actor || actor.type !== 'character') return '';
  const rule = getRerollRules(actor, damageType, attackContext);
  if (!rule) return '';
  const low = collectLowDice(roll, rule.threshold);
  const lowDice = rule.count > 0 ? low.slice(0, rule.count) : low;
  // Nothing to reroll in this roll: no icon.
  if (!lowDice.length) return '';
  const payload = { damageType, rawRollTotal: roll.total, lowDice, blockId, postAdjust };
  const data = encodeURIComponent(JSON.stringify(payload));
  const tooltip = game.i18n.format('SKSK.DamageReroll.RerollLowTooltip', { threshold: rule.threshold, count: rule.count || '∞' });
  return `<a class="sksk-reroll-damage-ones" data-action="rerollDamageOnes" data-actor-uuid="${actor.uuid}"
    data-payload="${data}" title="${tooltip}">
    <i class="fas fa-arrows-rotate"></i>
  </a>`;
}

/**
 * The automatic reroll of an auto-resolved attack (helpers/attackRolls.mjs#
 * autoResolveAttackForTargets): the damage is applied right away, so the manual icon
 * would come too late - the dice the rule allows are rerolled once, before it. Changes
 * spec.entry.amount in place (keeping whatever else was added to it, e.g. a technique's
 * bonus) and stores the note to show in spec.noteHTML.
 * @param {Actor|null} actor
 * @param {{entry: object, damageType: string, roll: Roll, postAdjust?: object, attackContext?: object|null, blockId: string}} spec
 *   roll: the already-evaluated RAW damage roll (as for renderDamageRerollOnesIcon).
 * @return {Promise<boolean>}   Whether dice were rerolled.
 */
export async function autoRerollDamage(actor, spec) {
  if (!actor || actor.type !== 'character' || spec.noteHTML) return false;
  const rule = getRerollRules(actor, spec.damageType, spec.attackContext ?? null);
  if (!rule) return false;
  const low = collectLowDice(spec.roll, rule.threshold);
  const lowDice = rule.count > 0 ? low.slice(0, rule.count) : low;
  if (!lowDice.length) return false;

  const rerollRoll = await new Roll(lowDice.map(die => `1d${die.faces}`).join(' + '), actor.getRollData()).evaluate();
  const oldRaw = spec.roll.total;
  const newRaw = oldRaw - lowDice.reduce((sum, die) => sum + die.value, 0) + rerollRoll.total;
  const adjust = raw => (spec.postAdjust?.type === 'multiplier' ? Math.floor(raw * spec.postAdjust.value) : raw + (spec.postAdjust?.value ?? 0));
  spec.entry.amount = spec.entry.amount - adjust(oldRaw) + adjust(newRaw);
  spec.noteHTML = `<div class="sksk-roll-line sksk-reroll-note">`
    + game.i18n.format('SKSK.DamageReroll.RerolledDiceNote', { count: lowDice.length, amount: spec.entry.amount })
    + `</div>${await rerollRoll.render()}`;
  return true;
}

/**
 * Shows an automatic reroll in its damage block (the HTML of wrapDamageBlock): the manual
 * icon goes (one use per roll), the note and the new dice are appended. Unchanged HTML
 * if nothing was rerolled.
 * @param {string} html
 * @param {{blockId: string, noteHTML?: string}} spec
 * @return {string}
 */
export function applyAutoRerollToBlock(html, spec) {
  if (!spec?.noteHTML) return html;
  const marker = `<span class="sksk-damage-block-end" data-block-id="${spec.blockId}"></span>`;
  const markerIndex = html.indexOf(marker);
  if (markerIndex === -1) return html;
  const block = html.slice(0, markerIndex)
    .replace(/<a class="sksk-reroll-damage-ones"[\s\S]*?<\/a>/, '')
    .replace(/<\/div>$/, `${spec.noteHTML}</div>`);
  return block + html.slice(markerIndex);
}

/**
 * Wraps a single damage roll's own line (label + optional reroll icon +
 * rendered dice) in a uniquely id'd block, the same "find and replace
 * just this region in place" scheme helpers/luck.mjs#redoAttackPairRoll
 * already uses for an Angriffswurf's own pair - see
 * handleDamageRerollOnesFromChat for why an id (rather than "the first
 * one in the message") is needed: a multi-damage-type spell attack (or a
 * multi-attack one) renders more than one of these into a single message.
 * @param {string} blockId
 * @param {string} innerHTML
 * @return {string}
 */
export function wrapDamageBlock(blockId, innerHTML) {
  return `<div class="sksk-damage-block" data-block-id="${blockId}">${innerHTML}</div>`
    + `<span class="sksk-damage-block-end" data-block-id="${blockId}"></span>`;
}

/**
 * Delegated click handler for the damage Reroll icon (see sksk.mjs) -
 * permission/eligibility-checked fresh (never spends anything - just a free,
 * once-per-roll switch), rerolls the dice the icon was rendered for (the
 * natural 1s of Elementexperte, or the dice up to a "rerollLow" threshold -
 * at most the rule's count) and:
 * 1. Appends a small note + the fresh dice's own render into this damage
 *    roll's own block, in place (no icon on the rebuilt block - one use
 *    per roll, unlike helpers/luck.mjs's own D20 Reroll).
 * 2. Updates the nearest Apply Damage button FOLLOWING that block in the
 *    same message (built strictly in that order by every caller, so this
 *    is always the right one - see helpers/damageApplication.mjs#
 *    renderApplyDamageButton) - only that one matching-damageType entry's
 *    own amount changes, every other damage type in the same button is
 *    left untouched.
 * @param {HTMLElement} button
 * @return {Promise<void>}
 */
export async function handleDamageRerollOnesFromChat(button) {
  const actor = button.dataset.actorUuid ? await fromUuid(button.dataset.actorUuid) : null;
  if (!actor) return;
  if (!actor.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.DamageReroll.NotOwner'));

  const payload = JSON.parse(decodeURIComponent(button.dataset.payload || '{}'));
  const { damageType, rawRollTotal, blockId, postAdjust } = payload;
  // Older cards carry the count of natural 1s per die size instead.
  const lowDice = payload.lowDice ?? Object.entries(payload.onesBySize ?? {}).flatMap(([size, count]) => Array.from({ length: count }, () => ({ faces: Number(size), value: 1 })));
  if (!getRerollRules(actor, damageType)) {
    return ui.notifications.warn(game.i18n.localize('SKSK.DamageReroll.NotEnabled'));
  }
  if (!lowDice.length) return ui.notifications.warn(game.i18n.localize('SKSK.DamageReroll.NoOnes'));

  const rerollFormula = lowDice.map(die => `1d${die.faces}`).join(' + ');
  const rerollRoll = await new Roll(rerollFormula, actor.getRollData()).evaluate();
  const replaced = lowDice.reduce((sum, die) => sum + die.value, 0);
  const newRawTotal = rawRollTotal - replaced + rerollRoll.total;
  const newEntryAmount = postAdjust?.type === 'multiplier'
    ? Math.floor(newRawTotal * postAdjust.value)
    : newRawTotal + (postAdjust?.value ?? 0);

  const message = button.closest('[data-message-id]');
  const messageId = message?.dataset.messageId ?? null;
  const messageDoc = messageId ? game.messages.get(messageId) : null;
  if (!messageDoc) return;

  const blockStart = messageDoc.content.indexOf(`<div class="sksk-damage-block" data-block-id="${blockId}">`);
  const endMarker = `<span class="sksk-damage-block-end" data-block-id="${blockId}"></span>`;
  const markerIndex = messageDoc.content.indexOf(endMarker);
  if (blockStart === -1 || markerIndex === -1) return;

  // Strip this block's own icon (one use per roll) and append the reroll
  // note/render right before the block's own closing tag.
  const originalBlock = messageDoc.content.slice(blockStart, markerIndex);
  const strippedBlock = originalBlock.replace(/<a class="sksk-reroll-damage-ones"[\s\S]*?<\/a>/, '');
  const noteHTML = `<div class="sksk-roll-line sksk-reroll-note">`
    + game.i18n.format('SKSK.DamageReroll.RerolledDiceNote', { count: lowDice.length, amount: newEntryAmount })
    + `</div>${await rerollRoll.render()}`;
  const newBlock = strippedBlock.replace(/<\/div>$/, `${noteHTML}</div>`);

  // The Apply Damage button immediately following this block, in the
  // untouched remainder of the message - update just this one damageType
  // entry's own amount, leaving every other entry (and the button's other
  // attributes) exactly as they were.
  const remainder = messageDoc.content.slice(markerIndex + endMarker.length);
  const buttonMatch = remainder.match(/data-damage-entries="([^"]*)"/);
  let newRemainder = remainder;
  if (buttonMatch) {
    const entries = JSON.parse(decodeURIComponent(buttonMatch[1]));
    const entry = entries.find(e => e.damageType === damageType);
    if (entry) entry.amount = newEntryAmount;
    const newEncoded = encodeURIComponent(JSON.stringify(entries));
    newRemainder = remainder.replace(buttonMatch[0], `data-damage-entries="${newEncoded}"`);
  }

  const newContent = messageDoc.content.slice(0, blockStart) + newBlock + newRemainder;
  await messageDoc.update({ content: newContent });
}
import { isAbilityChosen } from './abilityChoice.mjs';

