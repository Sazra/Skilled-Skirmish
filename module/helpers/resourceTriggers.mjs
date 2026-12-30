/**
 * Resource triggers of Class/Species abilities (data/abilityResources.mjs): while an ability counts, a
 * kill, damage the owner takes or damage the owner deals changes one of the owner's custom resources
 * (and may heal the owner). Called from helpers/damageApplication.mjs#applyResolvedDamageEntries.
 */

import { gainedMana } from './deathRules.mjs';
import { onActorDied } from './deathAbilities.mjs';
import { releaseDevoured } from './devour.mjs';
import { isAbilityAvailable, holdsAbilityList } from './abilityChoice.mjs';
import { evaluateConditions } from './conditions.mjs';
import { findResource, changeResource } from './resourceUse.mjs';
import { applyLifeChange, getStatusStacks, setStatusStacks, getStatusEffectName } from './statusEffects.mjs';
import { renderAbilityNote } from './abilityRolls.mjs';
import { measureTokenDistance } from './tokenDistance.mjs';
import { attributeModifierSum, isDeadCreature } from './specialRules.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { hasEffect, lineRankBonuses } from './bloodlines.mjs';
import { isPatronEnemy } from './patronEnemies.mjs';

/**
 * The resource trigger rows of the actor for an event, with their ability.
 * @param {Actor|null} actor
 * @param {string} event
 * @return {Array<{name: string, trigger: object}>}
 */
export function findResourceTriggers(actor, event) {
  if (!actor) return [];
  const found = [];
  for (const item of actor.items) {
    if (!holdsAbilityList(item)) continue;
    (item.system.abilities ?? []).forEach((entry, index) => {
      const triggers = (entry.resourceTriggers ?? []).filter(trigger => trigger.event === event
        && (String(trigger.resource ?? '').trim() || String(trigger.heal ?? '').trim() || (trigger.effect === 'status' && trigger.status)));
      if (!triggers.length || !isAbilityAvailable(actor, item, index)) return;
      if (!evaluateConditions(actor, entry.conditions)) return;
      for (const trigger of triggers) found.push({ name: entry.name || item.name, trigger });
    });
  }
  return found;
}

/**
 * A formula with "@amount" (and "L" = the level), floored, never negative.
 * @param {string} formula
 * @param {Actor} actor
 * @param {number} amount
 * @return {number}
 */
function evaluateTriggerFormula(formula, actor, amount) {
  const text = String(formula ?? '').trim();
  if (!text) return 0;
  try {
    const data = { ...actor.getRollData(), amount };
    const total = new Roll(text.replace(/\bL\b/g, '@lvl'), data).evaluateSync({ strict: false }).total;
    return Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  } catch (error) {
    return 0;
  }
}

/**
 * The magic school keys of an actor's Blutlinien (the items with an effect, from 20% share, and the old Blutlinien-Talente): the
 * skills they give levels in.
 * @param {Actor} actor
 * @return {Set<string>}
 */
function bloodlineSchools(actor) {
  const schools = new Set();
  for (const item of actor.items) {
    const isLine = (item.type === 'bloodline' && hasEffect(item.system.share))
      || (item.type === 'talent' && item.system.talentType === 'bloodline');
    if (!isLine) continue;
    for (const bonus of item.system.skillBonuses ?? []) if (bonus.skill) schools.add(bonus.skill);
    if (item.type === 'bloodline') for (const bonus of lineRankBonuses(item, actor.items)) if (bonus.type === 'skill') schools.add(bonus.key);
  }
  return schools;
}

/**
 * Whether a trigger row's own filters (targetStatus, schools) hold for the damage that set it off.
 * @param {object} trigger
 * @param {Actor} actor   The owner of the ability.
 * @param {{defender?: Actor|null, schools?: string[], kinds?: string[], manaPaid?: number, noEnemyGain?: boolean, distance?: number}} context
 * @return {boolean}
 */
function matchesTriggerContext(trigger, actor, context) {
  // Glaube of Bischof/Heiliger/Inquisitor: only damage to a Patronsfeind counts (never that of the Inquisition).
  if (trigger.targetPatronEnemy && (context.noEnemyGain || !isPatronEnemy(actor, context.defender))) return false;
  // "deathNearby": only within the row's radius.
  if (trigger.event === 'deathNearby' && trigger.radius > 0 && !(context.distance <= trigger.radius)) return false;
  const status = String(trigger.targetStatus ?? '').trim();
  if (status && !(context.defender && getStatusStacks(context.defender, status) > 0)) return false;
  const kinds = String(trigger.attackKinds ?? '').split(',').map(key => key.trim()).filter(Boolean);
  if (kinds.length && !(context.kinds ?? []).some(kind => kinds.includes(kind))) return false;
  const wanted = String(trigger.schools ?? '').split(',').map(key => key.trim()).filter(Boolean);
  if (!wanted.length) return true;
  const allowed = new Set(wanted.filter(key => key !== 'bloodline'));
  if (wanted.includes('bloodline')) for (const key of bloodlineSchools(actor)) allowed.add(key);
  return (context.schools ?? []).some(key => allowed.has(key));
}

