/**
 * Abilities around blood (built for the vampire Blutlinien, usable by any ability list):
 *
 * - "bite": a Martial Arts attack with its own damage formula; a hit can gain a resource (Blutpool), tear Wounds and
 *   is taken from the resource of a bitten vampire first.
 * - torn Wounds: who tore how much of a creature's Wound, for gaining the resource when it ticks or is drained.
 * - turnRegeneration: heal at the start of the own turn for points of a resource (Vampirische Natur).
 * - "saveEffect": every targeted creature rolls a save against damage and a status (also as a ritual).
 * - "resourceBoost": pay a resource, the next damage spell deals that much more.
 * - "absorbEnergy": turn an amount into a resource, with a warning above a daily limit.
 * - "doubleSkill": a skill level counts twice for some rounds.
 */
import { payAbilityCost, evaluateAbilityFormula } from './abilityRolls.mjs';
import { getMartialArtsAttacks } from './shapeRules.mjs';
import { getChargeState, changeCharges, startChargeClocks } from './abilityCharges.mjs';
import { postActionChatCard, resolveAttackFlanking } from './actions.mjs';
import { isAbilityAvailable, holdsAbilityList } from './abilityChoice.mjs';
import { evaluateConditions } from './conditions.mjs';
import { findResource, changeResource } from './resourceUse.mjs';
import {
  computeMartialArtsAttackBonus, rollAttackPair, renderAttackPairHTML, autoResolveAttackForTargets, getDamageDieSizes,
  getMartialArtsAttributeKeys,
} from './attackRolls.mjs';
import { renderApplyDamageButton } from './damageApplication.mjs';
import { applyWounds, applyLightWound } from './wounds.mjs';
import {
  canUseWeaponAttack, isAttackForbidden, getStatusInstancesTotal, getStatusEffectName, increaseStatusStacks, isStatusImmune, isCombatActive,
  applyLifeChange, getStatusStacks, setStatusStacks,
} from './statusEffects.mjs';
import { applyPoison } from './natureSpells.mjs';
import { POISON_CHAIN } from './natureRules.mjs';
import { poisonRises } from './martialRules.mjs';
import { getActorSkillLevel } from './skills.mjs';
import { speciesVampireRank } from './bloodlines.mjs';
import { EXTRA_DAMAGE_USE_EVENT } from './extraDamage.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { coneDefenders } from './coneAttack.mjs';
import { devourCreature } from './devour.mjs';
import { bloodPoints } from './survivalRules.mjs';

const TORN_FLAG = 'tornWounds';
const HURT_FLAG = 'hurtSinceTurn';
const ABSORB_FLAG = 'absorbedToday';
const DAY_SECONDS = 24 * 60 * 60;

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = text => `<div class="sksk-roll-line">${text}</div>`;
const value = (formula, actor, extra) => Math.max(0, Math.floor(evaluateAbilityFormula(formula, actor, extra)));

const roundsDuration = rounds => (isCombatActive()
  ? { value: rounds, units: 'rounds', expiry: 'turnStart' }
  : { value: rounds * 6, units: 'seconds' });

/** The ability entry of a descriptor on its item. */
const entryOf = (item, ability) => item.system.abilities?.[ability.index] ?? {};

/** Pay the price of an ability and spend its charge; null = not paid (already warned). */
async function payAndSpend(actor, ability, apCost = ability.apCost) {
  // Whether a charge (or its substitute) is there was checked before (abilityRolls.mjs#useOnceAbility).
  const charges = getChargeState(actor, ability);
  const lines = await payAbilityCost(actor, apCost, ability.rpCost, ability.manaCost, ability.resourceCost);
  if (lines === null) return null;
  if (charges.has) {
    await changeCharges(actor, ability, -1);
    if (charges.used === 0) await startChargeClocks(ability);
  }
  return lines;
}

const postUse = (actor, ability, html) => postActionChatCard(actor, L('SKSK.Ability.Used', { name: ability.name }), null, 0, html);

/* -------------------------------------------- */
/*  Bite                                        */
/* -------------------------------------------- */

