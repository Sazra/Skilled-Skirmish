/**
 * Weapon spells (Windwaffe): the cast offers a button that puts the spell on one equipped weapon of the target, or on
 * its body (every Kampfkunst attack, with only a share of the extra damage). The effect on the creature carries the
 * extra damage and the longer reach (flags.sksk.enchant).
 */
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { resolveClickDefender } from './damageApplication.mjs';
import { evaluateExtraFormula } from './extraDamage.mjs';
import { percentOf } from './spellActionRules.mjs';
import { renderOnHitSaveButton } from './spell-rolls.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.WeaponEnchant.${key}`, data) : game.i18n.localize(`SKSK.WeaponEnchant.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;

/** The running weapon spells of a creature: on one weapon (its id) or on the body (null). */
export function getEnchants(actor, weaponId) {
  return [...(actor?.effects ?? [])].filter(effect => {
    const enchant = effect.flags?.sksk?.enchant;
    return enchant && !effect.disabled && !effect.duration?.expired && (weaponId === undefined || enchant.weaponId === weaponId);
  });
}

/** Whether a weapon spell keeps this weapon in the hand (Profane Waffe). */
export const isWeaponLocked = weapon => !!weapon.parent && getEnchants(weapon.parent, weapon.id).some(effect => effect.flags.sksk.enchant.locks);

/** The hit bonus of the weapon spells on a weapon (its id) or on the body (null). */
export const enchantHitBonus = (actor, weaponId) => getEnchants(actor, weaponId)
  .reduce((sum, effect) => sum + (effect.flags.sksk.enchant.hitBonus ?? 0), 0);

/**
 * Heilige Waffe: whether this is the first attack of the round with the blessed weapon (on the body: hand "main" or
 * "off", one each). Marks it as made.
 * @param {Actor} actor
 * @param {string|null} weaponId
 * @param {string} [hand]
 * @return {Promise<boolean>}
 */
export async function takeFirstStrike(actor, weaponId, hand = 'main') {
  const effect = getEnchants(actor, weaponId).find(entry => entry.flags.sksk.enchant.firstStrike);
  if (!effect) return false;
  if (!game.combat?.started) return true;
  const round = `${game.combat.id}:${game.combat.round}`;
  if (effect.flags.sksk.firstStrikes?.[hand] === round) return false;
  await effect.setFlag('sksk', `firstStrikes.${hand}`, round);
  return true;
}

/**
 * The button on the card.
 * @param {object} data   {itemUuid, name, img, formula, damageType, minutes, rangePercent, rangeMin, bodyPercent}
 */
export function renderEnchantButton(data) {
  return `<button type="button" class="sksk-apply-damage" data-action="enchantWeapon" data-spell="${encodeURIComponent(JSON.stringify(data))}">${L('Button')}</button>`;
}

/** Choose the weapon (or the body) of the targeted creature - the caster's own without a target. */
export async function enchantFromChat(element) {
  const data = JSON.parse(decodeURIComponent(element.dataset.spell));
  const item = await fromUuid(data.itemUuid);
  const caster = item?.actor ?? null;
  const target = resolveClickDefender() ?? caster;
  if (!target) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoDefender'));
  // Profane Waffe: a weapon that carries another weapon spell is magical already.
  const magical = weapon => data.mundane && getEnchants(target, weapon.id).some(effect => effect.flags.sksk.enchant.spell !== data.name);
  const weapons = target.items.filter(weapon => weapon.type === 'weapon' && weapon.system.equipped && !magical(weapon));
  const options = [
    ...weapons.map(weapon => `<option value="${weapon.id}">${escape(weapon.name)}</option>`),
    ...(data.bodyPercent > 0 ? [`<option value="">${L('Body', { percent: data.bodyPercent })}</option>`] : []),
  ];
  if (!options.length) return ui.notifications.warn(L('NoWeapon', { name: target.name }));
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: `${data.name}: ${target.name}` },
    content: `<div class="form-group"><label>${L('Target')}</label><select name="weapon">${options.join('')}</select></div>`,
    ok: { callback: (event, ok) => ({ weaponId: ok.form.elements.weapon.value || null }) },
    rejectClose: false,
  });
  if (!picked) return;
  const request = { ...data, targetUuid: target.uuid, weaponId: picked.weaponId };
  if (target.isOwner) return putEnchant(request);
  if (!requestGmAction('enchantWeapon', request)) ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
}