/**
 * The rows of an event that apply, with the Patronsfeind rows of one resource reduced to the one giving the most (a
 * Heiliger who is also a Bischof does not get the Glaube twice).
 * @param {Actor} actor
 * @param {string} eventKey
 * @param {number} amount
 * @param {object} context   See runResourceTriggers.
 * @return {Array<{name: string, trigger: object}>}
 */
function matchingTriggers(actor, eventKey, amount, context) {
  const rows = findResourceTriggers(actor, eventKey).filter(row => matchesTriggerContext(row.trigger, actor, context));
  const best = new Map();
  for (const row of rows) {
    if (!row.trigger.targetPatronEnemy) continue;
    const key = String(row.trigger.resource ?? '').trim().toLowerCase();
    const points = evaluateTriggerFormula(row.trigger.amount || '@amount', actor, amount);
    if (!best.has(key) || points > best.get(key).points) best.set(key, { row, points });
  }
  const kept = new Set([...best.values()].map(entry => entry.row));
  return rows.filter(row => !row.trigger.targetPatronEnemy || kept.has(row));
}

/**
 * Run the resource triggers of an event for the actor.
 * @param {Actor|null} actor   The actor whose abilities are looked at.
 * @param {"kill"|"damageTaken"|"weaponDamageDealt"|"damageDealt"|"attackRoll"|"spellCast"|"deathNearby"|"assassinationKill"} event
 * @param {number} amount   The killed creature's level / the damage / the attack roll / the dead creature's modifiers.
 * @param {{defender?: Actor|null, schools?: string[], kinds?: string[], manaPaid?: number}} [context]   The creature on the other side, the magic
 *   schools of the spell the damage came from and the kinds of the attack - for the rows with a targetStatus/schools/attackKinds filter.
 * @return {Promise<string[]>}   Chat lines.
 */
export async function runResourceTriggers(actor, event, amount, context = {}) {
  const lines = [];
  // A death nearby counts even if the creature had no positive modifier (the row may add a fixed amount).
  if (!actor || !(amount > 0 || event === 'deathNearby')) return lines;
  // A weapon hit is damage dealt as well.
  const events = event === 'weaponDamageDealt' ? ['weaponDamageDealt', 'damageDealt'] : [event];
  for (const eventKey of events) {
    for (const { name, trigger } of matchingTriggers(actor, eventKey, amount, context)) {
      // The owner gets a status effect (Mantel der Toten: concealed after an Attentat kill).
      if (trigger.effect === 'status') {
        if (!getStatusStacks(actor, trigger.status)) await setStatusStacks(actor, trigger.status, 1);
        lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.SpecialAbility.StatusGained', { name: foundry.utils.escapeHTML(actor.name), status: foundry.utils.escapeHTML(getStatusEffectName(trigger.status)) })} (${foundry.utils.escapeHTML(name)})</div>`);
        lines.push(renderAbilityNote(trigger.note, actor));
        continue;
      }
      // Without a resource the row only heals the owner (Nekromant: Zauber der Todesmagie).
      if (!String(trigger.resource ?? '').trim()) {
        const heal = evaluateTriggerFormula(trigger.heal, actor, amount);
        if (heal > 0) {
          await applyLifeChange(actor, heal);
          lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.ResourceTrigger.HealedBy', { name: foundry.utils.escapeHTML(actor.name), amount: heal, ability: foundry.utils.escapeHTML(name) })}</div>`);
        }
        continue;
      }
      const resource = findResource(actor, trigger.resource);
      if (!resource) continue;
      let points = evaluateTriggerFormula(trigger.amount || '@amount', actor, amount);
      if (trigger.effect === 'spend') points = Math.min(points, resource.value);
      // refundMana (Kinetiker): the points of a spell attack pay the Mana the spell cost first - that much Mana
      // comes back, the resource only gets what is left.
      if (trigger.refundMana && trigger.effect === 'gain' && context.manaPaid > 0 && points > 0) {
        const mana = actor.system.mana;
        const refunded = gainedMana(actor, Math.max(0, Math.min(points, context.manaPaid, mana.max - mana.value)));
        if (refunded > 0) {
          await actor.update({ 'system.mana.value': mana.value + refunded });
          points -= refunded;
          lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.ResourceTrigger.ManaRefunded', { name: foundry.utils.escapeHTML(actor.name), amount: refunded, resource: foundry.utils.escapeHTML(resource.name), ability: foundry.utils.escapeHTML(name) })}</div>`);
        }
      }
      if (points <= 0) continue;
      const result = await changeResource(actor, trigger.resource, trigger.effect === 'spend' ? -points : points);
      if (!result) continue;
      const moved = Math.abs(result.to - result.from);
      if (!moved) continue;
      lines.push(`<div class="sksk-roll-line">${game.i18n.format(trigger.effect === 'spend' ? 'SKSK.ResourceTrigger.Spent' : 'SKSK.ResourceTrigger.Gained',
        { name: foundry.utils.escapeHTML(actor.name), resource: foundry.utils.escapeHTML(result.name), amount: moved, ability: foundry.utils.escapeHTML(name) })}</div>`);
      const heal = evaluateTriggerFormula(trigger.heal, actor, moved);
      if (heal > 0) {
        await applyLifeChange(actor, heal);
        lines.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.ResourceTrigger.Healed', { name: foundry.utils.escapeHTML(actor.name), amount: heal })}</div>`);
      }
    }
  }
  return lines;
}