/**
 * The Use button of a bite ability.
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useBiteAbility(actor, item, ability) {
  const use = entryOf(item, ability).resourceUse;
  if (!use) return;
  if (!canUseWeaponAttack(actor)) return ui.notifications.warn(L('SKSK.StatusEffect.AttackBlocked'));
  if (isAttackForbidden(actor)) return;
  const apCost = Math.max(0, ability.apCost - (actor.system.bite?.apReduction ?? 0));
  const costLines = await payAndSpend(actor, ability, apCost);
  if (costLines === null) return;

  const attack = getMartialArtsAttacks(actor)[0] ?? { attributes: ['str', 'dex'], attributeUsage: 'highest' };
  const damageType = use.damageType || 'piercing';
  const flank = resolveAttackFlanking(actor);
  const bonus = computeMartialArtsAttackBonus(actor, attack) + (flank.flanking ? getActorSkillLevel(actor, 'tactic') : 0);
  const formula = String(use.rate || '1d4');
  const damageDice = [{ damageType, dieSizes: getDamageDieSizes(formula), melee: true }];
  const rolls = await rollAttackPair(bonus, actor);
  const attackHTML = await renderAttackPairHTML(rolls, 'armorClass', actor, {
    damageDice, killSkillKey: 'martialArts', flanking: flank.flanking, bonus,
    label: L('SKSK.AttackRoll.Attack'), attributeKeys: getMartialArtsAttributeKeys(attack, actor),
  });
  const damage = await new Roll(formula, actor.getRollData()).evaluate();
  const entry = {
    damageType, amount: Math.max(0, Math.floor(damage.total)), melee: true, bite: true,
    ...(use.resource ? { biteResource: use.resource } : {}),
  };
  const applyHTML = renderApplyDamageButton(actor, [entry], 'martialArts');
  const autoHTML = await autoResolveAttackForTargets(rolls, 'armorClass', actor, {
    damageEntries: [entry], damageDice, killSkillKey: 'martialArts', flanking: flank.flanking,
  });
  return postActionChatCard(actor, ability.name, null, 0, `${costLines.join('')}${attackHTML}${await damage.render()}${applyHTML}${autoHTML}`);
}

/** A resource change on a creature of another player is done by the GM. */
async function changeResourceOn(actor, key, delta) {
  if (actor.isOwner) return changeResource(actor, key, delta);
  requestGmAction('bloodResource', { uuid: actor.uuid, key, delta });
  return null;
}

registerGmRelayAction('bloodResource', async ({ uuid, key, delta }) => {
  const actor = await fromUuid(uuid);
  if (actor) await changeResource(actor, key, delta);
});

/**
 * Before the damage of a bite is applied: a bitten vampire loses the bitten resource first, only the rest is damage.
 * @param {Actor} defender
 * @param {{amount: number, biteResource?: string}} entry
 * @return {Promise<{amount: number, lines: string[]}>}
 */
export async function absorbBiteWithResource(defender, entry) {
  const found = entry.biteResource && speciesVampireRank(defender.items) ? findResource(defender, entry.biteResource) : null;
  const lost = found ? Math.min(Math.max(0, found.value), entry.amount) : 0;
  if (!lost) return { amount: entry.amount, lines: [] };
  await changeResource(defender, entry.biteResource, -lost);
  return { amount: entry.amount - lost, lines: [line(L('SKSK.Vampire.BiteDrained', { name: esc(defender.name), amount: lost, resource: esc(found.name) }))] };
}

/**
 * A bite hit: the attacker gains the resource, tears its Wounds (Reißende Fänge) and remembers the gain.
 * @param {Actor} defender
 * @param {Actor} attacker
 * @param {{amount: number, biteResource?: string}} entry   With the full damage of the bite.
 * @return {Promise<string[]>}
 */
