import { MANA_BOOST_TARGETS } from '../data/manaBoost.mjs';
import { EXTRA_DAMAGE_USE_EVENT } from './extraDamage.mjs';
import { evaluateChargeFormula } from './abilityCharges.mjs';
import { isAbilityAvailable, holdsAbilityList } from './abilityChoice.mjs';
import { evaluateConditions } from './conditions.mjs';
import { getActorPatrons } from './religion.mjs';
import { findResource } from './resourceUse.mjs';
import { getReplacedTalentIds } from './talentReplacement.mjs';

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
    if (holdsAbilityList(item)) {
      (item.system.abilities ?? []).forEach((entry, index) => {
        if (!entry.manaBoost?.enabled || entry.type !== 'once') return;
        if (!isAbilityAvailable(actor, item, index) || !evaluateConditions(actor, entry.conditions)) return;
        result.push({ name: entry.name || item.name, boost: entry.manaBoost });
      });
    } else if (item.type === 'talent' && !getReplacedTalentIds(actor).has(item.id)) {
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
 * How many times the actor owns a stacking boost (same name, all of them counting); 1 if it does not
 * stack.
 * @param {Actor} actor
 * @param {string} name
 * @param {{stacking: boolean}} boost
 * @return {number}
 */
export function computeStackCount(actor, name, boost) {
  if (!boost.stacking) return 1;
  return Math.max(1, collectBoosts(actor).filter(entry => entry.name === name && entry.boost.stacking).length);
}

/**
 * The damage types the user may pick for a boost with "patronElement": the elements of the Patrons
 * (main Patron and Zusatzpatrone, each element once).
 * Empty without a Patron (the damage type of the attack counts then).
 * @param {Actor} actor
 * @return {string[]}
 */
export function patronElements(actor) {
  const elements = getActorPatrons(actor).flatMap(({ deity }) => deity.elements ?? []);
  return [...new Set(elements)].filter(key => key in CONFIG.SKSK.damageTypes);
}

/**
 * The Mana of one step of the boost.
 * @param {{dieFaces?: number, manaPerDie?: number, manaStep?: number}} boost
 * @return {number}
 */
export function computeBoostStep(boost) {
  return Math.max(1, Number(boost.dieFaces > 0 ? boost.manaPerDie : boost.manaStep) || 1);
}

/**
 * The most Mana one use may spend: the formula (blank = none, once per owned copy of a stacking
 * boost) capped by the Mana the user has left after the ability's own Mana cost. A boost with dice
 * rounds down to whole steps of manaPerDie, a flat one to whole steps of manaStep.
 * @param {Actor} actor
 * @param {{maxFormula: string, dieFaces?: number, manaPerDie?: number, manaStep?: number}} boost
 * @param {number} ownManaCost
 * @param {number} stack   See computeStackCount.
 * @return {number}
 */
export function computeBoostMax(actor, boost, ownManaCost = 0, stack = 1) {
  const available = boost.costResource
    ? Math.max(0, Math.floor(findResource(actor, boost.costResource)?.value ?? 0))
    : Math.max(0, Math.floor(actor.system.mana?.value ?? 0) - ownManaCost);
  const formulaMax = String(boost.maxFormula ?? '').trim() ? evaluateChargeFormula(boost.maxFormula, actor) * stack : Infinity;
  const max = Math.max(0, Math.min(available, formulaMax));
  const step = computeBoostStep(boost);
  return Math.floor(max / step) * step;
}

/**
 * Ask how much Mana to spend (and, for a Patron with several elements, which one).
 * @param {string} name   The ability's name.
 * @param {object} options
 * @param {number} options.max   The most Mana.
 * @param {number} [options.perMana]   Flat boost: extra damage per Mana.
 * @param {{faces: number, dice: number, step: number}} [options.dice]   Dice boost: "dice" dice with "faces"
 *   faces for every "step" Mana.
 * @param {string[]} [options.elements]   The damage types to choose from (more than one: a select).
 * @return {Promise<{mana: number, element: string|null}|null>}   null if the prompt was closed.
 */
export async function promptBoostMana(name, { max, perMana = 0, dice = null, elements = [], unit = '', flatStep = 1, reach = false }) {
  const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const step = dice ? dice.step : Math.max(1, flatStep);
  const text = dice
    ? L('SKSK.ManaBoost.PromptDice', { max, step, dice: dice.dice, faces: dice.faces, unit: unit || L('SKSK.ManaBoost.Mana') })
    : reach
      ? L('SKSK.ManaBoost.PromptReach', { max, step, perMana, unit: unit || L('SKSK.ManaBoost.Mana') })
      : L('SKSK.ManaBoost.Prompt', { max, perMana, unit: unit || L('SKSK.ManaBoost.Mana') });
  const elementSelect = elements.length > 1
    ? `<div class="form-group"><label>${L('SKSK.ManaBoost.DamageType')}</label>
      <select name="boostElement">${elements.map(key => `<option value="${key}">${foundry.utils.escapeHTML(game.i18n.localize(CONFIG.SKSK.damageTypes[key]))}</option>`).join('')}</select></div>`
    : '';
  const content = `<p>${text}</p>
    <div class="form-group"><label>${unit || L('SKSK.ManaBoost.Mana')}</label>
    <input type="number" name="boostMana" value="${dice ? max : Math.max(1, max)}" min="0" max="${max}" step="${step}" autofocus /></div>${elementSelect}`;
  return foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content,
    buttons: [{
      action: 'ok', label: L('SKSK.ManaBoost.Confirm'), default: true,
      callback: (event, button) => {
        const raw = Math.max(0, Math.min(max, Math.floor(Number(button.form.elements.boostMana.value)) || 0));
        return {
          mana: Math.floor(raw / step) * step,
          element: button.form.elements.boostElement?.value ?? elements[0] ?? null,
        };
      },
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
 * @param {number|string} amount   The extra damage: a number, or a dice formula (with a "[type]" flavor).
 * @param {number} mana   The Mana spent.
 * @param {string} [label]   What the effect's name shows for the amount (default: the amount itself).
 * @return {Promise<void>}
 */
export async function placeBoostEffect(actor, item, name, boost, amount, mana, label = String(amount)) {
  const keys = MANA_BOOST_TARGETS[boost.target] ?? MANA_BOOST_TARGETS.unarmedOrInfusion;
  // Copies of a stacking ability (Zerschmettern of two classes) share one effect - the stacked amount is already in it.
  const origin = boost.stacking ? `stack#${name}` : `${item.uuid}#${name}`;
  const old = actor.effects.filter(effect => effect.getFlag('sksk', FLAG)?.origin === origin);
  if (old.length) await actor.deleteEmbeddedDocuments('ActiveEffect', old.map(effect => effect.id));
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: `${name}: +${label}`,
    img: item.img || 'icons/svg/aura.svg',
    origin: item.uuid,
    disabled: false,
    transfer: false,
    changes: keys.map(key => ({ key, mode: CONST.ACTIVE_EFFECT_MODES.OVERRIDE, value: String(amount) })),
    duration: { value: LIFETIME_MINUTES, units: 'minutes', expiry: EXTRA_DAMAGE_USE_EVENT },
    flags: { sksk: { [FLAG]: { origin, amount, mana, gainResource: boost.gainResource ?? '' } } },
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
    const ids = actor.effects.filter(effect => (effect.getFlag('sksk', FLAG) || effect.getFlag('sksk', 'selfEffect') || effect.getFlag('sksk', 'statusDuration')) && isBoostExpired(effect)).map(effect => effect.id);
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
