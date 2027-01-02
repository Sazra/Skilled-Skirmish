import { hasEffectiveProperty } from './weaponProperties.mjs';
import { isAbilityAvailable, holdsAbilityList } from './abilityChoice.mjs';
import { renderApplyDamageButton, resolveClickRoller } from './damageApplication.mjs';
import { chooseGenericRollMode, evaluateD20WithMode, resolveCheckSuccess, wrapCriticalInline } from './criticalRolls.mjs';
import { rescueFailedSave } from './saveRescue.mjs';
import { grantHeroPointOnCritical } from './heroPoints.mjs';
import { recommendSaveMode } from './rollRecommendation.mjs';
import { applyD20Malus, increaseStatusStacks, getStatusEffectName } from './statusEffects.mjs';
import { applyHolyAura } from './holyAura.mjs';
import { formatRollCardHeading } from './rollCard.mjs';
import { resolveSaveEffect } from './bloodAbilities.mjs';
import { stormShieldTakes } from './stormShield.mjs';

/**
 * Helpers of the weapon attack abilities (data/weaponAttack.mjs): which weapons may be used, the
 * weapon prompt, and the saving throw of the target (Herzschuss).
 */

/**
 * The equipped weapons an attack ability may use.
 * @param {Actor} actor
 * @param {{weaponKind: string}} wa
 * @return {Item[]}
 */
export function collectAttackWeapons(actor, wa) {
  return actor.items.filter(item => item.type === 'weapon' && item.system.equipped
    && (wa.weaponKind !== 'ranged' || hasEffectiveProperty(item.system, 'ranged'))
    && (wa.weaponKind !== 'melee' || !hasEffectiveProperty(item.system, 'ranged')));
}

/**
 * Whether the actor has an ability whose name starts with this text (chosen and unlocked for a Class/Species
 * ability) - e.g. "Revolverheld".
 * @param {Actor} actor
 * @param {string} prefix
 * @return {boolean}
 */
export function hasAbilityNamed(actor, prefix) {
  for (const item of actor.items) {
    if (holdsAbilityList(item)) {
      if ((item.system.abilities ?? []).some((entry, index) => String(entry.name).startsWith(prefix) && isAbilityAvailable(actor, item, index))) return true;
    } else if (item.type === 'talent' && item.name.startsWith(prefix)) return true;
  }
  return false;
}

/**
 * Which weapons to attack with: the only one without asking, else a choice of one weapon or all of them
 * (the attacks alternate).
 * @param {string} name   The ability's name.
 * @param {Item[]} weapons
 * @return {Promise<Item[]|null>}   null if the prompt was closed.
 */
export async function promptAttackWeapons(name, weapons) {
  if (weapons.length === 1) return weapons;
  const L = key => game.i18n.localize(key);
  const options = weapons.map((weapon, index) => `<option value="${index}">${foundry.utils.escapeHTML(weapon.name)}</option>`).join('');
  const content = `<div class="form-group"><label>${L('SKSK.WeaponAttack.Weapon')}</label>
    <select name="attackWeapon"><option value="all">${L('SKSK.WeaponAttack.AllWeapons')}</option>${options}</select></div>`;
  return foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content,
    buttons: [{
      action: 'ok', label: L('SKSK.WeaponAttack.Confirm'), default: true,
      callback: (event, button) => {
        const value = button.form.elements.attackWeapon.value;
        return value === 'all' ? weapons : [weapons[Number(value)]];
      },
    }],
    rejectClose: false,
  });
}

/**
 * Ask which of the actor's own unarmed (Martial Arts) attacks an ability uses - no question with only one.
 * @param {string} name
 * @param {Array<{name: string}>} attacks   actor.system.martialArtsAttacks.
 * @return {Promise<number|null>}   The index, null if the prompt was closed.
 */
export async function promptMartialArtsAttack(name, attacks) {
  if (attacks.length === 1) return 0;
  const options = attacks.map((attack, index) => `<option value="${index}">${foundry.utils.escapeHTML(attack.name || String(index + 1))}</option>`).join('');
  return foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content: `<div class="form-group"><label>${game.i18n.localize('SKSK.WeaponAttack.PickAttack')}</label><select name="attackIndex">${options}</select></div>`,
    buttons: [{
      action: 'ok', label: game.i18n.localize('SKSK.WeaponAttack.Confirm'), default: true,
      callback: (event, button) => Number(button.form.elements.attackIndex.value),
    }],
    rejectClose: false,
  });
}

