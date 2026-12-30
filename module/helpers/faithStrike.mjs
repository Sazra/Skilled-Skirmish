/**
 * Gottes Hammer (Heiliger): a weapon attack or a spell cast made with Shift held may spend any amount of the
 * resource named in system.faithStrikeResource (data/actor-base.mjs). Every 2 points are +1 to the attack roll or
 * to the damage, and the amount spent at once adds more (FAITH_STRIKE, each tier includes the ones below). It
 * counts for one attack: of a spell with several attacks, the first.
 */

import { findResource, changeResource } from './resourceUse.mjs';
import { getActorSkillLevel } from './skills.mjs';

export const FAITH_STRIKE = Object.freeze({
  pointsPerBonus: 2,
  // 25: a miss still deals this share of the damage, by what the attack is compared with (weapon / spell).
  missAt: 25,
  missPercent: Object.freeze({ armorClass: 25, magicResistance: 75 }),
  // 50: extra damage dice.
  diceAt: 50,
  dice: '1d8',
  // 75: a hit dazes the target unless it succeeds on a Constitution save (base DC plus the Gunst level).
  dazeAt: 75,
  dazeDc: 10,
  // 100: a hit is critical.
  critAt: 100,
});

/** The entries that are damage and can be scaled. */
const NO_DAMAGE_TYPES = ['kill', 'barrier', 'manaRestore', 'manaLoss'];

/** The actor flag of a choice made for a spell that has not attacked yet. */
const SPELL_FLAG = 'faithStrike';

/**
 * The extra damage dice of a spell attack, as an entry of its own with the type and flags of the spell's damage.
 * @param {{extraDice: string, damageBonus: number}} strike
 * @param {Array<{damageType: string, amount: number}>} entries   The damage of the attack.
 * @return {Promise<{entry: object, html: string}|null>}
 */
export async function rollFaithStrikeDamage(strike, entries, { maximize = false } = {}) {
  const base = entries.find(entry => !NO_DAMAGE_TYPES.includes(entry.damageType));
  const formula = [strike.damageBonus || '', strike.extraDice].filter(Boolean).join(' + ');
  if (!base || !formula) return null;
  const roll = await new Roll(formula).evaluate({ maximize });
  const html = `<div class="sksk-roll-damage"><strong>${game.i18n.localize('SKSK.FaithStrike.Title')}</strong></div>${await roll.render()}`;
  return { entry: { ...base, amount: roll.total }, html };
}

/**
 * The resource the actor may spend on its attacks, if it has points of it.
 * @param {Actor|null} actor
 * @return {{name: string, value: number}|null}
 */
export function getFaithStrikeResource(actor) {
  const name = String(actor?.system?.faithStrikeResource ?? '').trim();
  if (!name) return null;
  const resource = findResource(actor, name);
  return resource && resource.value > 0 ? resource : null;
}

/**
 * Ask how much to spend. Nothing is paid yet: the caller calls pay() once the attack goes ahead.
 * @param {Actor} actor
 * @return {Promise<null|{aborted: true}|(ReturnType<typeof buildFaithStrike> & {pay: function(): Promise<any>})>}
 *   null: nothing is spent.
 */
export async function chooseFaithStrike(actor) {
  const resource = getFaithStrikeResource(actor);
  if (!resource) return null;
  const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const available = Math.floor(resource.value);
  const resourceName = foundry.utils.escapeHTML(resource.name);
  const content = `<p>${L('SKSK.FaithStrike.Prompt', { resource: resourceName, value: available, per: FAITH_STRIKE.pointsPerBonus })}</p>
    <ul>${['missAt', 'diceAt', 'dazeAt', 'critAt'].map(key => `<li>${FAITH_STRIKE[key]}: ${L(`SKSK.FaithStrike.Tier.${key}`)}</li>`).join('')}</ul>
    <div class="form-group"><label>${L('SKSK.FaithStrike.Amount', { resource: resourceName })}</label>
    <input type="number" name="amount" value="0" min="0" max="${available}" step="1" autofocus /></div>
    <div class="form-group"><label>${L('SKSK.FaithStrike.AttackPoints')}</label>
    <input type="number" name="attack" value="0" min="0" max="${Math.floor(available / FAITH_STRIKE.pointsPerBonus)}" step="1" /></div>`;
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: L('SKSK.FaithStrike.Title') },
    content,
    buttons: [{
      action: 'ok', label: L('SKSK.FaithStrike.Confirm'), default: true,
      callback: (event, button) => ({
        amount: Math.max(0, Math.min(available, Math.floor(Number(button.form.elements.amount.value)) || 0)),
        attack: Math.max(0, Math.floor(Number(button.form.elements.attack.value)) || 0),
      }),
    }],
    rejectClose: false,
  });
  if (!choice) return { aborted: true };
  const { amount } = choice;
  if (amount <= 0) return null;

  return { ...buildFaithStrike(actor, resource.name, amount, choice.attack), pay: () => changeResource(actor, resource.name, -amount) };
}

/**
 * What spending that many points gives.
 * @param {Actor} actor
 * @param {string} name   The resource.
 * @param {number} amount
 * @param {number} attack   How many of the bonus points go to the attack roll.
 * @return {{amount: number, attack: number, attackBonus: number, damageBonus: number, extraDice: string,
 *   faithStrike: {miss: boolean, daze: number, crit: boolean}, line: string}}
 */
