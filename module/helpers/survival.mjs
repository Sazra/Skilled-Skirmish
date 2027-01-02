/**
 * The optional survival rules (world setting "survivalEnabled"): Characters need food (Nahrungspunkte, NP) and water.
 *
 * - Every day costs the daily need (helpers/survivalRules.mjs#dailyNeed) and one portion of water; with Calendaria at
 *   its day change (helpers/calendarIntegration.mjs), without it at an Anpassungs-/Genesungspause (helpers/rest.mjs).
 * - A Pause costs extra NP for what it gives back; without enough food it brings a level of Exhaustion.
 * - Food comes from items with a NP value (own inventory first, then the supply actors the GM set up), or from a
 *   resource of the actor for species with an alternative food source.
 */

import { getActorSkillLevel } from './skills.mjs';
import { getActorSizeCategory } from './movement.mjs';
import { getStatusStacks, setStatusStacks, increaseStatusStacks, applyLifeChange } from './statusEffects.mjs';
import { registerGmRelayAction, requestGmAction } from './gmRelay.mjs';
import { getResourceDefinition } from './resourceDefinitions.mjs';
import { evaluateAbilityFormula } from './abilityRolls.mjs';
import * as rules from './survivalRules.mjs';

/** Flag of the food item a search creates. */
const GATHERED_FLAG = 'gatheredFood';
const GATHERED_UNIT_NP = 10;

/** A calendar jump longer than this is not settled: the GM skips time without starving the party. */
export const MAX_SETTLED_DAYS = 7;

export const isSurvivalEnabled = () => !!game.settings.get('sksk', 'survivalEnabled');
export const getSurvivalEnvironment = () => game.settings.get('sksk', 'survivalEnvironment') || 'normal';
export const isWaterPlentiful = () => !!game.settings.get('sksk', 'survivalWaterAvailable');

/** The supply actors: [{id, available, eaters: [actorId]}] - no eaters means everybody may take from it. */
export const getSupplies = () => (game.settings.get('sksk', 'survivalSupplies') ?? []).filter(entry => entry?.id);

export const isItemPile = actor => !!actor?.flags?.['item-piles']?.data?.enabled;

/**
 * Whether an actor takes part without the GM having said so: a Character with a species, or a played one that is not
 * used as a supply. Item Piles never do.
 */
export function isTrackedByDefault(actor) {
  if (isItemPile(actor)) return false;
  if (actor.items.some(item => item.type === 'species')) return true;
  return actor.hasPlayerOwner && !getSupplies().some(entry => entry.id === actor.id);
}

export function isSurvivalTracked(actor) {
  if (actor?.type !== 'character') return false;
  const choice = actor.system.survival?.tracked;
  if (choice === 'yes') return true;
  if (choice === 'no') return false;
  return isTrackedByDefault(actor);
}

export const isSurvivalActive = actor => isSurvivalEnabled() && isSurvivalTracked(actor);

/**
 * What an actor needs, from its attributes, size, Überleben, species switches and effect keys.
 * @param {Actor} actor
 */
export function getSurvivalProfile(actor) {
  const system = actor.system;
  const species = actor.items.filter(item => item.type === 'species').map(item => item.system.survival ?? {});
  const value = key => system.attributes?.[key]?.value ?? 0;
  const sum = rules.SURVIVAL_ATTRIBUTES.reduce((total, key) => total + value(key), 0);
  const size = getActorSizeCategory(actor);
  const level = getActorSkillLevel(actor, 'survival');
  const noFood = (system.survivalNoFood ?? 0) > 0 || species.some(entry => entry.noFood);
  const noWater = (system.survivalNoWater ?? 0) > 0 || species.some(entry => entry.noWater);
  const alternative = species.find(entry => entry.altResource);
  const toll = species.find(entry => entry.restResource && entry.restFormula);
  return {
    sum, size, level, noFood, noWater,
    need: rules.dailyNeed({ sum, size, survivalLevel: level, multiplier: system.survivalNpMultiplier ?? 1, noFood }),
    waterLimit: rules.waterLimit({ survivalLevel: level, extraDays: system.survivalWaterDays }),
    costs: rules.pauseUnitCosts({ sum, aura: value('aur'), size }),
    altResource: alternative?.altResource ?? '',
    altRatio: Math.max(0.01, Number(alternative?.altRatio) || 1),
    restToll: toll ? { resource: toll.restResource, formula: toll.restFormula, multiplier: system.survivalTollMultiplier ?? 1 } : null,
  };
}

