import { MANA_BOOST_TARGETS } from '../data/manaBoost.mjs';
import { EXTRA_DAMAGE_USE_EVENT } from './extraDamage.mjs';
import { evaluateChargeFormula } from './abilityCharges.mjs';
import { isAbilityAvailable } from './abilityChoice.mjs';
import { evaluateConditions } from './conditions.mjs';

/**
 * Mana-Verstärkung (data/manaBoost.mjs): an ability of the type "once" whose use spends a chosen
 * amount of Mana and puts an Active Effect "Bis Nutzung" on its user - extra damage on the next
 * attack of the chosen kind (helpers/extraDamage.mjs). The extra damage has the damage type of the
 * attack it is added to. The effect also ends after one minute, at the end of a combat and on a rest.
 */

const FLAG = 'manaBoost';

/** How long a Mana-Verstärkung stays if nothing uses it (minutes of world time). */
const LIFETIME_MINUTES = 1;

/**
 * Every Mana-Verstärkung of the actor that counts (chosen, unlocked, conditions met).
 * @param {Actor} actor
 * @return {Array<{name: string, boost: object}>}
 */
function collectBoosts(actor) {
  const result = [];
  for (const item of actor.items) {
    if (item.type === 'class' || item.type === 'species') {
      (item.system.abilities ?? []).forEach((entry, index) => {
        if (!entry.manaBoost?.enabled || entry.type !== 'once') return;
        if (!isAbilityAvailable(actor, item, index) || !evaluateConditions(actor, entry.conditions)) return;
        result.push({ name: entry.name || item.name, boost: entry.manaBoost });
      });
    } else if (item.type === 'talent') {
      const boost = item.system.abilityManaBoost;
      if (boost?.enabled && item.system.abilityType === 'once' && evaluateConditions(actor, item.system.abilityConditions)) {
        result.push({ name: item.name, boost });
      }
    }
  }
  return result;
}

/**
 * The name of the ability that replaces the given one, if the actor has one that counts.
 * @param {Actor} actor
 * @param {string} name
 * @return {string|null}
 */
export function findReplacingBoost(actor, name) {
  return collectBoosts(actor).find(entry => entry.boost.replaces && entry.boost.replaces === name)?.name ?? null;
}

/**
 * The extra damage per Mana of a boost: its own formula, or the one for "replacing" while the actor
 * owns the ability it replaces.
 * @param {Actor} actor
 * @param {object} boost
 * @return {number}
 */
export function computePerMana(actor, boost) {
  const replacing = boost.replaces && String(boost.perManaReplacing ?? '').trim()
    && collectBoosts(actor).some(entry => entry.name === boost.replaces);
  return evaluateChargeFormula(replacing ? boost.perManaReplacing : boost.perMana, actor);
}

/**
 * The most Mana one use may spend: the formula (blank = none) capped by the Mana the user has left
 * after the ability's own Mana cost.
 * @param {Actor} actor
 * @param {{maxFormula: string}} boost
 * @param {number} ownManaCost
 * @return {number}
 */
export function computeBoostMax(actor, boost, ownManaCost = 0) {
  const available = Math.max(0, Math.floor(actor.system.mana?.value ?? 0) - ownManaCost);
  const formulaMax = String(boost.maxFormula ?? '').trim() ? evaluateChargeFormula(boost.maxFormula, actor) : Infinity;
  return Math.max(0, Math.min(available, formulaMax));
}

/**
 * Ask how much Mana to spend.
 * @param {string} name   The ability's name.
 * @param {number} perMana   Extra damage per Mana.
 * @param {number} max
 * @return {Promise<number|null>}   null if the prompt was closed.
 */