function buildFaithStrike(actor, name, amount, attack) {
  const L = (key, data) => game.i18n.format(key, data);
  const bonus = Math.floor(amount / FAITH_STRIKE.pointsPerBonus);
  const attackBonus = Math.min(attack, bonus);
  const damageBonus = bonus - attackBonus;
  const extraDice = amount >= FAITH_STRIKE.diceAt ? FAITH_STRIKE.dice : '';
  const faithStrike = {
    miss: amount >= FAITH_STRIKE.missAt,
    daze: amount >= FAITH_STRIKE.dazeAt ? FAITH_STRIKE.dazeDc + getActorSkillLevel(actor, 'faith') : 0,
    crit: amount >= FAITH_STRIKE.critAt,
  };
  const line = `<div class="sksk-roll-line">${L('SKSK.FaithStrike.Used', {
    name: foundry.utils.escapeHTML(actor.name), amount, resource: foundry.utils.escapeHTML(name), attack: attackBonus, damage: damageBonus,
  })}${extraDice ? ` +${extraDice}.` : ''}</div>`;
  return { amount, attack: attackBonus, attackBonus, damageBonus, extraDice, faithStrike, line };
}

/**
 * For a spell cast made with Shift held: ask now and remember it on the actor - the attack roll may come turns
 * later (AP debt). Paid at that roll.
 * @param {Actor} actor
 * @param {Item} item   The spell.
 * @return {Promise<boolean>}   false: the dialog was closed, do not cast.
 */
export async function queueSpellFaithStrike(actor, item) {
  if (!item.system.attackRoll?.enabled) return true;
  const strike = await chooseFaithStrike(actor);
  if (!strike) return true;
  if (strike.aborted) return false;
  await actor.setFlag('sksk', SPELL_FLAG, { itemId: item.id, amount: strike.amount, attack: strike.attack });
  return true;
}

/**
 * Drop a remembered choice, unless the spell it belongs to is still being cast.
 * @param {Actor} actor
 * @return {Promise<void>}
 */
export async function clearSpellFaithStrike(actor) {
  const stored = actor.getFlag('sksk', SPELL_FLAG);
  if (stored && actor.system.pendingSpell?.itemId !== stored.itemId) await actor.unsetFlag('sksk', SPELL_FLAG);
}

/**
 * The remembered choice for this spell's attack roll: pays it (at most what is left) and removes it.
 * @param {Actor|null} actor
 * @param {Item} item
 * @return {Promise<object|null>}
 */
export async function takeSpellFaithStrike(actor, item) {
  const stored = actor?.getFlag('sksk', SPELL_FLAG);
  if (!stored || stored.itemId !== item.id) return null;
  await actor.unsetFlag('sksk', SPELL_FLAG);
  const resource = getFaithStrikeResource(actor);
  const amount = Math.min(stored.amount, Math.floor(resource?.value ?? 0));
  if (amount <= 0) return null;
  await changeResource(actor, resource.name, -amount);
  return buildFaithStrike(actor, resource.name, amount, stored.attack);
}

/**
 * Put what Gottes Hammer adds to this attack on its damage dice: the evaluation reads it from there, and a
 * critical hit rolls one more die of the extra size too.
 * @param {Array<{dieSizes: number[]}>} damageDice
 * @param {{extraDice?: string, faithStrike?: object}|null} resourceUse
 * @param {boolean|string} noCrit   true: the attack cannot hit critically.
 */
export function applyFaithStrike(damageDice, resourceUse, noCrit) {
  if (!resourceUse?.faithStrike) return;
  damageDice[0].faithStrike = { ...resourceUse.faithStrike, crit: resourceUse.faithStrike.crit && noCrit !== true };
  const faces = Number(resourceUse.extraDice?.split('d')[1]) || 0;
  if (faces) damageDice[0].dieSizes = [...new Set([...damageDice[0].dieSizes, faces])];
}

/**
 * The share of the damage a missed attack still deals.
 * @param {Array<{damageType: string, amount: number}>} entries
 * @param {number} percent
 * @return {Array<{damageType: string, amount: number}>}
 */
export function scaleMissEntries(entries, percent) {
  return (entries ?? []).filter(entry => !NO_DAMAGE_TYPES.includes(entry.damageType))
    .map(entry => ({ ...entry, amount: Math.floor(entry.amount * percent / 100) }))
    .filter(entry => entry.amount > 0);
}

/**
 * The share a missed attack of this kind deals, 0 if it deals none.
 * @param {Array<{faithStrike?: {miss: boolean}}>} damageDice
 * @param {string} comparisonType
 * @return {number}
 */
export function faithStrikeMissPercent(damageDice, comparisonType) {
  return damageDice?.some(die => die.faithStrike?.miss) ? (FAITH_STRIKE.missPercent[comparisonType] ?? 0) : 0;
}

/**
 * The button of the target's saving throw against being dazed (handled by weaponAttack.mjs#rollWeaponSaveFromChat).
 * @param {Actor|null} attacker
 * @param {Array<{faithStrike?: {daze: number}}>} damageDice
 * @return {string}
 */
export function renderFaithStrikeSaveHTML(attacker, damageDice) {
  const dc = damageDice?.find(die => die.faithStrike)?.faithStrike.daze ?? 0;
  if (!dc) return '';
  const attribute = game.i18n.localize(CONFIG.SKSK.attributes.con);
  const payload = encodeURIComponent(JSON.stringify({
    attackerUuid: attacker?.uuid ?? null, name: game.i18n.localize('SKSK.FaithStrike.Title'), attribute: 'con', dc, failStatus: 'dazed',
  }));
  return `<div class="sksk-roll-line">${game.i18n.format('SKSK.FaithStrike.SaveInfo', { attribute, dc })}</div>
    <button type="button" class="sksk-roll-save" data-action="rollWeaponSave" data-payload="${payload}">
      ${game.i18n.format('SKSK.WeaponAttack.SaveButton', { attribute, dc })}
    </button>`;
}