/** The resource a species eats instead of food: "mana", "life" or a resource definition. */
function getAltResource(actor, key) {
  if (key === 'mana') {
    return {
      label: game.i18n.localize('SKSK.Survival.ResourceMana'), amount: actor.system.mana.value,
      spend: points => ({ 'system.mana.value': actor.system.mana.value - points }),
    };
  }
  if (key === 'life') {
    // Never eats the last point of Life.
    return {
      label: game.i18n.localize('SKSK.Survival.ResourceLife'), amount: Math.max(0, actor.system.life.value - 1),
      spend: points => ({ 'system.life.value': actor.system.life.value - points }),
    };
  }
  const list = actor.system.customResources ?? [];
  const index = list.findIndex(entry => entry.definitionId === key);
  if (index < 0) return null;
  return {
    label: getResourceDefinition(key)?.name ?? list[index].name, amount: Math.max(0, list[index].value),
    spend: points => {
      const resources = foundry.utils.deepClone(actor.toObject().system.customResources);
      resources[index].value -= points;
      return { 'system.customResources': resources };
    },
  };
}

// Only consumable items are provisions - the fields are hidden on any other item.
const isProvision = item => item.type === 'item' && !!item.system.consumable;
export const isFood = item => isProvision(item) && (item.system.food?.np ?? 0) > 0 && item.system.quantity > 0;
export const isWaterContainer = item => isProvision(item) && (item.system.water?.max ?? 0) > 0;

/** The points a Pause costs an actor with such a toll, and whether it has them. */
function planRestToll(actor, profile) {
  if (!profile.restToll) return null;
  const { resource, formula, multiplier } = profile.restToll;
  const cost = rules.tollCost(evaluateAbilityFormula(formula, actor), multiplier);
  const source = getAltResource(actor, resource);
  const amount = source?.amount ?? 0;
  const label = source?.label ?? getResourceDefinition(resource)?.name ?? resource;
  return { resource, cost, amount, label, paid: amount >= cost };
}

/** The supply actors this actor may take from right now. */
function usableSupplies(actor) {
  return getSupplies()
    .filter(entry => entry.available && entry.id !== actor.id && (!entry.eaters?.length || entry.eaters.includes(actor.id)))
    .map(entry => game.actors.get(entry.id))
    // A player changes a supply that is not theirs through the GM.
    .filter(owner => owner && (owner.isOwner || game.users.activeGM));
}

/** The food stacks an actor eats automatically: its own first, the smallest units first. */
export function getFoodSources(actor) {
  return [actor, ...usableSupplies(actor)].flatMap(owner => owner.items
    .filter(item => isFood(item) && item.system.food.autoConsume)
    .map(item => ({ owner, itemId: item.id, name: item.name, np: item.system.food.np, quantity: item.system.quantity }))
    .sort((a, b) => a.np - b.np));
}

/** The NP an actor could eat right now (extraMana: what a Pause is about to give a mana eater). */
export function availableNp(actor, profile = getSurvivalProfile(actor), extraMana = 0) {
  if (profile.altResource) {
    const amount = (getAltResource(actor, profile.altResource)?.amount ?? 0) + (profile.altResource === 'mana' ? extraMana : 0);
    return Math.floor(amount * profile.altRatio);
  }
  return getFoodSources(actor).reduce((total, source) => total + source.np * source.quantity, 0);
}

