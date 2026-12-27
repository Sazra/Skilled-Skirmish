/**
 * What happens when a creature dies (the ability field onDeath, data/abilityResources.mjs): "perfect" (Perfekte
 * Wiedergeburt) restores it completely at once, "nextTurn" (Wiedergeburt des Phönix) revives it at its next turn. Both
 * cost a charge. The Phönix also comes back without a charge, its maximum one lower for some days, and losing a golden
 * feather (ability kind "chargeLoss") lowers it until the feather has grown back. Also here: what else a death ends
 * (persistent self effects, the creatures it swallowed).
 */
import { listOnceAbilities, getChargeState, changeCharges, startChargeClocks } from './abilityCharges.mjs';
import { isAbilityAvailable } from './abilityChoice.mjs';
import { bloodGrade } from './bloodlines.mjs';
import { activeCuts } from './chargeRules.mjs';
import { releaseDevoured } from './devour.mjs';
import { isDeadCreature } from './specialRules.mjs';
import { SELF_EFFECT_FLAG } from './selfEffect.mjs';
import { postActionChatCard } from './actions.mjs';

const DAY = 86400;
/** What a revival like Kleinere Wiederbelebung takes away. */
const REVIVE_ENDS = ['dead', 'wound', 'dazed', 'poisonMild', 'poisonMedium', 'poisonSevere', 'poisonDeadly'];
const FATIGUE_FLAG = 'restFatigue';

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = text => `<div class="sksk-roll-line">${text}</div>`;

const isDead = actor => isDeadCreature(actor.system, [...actor.statuses]);

/** The abilities of this kind of rebirth that count for the actor. */
function deathAbilities(actor, mode) {
  return listOnceAbilities(actor).filter(ability => ability.index !== null
    && ability.item.system.abilities?.[ability.index]?.onDeath?.mode === mode
    && isAbilityAvailable(actor, ability.item, ability.index));
}

const postCard = (actor, lines) => ChatMessage.create({
  speaker: ChatMessage.getSpeaker({ actor }),
  content: `<div class="sksk-chat-card sksk-action-card">${lines.join('')}</div>`,
});

async function spendCharge(actor, ability) {
  const before = getChargeState(actor, ability);
  await changeCharges(actor, ability, -1);
  if (before.used === 0) await startChargeClocks(ability);
}

/** Life, Negative Life and Mana to their maximum, every status gone. */
async function restoreCompletely(actor) {
  const gone = actor.effects.filter(effect => !effect.transfer && (effect.statuses.size > 0 || effect.getFlag('sksk', 'stacks') !== undefined));
  if (gone.length) await actor.deleteEmbeddedDocuments('ActiveEffect', gone.map(effect => effect.id));
  await actor.update({
    'system.life.value': actor.system.life.max,
    'system.negativeLife.value': actor.system.negativeLife.max,
    'system.mana.value': actor.system.mana.max,
  });
}

/** Back with 1 Life and 1 Negative Life, like Kleinere Wiederbelebung. */
async function reviveWeakly(actor) {
  const gone = actor.effects.filter(effect => !effect.transfer && [...effect.statuses].some(status => REVIVE_ENDS.includes(status)));
  if (gone.length) await actor.deleteEmbeddedDocuments('ActiveEffect', gone.map(effect => effect.id));
  await actor.update({ 'system.life.value': 1, 'system.negativeLife.value': Math.min(1, actor.system.negativeLife.max) });
}

async function perfectRebirth(actor) {
  const ability = deathAbilities(actor, 'perfect').find(entry => getChargeState(actor, entry).current > 0);
  if (!ability) return;
  await spendCharge(actor, ability);
  await restoreCompletely(actor);
  const lines = [line(`<strong>${L('SKSK.Death.Perfect', { name: esc(actor.name), ability: esc(ability.name) })}</strong>`), line(L('SKSK.Death.PerfectManual'))];
  // Meister der Blutlinien: a week of Exhaustion after every Anpassungspause.
  if (bloodGrade(actor.system.bloodlineExtraCharges, actor.system.bloodlineBoost) >= 3) {
    await actor.setFlag('sksk', FATIGUE_FLAG, { until: game.time.worldTime + 7 * DAY, name: ability.name });
    lines.push(line(L('SKSK.Death.FatigueWeek', { name: esc(actor.name) })));
  }
  await postCard(actor, lines);
}

/**
 * The Phönix revives: for a charge, or without one with a lower maximum for some days.
 * @param {Actor} actor
 * @return {Promise<boolean>}   Whether it came back.
 */
export async function reviveDead(actor) {
  if (!isDead(actor)) return false;
  for (const ability of deathAbilities(actor, 'nextTurn')) {
    const state = getChargeState(actor, ability);
    if (state.max <= 0) continue;
    const lines = [];
    if (state.current > 0) {
      await spendCharge(actor, ability);
    } else {
      const days = ability.item.system.abilities[ability.index].onDeath.cutDays;
      await addCut(ability.item, ability.index, { until: game.time.worldTime + days * DAY });
      lines.push(line(L('SKSK.Death.Emergency', { name: esc(ability.name), days })));
    }
    await reviveWeakly(actor);
    await postCard(actor, [line(`<strong>${L('SKSK.Death.Revived', { name: esc(actor.name), ability: esc(ability.name) })}</strong>`), ...lines]);
    return true;
  }
  return false;
}

