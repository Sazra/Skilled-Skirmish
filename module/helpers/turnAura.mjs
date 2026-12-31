/**
 * Auras with a saving throw at the start of a turn (ability kind "turnAura", data/abilityResources.mjs#turnAura;
 * Aura des Wahnsinns): every other creature that starts its turn within the radius gets a save button on its
 * turn-start card and suffers the aura's status on a failure. The owner may suppress the aura (with Concentration
 * unless its Blutlinien charge factor is high enough) and may widen it until its own next turn.
 */
import { payAbilityCost, evaluateAbilityFormula } from './abilityRolls.mjs';
import { postActionChatCard } from './actions.mjs';
import { isAbilityAvailable, holdsAbilityList } from './abilityChoice.mjs';
import { evaluateConditions } from './conditions.mjs';
import {
  getStatusStacks, setStatusStacks, getStatusEffectName, isStatusImmune, MENTAL_STATUSES,
} from './statusEffects.mjs';
import { releaseConcentrationSoon } from './concentration.mjs';
import { getActorToken, measureTokenDistance } from './tokenDistance.mjs';
import { auraBoosts } from './specialRules.mjs';

const FLAG = 'turnAura';

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = text => `<div class="sksk-roll-line">${text}</div>`;

const chargeFactor = actor => actor.system.bloodlineBoost?.chargeFactor ?? 1;
const auraState = (item, index) => item.getFlag('sksk', FLAG)?.[index] ?? {};
const writeAuraState = (item, index, patch) => item.setFlag('sksk', FLAG, { [index]: { ...auraState(item, index), ...patch } });

/** Whether suppressing the aura needs no Concentration (freeSuppressFactor 0 = it always does). */
const suppressesFreely = (actor, config) => config.freeSuppressFactor > 0 && chargeFactor(actor) >= config.freeSuppressFactor;

/** Whether an aura is held down by Concentration right now. */
export const auraNeedsConcentration = actor => listAuras(actor)
  .some(aura => aura.state.suppressed && !suppressesFreely(actor, aura.config));

const isSuppressedAura = (actor, config, state) => !!state.suppressed
  && (suppressesFreely(actor, config) || getStatusStacks(actor, 'concentration') > 0);

/**
 * The aura abilities of an actor that count now.
 * @param {Actor} actor
 * @return {Array<{item: Item, index: number, name: string, config: object, state: object}>}
 */
function listAuras(actor) {
  const result = [];
  for (const item of actor.items) {
    if (!holdsAbilityList(item)) continue;
    (item.system.abilities ?? []).forEach((entry, index) => {
      if (entry.resourceUse?.kind !== 'turnAura' || !isAbilityAvailable(actor, item, index)) return;
      if (!evaluateConditions(actor, entry.conditions)) return;
      result.push({ item, index, name: entry.name || item.name, config: entry.turnAura, state: auraState(item, index) });
    });
  }
  return result;
}

/** The radius an aura reaches now: a widened one counts only while the owner still qualifies for it. */
function auraRadius(actor, aura) {
  const widened = auraBoosts(aura.config.boosts, chargeFactor(actor)).some(boost => boost.radius === aura.state.boost);
  return widened ? aura.state.boost : aura.config.radius;
}

/**
 * The save buttons for a creature whose turn begins: one per aura of another creature it stands in.
 * @param {Actor} target
 * @return {string[]}   Sections of the turn-start card.
 */
export function turnAuraSections(target) {
  const own = getActorToken(target);
  if (!own || target.statuses.has('dead')) return [];
  const sections = [];
  for (const token of canvas.tokens?.placeables ?? []) {
    const bearer = token.actor;
    if (!bearer || token === own || bearer === target || bearer.statuses.has('dead')) continue;
    for (const aura of listAuras(bearer)) {
      if (isSuppressedAura(bearer, aura.config, aura.state)) continue;
      const status = aura.config.status;
      if (isStatusImmune(target, status) || (target.system.mentalImmunity && MENTAL_STATUSES.includes(status))) continue;
      if (measureTokenDistance(own, token) > auraRadius(bearer, aura)) continue;
      sections.push(renderAuraSave(target, bearer, aura));
    }
  }
  return sections;
}