/** Take food units and water portions ({itemId: amount}) out of an inventory this client may change. */
async function takeFrom(owner, food = {}, water = {}) {
  const updates = [];
  const deletions = [];
  for (const [itemId, units] of Object.entries(food)) {
    const item = owner.items.get(itemId);
    if (!item) continue;
    const quantity = Math.max(0, item.system.quantity - units);
    if (quantity === 0 && item.getFlag('sksk', GATHERED_FLAG)) deletions.push(itemId);
    else updates.push({ _id: itemId, 'system.quantity': quantity });
  }
  for (const [itemId, portions] of Object.entries(water)) {
    const item = owner.items.get(itemId);
    if (item) updates.push({ _id: itemId, 'system.water.value': Math.max(0, item.system.water.value - portions) });
  }
  if (updates.length) await owner.updateEmbeddedDocuments('Item', updates);
  if (deletions.length) await owner.deleteEmbeddedDocuments('Item', deletions);
}

async function takeFromSource(owner, food, water) {
  if (owner.isOwner) return takeFrom(owner, food, water);
  requestGmAction('survivalSupply', { supplyId: owner.id, food, water });
}

registerGmRelayAction('survivalSupply', async ({ supplyId, food, water }) => {
  if (!getSupplies().some(entry => entry.id === supplyId && entry.available)) return;
  const owner = game.actors.get(supplyId);
  if (owner) await takeFrom(owner, food, water);
});

/** Eat until the store is even. */
async function feed(actor, balance, profile) {
  if (balance >= 0) return { balance, eaten: [] };
  if (profile.altResource) {
    const resource = getAltResource(actor, profile.altResource);
    const points = Math.min(resource?.amount ?? 0, Math.ceil(-balance / profile.altRatio));
    if (points <= 0) return { balance, eaten: [] };
    await actor.update(resource.spend(points));
    return { balance: balance + Math.floor(points * profile.altRatio), eaten: [`${points} ${resource.label}`] };
  }
  const plan = rules.planEating(balance, getFoodSources(actor));
  const byOwner = new Map();
  for (const used of plan.used) {
    if (!byOwner.has(used.owner)) byOwner.set(used.owner, {});
    byOwner.get(used.owner)[used.itemId] = used.units;
  }
  for (const [owner, food] of byOwner) await takeFromSource(owner, food, {});
  return { balance: plan.balance, eaten: plan.used.map(used => `${used.units}× ${used.name}`) };
}

async function drinkPortion(actor) {
  for (const owner of [actor, ...usableSupplies(actor)]) {
    const item = owner.items.find(candidate => isWaterContainer(candidate) && candidate.system.water.value > 0);
    if (!item) continue;
    await takeFromSource(owner, {}, { [item.id]: 1 });
    return true;
  }
  return false;
}

/** Fill every water container an actor carries. */
export async function refillWater(actor) {
  const updates = actor.items.filter(isWaterContainer)
    .filter(item => item.system.water.value !== item.system.water.max * item.system.quantity)
    .map(item => ({ _id: item.id, 'system.water.value': item.system.water.max * item.system.quantity }));
  if (updates.length) await actor.updateEmbeddedDocuments('Item', updates);
}

export const isDehydrated = actor => getStatusStacks(actor, 'dehydrated') > 0;

async function setDehydrated(actor, on) {
  if (on !== isDehydrated(actor)) await setStatusStacks(actor, 'dehydrated', on ? 1 : 0);
}

/** Changes to one actor's survival state run one after the other (clock, day change and Pause can overlap). */
const queues = new Map();
function withLock(actor, task) {
  const next = (queues.get(actor.uuid) ?? Promise.resolve()).catch(() => {}).then(task);
  queues.set(actor.uuid, next);
  return next;
}

/**
 * Days pass: food and water of each, the thirst and its Exhaustion.
 * @return {Promise<string[]>}   Description lines.
 */
