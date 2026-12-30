/**
 * Abilities of the "Ressource einsetzen" kinds (data/resourceUse.mjs) of the Magiebrecher, Mystiker and Nekromant:
 * - "breakEffect": break a spell or effect on the user (Magie brechen).
 * - "controlSpell": Zauberkontrolle with reduced Mana cost, healing the user by Mana / system.spellControlHealDivisor
 *   (Magiebrecher Magie brechen / Absorbieren).
 * - "consumeAll": use up all of one resource for Mana or Life (Mystiker Duale Verzehrung).
 * - "healFromUndead": the user absorbs Life from controlled Untote (Nekromant Negative Lebensbindung).
 * - "commandUndead": Willenskraft roll to take control of an Untoten (Nekromant Kommandiere die Untoten).
 * The ability's own cost, charges and cooldown are paid as usual (abilityRolls.mjs#payPlainAbility).
 */

import { gainedMana, manaPrice } from './deathRules.mjs';
import { postActionChatCard, rollRegeneration, rollMeditation } from './actions.mjs';
import { payAbilityCost, onceAbilityCostLines, payPlainAbility, renderAbilityNote, evaluateAbilityFormula } from './abilityRolls.mjs';
import { findResource, changeResource, parseCures } from './resourceUse.mjs';
import { applyLifeChange, isCombatActive, isActorsOwnTurn } from './statusEffects.mjs';
import { registerGmRelayAction, requestGmAction } from './gmRelay.mjs';
import { getActorToken, measureTokenDistance } from './tokenDistance.mjs';
import { renderChargeReturnButtons } from './chargeReturn.mjs';

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));

/**
 * The description of an ability for its chat card.
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<string>}
 */
export async function descriptionOf(item, ability) {
  return ability.description
    ? `<div class="sksk-roll-description">${await foundry.applications.ux.TextEditor.implementation.enrichHTML(ability.description, { relativeTo: item })}</div>`
    : '';
}