export async function applyBiteHit(defender, attacker, entry) {
  const lines = [];
  const resource = entry.biteResource ?? '';
  if (resource && findResource(attacker, resource)) {
    await changeResourceOn(attacker, resource, entry.amount);
    if (attacker.isOwner) await attacker.setFlag('sksk', 'lastBiteGain', { resource, amount: entry.amount });
    lines.push(line(L('SKSK.Vampire.BiteGained', { name: esc(attacker.name), amount: entry.amount, resource: esc(resource) })));
  }

  const bite = attacker.system.bite ?? {};
  const before = getStatusInstancesTotal(defender, 'wound');
  if ((bite.wounds ?? 0) > 0) lines.push(await applyWounds(defender, bite.wounds));
  if ((bite.lightWoundDivisor ?? 0) > 0) {
    lines.push(await applyLightWound(defender, Math.ceil((attacker.system.resources?.level?.value ?? 0) / bite.lightWoundDivisor)));
  }
  const torn = getStatusInstancesTotal(defender, 'wound') - before;
  if (torn > 0) {
    const all = foundry.utils.deepClone(defender.getFlag('sksk', TORN_FLAG) ?? {});
    // Wounds that were healed in the meantime do not count any more.
    const kept = Math.min(all[attacker.id]?.value ?? 0, before);
    await defender.setFlag('sksk', TORN_FLAG, { [attacker.id]: { uuid: attacker.uuid, value: kept + torn, resource } });
  }
  return lines;
}

/**
 * The Wounds of a creature tick: whoever tore them with "tickGain" gains that damage in its resource.
 * @param {Actor} actor
 * @return {Promise<string[]>}
 */
export async function gainFromTornWounds(actor) {
  const total = getStatusInstancesTotal(actor, 'wound');
  const lines = [];
  for (const torn of Object.values(actor.getFlag('sksk', TORN_FLAG) ?? {})) {
    const amount = Math.min(torn.value ?? 0, total);
    const owner = amount > 0 && torn.resource ? await fromUuid(torn.uuid) : null;
    if (!owner || !((owner.system.bite?.tickGain ?? 0) > 0)) continue;
    await changeResourceOn(owner, torn.resource, amount);
    lines.push(L('SKSK.Vampire.TickGained', { name: esc(owner.name), amount, resource: esc(torn.resource) }));
  }
  return lines;
}

/** The creatures on the scene and in the world, each once. */
function allActors() {
  const found = new Map();
  for (const token of canvas.tokens?.placeables ?? []) if (token.actor) found.set(token.actor.uuid, token.actor);
  for (const actor of game.actors) if (!found.has(actor.uuid)) found.set(actor.uuid, actor);
  return [...found.values()];
}

async function drainOne(target, amount) {
  await applyLifeChange(target, -amount);
}

registerGmRelayAction('drainWound', async ({ uuid, amount }) => {
  const target = await fromUuid(uuid);
  if (target) await drainOne(target, amount);
});

/**
 * Kind "drainWounds": all Wounds the user tore deal their damage at once; the user gains a factor of it.
 * @return {Promise<ChatMessage|void>}
 */
export async function useDrainWoundsAbility(actor, item, ability) {
  const use = entryOf(item, ability).resourceUse;
  const targets = [];
  for (const target of allActors()) {
    const torn = target.getFlag('sksk', TORN_FLAG)?.[actor.id];
    const amount = Math.min(torn?.value ?? 0, getStatusInstancesTotal(target, 'wound'));
    if (amount > 0) targets.push({ target, amount });
  }
  if (!targets.length) return ui.notifications.warn(L('SKSK.Vampire.NoTornWounds', { name: ability.name }));
  const costLines = await payAndSpend(actor, ability);
  if (costLines === null) return;

  let total = 0;
  const lines = [];
  for (const { target, amount } of targets) {
    if (target.isOwner) await drainOne(target, amount);
    else if (!requestGmAction('drainWound', { uuid: target.uuid, amount })) continue;
    total += amount;
    lines.push(line(target.type === 'npc'
      ? L('SKSK.Vampire.DrainedNpc', { name: esc(target.name) })
      : L('SKSK.Vampire.Drained', { name: esc(target.name), amount })));
  }
  const gained = Math.floor(total * evaluateAbilityFormula(use.rate || '1', actor));
  if (gained > 0 && findResource(actor, use.resource)) {
    await changeResource(actor, use.resource, gained);
    lines.push(line(L('SKSK.Vampire.BiteGained', { name: esc(actor.name), amount: gained, resource: esc(use.resource) })));
  }
  return postUse(actor, ability, costLines.join('') + lines.join(''));
}

