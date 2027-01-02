/**
 * Weapon spells (Windwaffe): the cast offers a button that puts the spell on one equipped weapon of the target, or on
 * its body (every Kampfkunst attack, with only a share of the extra damage). The effect on the creature carries the
 * extra damage and the longer reach (flags.sksk.enchant).
 */
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { resolveClickDefender } from './damageApplication.mjs';
import { evaluateExtraFormula } from './extraDamage.mjs';
import { percentOf } from './spellActionRules.mjs';
import { hasMaterial } from './natureRules.mjs';
import { renderOnHitSaveButton } from './spell-rolls.mjs';
import { renderOnHitSaveHTML } from './weaponAttack.mjs';
import { tokenOf } from './spaceSpells.mjs';
import { measureTokenDistance } from './tokenDistance.mjs';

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

/** The attribute a weapon spell makes the attacks with a weapon (its id) or the body (null) run on (Lebende Waffe). */
export const enchantAttributeKey = (actor, weaponId) => getEnchants(actor, weaponId)
  .find(effect => effect.flags.sksk.enchant.attribute)?.flags.sksk.enchant.attribute ?? '';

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
  // Lebende Waffe: only natural materials. A material the list does not know is offered with a hint.
  const suits = weapon => (data.materials ? hasMaterial(weapon.system.material, data.materials) : true);
  const weapons = target.items.filter(weapon => weapon.type === 'weapon' && weapon.system.equipped && !magical(weapon) && suits(weapon) !== false);
  const options = [
    ...weapons.map(weapon => `<option value="${weapon.id}">${escape(weapon.name)}${suits(weapon) === null ? ` (${game.i18n.localize('SKSK.Nature.MaterialUnknown')})` : ''}</option>`),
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
  await sendEnchant({ ...data, targetUuid: target.uuid, weaponId: picked.weaponId });
  // Charged (Sturmklinge): it jumps on to the weapon of the nearest creature within what is left of the range.
  if (!(data.jumpRange > 0)) return;
  const owner = data.casterUuid ? await fromUuid(data.casterUuid) : caster;
  const from = tokenOf(owner)?.object;
  const first = tokenOf(target)?.object;
  if (!from || !first) return;
  const rest = data.jumpRange - measureTokenDistance(from, first);
  const armed = token => token.actor.items.find(weapon => weapon.type === 'weapon' && weapon.system.equipped);
  const next = canvas.tokens.placeables
    .filter(token => token.actor && !token.document.hidden && token.actor.uuid !== target.uuid && token.actor.uuid !== owner?.uuid && armed(token))
    .map(token => ({ token, distance: measureTokenDistance(first, token) }))
    .filter(entry => entry.distance <= rest)
    .sort((a, b) => a.distance - b.distance)[0];
  if (next) await sendEnchant({ ...data, targetUuid: next.token.actor.uuid, weaponId: armed(next.token).id });
}

async function sendEnchant(request) {
  const target = await fromUuid(request.targetUuid);
  if (target?.isOwner) return putEnchant(request);
  if (!requestGmAction('enchantWeapon', request)) ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
}