/**
 * Magie brechen: the user picks one of the effects on itself and it ends.
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useBreakEffectAbility(actor, item, ability) {
  const name = ability.name;
  const candidates = actor.effects.filter(effect => !effect.transfer && !effect.disabled && !effect.flags?.sksk?.autoBuild);
  if (!candidates.length) return ui.notifications.warn(L('SKSK.MagicAbility.NoEffects', { name }));
  const options = candidates.map(effect => `<option value="${effect.id}">${esc(effect.name)}</option>`).join('');
  const chosenId = await foundry.applications.api.DialogV2.wait({
    window: { title: esc(name) },
    content: `<p>${L('SKSK.MagicAbility.BreakPrompt')}</p><div class="form-group"><select name="effectId">${options}</select></div>`,
    buttons: [{ action: 'ok', label: L('SKSK.ResourceUse.Confirm'), default: true, callback: (event, button) => button.form.elements.effectId.value || null }],
    rejectClose: false,
  });
  const effect = chosenId ? actor.effects.get(chosenId) : null;
  if (!effect) return;
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  const effectName = effect.name;
  await effect.delete();
  const resultHTML = `<div class="sksk-roll-line">${L('SKSK.MagicAbility.Broken', { name: esc(actor.name), effect: esc(effectName) })}</div>`;
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + resultHTML + await descriptionOf(item, ability));
}

/**
 * Bannbrecher: the user picks an effect on itself or on the targeted creature (within resourceUse.rate metres) and it
 * ends. The effect of another player's creature is removed by the GM's client.
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useDispelAbility(actor, item, ability) {
  const name = ability.name;
  const targetToken = [...(game.user.targets ?? [])].find(token => token.actor && token.actor !== actor) ?? null;
  const range = Math.max(0, Math.floor(evaluateAbilityFormula(ability.resourceUse.rate || '10', actor)));
  if (targetToken) {
    const own = getActorToken(actor);
    const distance = own ? measureTokenDistance(own, targetToken) : 0;
    if (distance > range) return ui.notifications.warn(L('SKSK.MagicAbility.DispelTooFar', { name, range }));
  }
  const creatures = [actor, ...(targetToken ? [targetToken.actor] : [])];
  const candidates = creatures.flatMap(creature => creature.effects
    .filter(effect => !effect.transfer && !effect.disabled && !effect.flags?.sksk?.autoBuild)
    .map(effect => ({ creature, effect })));
  if (!candidates.length) return ui.notifications.warn(L('SKSK.MagicAbility.DispelNothing', { name }));
  const options = candidates.map((row, index) => `<option value="${index}">${esc(row.creature.name)}: ${esc(row.effect.name)}</option>`).join('');
  const index = await foundry.applications.api.DialogV2.wait({
    window: { title: esc(name) },
    content: `<p>${L('SKSK.MagicAbility.BreakPrompt')}</p><div class="form-group"><select name="row">${options}</select></div>`,
    buttons: [{ action: 'ok', label: L('SKSK.ResourceUse.Confirm'), default: true, callback: (event, button) => Number(button.form.elements.row.value) }],
    rejectClose: false,
  });
  const row = Number.isInteger(index) ? candidates[index] : null;
  if (!row) return;
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  const effectName = row.effect.name;
  if (row.creature.isOwner) await row.effect.delete();
  else requestGmAction('removeEffects', { defenderUuid: row.creature.uuid, effectIds: [row.effect.id] });
  const resultHTML = `<div class="sksk-roll-line">${L('SKSK.MagicAbility.Dispelled', { name: esc(row.creature.name), effect: esc(effectName) })}</div>`;
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + resultHTML + await descriptionOf(item, ability));
}

/**
 * Zauberkontrolle with reduced cost: as a reaction (3 RP, 25 % of the Mana of the contested spell) or with AP (the AP of
 * the contested spell, 50 %); the ability's rate is the factor of those costs (0.5 = half). With
 * system.spellControlHealDivisor the user heals Mana / divisor (rounded up).
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useControlSpellAbility(actor, item, ability) {
  const name = ability.name;
  const factor = Math.max(0, evaluateAbilityFormula(ability.resourceUse.rate || '1', actor));
  // A fixed Mana price of the ability (Meister der Zauberkontrolle: 5 Mana) replaces the share of the contested spell.
  const fixedMana = Math.max(0, Number(ability.manaCost) || 0);
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: esc(name) },
    content: `<p>${fixedMana ? L('SKSK.MagicAbility.ControlPromptFixed', { mana: fixedMana }) : L('SKSK.MagicAbility.ControlPrompt', { factor: Math.round(factor * 100) })}</p>
      <div class="form-group"><label>${L('SKSK.MagicAbility.ControlMode')}</label>
      <select name="mode"><option value="reaction">${L('SKSK.MagicAbility.ControlReaction')}</option><option value="ap">${L('SKSK.MagicAbility.ControlAp')}</option></select></div>
      <div class="form-group"><label>${L('SKSK.MagicAbility.ControlMana')}</label><input type="number" name="mana" value="10" min="0" step="1" autofocus /></div>
      <div class="form-group"><label>${L('SKSK.MagicAbility.ControlApCost')}</label><input type="number" name="ap" value="1" min="0" step="1" /></div>`,
    buttons: [{
      action: 'ok', label: L('SKSK.ResourceUse.Confirm'), default: true,
      callback: (event, button) => ({
        mode: button.form.elements.mode.value,
        mana: Math.max(0, Math.floor(Number(button.form.elements.mana.value)) || 0),
        ap: Math.max(0, Math.floor(Number(button.form.elements.ap.value)) || 0),
      }),
    }],
    rejectClose: false,
  });
  if (!choice) return;
  const reaction = choice.mode === 'reaction';
  const mana = fixedMana || Math.ceil(choice.mana * (reaction ? 0.25 : 0.5) * factor - 1e-9);
  const ap = reaction ? 3 : choice.ap;
  const combatActive = isCombatActive();
  const paid = await payAbilityCost(actor, ap, reaction ? 3 : 0, mana, ability.resourceCost);
  if (paid === null) return;
  const costLines = [...onceAbilityCostLines({ ...ability, apCost: ap, rpCost: reaction ? 3 : 0, manaCost: mana }, combatActive && !isActorsOwnTurn(actor)), ...paid];
  const divisor = actor.system.spellControlHealDivisor ?? 0;
  let healHTML = '';
  if (divisor > 0 && choice.mana > 0) {
    const heal = Math.floor(Math.ceil(choice.mana / divisor - 1e-9) * (actor.system.spellControlHealMultiplier ?? 1));
    const { lifeDelta } = await applyLifeChange(actor, heal);
    healHTML = `<div class="sksk-roll-line">${L('SKSK.MagicAbility.Absorbed', { name: esc(actor.name), mana: choice.mana, amount: lifeDelta })}</div>`;
  }
  const noteHTML = `<div class="sksk-roll-line">${L('SKSK.MagicAbility.ControlNote')}</div>` + renderChargeReturnButtons(actor, 'Zauberkontrolle');
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + noteHTML + healHTML + renderAbilityNote(ability.resourceUse.note, actor) + await descriptionOf(item, ability));
}

/**
 * Duale Verzehrung: use up all of one resource of the list (one line "Resource=mana:5" or "Resource=life:3" in the
 * ability's cures field) and gain Mana or Life for every point.
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useConsumeAllAbility(actor, item, ability) {
  const name = ability.name;
  const rows = String(ability.resourceUse.cures ?? '').split('\n').map(line => {
    const match = line.trim().match(/^(.+?)\s*[=:]\s*(mana|life)\s*[:=]\s*(\d+(?:[.,]\d+)?)$/i);
    if (!match) return null;
    const found = findResource(actor, match[1].trim());
    return found && found.value > 0 ? { found, key: match[1].trim(), type: match[2].toLowerCase(), per: Number(match[3].replace(',', '.')) } : null;
  }).filter(Boolean);
  if (!rows.length) return ui.notifications.warn(L('SKSK.MagicAbility.NothingToConsume', { name }));
  const options = rows.map((row, index) => `<option value="${index}">${esc(row.found.name)} (${row.found.value}): ${L(row.type === 'mana' ? 'SKSK.MagicAbility.PerPointMana' : 'SKSK.MagicAbility.PerPointLife', { per: row.per })}</option>`).join('');
  const index = await foundry.applications.api.DialogV2.wait({
    window: { title: esc(name) },
    content: `<p>${L('SKSK.MagicAbility.ConsumePrompt')}</p><div class="form-group"><select name="row">${options}</select></div>`,
    buttons: [{ action: 'ok', label: L('SKSK.ResourceUse.Confirm'), default: true, callback: (event, button) => Number(button.form.elements.row.value) }],
    rejectClose: false,
  });
  const row = Number.isInteger(index) ? rows[index] : null;
  if (!row) return;
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  const points = row.found.value;
  await changeResource(actor, row.key, -points);
  const gained = Math.floor(points * row.per);
  let resultHTML = `<div class="sksk-roll-line">${L('SKSK.MagicAbility.Consumed', { name: esc(actor.name), points, resource: esc(row.found.name) })}</div>`;
  if (row.type === 'mana') {
    const mana = actor.system.mana;
    const got = Math.max(0, Math.min(mana.max, mana.value + gainedMana(actor, gained)) - mana.value);
    if (got > 0) await actor.update({ 'system.mana.value': mana.value + got });
    resultHTML += `<div class="sksk-roll-line">${L('SKSK.AttackResources.ManaGained', { name: esc(actor.name), amount: got })}</div>`;
  } else {
    const { lifeDelta } = await applyLifeChange(actor, gained);
    resultHTML += `<div class="sksk-roll-line">${L('SKSK.AttackResources.LifeGained', { name: esc(actor.name), amount: lifeDelta })}</div>`;
  }
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + resultHTML + await descriptionOf(item, ability));
}

/**
 * Negative Lebensbindung: the user chooses how much Life to absorb from the controlled Untote and heals by it; the
 * Untote lose the Life by hand.
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useHealFromUndeadAbility(actor, item, ability) {
  const name = ability.name;
  const missing = Math.max(0, actor.system.life.max - actor.system.life.value);
  const amount = await foundry.applications.api.DialogV2.wait({
    window: { title: esc(name) },
    content: `<p>${L('SKSK.MagicAbility.UndeadPrompt', { missing })}</p><div class="form-group"><label>${L('SKSK.ResourceUse.Amount')}</label><input type="number" name="amount" value="${missing}" min="1" step="1" autofocus /></div>`,
    buttons: [{ action: 'ok', label: L('SKSK.ResourceUse.Confirm'), default: true, callback: (event, button) => Math.max(0, Math.floor(Number(button.form.elements.amount.value)) || 0) }],
    rejectClose: false,
  });
  if (!amount) return;
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  const { lifeDelta } = await applyLifeChange(actor, amount);
  const resultHTML = `<div class="sksk-roll-line">${L('SKSK.MagicAbility.UndeadAbsorbed', { name: esc(actor.name), amount, gained: lifeDelta })}</div>`;
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + resultHTML + await descriptionOf(item, ability));
}

/**
 * Kommandiere die Untoten: a Willenskraft roll of the user; the contest against the Untoten (Willenskraft, Aura >= 15 gives
 * it Advantage, immune for 24 hours after a win) is settled by hand.
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useCommandUndeadAbility(actor, item, ability) {
  const name = ability.name;
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  const roll = await new Roll('1d20 + @attributes.wil.mod', actor.getRollData()).evaluate();
  const resultHTML = `${await roll.render()}<div class="sksk-roll-line">${L('SKSK.MagicAbility.CommandNote', { total: roll.total })}</div>`;
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + resultHTML + renderAbilityNote(ability.resourceUse.note, actor) + await descriptionOf(item, ability));
}

/**
 * "attributeRoll" (Ranger Magie ausweichen): d20 + the modifier (and roll bonus) of the attribute named in
 * resourceUse.saveAttribute; the note tells what the total is compared with.
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useAttributeRollAbility(actor, item, ability) {
  const name = ability.name;
  const key = ability.resourceUse.saveAttribute || 'dex';
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  const bonus = Number(actor.system.attributeRollBonus?.[key] ?? 0) || 0;
  const roll = await new Roll(`1d20 + @attributes.${key}.mod${bonus ? ` + ${bonus}` : ''}`, actor.getRollData()).evaluate();
  const attribute = L(CONFIG.SKSK.attributes[key] ?? key);
  const resultHTML = `${await roll.render()}<div class="sksk-roll-line">${L('SKSK.MagicAbility.AttributeRollLine', { attribute, total: roll.total })}</div>`;
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + resultHTML + renderAbilityNote(ability.resourceUse.note, actor) + await descriptionOf(item, ability));
}

/**
 * "bonusDie" (Ritter Überlegenheit): rolls the dice formula of resourceUse.rate; the user adds it to an own roll.
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useBonusDieAbility(actor, item, ability) {
  const name = ability.name;
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  const formula = String(ability.resourceUse.rate || '1d6').replace(/\bL\b/g, '@lvl');
  const roll = await new Roll(formula, actor.getRollData()).evaluate();
  const resultHTML = `${await roll.render()}<div class="sksk-roll-line">${L('SKSK.MagicAbility.BonusDieLine', { total: roll.total })}</div>`;
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + resultHTML + renderAbilityNote(ability.resourceUse.note, actor) + await descriptionOf(item, ability));
}

/**
 * "regenerate" (Talent Trollhaut): rolls as many of the user's own Regeneration dice as the formula of resourceUse.rate says (at least 1);
 * each costs one Regeneration charge, like the Regeneration action - the ability's own price replaces the action's AP cost.
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useRegenerateAbility(actor, item, ability) {
  const count = Math.max(1, Math.floor(evaluateAbilityFormula(ability.resourceUse.rate || '1', actor)));
  const charges = actor.system.regenerationCharges?.value ?? 0;
  if (charges < 1) return ui.notifications.warn(L('SKSK.Action.NotEnoughRegenerationCharges'));
  const rolled = Math.min(count, charges);
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  await rollRegeneration(actor, { count: rolled, apCost: 0 });
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name: ability.name }), null, 0, costLines.join('')
    + `<div class="sksk-roll-line">${L('SKSK.MagicAbility.RegenerateLine', { count: rolled })}</div>` + renderAbilityNote(ability.resourceUse.note, actor) + await descriptionOf(item, ability));
}

/**
 * "meditationDice" (Einfache Quelle): roll `rate` Meditation dice for Mana without using up Meditation charges.
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useMeditationDiceAbility(actor, item, ability) {
  const count = Math.floor(evaluateAbilityFormula(ability.resourceUse.rate || '1', actor));
  if (count < 1) return ui.notifications.warn(L('SKSK.MagicAbility.MeditationDiceNone', { name: ability.name }));
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  await rollMeditation(actor, { count, noCharges: true, apCost: 0, fromAbility: true });
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name: ability.name }), null, 0, costLines.join('')
    + `<div class="sksk-roll-line">${L('SKSK.MagicAbility.MeditationDiceLine', { count })}</div>` + renderAbilityNote(ability.resourceUse.note, actor) + await descriptionOf(item, ability));
}

/** What a created Blutlinie item looks like (Starke Gene). */
function buildCreatedBloodline(creatorName, bonuses) {
  return {
    name: L('SKSK.MagicAbility.BloodlineName', { name: creatorName }),
    type: 'bloodline',
    system: {
      origin: creatorName,
      inheritance: L('SKSK.MagicAbility.BloodlineInheritance'),
      attributeBonuses: bonuses,
      gmNotes: L('SKSK.MagicAbility.BloodlineNote', { name: creatorName }),
    },
  };
}