function renderAuraSave(target, bearer, aura) {
  const { attribute, status } = aura.config;
  const dc = Math.floor(evaluateAbilityFormula(aura.config.dc, bearer));
  const label = L(CONFIG.SKSK.attributes[attribute] ?? attribute);
  const payload = encodeURIComponent(JSON.stringify({
    attackerUuid: bearer.uuid, rollerUuid: target.uuid, name: aura.name, attribute, dc, failStatus: status, auraSave: true,
  }));
  return `${line(L('SKSK.TurnAura.Within', { aura: esc(aura.name), owner: esc(bearer.name), status: esc(getStatusEffectName(status)) }))}
    <button type="button" class="sksk-roll-save" data-action="rollWeaponSave" data-payload="${payload}">
      ${L('SKSK.WeaponAttack.SaveButton', { attribute: label, dc })}
    </button>`;
}

/**
 * The Use button of an aura ability: suppress it, let it act again, or widen it.
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useTurnAuraAbility(actor, item, ability) {
  const config = item.system.abilities?.[ability.index]?.turnAura;
  if (!config) return;
  const name = ability.name;
  const state = auraState(item, ability.index);
  const suppressed = isSuppressedAura(actor, config, state);
  const aura = { config, state };
  const post = html => postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0, html);

  const buttons = suppressed
    ? [{ action: 'resume', label: L('SKSK.TurnAura.Resume') }]
    : [
      { action: 'suppress', label: L('SKSK.TurnAura.Suppress') },
      ...auraBoosts(config.boosts, chargeFactor(actor)).map(boost => ({
        action: `boost-${boost.radius}`, label: L('SKSK.TurnAura.Widen', { radius: boost.radius, ap: config.boostApCost }),
      })),
    ];
  const content = `<p>${L(suppressed ? 'SKSK.TurnAura.IsSuppressed' : 'SKSK.TurnAura.IsActive', { radius: auraRadius(actor, aura) })}</p>`;
  const picked = await foundry.applications.api.DialogV2.wait({
    window: { title: esc(name) }, position: { width: 420 }, content, rejectClose: false,
    buttons: buttons.map(button => ({ ...button, callback: () => button.action })),
  });
  if (!picked) return;

  if (picked === 'suppress') {
    const free = suppressesFreely(actor, config);
    const concentrating = getStatusStacks(actor, 'concentration') > 0;
    if (!free && !concentrating) {
      await setStatusStacks(actor, 'concentration', 1);
      if (!getStatusStacks(actor, 'concentration')) return;
    }
    await writeAuraState(item, ability.index, { suppressed: true, boost: 0, concentration: !free && !concentrating });
    return post(line(L(free ? 'SKSK.TurnAura.SuppressedFree' : 'SKSK.TurnAura.SuppressedConcentration', { name: esc(actor.name) })));
  }

  if (picked === 'resume') {
    await writeAuraState(item, ability.index, { suppressed: false, concentration: false });
    // The Concentration the suppression started is not needed any more.
    if (state.concentration) releaseConcentrationSoon(actor.uuid);
    return post(line(L('SKSK.TurnAura.Resumed', { name: esc(actor.name) })));
  }

  const radius = Number(picked.replace('boost-', ''));
  const paid = await payAbilityCost(actor, config.boostApCost, 0, 0);
  if (paid === null) return;
  await writeAuraState(item, ability.index, { boost: radius });
  return post(paid.join('') + line(L('SKSK.TurnAura.Widened', { radius })));
}

/**
 * The owner's turn begins: widened auras fall back to their normal radius.
 * @param {Actor} actor
 * @return {Promise<void>}
 */
export async function resetAuraBoosts(actor) {
  for (const aura of listAuras(actor)) {
    if (aura.state.boost) await writeAuraState(aura.item, aura.index, { boost: 0 });
  }
}

/**
 * The owner's Concentration ended: auras it suppressed this way act again.
 * @param {Actor} actor
 * @return {Promise<void>}
 */
export async function endAuraSuppression(actor) {
  for (const aura of listAuras(actor)) {
    if (!aura.state.suppressed || suppressesFreely(actor, aura.config)) continue;
    await writeAuraState(aura.item, aura.index, { suppressed: false, concentration: false });
  }
}