export async function promptBoostMana(name, perMana, max) {
  const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const content = `<p>${L('SKSK.ManaBoost.Prompt', { max, perMana })}</p>
    <div class="form-group"><label>${L('SKSK.ManaBoost.Mana')}</label>
    <input type="number" name="boostMana" value="${Math.max(1, max)}" min="0" max="${max}" step="1" autofocus /></div>`;
  return foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content,
    buttons: [{
      action: 'ok', label: L('SKSK.ManaBoost.Confirm'), default: true,
      callback: (event, button) => Math.max(0, Math.min(max, Math.floor(Number(button.form.elements.boostMana.value)) || 0)),
    }],
    rejectClose: false,
  });
}

/**
 * Put the Mana-Verstärkung on the actor: replaces an earlier one of the same ability.
 * @param {Actor} actor
 * @param {Item} item   The item holding the ability.
 * @param {string} name   The ability's name.
 * @param {{target: string}} boost
 * @param {number} amount   The extra damage.
 * @param {number} mana   The Mana spent.
 * @return {Promise<void>}
 */
export async function placeBoostEffect(actor, item, name, boost, amount, mana) {
  const keys = MANA_BOOST_TARGETS[boost.target] ?? MANA_BOOST_TARGETS.unarmedOrInfusion;
  const old = actor.effects.filter(effect => effect.getFlag('sksk', FLAG)?.origin === `${item.uuid}#${name}`);
  if (old.length) await actor.deleteEmbeddedDocuments('ActiveEffect', old.map(effect => effect.id));
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: `${name}: +${amount}`,
    img: item.img || 'icons/svg/aura.svg',
    origin: item.uuid,
    disabled: false,
    transfer: false,
    changes: keys.map(key => ({ key, mode: CONST.ACTIVE_EFFECT_MODES.OVERRIDE, value: String(amount) })),
    duration: { value: LIFETIME_MINUTES, units: 'minutes', expiry: EXTRA_DAMAGE_USE_EVENT },
    flags: { sksk: { [FLAG]: { origin: `${item.uuid}#${name}`, amount, mana } } },
  }]);
}

/**
 * Remove the Mana-Verstärkungen an actor still carries (end of a combat, a rest).
 * @param {Actor|null} actor
 * @return {Promise<void>}
 */
export async function removeBoostEffects(actor) {
  if (!actor) return;
  const ids = actor.effects.filter(effect => effect.getFlag('sksk', FLAG)).map(effect => effect.id);
  if (ids.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
}

/**
 * Whether a Mana-Verstärkung's time is up. Computed from the start time and the length instead of
 * reading duration.expired, which at the moment the world time changes still shows the old time.
 * @param {ActiveEffect} effect
 * @return {boolean}
 */
function isBoostExpired(effect) {
  const start = effect.start?.time;
  const seconds = effect.duration?.seconds;
  if (Number.isFinite(start) && Number.isFinite(seconds)) return game.time.worldTime >= start + seconds;
  return !!effect.duration?.expired;
}

/**
 * Remove the Mana-Verstärkungen whose minute is over: Foundry only marks such an effect as expired
 * (it stops counting but stays in the list), so the leftover is deleted here.
 */
async function removeExpiredBoostEffects() {
  const actors = new Set(game.actors.contents);
  for (const token of canvas.scene?.tokens ?? []) if (token.actor) actors.add(token.actor);
  for (const actor of actors) {
    const ids = actor.effects.filter(effect => effect.getFlag('sksk', FLAG) && isBoostExpired(effect)).map(effect => effect.id);
    if (ids.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
  }
}

/** Remove the Mana-Verstärkungen of everyone in a combat when it ends. */
export function registerManaBoostHooks() {
  Hooks.on('updateWorldTime', () => {
    if (game.user.isGM) removeExpiredBoostEffects();
  });
  Hooks.on('deleteCombat', async (combat) => {
    if (!game.user.isGM) return;
    const seen = new Set();
    for (const combatant of combat.combatants) {
      const actor = combatant.actor;
      if (!actor || seen.has(actor.uuid)) continue;
      seen.add(actor.uuid);
      await removeBoostEffects(actor);
    }
  });
}