/**
 * A creature has just died (GM only, helpers/resourceTriggers.mjs#registerDeathTriggerHooks).
 * @param {Actor} actor
 * @return {Promise<void>}
 */
export async function onActorDied(actor) {
  await releaseDevoured(actor);
  const persistent = actor.effects.filter(effect => effect.getFlag('sksk', SELF_EFFECT_FLAG)?.persistent);
  if (persistent.length) await actor.deleteEmbeddedDocuments('ActiveEffect', persistent.map(effect => effect.id));
  // A moment for the hit that killed to be counted (kill points, triggers) before the dead one is whole again.
  await new Promise(resolve => setTimeout(resolve, 1500));
  if (!isDead(actor)) return;
  await perfectRebirth(actor);
  if (!isDead(actor)) return;
  const phoenix = deathAbilities(actor, 'nextTurn').find(entry => getChargeState(actor, entry).max > 0);
  if (!phoenix) return;
  await postCard(actor, [
    line(L('SKSK.Death.WillRevive', { name: esc(actor.name), ability: esc(phoenix.name) })),
    `<button type="button" class="sksk-roll-save" data-action="reviveDead" data-actor-uuid="${actor.uuid}">${L('SKSK.Death.ReviveNow')}</button>`,
  ]);
}

/** The button "revive now" (out of a Combat there is no next turn). */
export async function reviveDeadFromChat(button) {
  const actor = await fromUuid(button.dataset.actorUuid);
  if (!actor?.isOwner) return ui.notifications.warn(L('SKSK.Devour.NotYours'));
  if (!await reviveDead(actor)) ui.notifications.warn(L('SKSK.Death.NotPossible', { name: actor.name }));
}

async function addCut(item, index, cut) {
  const cuts = activeCuts(item.getFlag('sksk', 'chargeCuts')?.[index], game.time.worldTime);
  await item.setFlag('sksk', 'chargeCuts', { [index]: [...cuts, cut] });
}

/**
 * Kind "chargeLoss" (Goldene Feder): the ability named in `cures` loses a charge until `count` Regeneration charges have
 * been given for it to grow back.
 * @return {Promise<ChatMessage|void>}
 */
export async function useChargeLossAbility(actor, item, ability) {
  const use = ability.resourceUse;
  const target = listOnceAbilities(actor).find(entry => entry.name === String(use.cures ?? '').trim() && entry.index !== null);
  if (!target) return ui.notifications.warn(L('SKSK.Ability.EffectSpellMissing', { name: ability.name }));
  const price = Math.max(1, Math.floor(Number(use.count) || 30));
  const cuts = activeCuts(target.item.getFlag('sksk', 'chargeCuts')?.[target.index], game.time.worldTime);
  // Only lost feathers grow back; the losses of an emergency revival end by themselves.
  const feather = cuts.find(cut => !cut.until);
  const picked = await foundry.applications.api.DialogV2.wait({
    window: { title: esc(ability.name) },
    content: `<p>${L('SKSK.Feather.Prompt', { lost: cuts.filter(cut => !cut.until).length, paid: feather?.paid ?? 0, price })}</p>`,
    rejectClose: false,
    buttons: [
      ...(getChargeState(actor, target).max > 0 ? [{ action: 'lose', label: L('SKSK.Feather.Lose') }] : []),
      ...(feather ? [{ action: 'regrow', label: L('SKSK.Feather.Regrow') }] : []),
    ],
  });
  if (!picked) return;
  const post = html => postActionChatCard(actor, L('SKSK.Ability.Used', { name: ability.name }), null, 0, html);

  if (picked === 'lose') {
    await addCut(target.item, target.index, { until: 0, paid: 0 });
    return post(line(L('SKSK.Feather.Lost', { name: esc(actor.name), ability: esc(target.name) })));
  }

  const charges = actor.system.regenerationCharges?.value ?? 0;
  const spend = Math.min(charges, price - (feather.paid ?? 0));
  if (spend <= 0) return ui.notifications.warn(L('SKSK.Feather.NoDice'));
  await actor.update({ 'system.regenerationCharges.value': charges - spend });
  const paid = (feather.paid ?? 0) + spend;
  const rest = cuts.filter(cut => cut !== feather);
  await target.item.setFlag('sksk', 'chargeCuts', { [target.index]: paid >= price ? rest : [...rest, { ...feather, paid }] });
  return post(line(L(paid >= price ? 'SKSK.Feather.Grown' : 'SKSK.Feather.Growing', { spent: spend, paid, price })));
}

/**
 * After an Anpassungs- or Genesungspause in the week after a Perfekte Wiedergeburt of a Meister: one level of
 * Exhaustion.
 * @param {Actor} actor
 * @param {(actor: Actor) => Promise<void>} addExhaustion
 * @return {Promise<string>}   A chat line ("" = nothing).
 */
export async function applyRestFatigue(actor, addExhaustion) {
  const fatigue = actor.getFlag('sksk', FATIGUE_FLAG);
  if (!fatigue) return '';
  if (fatigue.until <= game.time.worldTime) {
    await actor.unsetFlag('sksk', FATIGUE_FLAG);
    return '';
  }
  await addExhaustion(actor);
  return L('SKSK.Death.FatigueRest', { name: fatigue.name });
}