/** The GM side of "createBloodline": create the item and tell everybody. */
async function createBloodlineAsGm({ creatorName, bonuses }) {
  const created = await Item.create(buildCreatedBloodline(creatorName, bonuses));
  if (!created) return null;
  await ChatMessage.create({
    speaker: { alias: creatorName },
    content: `<div class="sksk-chat-card sksk-action-card"><div class="sksk-roll-line">${L('SKSK.MagicAbility.BloodlineCreated', { name: esc(created.name), bonuses: bonuses.map(entry => `${L(CONFIG.SKSK.attributes[entry.attribute] ?? entry.attribute)} ${entry.bonus >= 0 ? '+' : ''}${entry.bonus}`).join(', ') })}</div></div>`,
  });
  return created;
}
registerGmRelayAction('createBloodline', createBloodlineAsGm);

/**
 * "createBloodline" (Talent Starke Gene): the user picks two attributes; a Blutlinie item with their modifiers as 100% bonuses is created.
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useCreateBloodlineAbility(actor, item, ability) {
  const existing = item.getFlag('sksk', 'createdBloodline');
  if (existing && !game.user.isGM) return ui.notifications.warn(L('SKSK.MagicAbility.BloodlineExists', { name: existing }));
  const keys = Object.keys(CONFIG.SKSK.attributes).filter(key => key !== 'app');
  const options = keys.map(key => `<option value="${key}">${esc(L(CONFIG.SKSK.attributes[key]))} (${actor.system.attributes?.[key]?.mod ?? 0})</option>`).join('');
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: esc(ability.name) },
    content: `<p>${L('SKSK.MagicAbility.BloodlinePrompt')}</p><div class="form-group"><select name="first">${options}</select><select name="second">${options}</select></div>`,
    ok: { label: L('SKSK.TalentChoice.Confirm'), callback: (event, button) => [button.form.elements.first.value, button.form.elements.second.value] },
    rejectClose: false,
  });
  if (!picked) return;
  if (picked[0] === picked[1]) return ui.notifications.warn(L('SKSK.MagicAbility.BloodlineTwoDifferent'));
  const bonuses = picked.map(key => ({ attribute: key, bonus: actor.system.attributes?.[key]?.mod ?? 0 }));
  if (!game.user.isGM && !game.users.activeGM) return ui.notifications.warn(L('SKSK.MagicAbility.BloodlineNoGM'));
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  const name = L('SKSK.MagicAbility.BloodlineName', { name: actor.name });
  if (game.user.isGM) await createBloodlineAsGm({ creatorName: actor.name, bonuses });
  else requestGmAction('createBloodline', { creatorName: actor.name, bonuses });
  await item.setFlag('sksk', 'createdBloodline', name);
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name: ability.name }), null, 0, costLines.join('') + renderAbilityNote(ability.resourceUse.note, actor) + await descriptionOf(item, ability));
}

/**
 * "sacrificeMana" (Arkane Quelle): give up all current Mana for Meditation dice (1 per "rate" Mana, up to the maximum).
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useSacrificeManaAbility(actor, item, ability) {
  const perDie = Math.max(1, Math.floor(evaluateAbilityFormula(ability.resourceUse.rate || '10', actor)));
  const mana = Math.max(0, Math.floor(actor.system.mana?.value ?? 0));
  if (mana < perDie) return ui.notifications.warn(L('SKSK.MagicAbility.SacrificeNoMana', { amount: perDie }));
  if (manaPrice(actor, mana) === null) return;
  const charges = actor.system.meditationCharges;
  const dice = Math.min(Math.floor(mana / perDie), Math.max(0, charges.max - charges.value));
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  await actor.update({ 'system.mana.value': 0, 'system.meditationCharges.value': charges.value + dice });
  return postActionChatCard(actor, L('SKSK.Ability.Used', { name: ability.name }), null, 0, costLines.join('')
    + `<div class="sksk-roll-line">${L('SKSK.MagicAbility.SacrificeLine', { mana, dice })}</div>` + renderAbilityNote(ability.resourceUse.note, actor) + await descriptionOf(item, ability));
}