export function settleSurvivalDays(actor, days) {
  // Chaos-Käfig: no food or water is needed in there.
  if (actor.effects?.some(effect => effect.flags?.sksk?.chaosCage)) return skipSurvivalDays(actor, days).then(() => []);
  return withLock(actor, async () => {
    const state = actor.system.survival;
    let { np, dry, day } = state;
    let thirst = 0;
    const eaten = [];
    const plentiful = isWaterPlentiful();
    if (plentiful) await refillWater(actor);

    // Gutbeeren: a berry stills the hunger for one day. The days they stilled come back as Exhaustion, all at once,
    // when they run out without real food.
    const berry = { covers: 0, days: 0, ...actor.getFlag('sksk', 'berry') };
    let starved = 0;
    for (let i = 0; i < days; i++) {
      day += 1;
      const profile = getSurvivalProfile(actor);
      if (!profile.noFood && berry.covers > 0) {
        berry.covers -= 1;
        berry.days += 1;
      } else if (!profile.noFood) {
        const fed = await feed(actor, np - profile.need, profile);
        np = rules.clampBalance(fed.balance, profile.need);
        eaten.push(...fed.eaten);
        if (berry.days > 0) {
          if (fed.balance < 0) starved += berry.days;
          berry.days = 0;
        }
      }
      if (profile.noWater) dry = 0;
      else {
        const result = rules.thirstDay(dry, plentiful || await drinkPortion(actor), profile.waterLimit);
        dry = result.dry;
        if (result.thirsting) thirst += 1;
      }
    }

    await actor.update({ 'system.survival.np': np, 'system.survival.dry': dry, 'system.survival.day': day });
    if (actor.getFlag('sksk', 'berry')) await actor.setFlag('sksk', 'berry', berry);
    if (starved) await increaseStatusStacks(actor, 'exhaustion', starved);
    const profile = getSurvivalProfile(actor);
    await setDehydrated(actor, !profile.noWater && dry >= profile.waterLimit);
    if (thirst) await increaseStatusStacks(actor, 'exhaustion', thirst);

    const lines = [];
    if (!profile.noFood) lines.push(game.i18n.format('SKSK.Survival.Line.Day', { need: profile.need * days, np }));
    if (eaten.length) lines.push(game.i18n.format('SKSK.Survival.Line.Eaten', { items: eaten.join(', ') }));
    // Warn from the day before the thirst sets in.
    if (dry > 0 && dry >= profile.waterLimit - 1) lines.push(game.i18n.format('SKSK.Survival.Line.Dry', { dry, limit: profile.waterLimit }));
    if (thirst) lines.push(game.i18n.format('SKSK.Survival.Line.Thirst', { amount: thirst }));
    if (starved) lines.push(game.i18n.format('SKSK.Nature.BerryStarved', { amount: starved }));
    return lines;
  });
}

/** Count the days that pass without settling them (a long calendar jump). */
export async function skipSurvivalDays(actor, days) {
  await actor.update({ 'system.survival.day': actor.system.survival.day + days });
}

/**
 * What a Pause costs - used by the rest dialog's preview and by helpers/rest.mjs#applyRest.
 * @param {Actor} actor
 * @param {{regeneration: number, meditation: number, adrenalin: number, mana: number, exhaustion: number,
 *   settlesDay?: boolean, longRest?: boolean}} wants
 *   What the Pause would give back; settlesDay: the daily need is still to be paid with it; longRest: an Anpassungs-
 *   or Genesungspause, which is when a resource toll is due.
 * @return {object|null}   null while the rules do not apply to this actor.
 */
export function planSurvivalPause(actor, { regeneration = 0, meditation = 0, adrenalin = 0, mana = 0, exhaustion = 0, settlesDay = false, longRest = false }) {
  if (!isSurvivalActive(actor)) return null;
  const profile = getSurvivalProfile(actor);
  // A day that is settled with this Pause starts with a drink, which ends the thirst.
  const drinksFirst = settlesDay && (isWaterPlentiful() || [actor, ...usableSupplies(actor)]
    .some(owner => owner.items.some(item => isWaterContainer(item) && item.system.water.value > 0)));
  const dehydrated = isDehydrated(actor) && !drinksFirst;
  const healable = dehydrated ? 0 : exhaustion;
  const np = actor.system.survival.np;
  const toll = longRest ? planRestToll(actor, profile) : null;
  const unpaid = !!toll && !toll.paid;
  if (profile.noFood) {
    return { profile, dehydrated, np, available: 0, regeneration, exhaustion: unpaid ? 0 : healable, starved: false, total: 0, parts: {}, toll };
  }
  const available = availableNp(actor, profile, mana);
  const plan = rules.planPauseCosts({
    np, available, need: profile.need, costs: profile.costs, regeneration, meditation, adrenalin, mana,
    exhaustion: unpaid ? 0 : healable, dayNeed: settlesDay ? profile.need : 0,
  });
  // Where the store ends up after paying and eating (for the preview).
  const paid = np - (plan.parts.day ?? 0) - plan.total;
  const eaten = paid >= 0 ? 0 : profile.altResource
    ? Math.min(available, Math.ceil(-paid / profile.altRatio) * profile.altRatio)
    : rules.planEating(paid, getFoodSources(actor)).balance - paid;
  return { ...plan, profile, dehydrated, np, available, after: rules.clampBalance(paid + eaten, profile.need), toll };
}