/* -------------------------------------------- */
/*  Regeneration at the turn start              */
/* -------------------------------------------- */

/** The best regeneration of the actor's abilities (the one that heals the most). */
function bestRegeneration(actor) {
  let best = null;
  for (const item of actor.items) {
    if (!holdsAbilityList(item)) continue;
    (item.system.abilities ?? []).forEach((entry, index) => {
      const config = entry.turnRegeneration;
      if (!config?.heal || !isAbilityAvailable(actor, item, index) || !evaluateConditions(actor, entry.conditions)) return;
      const heal = value(config.heal, actor);
      if (!best || heal > best.heal) best = { name: entry.name || item.name, heal, config };
    });
  }
  return best;
}

/**
 * Remember the damage types that hurt a creature since its last turn (they can stop its regeneration).
 * @param {Actor} actor
 * @param {Iterable<string>} types
 * @return {Promise<void>}
 */
export async function recordHurtTypes(actor, types) {
  const list = [...types];
  if (!list.length || !game.combat?.started || !actor.isOwner || !bestRegeneration(actor)) return;
  const flag = actor.getFlag('sksk', HURT_FLAG);
  const known = flag?.combat === game.combat.id ? flag.types ?? [] : [];
  await actor.setFlag('sksk', HURT_FLAG, { combat: game.combat.id, types: [...new Set([...known, ...list])] });
}

/**
 * The start of the actor's turn: the regeneration heals and is paid with the resource.
 * @param {Actor} actor
 * @return {Promise<string[]>}   Lines of the turn-start card.
 */
export async function handleTurnRegeneration(actor) {
  const best = bestRegeneration(actor);
  const flag = actor.getFlag('sksk', HURT_FLAG);
  if (flag) await actor.unsetFlag('sksk', HURT_FLAG);
  if (!best) return [];
  const { name, config } = best;
  const life = actor.system.life;
  if (life.value >= life.max) return [];
  const blocked = String(config.blockedTypes ?? '').split(',').map(type => type.trim()).filter(Boolean);
  if (flag?.combat === game.combat?.id && blocked.some(type => flag.types?.includes(type))) {
    return [L('SKSK.Vampire.RegenerationBlocked', { name: esc(name) })];
  }
  const heal = Math.floor(best.heal * (1 + Math.max(0, actor.system.turnRegenHealBonus ?? 0)));
  const cost = Math.floor(value(config.cost || '0', actor) * (1 + Math.max(0, actor.system.turnRegenCostBonus ?? 0)));
  if (cost > 0) {
    const found = findResource(actor, config.resource);
    if (!found || found.value < cost) return [L('SKSK.Vampire.RegenerationUnaffordable', { name: esc(name), cost, resource: esc(config.resource) })];
    await changeResource(actor, config.resource, -cost);
  }
  await applyLifeChange(actor, heal);
  return [L('SKSK.Vampire.Regenerated', { name: esc(name), heal, cost, resource: esc(config.resource) })];
}

/* -------------------------------------------- */
/*  Save effects                                */
/* -------------------------------------------- */

/**
 * Kind "saveEffect": every targeted creature gets a save button; see resolveSaveEffect.
 * @return {Promise<ChatMessage|void>}
 */
