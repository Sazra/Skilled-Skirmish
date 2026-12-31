/**
 * What the Dark magic spells do on their own: Unheilige Rüstung (by the armor of the creature), what a kill with the
 * Tötungsfluch brings, the Dunkle Verbindung, the water that washes off the Säuredusche and the rising price of
 * Abschaum. The pure rules are in helpers/darkRules.mjs.
 */
import { armorWardChanges, bondShares, repeatCostAfterPause } from './darkRules.mjs';
import { getEquippedArmorSkillKeys } from './defense.mjs';
import { getActorSkillLevel } from './skills.mjs';
import { grantFlatSkillFp, formatSkillFpGrantLine } from './skillFp.mjs';
import { onSpellEvent } from './spellEvents.mjs';
import { applyLifeChange, payManaCost } from './statusEffects.mjs';
import { applyResolvedDamageEntries } from './damageApplication.mjs';
import { computeSpellManaCost } from './spells.mjs';
import { isWaterContainer } from './survival.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.Dark.${key}`, data) : game.i18n.localize(`SKSK.Dark.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;

const post = (actor, html) => ChatMessage.create({
  speaker: ChatMessage.getSpeaker({ actor }),
  content: `<div class="sksk-chat-card sksk-action-card">${html}</div>`,
});

/** Run a handler here if this client may change the creature, else by the GM. */
const handlers = {};
function handler(action, run) {
  handlers[action] = run;
  registerGmRelayAction(action, run);
}
async function asOwner(actor, action, data) {
  if (actor.isOwner) return handlers[action](data);
  requestGmAction(action, data);
}

/* -------------------------------------------- */
/*  Unheilige Rüstung                           */
/* -------------------------------------------- */

/** Fill the changes of the effect by what the creature wears. */
export function armorWardEffect(effectData, defender) {
  const [worn] = getEquippedArmorSkillKeys(defender).filter(key => key !== 'shield');
  const natural = defender.system.naturalMaterialBonus;
  const changes = armorWardChanges({
    skillLevel: worn ? getActorSkillLevel(defender, worn) : 0,
    naturalArmor: (natural?.adjustment ?? 0) + (natural?.bonus ?? 0) > 0,
  }).map(({ key, value }) => ({ key, type: 'add', value: String(value), phase: 'initial', priority: 20 }));
  foundry.utils.setProperty(effectData, 'system.changes', [...(effectData.system?.changes ?? []), ...changes]);
}

/* -------------------------------------------- */
/*  Tötungsfluch                                */
/* -------------------------------------------- */

/** A kill gives 1 FP of the skill; from "soulLevel" on the soul is destroyed and the caster gets 1 more maximum Mana. */
async function rewardKill({ attacker, defender, entries, lines }) {
  const reward = entries.find(entry => entry.killFp)?.killFp;
  if (!reward || !attacker.isOwner) return;
  const soul = reward.soulLevel > 0 && getActorSkillLevel(attacker, reward.skill) >= reward.soulLevel;
  const granted = await grantFlatSkillFp(attacker, reward.skill, 1);
  if (granted) lines.push(formatSkillFpGrantLine(granted));
  if (!soul) return;
  const old = attacker.effects.find(effect => effect.getFlag('sksk', 'souls'));
  const souls = (old?.getFlag('sksk', 'souls') ?? 0) + 1;
  const data = {
    name: L('Souls', { count: souls }), img: 'icons/svg/skull.svg', flags: { sksk: { souls } },
    system: { changes: [{ key: 'system.mana.bonus', type: 'add', value: String(souls), phase: 'initial', priority: 20 }] },
  };
  if (old) await old.update(data);
  else await attacker.createEmbeddedDocuments('ActiveEffect', [data]);
  lines.push(line(L('SoulDestroyed', { target: escape(defender.name), caster: escape(attacker.name) })));
}
onSpellEvent('killed', rewardKill);

/* -------------------------------------------- */
/*  Dunkle Verbindung                           */
/* -------------------------------------------- */