export async function putEnchant({ targetUuid, weaponId, itemUuid, name, img, formula, damageType, minutes, rounds = 0, rangePercent, rangeMin, bodyPercent, drainPercent = 0, healCut = 0, onHit = false, heavyBonus = 0, hitBonus = 0, firstStrike = false, inflicts = '', locks = false, coat = null, attribute = '', manaPerHit = 0, woundBonus = null, hitSave = null, arc = 0, maxLifeCurse = null }) {
  const target = await fromUuid(targetUuid);
  if (!target) return;
  const weapon = weaponId ? target.items.get(weaponId) : null;
  const where = weapon?.name ?? L('BodyShort');
  // The same spell does not stack on the same weapon.
  const old = getEnchants(target, weaponId).filter(effect => effect.flags.sksk.enchant.spell === name).map(effect => effect.id);
  if (old.length) await target.deleteEmbeddedDocuments('ActiveEffect', old);
  await target.createEmbeddedDocuments('ActiveEffect', [{
    name: `${name} (${where})`, img, origin: itemUuid, duration: rounds ? { value: rounds, units: 'rounds' } : { value: minutes, units: 'minutes' },
    // A coating of poison does not make the weapon magical.
    system: { changes: coat ? [] : [{ key: 'system.magicalAttacks', type: 'add', value: 'true', phase: 'initial', priority: 20 }] },
    flags: { sksk: { enchant: { spell: name, weaponId, formula, damageType, percent: weaponId ? 100 : bodyPercent, rangePercent, rangeMin, drainPercent, healCut, onHit, heavyBonus, hitBonus, firstStrike, inflicts, locks: !!(locks && weaponId), ...(coat ? { coat } : {}), ...(attribute ? { attribute } : {}), ...(manaPerHit > 0 ? { manaPerHit } : {}), ...(woundBonus ? { woundBonus } : {}), ...(hitSave ? { hitSave } : {}), ...(arc > 0 ? { arc } : {}), ...(maxLifeCurse ? { maxLifeCurse } : {}) } } },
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
    // A coating (helpers/natureSpells.mjs): the hit carries it, with what only counts against the poisoned.
    const coat = enchant.coat ? { ...enchant.coat, key: foundry.utils.randomID() } : null;
    const evaluated = enchant.formula ? await evaluateExtraFormula(enchant.formula, actor.getRollData(), enchant.damageType, { maximize }) : null;
    if (coat) {
      const vs = coat.vsFormula ? await evaluateExtraFormula(`${coat.vsFormula}[poison]`, actor.getRollData(), 'poison', { maximize }) : null;
      for (const [damageType, amount] of vs?.amounts ?? []) {
        result.entries.push({ damageType, amount, ...entryFlags, vsPoisoned: coat.key });
        result.html += `${await vs.roll.render()}${line(game.i18n.format('SKSK.Nature.VsPoisoned', { name: escape(effect.name), amount }))}`;
      }
    }
    if (!evaluated) {
      if (coat) {
        result.entries.push({ damageType: 'coat', amount: 1, ...entryFlags, coat });
        result.html += line(game.i18n.format('SKSK.Nature.Coated', { name: escape(effect.name) }));
      }
      continue;
    }
    const lines = [];
    // Brennende Waffe: every hit, the struck creature saves against a cauterized Wound.
    const cast = enchant.onHit ? foundry.utils.randomID() : '';
    let fire = 0;
    // Profane / Ätzende Waffe: the hit also wounds, once per weapon spell.
    let inflicts = enchant.inflicts ?? '';
    let manaPerHit = enchant.manaPerHit ?? 0;
    // Blutreißerwaffe: the bonus per Wound value rides on the first damage and is counted when the hit lands.
    let woundBonus = enchant.woundBonus ?? null;
    for (const [damageType, total] of evaluated.amounts) {
      const amount = percentOf(total, enchant.percent ?? 100);
      if (damageType === 'fire') fire += amount;
      result.entries.push({
        damageType, amount, ...entryFlags,
        ...(cast && damageType === 'fire' ? { fireKey: `${effect.origin}|${cast}` } : {}),
        ...(enchant.drainPercent > 0 ? { drainPercent: enchant.drainPercent } : {}), ...(enchant.healCut > 0 ? { healCut: enchant.healCut } : {}),
        ...(inflicts && amount > 0 ? { inflict: inflicts } : {}), ...(coat ? { coat } : {}),
        ...(woundBonus && amount > 0 ? { woundBonus: { ...woundBonus, base: total, percent: enchant.percent ?? 100 } } : {}),
        // Ursprüngliche Waffe: a hit that gets through gives its wielder Mana back.
        ...(manaPerHit && amount > 0 ? { manaGain: { actorUuid: actor.uuid, amount: manaPerHit } } : {}),
        ...(enchant.maxLifeCurse?.damageType === damageType && amount > 0 ? { maxLifeCurse: enchant.maxLifeCurse } : {}),
      });
      if (amount > 0) manaPerHit = 0;
      if (amount > 0) inflicts = '';
      if (amount > 0 && woundBonus) {
        lines.push(line(game.i18n.format('SKSK.Blood.PerWound', { per: woundBonus.per, step: woundBonus.step })));
        woundBonus = null;
      }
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
    // Sturmklinge: the save of every hit, and the arc from a creature in metal to another one.
    if (enchant.hitSave) result.html += renderOnHitSaveHTML(actor, enchant.hitSave, null);
    if (enchant.arc > 0) {
      const entries = [...evaluated.amounts].map(([damageType, total]) => ({ damageType, amount: percentOf(total, enchant.percent ?? 100), reflectable: true }));
      const data = { kind: 'arc', attackerUuid: actor.uuid, distance: enchant.arc, name: effect.name, entries, hitSave: enchant.hitSave ?? null };
      result.html += `<button type="button" class="sksk-roll-hit-eval" data-action="storm" data-storm="${encodeURIComponent(JSON.stringify(data))}">${game.i18n.format('SKSK.Storm.ArcButton', { metres: enchant.arc })}</button>`;
    }
    const spell = cast ? await fromUuid(effect.origin) : null;
    if (spell) result.html += await renderOnHitSaveButton(spell, ` data-cast="${cast}" data-fire-damage="${fire}"`);
  }
  return result;
}