export async function useSaveEffectAbility(actor, item, ability) {
  const config = entryOf(item, ability).saveEffect;
  if (!config) return;
  const targets = [...game.user.targets].map(token => token.actor).filter(target => target && target !== actor);
  if (!targets.length) return ui.notifications.warn(L('SKSK.Vampire.NoTargets', { name: ability.name }));
  // A cone (Hunger der Leere): everyone in it, aimed at the first target.
  if (config.cone > 0) targets.push(...coneDefenders(actor, targets, config.cone));

  let ritual = false;
  if (config.ritualCost) {
    const picked = await foundry.applications.api.DialogV2.wait({
      window: { title: ability.name }, position: { width: 420 }, rejectClose: false,
      content: `<p>${L('SKSK.Vampire.RitualHint')}</p>`,
      buttons: [
        { action: 'combat', label: L('SKSK.Vampire.InCombat'), callback: () => 'combat' },
        { action: 'ritual', label: L('SKSK.Vampire.Ritual'), callback: () => 'ritual' },
      ],
    });
    if (!picked) return;
    ritual = picked === 'ritual';
  }

  let costLines;
  if (ritual) {
    if (targets.length > 1) return ui.notifications.warn(L('SKSK.Vampire.RitualOneTarget'));
    const price = value(config.ritualCost, actor, { target: { level: targets[0].system.resources?.level?.value ?? 1 } });
    const resource = config.ritualResource || 'BP';
    const charges = getChargeState(actor, ability);
    costLines = await payAbilityCost(actor, 0, 0, 0, { resource, amount: String(price) });
    if (costLines === null) return;
    if (charges.has) {
      await changeCharges(actor, ability, -1);
      if (charges.used === 0) await startChargeClocks(ability);
    }
  } else {
    costLines = await payAndSpend(actor, ability);
    if (costLines === null) return;
  }

  const dc = value(config.dc || '10', actor);
  const damageRoll = config.damage ? await new Roll(String(config.damage), actor.getRollData()).evaluate() : null;
  const effect = {
    damage: damageRoll ? Math.max(0, Math.floor(damageRoll.total)) : 0,
    damageType: config.damageType,
    status: config.status,
    stacks: value(config.stacks || '1', actor),
    successStacks: config.successStacks ? value(config.successStacks, actor) : 0,
    successHalf: config.successHalf,
    rounds: !ritual && config.rounds ? value(config.rounds, actor) : 0,
    hours: ritual && config.ritualHours ? value(config.ritualHours, actor) : 0,
  };
  // The target may pick between two attributes (Stärke or Geschicklichkeit).
  const attributes = [config.attribute, config.attribute2].filter(Boolean);
  if (config.devour) effect.devour = { attributes, dc };
  const sections = targets.map(target => {
    const buttons = attributes.map(attribute => {
      const payload = encodeURIComponent(JSON.stringify({
        attackerUuid: actor.uuid, rollerUuid: target.uuid, name: ability.name, attribute, dc, saveEffect: effect,
      }));
      return `<button type="button" class="sksk-roll-save" data-action="rollWeaponSave" data-payload="${payload}">
        ${L('SKSK.WeaponAttack.SaveButton', { attribute: L(CONFIG.SKSK.attributes[attribute] ?? attribute), dc })}</button>`;
    });
    return line(esc(target.name)) + buttons.join('');
  });
  const info = ritual ? line(effect.hours ? L('SKSK.Vampire.RitualLasts', { hours: effect.hours }) : L('SKSK.Vampire.RitualPermanent')) : '';
  return postUse(actor, ability, costLines.join('') + info + sections.join(''));
}

/**
 * The result of a save of a saveEffect ability: the status (with its duration) and the damage button.
 * @return {Promise<string>}
 */
export async function resolveSaveEffect(roller, attacker, effect, success) {
  const lines = [];
  const stacks = success ? effect.successStacks : effect.stacks;
  // Giftige Klauen: every poison the creature has moves one step up, then it gets a light one.
  if (effect.status === 'poisonRise' && stacks > 0) {
    for (const rise of poisonRises(POISON_CHAIN, id => getStatusStacks(roller, id))) {
      if (isStatusImmune(roller, rise.to)) continue;
      await setStatusStacks(roller, rise.from, 0);
      await increaseStatusStacks(roller, rise.to, rise.stacks);
      lines.push(line(L('SKSK.Nature.Upgraded', { name: esc(roller.name), from: getStatusEffectName(rise.from), to: getStatusEffectName(rise.to) })));
    }
    lines.push(...await applyPoison(roller, POISON_CHAIN[0], 1));
  } else if (effect.status === 'wound' && stacks > 0) {
  // A Wound rolls its own damage (helpers/wounds.mjs) instead of stacking.
    lines.push(await applyWounds(roller, stacks));
  } else if (effect.status && stacks > 0 && !isStatusImmune(roller, effect.status)) {
    await increaseStatusStacks(roller, effect.status, stacks);
    const duration = effect.rounds > 0 ? roundsDuration(effect.rounds)
      : effect.hours > 0 ? { value: effect.hours, units: 'hours' } : null;
    if (duration) await roller.effects.find(entry => entry.statuses.has(effect.status))?.update({ duration });
    // Lähmendes Gift: every damage of this poison gives that status too (helpers/statusEffects.mjs).
    if (effect.tickStatus) await roller.effects.find(entry => entry.statuses.has(effect.status))?.setFlag('sksk', 'tickStatus', effect.tickStatus);
    lines.push(line(L('SKSK.TurnAura.Failed', { name: esc(roller.name), status: esc(getStatusEffectName(effect.status)) })));
  } else if (success) {
    lines.push(line(L('SKSK.TurnAura.Resisted')));
  }
  const amount = success ? (effect.successHalf ? Math.ceil(effect.damage / 2) : 0) : effect.damage;
  if (amount > 0) lines.push(renderApplyDamageButton(attacker, [{ damageType: effect.damageType, amount, magical: true }]));
  if (effect.devour && !success) lines.push(await devourCreature(roller, attacker, effect.devour));
  return lines.join('');
}