/**
 * Multiply the amounts of damage entries.
 * @param {Array<{damageType: string, amount: number}>} entries
 * @param {number} factor
 * @return {Array<{damageType: string, amount: number}>}
 */
function multiplyEntries(entries, factor) {
  return entries.map(entry => ({ ...entry, amount: entry.amount * factor }));
}

/**
 * The part of a weapon attack card for an attack with a saving throw (Herzschuss): an explanation and the
 * button that rolls the target's saving throw - whoever clicks it needs the target selected.
 * @param {Actor} attacker
 * @param {string} name   The ability's name.
 * @param {{attribute: string, dc: number, failKills: boolean, successMultiplier: number}} save
 * @param {Array<{damageType: string, amount: number}>} entries   The damage the attack rolled.
 * @param {string|null} killSkillKey
 * @return {string}
 */
export function renderWeaponSaveHTML(attacker, name, save, entries, killSkillKey) {
  const attribute = game.i18n.localize(CONFIG.SKSK.attributes[save.attribute] ?? save.attribute);
  const payload = encodeURIComponent(JSON.stringify({
    attackerUuid: attacker?.uuid ?? null, name, attribute: save.attribute, dc: save.dc, failKills: save.failKills,
    successMultiplier: save.successMultiplier, entries, killSkillKey, techniqueItemUuid: save.techniqueItemUuid ?? null,
  }));
  const info = game.i18n.format('SKSK.WeaponAttack.SaveInfo', {
    attribute, dc: save.dc, multiplier: save.successMultiplier,
    fail: game.i18n.localize(save.failKills ? 'SKSK.WeaponAttack.FailKills' : 'SKSK.WeaponAttack.FailNormal'),
  });
  return `<div class="sksk-roll-line">${info}</div>
    <button type="button" class="sksk-roll-save" data-action="rollWeaponSave" data-payload="${payload}">
      ${game.i18n.format('SKSK.WeaponAttack.SaveButton', { attribute, dc: save.dc })}
    </button>`;
}

/**
 * The saving-throw button of a sneak attack (Todesstich, helpers/attackStatus.mjs#findSneakSave): on a failed
 * save the target takes the damage of the attack a second time (an apply button with the same entries),
 * on a success nothing more happens. Handled by rollWeaponSaveFromChat.
 * @param {Actor} attacker
 * @param {string} name   The ability's name.
 * @param {{attribute: string, dc: number}} save
 * @param {Array<{damageType: string, amount: number}>} entries   The damage the attack dealt.
 * @param {string|null} killSkillKey
 * @return {string}
 */
export function renderSneakSaveHTML(attacker, name, save, entries, killSkillKey) {
  const attribute = game.i18n.localize(CONFIG.SKSK.attributes[save.attribute] ?? save.attribute);
  const payload = encodeURIComponent(JSON.stringify({
    attackerUuid: attacker?.uuid ?? null, name, attribute: save.attribute, dc: save.dc, failKills: false,
    successMultiplier: 0, repeatOnFail: true, entries, killSkillKey,
  }));
  return `<div class="sksk-roll-line">${game.i18n.format('SKSK.SneakSave.Info', { name: foundry.utils.escapeHTML(name), attribute, dc: save.dc })}</div>
    <button type="button" class="sksk-roll-save" data-action="rollWeaponSave" data-payload="${payload}">
      ${game.i18n.format('SKSK.WeaponAttack.SaveButton', { attribute, dc: save.dc })}
    </button>`;
}

/**
 * The saving-throw button a hit with a Martial Arts attack brings along (its on-hit save, helpers/
 * attackStatusRules.mjs#getAttackOnHitSave): on a failed save the target gets the status.
 * @param {Actor} attacker
 * @param {{name: string, status: string, stacks: number, attribute: string, dc: number}} onHit
 * @param {string|null} [rollerUuid]   The creature that was hit; null = whoever has the token selected rolls.
 * @param {string} [infoKey]   The explanation line.
 * @return {string}
 */