/**
 * Pay what a Pause (or plain time with mana regeneration) cost and eat.
 * @return {Promise<string[]>}
 */
export function paySurvivalCosts(actor, { total, isPause, starved, toll = null }) {
  return withLock(actor, async () => {
    const profile = getSurvivalProfile(actor);
    const tollLines = toll && isPause ? await payRestToll(actor, toll) : [];
    if (profile.noFood) return tollLines;
    const state = actor.system.survival;
    if (total <= 0 && state.np >= 0 && !starved) return tollLines;

    const fed = await feed(actor, state.np - total, profile);
    const np = rules.clampBalance(fed.balance, profile.need);
    const lines = [...tollLines, game.i18n.format('SKSK.Survival.Line.Pause', { cost: total, np })];
    if (fed.eaten.length) lines.push(game.i18n.format('SKSK.Survival.Line.Eaten', { items: fed.eaten.join(', ') }));

    const update = { 'system.survival.np': np };
    // Going hungry: one level of Exhaustion, once a day.
    if (isPause && starved && state.exhaustedDay !== state.day) {
      update['system.survival.exhaustedDay'] = state.day;
      await increaseStatusStacks(actor, 'exhaustion', 1);
      lines.push(game.i18n.localize('SKSK.Survival.Line.Starved'));
    }
    await actor.update(update);
    return lines;
  });
}

/** Pay the resource toll of a Pause (planRestToll) or suffer a level of Exhaustion - at every such Pause. */
async function payRestToll(actor, toll) {
  if (!toll.paid) {
    await increaseStatusStacks(actor, 'exhaustion', 1);
    return [game.i18n.format('SKSK.Survival.Line.TollUnpaid', { cost: toll.cost, resource: toll.label })];
  }
  if (toll.cost <= 0) return [];
  const source = getAltResource(actor, toll.resource);
  await actor.update(source.spend(toll.cost));
  return [game.i18n.format('SKSK.Survival.Line.Toll', { cost: toll.cost, resource: toll.label })];
}

/** Natural mana regeneration that came with the passing time costs 1 NP per point. */
export function chargeNaturalMana(actor, mana) {
  return withLock(actor, async () => {
    if (mana <= 0 || !isSurvivalActive(actor)) return;
    const profile = getSurvivalProfile(actor);
    if (profile.noFood) return;
    await actor.update({ 'system.survival.np': rules.clampBalance(actor.system.survival.np - mana, profile.need) });
  });
}

/** The "eat" button of a food item: eats until the store is even, at least one unit. */
export function eatFromItem(actor, item) {
  return withLock(actor, async () => {
    if (!isFood(item)) return;
    const profile = getSurvivalProfile(actor);
    const np = actor.system.survival.np;
    if (profile.noFood || profile.altResource) return void ui.notifications.info(game.i18n.format('SKSK.Survival.NoFoodEater', { name: actor.name }));
    if (np >= profile.need) return void ui.notifications.info(game.i18n.format('SKSK.Survival.Full', { name: actor.name }));
    const unit = item.system.food.np;
    const units = Math.min(item.system.quantity, Math.max(1, Math.ceil(-np / unit)));
    const name = item.name;
    // Real food: the days Gutbeeren stilled the hunger are forgotten.
    if (actor.getFlag('sksk', 'berry')) await actor.unsetFlag('sksk', 'berry');
    await takeFrom(actor, { [item.id]: units });
    const next = rules.clampBalance(np + units * unit, profile.need);
    await actor.update({ 'system.survival.np': next });
    ui.notifications.info(game.i18n.format('SKSK.Survival.Ate', { units, item: name, np: next, need: profile.need }));
  });
}