/* -------------------------------------------- */
/*  Resource boost, absorbed energy, doubling   */
/* -------------------------------------------- */

/**
 * Kind "resourceBoost": pay up to `rate` points, the next damage spell deals that much more.
 * @return {Promise<ChatMessage|void>}
 */
export async function useResourceBoostAbility(actor, item, ability) {
  const use = entryOf(item, ability).resourceUse;
  const found = findResource(actor, use.resource);
  if (!found) return ui.notifications.warn(L('SKSK.ResourceUse.NoResource', { name: ability.name, resource: use.resource }));
  const max = Math.min(found.value, value(use.rate || '0', actor));
  if (max <= 0) return ui.notifications.warn(L('SKSK.ResourceUse.NoPoints', { name: ability.name, resource: found.name }));
  const amount = await askNumber(ability.name, L('SKSK.Vampire.BoostAsk', { max, resource: esc(found.name) }), max, max);
  if (!amount) return;
  const costLines = await payAndSpend(actor, ability);
  if (costLines === null) return;
  await changeResource(actor, use.resource, -amount);
  const origin = `${item.uuid}#${ability.name}`;
  const old = actor.effects.filter(effect => effect.getFlag('sksk', 'resourceBoost') === origin);
  if (old.length) await actor.deleteEmbeddedDocuments('ActiveEffect', old.map(effect => effect.id));
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: `${ability.name}: +${amount}`, img: item.img || 'icons/svg/aura.svg', origin: item.uuid, transfer: false,
    changes: [{ key: 'system.extraDamage.spells', mode: CONST.ACTIVE_EFFECT_MODES.OVERRIDE, value: String(amount) }],
    duration: { value: 1, units: 'minutes', expiry: EXTRA_DAMAGE_USE_EVENT },
    flags: { sksk: { resourceBoost: origin } },
  }]);
  return postUse(actor, ability, costLines.join('') + line(L('SKSK.Vampire.Boosted', { amount, resource: esc(found.name) })));
}

/** Ask for a whole number from 0 to max; 0 or null = cancelled. */
async function askNumber(title, hint, initial, max = null) {
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title }, position: { width: 420 }, rejectClose: false,
    content: `<p>${hint}</p><input type="number" name="amount" value="${initial}" min="0" ${max === null ? '' : `max="${max}"`} autofocus />`,
    ok: { callback: (event, button) => Number(button.form.elements.amount.value) },
  });
  const number = Math.max(0, Math.floor(Number(picked) || 0));
  return max === null ? number : Math.min(number, max);
}

/**
 * Kind "absorbEnergy": the amount the user enters x `rate` points of the resource.
 * @return {Promise<ChatMessage|void>}
 */