export function renderOnHitSaveHTML(attacker, onHit, rollerUuid = null, infoKey = 'SKSK.MartialArtsAttack.OnHitSave') {
  const attribute = game.i18n.localize(CONFIG.SKSK.attributes[onHit.attribute] ?? onHit.attribute);
  const payload = encodeURIComponent(JSON.stringify({
    attackerUuid: attacker?.uuid ?? null, rollerUuid, name: onHit.name, attribute: onHit.attribute, dc: onHit.dc,
    failStatus: onHit.status,
    ...(onHit.stormKey ? { stormKey: onHit.stormKey } : {}),
    saveEffect: { status: onHit.status, stacks: onHit.stacks, successStacks: 0, damage: 0, damageType: '', successHalf: false, rounds: onHit.rounds ?? 0, hours: 0, tickStatus: onHit.tickStatus ?? '' },
  }));
  const info = game.i18n.format(infoKey, {
    name: foundry.utils.escapeHTML(onHit.name), attribute, dc: onHit.dc,
    // "poisonRise" (Giftige Klauen) is no status of its own.
    status: foundry.utils.escapeHTML(onHit.status === 'poisonRise' ? game.i18n.localize('SKSK.Martial.PoisonRise') : getStatusEffectName(onHit.status)), stacks: onHit.stacks,
  });
  return `<div class="sksk-roll-line">${info}</div>
    <button type="button" class="sksk-roll-save" data-action="rollWeaponSave" data-payload="${payload}">
      ${game.i18n.format('SKSK.WeaponAttack.SaveButton', { attribute, dc: onHit.dc })}
    </button>`;
}

/**
 * Handle a click on the saving-throw button of a weapon attack: the clicking user's selected token (the
 * target) rolls 1d20 + the attribute modifier against the DC and gets the fitting result button - the kill
 * button on a failure, the multiplied damage on a success.
 * @param {HTMLElement} button
 * @return {Promise<ChatMessage|void>}
 */