export async function putEnchant({ targetUuid, weaponId, itemUuid, name, img, formula, damageType, minutes, rounds = 0, rangePercent, rangeMin, bodyPercent, drainPercent = 0, healCut = 0, onHit = false, heavyBonus = 0, hitBonus = 0, firstStrike = false, inflicts = '', locks = false }) {
  const target = await fromUuid(targetUuid);
  if (!target) return;
  const weapon = weaponId ? target.items.get(weaponId) : null;
  const where = weapon?.name ?? L('BodyShort');
  // The same spell does not stack on the same weapon.
  const old = getEnchants(target, weaponId).filter(effect => effect.flags.sksk.enchant.spell === name).map(effect => effect.id);
  if (old.length) await target.deleteEmbeddedDocuments('ActiveEffect', old);
  await target.createEmbeddedDocuments('ActiveEffect', [{
    name: `${name} (${where})`, img, origin: itemUuid, duration: rounds ? { value: rounds, units: 'rounds' } : { value: minutes, units: 'minutes' },
    system: { changes: [{ key: 'system.magicalAttacks', type: 'add', value: 'true', phase: 'initial', priority: 20 }] },
    flags: { sksk: { enchant: { spell: name, weaponId, formula, damageType, percent: weaponId ? 100 : bodyPercent, rangePercent, rangeMin, drainPercent, healCut, onHit, heavyBonus, hitBonus, firstStrike, inflicts, locks: !!(locks && weaponId) } } },
  }]);
  const range = weaponId ? '' : (rangeMin > 0 ? ` ${L('BodyRange', { metres: rangeMin })}` : '');
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: target }),
    content: `<div class="sksk-chat-card sksk-action-card">${line(L(rounds ? 'AppliedRounds' : 'Applied', { name: escape(name), where: escape(where), target: escape(target.name), minutes, rounds }))}${range ? line(range) : ''}</div>`,
  });
}
registerGmRelayAction('enchantWeapon', putEnchant);

/**
 * The extra damage of the weapon spells on the attacking weapon (weaponId) or on the body (null).
 * @return {Promise<{html: string, entries: Array<{damageType: string, amount: number}>}>}
 */
export async function rollEnchantDamage(actor, weaponId, { entryFlags = {}, maximize = false } = {}) {
  const result = { html: '', entries: [] };
  for (const effect of getEnchants(actor, weaponId)) {
    const enchant = effect.flags.sksk.enchant;
    const evaluated = await evaluateExtraFormula(enchant.formula, actor.getRollData(), enchant.damageType, { maximize });
    if (!evaluated) continue;
    const lines = [];
    // Brennende Waffe: every hit, the struck creature saves against a cauterized Wound.
    const cast = enchant.onHit ? foundry.utils.randomID() : '';
    let fire = 0;
    // Profane / Ätzende Waffe: the hit also wounds, once per weapon spell.
    let inflicts = enchant.inflicts ?? '';
    for (const [damageType, total] of evaluated.amounts) {
      const amount = percentOf(total, enchant.percent ?? 100);
      if (damageType === 'fire') fire += amount;
      result.entries.push({
        damageType, amount, ...entryFlags,
        ...(cast && damageType === 'fire' ? { fireKey: `${effect.origin}|${cast}` } : {}),
        ...(enchant.drainPercent > 0 ? { drainPercent: enchant.drainPercent } : {}), ...(enchant.healCut > 0 ? { healCut: enchant.healCut } : {}),
        ...(inflicts && amount > 0 ? { inflict: inflicts } : {}),
      });
      if (amount > 0) inflicts = '';
      const label = game.i18n.localize(CONFIG.SKSK.damageTypes[damageType] ?? damageType);
      lines.push(line(`${label}: <strong>${amount}</strong>${(enchant.percent ?? 100) < 100 ? ` (${enchant.percent} %)` : ''}`));
    }
    // Granitwaffe: extra blunt damage that only counts against heavy armour (helpers/damageApplication.mjs).
    const heavy = percentOf(enchant.heavyBonus ?? 0, enchant.percent ?? 100);
    if (heavy > 0) {
      result.entries.push({ damageType: 'blunt', amount: heavy, ...entryFlags, heavyOnly: true });
      lines.push(line(L('Heavy', { amount: heavy })));
    }
    result.html += `<div class="sksk-roll-damage sksk-roll-extra-damage"><strong>${game.i18n.localize('SKSK.Roll.ExtraDamage')}</strong> (${escape(effect.name)})</div>${await evaluated.roll.render()}${lines.join('')}`;
    const spell = cast ? await fromUuid(effect.origin) : null;
    if (spell) result.html += await renderOnHitSaveButton(spell, ` data-cast="${cast}" data-fire-damage="${fire}"`);
  }
  return result;
}