export async function useAbsorbEnergyAbility(actor, item, ability) {
  const use = entryOf(item, ability).resourceUse;
  const found = findResource(actor, use.resource);
  if (!found) return ui.notifications.warn(L('SKSK.ResourceUse.NoResource', { name: ability.name, resource: use.resource }));
  const absorbed = await askNumber(ability.name, L('SKSK.Vampire.AbsorbAsk'), use.bonus ? value(use.bonus, actor) : 0);
  if (!absorbed) return;
  const costLines = await payAndSpend(actor, ability);
  if (costLines === null) return;
  const gained = Math.floor(absorbed * evaluateAbilityFormula(use.rate || '0.1', actor));
  await changeResource(actor, use.resource, gained);
  const lines = [line(L('SKSK.Vampire.Absorbed', { amount: absorbed, gained, resource: esc(found.name) }))];

  if (use.count) {
    const now = game.time.worldTime;
    const entries = (actor.getFlag('sksk', ABSORB_FLAG) ?? []).filter(entry => now - entry.time < DAY_SECONDS);
    entries.push({ time: now, amount: gained });
    await actor.setFlag('sksk', ABSORB_FLAG, entries);
    const total = entries.reduce((sum, entry) => sum + entry.amount, 0);
    const limit = value(use.count, actor);
    if (total > limit) lines.push(line(`<strong>${L('SKSK.Vampire.AbsorbLimit', { total, limit })}</strong> ${esc(use.note)}`));
  }
  return postUse(actor, ability, costLines.join('') + lines.join(''));
}

/**
 * Kind "drinkBlood": blood of the targeted creature becomes points of the resource.
 * @return {Promise<ChatMessage|void>}
 */
export async function useDrinkBloodAbility(actor, item, ability) {
  const use = entryOf(item, ability).resourceUse;
  const found = findResource(actor, use.resource);
  if (!found) return ui.notifications.warn(L('SKSK.ResourceUse.NoResource', { name: ability.name, resource: use.resource }));
  const targets = [...game.user.targets].map(token => token.actor).filter(target => target && target.uuid !== actor.uuid);
  if (targets.length !== 1) return ui.notifications.warn(L('SKSK.Vampire.DrinkTarget', { name: ability.name }));
  const [donor] = targets;
  const portions = await askNumber(ability.name, L('SKSK.Vampire.DrinkAsk', { name: esc(donor.name) }), 1);
  if (!portions) return;
  const costLines = await payAndSpend(actor, ability);
  if (costLines === null) return;
  const gained = portions * bloodPoints(donor.system.attributes, evaluateAbilityFormula(use.rate || '0.1', actor));
  await changeResource(actor, use.resource, gained);
  const text = L('SKSK.Vampire.Drank', { actor: esc(actor.name), name: esc(donor.name), ml: portions * 200, gained, resource: esc(found.name) });
  return postUse(actor, ability, costLines.join('') + line(text));
}

/**
 * Kind "doubleSkill": the skills in `cures` count twice for `rate` rounds; one that reaches 10 this way unlocks the
 * immunity skill of the same place in `count`.
 * @return {Promise<ChatMessage|void>}
 */
export async function useDoubleSkillAbility(actor, item, ability) {
  const use = entryOf(item, ability).resourceUse;
  const skills = String(use.cures ?? '').split(',').map(key => key.trim()).filter(Boolean);
  const immunities = String(use.count ?? '').split(',').map(key => key.trim()).filter(Boolean);
  const levels = skills.map(key => getActorSkillLevel(actor, key));
  if (!levels.some(level => level > 0)) return ui.notifications.warn(L('SKSK.Vampire.NothingToDouble', { name: ability.name }));
  const costLines = await payAndSpend(actor, ability);
  if (costLines === null) return;
  const changes = [];
  skills.forEach((key, index) => {
    if (!levels[index]) return;
    changes.push({ key: `system.skillLevelBonus.${key}`, mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: String(levels[index]) });
    if (immunities[index] && levels[index] * 2 >= 10) {
      changes.push({ key: `system.skillLevelMin.${immunities[index]}`, mode: CONST.ACTIVE_EFFECT_MODES.UPGRADE, value: '1' });
    }
  });
  const rounds = Math.max(1, value(use.rate || '1', actor));
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: ability.name, img: item.img || 'icons/svg/aura.svg', origin: item.uuid, transfer: false,
    changes, duration: roundsDuration(rounds),
  }]);
  return postUse(actor, ability, costLines.join('') + line(L('SKSK.Vampire.Doubled', { rounds })));
}