const bondOf = effect => (effect.getFlag('sksk', 'ongoing')?.bond ? effect.getFlag('sksk', 'ongoing') : null);
/** The bonds that lie on a creature, from one caster or from anyone. */
const bondsOn = (actor, casterUuid = null) => actor.effects
  .filter(effect => bondOf(effect) && (!casterUuid || bondOf(effect).casterUuid === casterUuid));
/** Whom a creature has bound. */
const boundBy = actor => actor.getFlag('sksk', 'bonds') ?? [];
const isDead = actor => actor.statuses.has('dead') || (actor.system.life.value <= 0 && actor.system.negativeLife.value <= 0);

handler('bondRegister', async ({ casterUuid, targetUuid }) => {
  const caster = await fromUuid(casterUuid);
  if (caster && !boundBy(caster).includes(targetUuid)) await caster.setFlag('sksk', 'bonds', [...boundBy(caster), targetUuid]);
});

/** Remove the bonds of one caster from a creature. */
handler('bondEnd', async ({ actorUuid, casterUuid }) => {
  const actor = await fromUuid(actorUuid);
  const ids = actor ? bondsOn(actor, casterUuid).map(effect => effect.id) : [];
  if (ids.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
  const caster = await fromUuid(casterUuid);
  if (caster?.isOwner && boundBy(caster).includes(actorUuid)) await caster.setFlag('sksk', 'bonds', boundBy(caster).filter(uuid => uuid !== actorUuid));
});

handler('bondDamage', async ({ targetUuid, amount, type, reason }) => {
  const target = await fromUuid(targetUuid);
  if (!target) return;
  const { lines } = await applyResolvedDamageEntries(target, null, [{ damageType: type, amount }], null, null, 0, { noSpecials: true, noBond: true, attackKind: 'spell' });
  await post(target, line(`<strong>${reason}</strong>`) + lines.filter(Boolean).join(''));
});

handler('bondHeal', async ({ actorUuid, amount, name }) => {
  const actor = await fromUuid(actorUuid);
  if (!actor) return;
  const { lifeDelta, negativeLifeDelta } = await applyLifeChange(actor, amount, { noBond: true });
  const healed = lifeDelta - Math.min(0, negativeLifeDelta);
  if (healed > 0) await post(actor, line(L('BondHeal', { name: escape(name), target: escape(actor.name), amount: healed })));
});

/** A new bond: noted on the caster. Two who bind each other lose both and take 6d10 Dark damage each. */
async function onBondLaid({ actor: target, effect, data, lines }) {
  if (!data.bond || !data.casterUuid) return;
  const caster = await fromUuid(data.casterUuid);
  if (!caster || caster.uuid === target.uuid) return;
  if (!bondsOn(caster, target.uuid).length) return asOwner(caster, 'bondRegister', { casterUuid: caster.uuid, targetUuid: target.uuid });
  lines.push(line(`<strong>${L('BondMutual', { a: escape(caster.name), b: escape(target.name) })}</strong>`));
  await effect.delete();
  await asOwner(caster, 'bondEnd', { actorUuid: caster.uuid, casterUuid: target.uuid });
  for (const creature of [caster, target]) {
    const roll = await new Roll('6d10').evaluate();
    lines.push(await roll.render());
    await asOwner(creature, 'bondDamage', { targetUuid: creature.uuid, amount: roll.total, type: 'dark', reason: escape(data.name) });
  }
}
onSpellEvent('ongoingApplied', onBondLaid);

/** Lost Life reaches the bound as Aether damage, their healing heals the caster; death ends the bond. */
async function passAlongBonds({ actor, lifeDelta, negativeLifeDelta }) {
  const { lost, healed } = bondShares({ lifeDelta, negativeLifeDelta });
  const dead = lost > 0 && isDead(actor);
  if (lost > 0) {
    for (const uuid of boundBy(actor)) {
      const target = await fromUuid(uuid);
      if (!target || !bondsOn(target, actor.uuid).length) continue;
      const [first] = bondsOn(target, actor.uuid);
      await asOwner(target, 'bondDamage', { targetUuid: uuid, amount: lost, type: 'aether', reason: escape(bondOf(first).name) });
      if (dead) await asOwner(target, 'bondEnd', { actorUuid: uuid, casterUuid: actor.uuid });
    }
  }
  for (const effect of bondsOn(actor)) {
    const { casterUuid, name } = bondOf(effect);
    const caster = await fromUuid(casterUuid);
    if (healed > 0 && caster) await asOwner(caster, 'bondHeal', { actorUuid: casterUuid, amount: healed, name });
    if (dead) await asOwner(actor, 'bondEnd', { actorUuid: actor.uuid, casterUuid });
  }
}
onSpellEvent('lifeChanged', passAlongBonds);

/* -------------------------------------------- */
/*  Säuredusche                                 */
/* -------------------------------------------- */

const GATHER = 'Wasser sammeln';

/**
 * The water for washing someone off: 2 litres carried (one portion) or the spell "Wasser sammeln" for its Mana. The GM
 * may always say there is water at hand.
 * @return {Promise<string|null>}   The chat line, null if nothing was chosen.
 */
export async function chooseWashWater(actor, spellName) {
  const container = actor.items.find(item => isWaterContainer(item) && item.system.water.value > 0);
  const gather = actor.items.find(item => item.type === 'spell' && item.name === GATHER);
  const cost = gather ? computeSpellManaCost(gather.system, actor).cost : 0;
  const options = [
    ...(container ? [`<option value="carried">${L('WaterCarried', { item: escape(container.name) })}</option>`] : []),
    ...(gather ? [`<option value="gather">${L('WaterGather', { cost })}</option>`] : []),
    ...(game.user.isGM ? [`<option value="other">${L('WaterOther')}</option>`] : []),
  ];
  if (!options.length) {
    ui.notifications.warn(L('NoWater', { name: actor.name }));
    return null;
  }
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: `${spellName}: ${actor.name}` },
    content: `<div class="form-group"><label>${L('Water')}</label><select name="water">${options.join('')}</select></div>`,
    ok: { callback: (event, button) => button.form.elements.water.value },
    rejectClose: false,
  });
  if (picked === 'carried') {
    await container.update({ 'system.water.value': container.system.water.value - 1 });
    return L('UsedCarried', { item: escape(container.name) });
  }
  if (picked === 'gather') {
    await payManaCost(actor, cost);
    return L('UsedGather', { cost });
  }
  return picked === 'other' ? L('UsedOther') : null;
}