/** Gutbeeren: one berry heals 1 Life and stills the hunger of the coming day. */
export function eatBerry(actor) {
  return withLock(actor, async () => {
    const { lifeDelta } = await applyLifeChange(actor, 1);
    const berry = { days: 0, ...actor.getFlag('sksk', 'berry'), covers: 1 };
    await actor.setFlag('sksk', 'berry', berry);
    ui.notifications.info(game.i18n.format('SKSK.Nature.BerryEaten', { name: actor.name, life: Math.max(0, lifeDelta) }));
  });
}

/** The "drink" button of a water container. */
export function drinkFromItem(actor, item) {
  return withLock(actor, async () => {
    if (!isWaterContainer(item) || item.system.water.value <= 0) {
      return void ui.notifications.warn(game.i18n.format('SKSK.Survival.Empty', { item: item.name }));
    }
    await takeFrom(actor, {}, { [item.id]: 1 });
    await actor.update({ 'system.survival.dry': 0 });
    await setDehydrated(actor, false);
    ui.notifications.info(game.i18n.format('SKSK.Survival.Drank', { name: actor.name }));
  });
}

async function addGatheredFood(actor, np) {
  const units = Math.ceil(np / GATHERED_UNIT_NP);
  const existing = actor.items.find(item => item.getFlag('sksk', GATHERED_FLAG) && item.system.food?.np === GATHERED_UNIT_NP);
  if (existing) return existing.update({ 'system.quantity': existing.system.quantity + units });
  await actor.createEmbeddedDocuments('Item', [{
    name: game.i18n.localize('SKSK.Survival.GatheredFood'), type: 'item', img: 'icons/svg/item-bag.svg',
    system: { quantity: units, weight: 0, consumable: true, food: { np: GATHERED_UNIT_NP, autoConsume: true } },
    flags: { sksk: { [GATHERED_FLAG]: true } },
  }]);
}

/**
 * Search for food and/or water: one Überleben check per search.
 * @param {Actor} actor
 * @param {{count: number, target: string, attributes: string[], mode: string}} options
 * @return {Promise<string[]>}
 */
export async function searchForFood(actor, { count, target, attributes, mode }) {
  const { rollSkillCheck } = await import('./skillRolls.mjs');
  const environment = getSurvivalEnvironment();
  const lines = [];
  let done = 0;
  for (let i = 0; i < count; i++) {
    const message = await rollSkillCheck(actor, 'survival', attributes, null, false, mode);
    if (!message) break;
    done += 1;
    const total = message.rolls?.[0]?.total ?? 0;
    const result = rules.searchResult(total, target, environment);
    if (result.np > 0) await addGatheredFood(actor, result.np);
    if (result.water) {
      await refillWater(actor);
      await actor.update({ 'system.survival.dry': 0 });
      await setDehydrated(actor, false);
    }
    const found = [
      result.np > 0 ? game.i18n.format('SKSK.Survival.FoundFood', { np: result.np }) : '',
      result.water ? game.i18n.localize('SKSK.Survival.FoundWater') : '',
    ].filter(Boolean).join(', ');
    lines.push(game.i18n.format('SKSK.Survival.Line.Search', { total, found: found || game.i18n.localize('SKSK.Survival.FoundNothing') }));
  }
  if (done) {
    const state = actor.system.survival;
    const used = state.searchDay === state.day ? state.searches : 0;
    await actor.update({ 'system.survival.searchDay': state.day, 'system.survival.searches': used + done });
  }
  return lines;
}

/** Water is at hand for everybody: nobody is thirsty, every container is full. */
export async function waterEveryone() {
  for (const actor of game.actors) {
    if (!isSurvivalTracked(actor)) continue;
    await refillWater(actor);
    if (actor.system.survival.dry) await actor.update({ 'system.survival.dry': 0 });
    await setDehydrated(actor, false);
  }
}

/** A feast: every participant is full and no longer thirsty. */
export async function feedEveryone() {
  await waterEveryone();
  for (const actor of game.actors) {
    if (!isSurvivalTracked(actor)) continue;
    await actor.update({ 'system.survival.np': getSurvivalProfile(actor).need });
  }
}