export async function rollWeaponSaveFromChat(button) {
  const data = JSON.parse(decodeURIComponent(button.dataset.payload || '{}'));
  // A button made for one creature (an aura's save on its turn-start card) is rolled by that creature.
  const roller = data.rollerUuid ? await fromUuid(data.rollerUuid) : resolveClickRoller();
  if (!roller) return ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.NoCharacter'));
  if (data.rollerUuid && !roller.isOwner) return ui.notifications.warn(game.i18n.format('SKSK.TurnAura.NotYours', { name: roller.name }));
  const attacker = data.attackerUuid ? await fromUuid(data.attackerUuid) : null;
  // Sturmschild: what a fire, air or storm spell does to its wearer needs no save.
  if (data.stormKey) {
    const taken = await stormShieldTakes(roller, data.stormKey);
    if (taken.swallowed) return ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: roller }), content: `<div class="sksk-chat-card sksk-action-card">${taken.line}</div>` });
  }

  const mode = await chooseGenericRollMode(recommendSaveMode(roller, {
    testAttributes: { [data.attribute]: true }, modField: 'mod', getSkillLevel: () => 0,
    statuses: data.failStatus ? [data.failStatus] : [],
  }), { allowFail: true });
  if (!mode) return;
  const mod = roller.system.attributes?.[data.attribute]?.mod ?? 0;
  const { roll, criticalType } = await evaluateD20WithMode(applyHolyAura(applyD20Malus(`1d20 + ${mod}`, roller, data.attribute), roller), roller.getRollData(), mode);
  const success = resolveCheckSuccess(roll.total, data.dc, criticalType) || await rescueFailedSave(roller, criticalType);
  if (criticalType === 'success') await grantHeroPointOnCritical(roller);
  const outcomeKey = criticalType === 'success' ? 'SKSK.Spell.Roll.CriticalSuccess'
    : criticalType === 'failure' ? 'SKSK.Spell.Roll.CriticalFailure'
    : success ? 'SKSK.Spell.Roll.Success' : 'SKSK.Spell.Roll.Failure';
  const outcome = wrapCriticalInline(game.i18n.localize(outcomeKey), criticalType);

  // What the hit with a Technique also does comes with the damage button of the attack.
  const techniqueEffect = data.techniqueItemUuid ? { itemUuid: data.techniqueItemUuid } : null;
  let resultHTML;
  if (data.saveEffect) {
    resultHTML = await resolveSaveEffect(roller, attacker, data.saveEffect, success);
  } else if (data.auraSave) {
    if (!success) await increaseStatusStacks(roller, data.failStatus, 1);
    resultHTML = `<div class="sksk-roll-line">${success ? game.i18n.localize('SKSK.TurnAura.Resisted')
      : `<strong>${game.i18n.format('SKSK.TurnAura.Failed', { name: foundry.utils.escapeHTML(roller.name), status: foundry.utils.escapeHTML(getStatusEffectName(data.failStatus)) })}</strong>`}</div>`;
  } else if (data.failStatus) {
    // A save against a status alone (Gottes Hammer).
    if (!success) await increaseStatusStacks(roller, data.failStatus, 1);
    resultHTML = `<div class="sksk-roll-line">${game.i18n.localize(success ? 'SKSK.FaithStrike.Resisted' : 'SKSK.FaithStrike.Dazed')}</div>`;
  } else if (data.failDamage) {
    // Mitzerren: on a failure the creature is moved along and takes that damage.
    resultHTML = success
      ? `<div class="sksk-roll-line">${game.i18n.localize('SKSK.TurnAura.Resisted')}</div>`
      : `<div class="sksk-roll-line"><strong>${foundry.utils.escapeHTML(data.failNote)}</strong></div>`
        + (data.failDamage.length ? renderApplyDamageButton(attacker, data.failDamage, data.killSkillKey) : '');
  } else if (data.failNote) {
    // A side effect without damage (the elemental infusion of a Klingentänzer).
    resultHTML = success
      ? `<div class="sksk-roll-line">${game.i18n.localize('SKSK.BladeInfusion.Resisted')}</div>`
      : `<div class="sksk-roll-line"><strong>${foundry.utils.escapeHTML(data.failNote)}</strong></div>`;
  } else if (success && data.repeatOnFail) {
    resultHTML = `<div class="sksk-roll-line">${game.i18n.localize('SKSK.SneakSave.Succeeded')}</div>`;
  } else if (data.repeatOnFail) {
    // Todesstich: the damage of the attack is dealt once more.
    resultHTML = `<div class="sksk-roll-line"><strong>${game.i18n.localize('SKSK.SneakSave.Failed')}</strong></div>`
      + renderApplyDamageButton(attacker, data.entries, data.killSkillKey);
  } else if (success) {
    resultHTML = `<div class="sksk-roll-line">${game.i18n.format('SKSK.WeaponAttack.SaveSucceeded', { multiplier: data.successMultiplier })}</div>`
      + renderApplyDamageButton(attacker, multiplyEntries(data.entries, data.successMultiplier), data.killSkillKey, techniqueEffect);
  } else if (data.failKills) {
    resultHTML = `<div class="sksk-roll-line"><strong>${game.i18n.localize('SKSK.WeaponAttack.SaveFailedKills')}</strong></div>`
      + renderApplyDamageButton(attacker, [{ damageType: 'kill', amount: 1 }], data.killSkillKey);
  } else {
    resultHTML = `<div class="sksk-roll-line">${game.i18n.localize('SKSK.WeaponAttack.SaveFailed')}</div>`
      + renderApplyDamageButton(attacker, data.entries, data.killSkillKey, techniqueEffect);
  }

  const attribute = game.i18n.localize(CONFIG.SKSK.attributes[data.attribute] ?? data.attribute);
  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor: roller }),
    flavor: `${data.name}: ${attribute} DC ${data.dc}: ${outcome}`,
    content: `<div class="sksk-chat-card sksk-action-card">${formatRollCardHeading(data.name)}${await roll.render()}${resultHTML}</div>`,
    rolls: [roll],
  };
  ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
  return ChatMessage.create(messageData);
}