/* -------------------------------------------- */
/*  Abschaum                                    */
/* -------------------------------------------- */

const surchargeFlag = key => `flags.sksk.repeatCost.${key}`;

/** Another cast of a spell that gets dearer each time. */
export async function noteRepeatCast(actor, spellSystem) {
  const step = spellSystem.rules?.repeatCostStep ?? 0;
  if (!actor || step <= 0) return;
  const key = spellSystem.rules.repeatCostKey || 'spell';
  await actor.update({ [surchargeFlag(key)]: (Number(actor.flags?.sksk?.repeatCost?.[key]) || 0) + step });
}

/**
 * A Pause takes the surcharges back: a long one all of them, else 3 Mana per hour.
 * @return {Promise<string[]>}   Chat lines.
 */
export async function restRepeatCosts(actor, { tier, segments = 0, segmentMinutes = 30 }) {
  const stored = Object.entries(actor.flags?.sksk?.repeatCost ?? {}).filter(([, value]) => value > 0);
  if (!stored.length) return [];
  const pause = { longRest: tier === 'anpassung' || tier === 'genesung', hours: segments * segmentMinutes / 60 };
  const updates = {};
  let taken = 0;
  for (const [key, value] of stored) {
    const left = repeatCostAfterPause(value, pause);
    taken += value - left;
    updates[surchargeFlag(key)] = left;
  }
  if (!taken) return [];
  await actor.update(updates);
  return [line(L('SurchargeReduced', { amount: taken }))];
}