/**
 * Like runResourceTriggers, but for an actor the current user may not change the work goes to the
 * active GM (helpers/gmRelay.mjs) - the chat then gets no line for it.
 * @param {Actor|null} actor
 * @param {"kill"|"damageTaken"|"weaponDamageDealt"|"damageDealt"|"attackRoll"} event
 * @param {number} amount
 * @param {{defender?: Actor|null, schools?: string[], kinds?: string[], manaPaid?: number}} [context]   See runResourceTriggers.
 * @return {Promise<string[]>}
 */
export async function triggerResources(actor, event, amount, context = {}) {
  if (!actor || !(amount > 0 || event === 'deathNearby')) return [];
  if (actor.isOwner) return runResourceTriggers(actor, event, amount, context);
  if (findResourceTriggers(actor, event).length) {
    requestGmAction('resourceTriggers', { actorUuid: actor.uuid, event, amount, defenderUuid: context.defender?.uuid ?? '', schools: context.schools ?? [], kinds: context.kinds ?? [], manaPaid: context.manaPaid ?? 0, noEnemyGain: !!context.noEnemyGain, distance: context.distance ?? null });
  }
  return [];
}

registerGmRelayAction('resourceTriggers', async (data) => {
  const actor = await fromUuid(data.actorUuid);
  if (!actor) return;
  const defender = data.defenderUuid ? await fromUuid(data.defenderUuid) : null;
  const lines = await runResourceTriggers(actor, data.event, data.amount, { defender: defender?.actor ?? defender, schools: data.schools ?? [], kinds: data.kinds ?? [], manaPaid: data.manaPaid ?? 0, noEnemyGain: !!data.noEnemyGain, distance: data.distance ?? undefined });
  if (lines.length) {
    await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<div class="sksk-chat-card sksk-action-card">${lines.join('')}</div>` });
  }
});

/* -------------------------------------------- */
/*  Deaths nearby                               */
/* -------------------------------------------- */

/** The distance (m) between two tokens of one scene; from their documents if the scene is not on the canvas. */
function deathDistance(dead, other) {
  if (dead.object && other.object) return measureTokenDistance(dead.object, other.object);
  const grid = dead.parent.grid;
  const center = token => ({ x: token.x + (token.width * grid.size) / 2, y: token.y + (token.height * grid.size) / 2 });
  const [a, b] = [center(dead), center(other)];
  return (Math.hypot(a.x - b.x, a.y - b.y) / grid.size) * grid.distance;
}

/**
 * A creature died: run the "deathNearby" triggers of every other creature on its scene.
 * @param {Actor} dead
 * @return {Promise<void>}
 */
async function runDeathNearbyTriggers(dead) {
  // The GM may look at another scene: then the token on the active one.
  const token = dead.token ?? dead.getActiveTokens()[0]?.document ?? game.scenes.active?.tokens.find(entry => entry.actorId === dead.id);
  if (!token?.parent) return;
  const amount = attributeModifierSum(dead.system.attributes);
  const seen = new Set([dead]);
  for (const other of token.parent.tokens) {
    const actor = other.actor;
    if (other === token || !actor || seen.has(actor) || !findResourceTriggers(actor, 'deathNearby').length) continue;
    seen.add(actor);
    if (isDeadCreature(actor.system, [...actor.statuses])) continue;
    const lines = await runResourceTriggers(actor, 'deathNearby', amount, { defender: dead, distance: deathDistance(token, other) });
    if (lines.length) {
      await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<div class="sksk-chat-card sksk-action-card">${lines.join('')}</div>` });
    }
  }
}

/** Every death counts, however the Life was lost: noted before the update, run by the active GM after it. */
export function registerDeathTriggerHooks() {
  const touchesLife = changes => ['system.life.value', 'system.negativeLife.value'].some(path => foundry.utils.hasProperty(changes, path));
  Hooks.on('preUpdateActor', (actor, changes, options) => {
    if (!touchesLife(changes)) return;
    options.skskWasDead = isDeadCreature(actor.system);
    options.skskWasDown = actor.system.life?.value === 0;
  });
  Hooks.on('updateActor', (actor, changes, options) => {
    if (game.user.id !== game.users.activeGM?.id || !touchesLife(changes)) return;
    const died = options.skskWasDead === false && isDeadCreature(actor.system);
    // Whoever loses consciousness lets go of the creatures it swallowed (a death does so too).
    if (!died && options.skskWasDown === false && actor.system.life.value === 0) releaseDevoured(actor);
    if (!died) return;
    runDeathNearbyTriggers(actor);
    onActorDied(actor);
  });
}
