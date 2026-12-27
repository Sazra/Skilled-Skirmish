/**
 * Ressourcen-Definitionen: frequently used custom resources (Leere, Glaube,
 * Yin/Yang, ...) are defined once in the world setting "resourceDefinitions"
 * (apps/resources-config.mjs) and granted by Class/Species/Talent items
 * (system.grantedResources). The actor then carries one entry in its
 * customResources list per granted definition, marked with definitionId:
 * name, abbreviation and maximum come live from the definition (see
 * applyResourceDefinitions), only the current value (and the recovery
 * bookkeeping) is stored on the actor.
 *
 * A definition: {id, name, abbreviation, description, startValue, startFull, maxFormula,
 * recovery: [{mode, interval, direction, amountFormula}], fpExchange: {enabled, skill, rate}}.
 * - fpExchange: whether the resource can be exchanged for FP of a skill during a long rest, and at
 *   how many FP per point (helpers/resourceExchange.mjs).
 * - decayMinutes: > 0 = the whole value is lost this many minutes (world time) after the resource last increased
 *   (Instabile Essenz: 1). Read lazily (applyResourceDefinitions) and written away on a time change
 *   (removeDecayedResources); the increase time is recorded by decayGainHook (preUpdateActor).
 * - halfLifeMinutes: > 0 = the value halves (rounded down) every this many minutes of world time (Blutpool: 720). The
 *   progress is kept per entry (decayProgress); a Pause of the owner counts that long once more, unless the actor has
 *   system.noPauseDecayAcceleration (Vampire). See applyHalfLifeDecay.
 * - maxFormula: like the charge formulas of abilities ("L" = level,
 *   "@attributes.con.mod", "@skills.<skill>", floor()/min()/...); blank = no
 *   maximum.
 * - recovery: when and how the value changes by itself. mode "turnStart" (the
 *   owner's Combat turn), "turnEnd" (when the owner's Combat turn ends), "segments" (every `interval` Abschnitte of a
 *   Pause), "day" (change of day - Calendaria; without it after an
 *   Anpassungspause), "time" (every `interval` minutes of world time, only while an effect named `requires` is on the
 *   actor, if given; "@manaRegen" in the amount is the passive Mana regeneration - Sturm der See). direction "increase"/"decrease" by the amount, or "set"
 *   the value to it. Mode "genesung": once after a Genesungspause (Heldenhaftigkeit).
 *
 * - perPoint: effects every point of the resource has, [{key, type, phase,
 *   value}] like the Changes of an Active Effect: "@value" in the value stands
 *   for the current amount of this resource. Kept as one Active Effect on the
 *   actor (flag resourceDefinitionId) per resource (see syncResourceEffects).
 *   Derived targets (system.life.max, ...) need phase "final". "custom" is applied as "add": Foundry resets a field to
 *   its initial value when a custom change leaves it as it was (e.g. 0 points).
 *
 * Every defined abbreviation is always part of an actor's roll data
 * ("@leere", 0 when the actor has none), so formulas never break.
 */

import { isAbilityAvailable } from './abilityChoice.mjs';

export const RESOURCE_RECOVERY_MODES = ['turnStart', 'turnEnd', 'segments', 'day', 'genesung', 'time'];
export const RESOURCE_RECOVERY_DIRECTIONS = ['increase', 'decrease', 'set'];
export const RESOURCE_EFFECT_TYPES = ['add', 'multiply', 'override', 'upgrade', 'downgrade', 'custom'];
export const RESOURCE_EFFECT_PHASES = ['initial', 'final'];

/** The flag marking the Active Effect that carries a resource's per-point effects. */
const EFFECT_FLAG = 'resourceDefinitionId';

/** The item types that can grant resources. */
export const RESOURCE_GRANTING_TYPES = ['class', 'species', 'talent', 'bloodline'];

/**
 * The world's resource definitions.
 * @return {object[]}
 */
export function getResourceDefinitions() {
  try {
    return (game.settings.get('sksk', 'resourceDefinitions') ?? []).filter(def => def?.id);
  } catch (error) {
    return [];
  }
}

/**
 * @param {string} id
 * @return {object|null}
 */
export function getResourceDefinition(id) {
  return getResourceDefinitions().find(def => def.id === id) ?? null;
}

/**
 * The roll-data key of an abbreviation ("Leere" -> "leere").
 * @param {string} abbreviation
 * @return {string}
 */
export function resourceRollKey(abbreviation) {
  return String(abbreviation ?? '').trim().toLowerCase();
}

/**
 * Evaluate a resource formula for an actor (signed - unlike the charge
 * formulas - and rounded down).
 * @param {string} formula
 * @param {Actor} actor
 * @return {number}   0 for a blank/invalid formula.
 */
export function evaluateResourceFormula(formula, actor, extra = null) {
  const text = String(formula ?? '').trim();
  if (!text) return 0;
  try {
    const expression = text.replace(/\bL\b/g, '@lvl').replace(/\^/g, '**');
    const data = extra ? { ...actor.getRollData(), ...extra } : actor.getRollData();
    const total = new Roll(expression, data).evaluateSync({ strict: false }).total;
    return Number.isFinite(total) ? Math.floor(total) : 0;
  } catch (error) {
    return 0;
  }
}

/**
 * Called while an actor's data is derived: give every definition-bound
 * resource entry its name, abbreviation, description and maximum from the
 * definition.
 * @param {object} system   The actor's system data.
 */
export function applyResourceDefinitions(system) {
  const actor = system.parent;
  const entries = system.customResources ?? [];
  if (!actor || !entries.some(entry => entry.definitionId)) return;
  const definitions = getResourceDefinitions();
  // Names/abbreviations first: the maximum formulas may use them.
  for (const entry of entries) {
    if (!entry.definitionId) continue;
    const def = definitions.find(candidate => candidate.id === entry.definitionId);
    if (!def) continue;
    entry.name = def.name;
    entry.abbreviation = def.abbreviation;
    entry.description = def.description ?? '';
    entry.fpExchange = {
      enabled: !!def.fpExchange?.enabled, skill: def.fpExchange?.skill ?? '', rate: Math.max(0, Number(def.fpExchange?.rate) || 0),
    };
  }
  for (const entry of entries) {
    if (!entry.definitionId) continue;
    const def = definitions.find(candidate => candidate.id === entry.definitionId);
    if (!def) continue;
    entry.max = Math.max(0, evaluateResourceFormula(def.maxFormula, actor));
    // Held (Schicksal eines Helden): twice as many heroic points.
    if (def.abbreviation === 'HP') entry.max = Math.round(entry.max * (system.heroPointMaxMultiplier ?? 1));
    // A decaying resource (Instabile Essenz) reads 0 once its time is up.
    if (isResourceDecayed(entry, def)) entry.value = 0;
  }
}

/**
 * Whether a decaying resource's time is up (its value is lost).
 * @param {{value: number, lastGainTime?: number}} entry
 * @param {object} def
 * @return {boolean}
 */
function isResourceDecayed(entry, def) {
  const minutes = Number(def?.decayMinutes) || 0;
  if (minutes <= 0 || !(entry.value > 0)) return false;
  return (game.time.worldTime - (entry.lastGainTime ?? 0)) >= minutes * 60;
}

/**
 * preUpdateActor: record the time of every increase of a decaying resource (whichever way it came about), so the
 * decay clock restarts.
 * @param {Actor} actor
 * @param {object} changes
 */
export function recordResourceGains(actor, changes) {
  const next = foundry.utils.getProperty(changes, 'system.customResources');
  if (!Array.isArray(next) || !next.length) return;
  const before = actor._source.system.customResources ?? [];
  for (const [index, entry] of next.entries()) {
    const def = entry?.definitionId ? getResourceDefinition(entry.definitionId) : null;
    // A resource with a half-life starts a fresh period when it rises from nothing.
    if (def && Number(def.halfLifeMinutes) > 0 && (entry.value ?? 0) > 0 && !((before[index]?.value ?? 0) > 0)) entry.decayProgress = 0;
    if (!def || !(Number(def.decayMinutes) > 0)) continue;
    const old = before[index];
    if ((entry.value ?? 0) > (old?.value ?? 0)) entry.lastGainTime = game.time.worldTime;
  }
}

/**
 * Let time pass for the actor's resources with a half-life: every full half-life halves the value (rounded down).
 * @param {Actor} actor
 * @param {number} seconds
 * @return {Promise<boolean>}   Whether anything changed.
 */
export async function applyHalfLifeDecay(actor, seconds) {
  if (!(seconds > 0)) return false;
  const source = actor._source.system.customResources ?? [];
  const resources = foundry.utils.deepClone(source);
  let changed = false;
  for (const entry of resources) {
    const def = entry.definitionId ? getResourceDefinition(entry.definitionId) : null;
    const half = (Number(def?.halfLifeMinutes) || 0) * 60;
    if (!(half > 0) || !(entry.value > 0)) continue;
    let progress = (entry.decayProgress ?? 0) + seconds;
    const steps = Math.floor(progress / half);
    progress -= steps * half;
    let value = entry.value;
    if (steps > 0) value = Math.floor(value / 2 ** Math.min(steps, 60));
    if (value <= 0) { value = 0; progress = 0; }
    if (value !== entry.value || progress !== (entry.decayProgress ?? 0)) {
      entry.value = value;
      entry.decayProgress = progress;
      changed = true;
    }
  }
  if (changed) await actor.update({ 'system.customResources': resources });
  return changed;
}

/**
 * On a change of the world time (GM): let it pass for every actor's resources with a half-life.
 * @param {number} seconds
 * @return {Promise<void>}
 */
async function decayHalfLifeResources(seconds) {
  if (!(seconds > 0) || !getResourceDefinitions().some(def => Number(def.halfLifeMinutes) > 0)) return;
  const actors = new Set(game.actors.contents);
  for (const token of canvas.scene?.tokens ?? []) if (token.actor) actors.add(token.actor);
  for (const actor of actors) await applyHalfLifeDecay(actor, seconds);
}

/**
 * On a change of the world time (GM): write the lost value of decayed resources into the actors.
 * @return {Promise<void>}
 */
export async function removeDecayedResources() {
  const definitions = getResourceDefinitions().filter(def => Number(def.decayMinutes) > 0);
  if (!definitions.length) return;
  const actors = new Set(game.actors.contents);
  for (const token of canvas.scene?.tokens ?? []) if (token.actor) actors.add(token.actor);
  for (const actor of actors) {
    const source = actor._source.system.customResources ?? [];
    const decayed = source.some(entry => {
      const def = entry.definitionId ? definitions.find(candidate => candidate.id === entry.definitionId) : null;
      return def && isResourceDecayed(entry, def);
    });
    if (!decayed) continue;
    const resources = foundry.utils.deepClone(source);
    for (const entry of resources) {
      const def = entry.definitionId ? definitions.find(candidate => candidate.id === entry.definitionId) : null;
      if (def && isResourceDecayed(entry, def)) entry.value = 0;
    }
    await actor.update({ 'system.customResources': resources });
  }
}

/**
 * The definitions the actor's Class/Species/Talent/Blutlinie items grant: those of the whole item, and those of
 * its single abilities that count (an option once chosen, a Class ability once unlocked - so a
 * school's resource depends on the chosen school).
 * @param {Actor} actor
 * @return {Set<string>}
 */
export function getGrantedDefinitionIds(actor) {
  const ids = new Set();
  for (const item of actor.items) {
    if (!RESOURCE_GRANTING_TYPES.includes(item.type)) continue;
    for (const id of item.system.grantedResources ?? []) {
      if (getResourceDefinition(id)) ids.add(id);
    }
    if (item.type === 'talent') continue;
    (item.system.abilities ?? []).forEach((entry, index) => {
      if (!entry.grantedResources?.length || !isAbilityAvailable(actor, item, index)) return;
      for (const id of entry.grantedResources) {
        if (getResourceDefinition(id)) ids.add(id);
      }
    });
  }
  return ids;
}

/**
 * The Active Effect changes of a definition's per-point effects, with
 * "@value" replaced by the resource's own roll-data name.
 * @param {object} def
 * @return {Array<{key: string, type: string, phase: string, priority: null, value: string}>}
 */
export function buildResourceEffectChanges(def) {
  const rollKey = resourceRollKey(def.abbreviation);
  if (!rollKey) return [];
  return (def.perPoint ?? [])
    .filter(rule => String(rule.key ?? '').trim())
    .map(rule => ({
      key: String(rule.key).trim(),
      type: RESOURCE_EFFECT_TYPES.includes(rule.type) && rule.type !== 'custom' ? rule.type : 'add',
      phase: RESOURCE_EFFECT_PHASES.includes(rule.phase) ? rule.phase : 'initial',
      priority: null,
      // "@value" = this resource; "L" = the level (effects know it as @lvl).
      value: String(rule.value ?? '').replace(/@value\b/g, `@${rollKey}`).replace(/\bL\b/g, '@lvl'),
    }));
}

/**
 * Keep one Active Effect on the actor per granted resource that has per-point
 * effects (and none for the others): created, updated to the definition's
 * current changes, or removed.
 * @param {Actor} actor
 * @return {Promise<boolean>}   Whether an effect was created, changed or removed.
 */
export async function syncResourceEffects(actor) {
  const wanted = new Map();
  for (const entry of actor._source.system.customResources ?? []) {
    const def = entry.definitionId ? getResourceDefinition(entry.definitionId) : null;
    if (!def) continue;
    const changes = buildResourceEffectChanges(def);
    if (changes.length) wanted.set(def.id, { def, changes });
  }

  const simplify = changes => JSON.stringify((changes ?? []).map(({ key, type, phase, value }) => ({ key, type, phase, value })));
  const remove = [];
  const update = [];
  const seen = new Set();
  for (const effect of actor.effects) {
    const id = effect.getFlag('sksk', EFFECT_FLAG);
    if (!id) continue;
    const target = wanted.get(id);
    if (!target || seen.has(id)) {
      remove.push(effect.id);
      continue;
    }
    seen.add(id);
    if (effect.name !== target.def.name || simplify(effect.system?.changes) !== simplify(target.changes)) {
      update.push({ _id: effect.id, name: target.def.name, 'system.changes': target.changes });
    }
  }
  const create = [...wanted.values()].filter(({ def }) => !seen.has(def.id)).map(({ def, changes }) => ({
    name: def.name, img: 'icons/svg/aura.svg', type: 'base', disabled: false, transfer: false,
    description: def.description ?? '', flags: { sksk: { [EFFECT_FLAG]: def.id } }, system: { changes },
  }));

  if (remove.length) await actor.deleteEmbeddedDocuments('ActiveEffect', remove);
  if (update.length) await actor.updateEmbeddedDocuments('ActiveEffect', update);
  if (create.length) await actor.createEmbeddedDocuments('ActiveEffect', create);
  return !!(remove.length || update.length || create.length);
}

/**
 * Make the actor's definition-bound resource entries match what its items
 * grant: add the missing ones (with the definition's start value), remove
 * those no longer granted. Writes only if something changed.
 * @param {Actor} actor
 * @return {Promise<boolean>}   Whether the actor was changed.
 */
export function syncGrantedResources(actor) {
  // Several items added at once fire several syncs together: one after the other, so none makes a second effect.
  const run = (syncQueue.get(actor) ?? Promise.resolve()).catch(() => {}).then(() => syncActorResources(actor));
  syncQueue.set(actor, run);
  return run;
}

const syncQueue = new WeakMap();

/** @param {Actor} actor  @return {Promise<boolean>} */
async function syncActorResources(actor) {
  if (!actor?.isOwner || !actor.system?.customResources) return false;
  const desired = getGrantedDefinitionIds(actor);
  const resources = foundry.utils.deepClone(actor._source.system.customResources ?? []);
  let changed = false;

  for (let index = resources.length - 1; index >= 0; index--) {
    const id = resources[index].definitionId;
    if (id && !desired.has(id)) {
      resources.splice(index, 1);
      changed = true;
    }
  }
  const present = new Set(resources.map(entry => entry.definitionId).filter(Boolean));
  for (const id of desired) {
    if (present.has(id)) continue;
    const def = getResourceDefinition(id);
    resources.push({
      name: def.name, abbreviation: def.abbreviation, definitionId: id,
      // startFull: the actor starts at the maximum (the formula evaluated at the moment of the grant).
      value: def.startFull ? Math.max(0, evaluateResourceFormula(def.maxFormula, actor)) : Math.max(0, Math.floor(Number(def.startValue) || 0)), max: 0,
    });
    changed = true;
  }
  if (changed) await actor.update({ 'system.customResources': resources });
  // The per-point effects of the (now) granted resources.
  const effectsChanged = await syncResourceEffects(actor);
  return changed || effectsChanged;
}

/**
 * Sync every world actor the current user may change.
 * @return {Promise<void>}
 */
export async function syncAllActors() {
  for (const actor of game.actors) {
    try {
      await syncGrantedResources(actor);
    } catch (error) {
      console.error('SKSK | Could not sync the resources of', actor.name, error);
    }
  }
}

/**
 * Apply the recovery rules of the given event to the actor's resources.
 * @param {Actor} actor
 * @param {{mode: "turnStart"|"rest"|"day", segments?: number, isBreak?: boolean, tier?: string|null,
 *   calendariaActive?: boolean, days?: number}} event
 * @return {Promise<string[]>}   Chat lines for the resources that changed.
 */
export async function recoverResources(actor, event) {
  const prepared = actor.system?.customResources ?? [];
  if (!prepared.some(entry => entry.definitionId)) return [];
  const resources = foundry.utils.deepClone(actor._source.system.customResources ?? []);
  const lines = [];
  let changed = false;

  resources.forEach((entry, index) => {
    const def = entry.definitionId ? getResourceDefinition(entry.definitionId) : null;
    if (!def?.recovery?.length) return;
    const max = prepared[index]?.max ?? 0;
    const before = entry.value ?? 0;
    let value = before;
    const carry = [...(entry.recoveryCarry ?? [])];

    const apply = (rule, times) => {
      if (times <= 0) return;
      const amount = evaluateResourceFormula(rule.amountFormula, actor, event.rollData);
      if (rule.direction === 'set') value = amount;
      else value += (rule.direction === 'decrease' ? -1 : 1) * amount * times;
    };

    def.recovery.forEach((rule, ruleIndex) => {
      if (event.mode === 'turnStart' && rule.mode === 'turnStart') apply(rule, 1);
      else if (event.mode === 'turnEnd' && rule.mode === 'turnEnd') apply(rule, 1);
      else if (event.mode === 'time' && rule.mode === 'time') {
        if (rule.requires && !hasNamedEffect(actor, rule.requires)) return;
        const interval = Math.max(1, rule.interval ?? 1) * 60;
        const total = (carry[ruleIndex] ?? 0) + (event.seconds ?? 0);
        const times = Math.floor(total / interval);
        carry[ruleIndex] = total - times * interval;
        apply(rule, times);
      }
      else if (event.mode === 'day' && rule.mode === 'day') apply(rule, rule.direction === 'set' ? 1 : (event.days ?? 1));
      else if (event.mode === 'rest') {
        if (rule.mode === 'segments' && event.isBreak) {
          const interval = Math.max(1, rule.interval ?? 1);
          const total = (carry[ruleIndex] ?? 0) + (event.segments ?? 0);
          const times = Math.floor(total / interval);
          carry[ruleIndex] = total - times * interval;
          apply(rule, times);
        } else if (rule.mode === 'genesung' && event.tier === 'genesung') {
          apply(rule, 1);
        } else if (rule.mode === 'day' && !event.calendariaActive && (event.tier === 'anpassung' || event.tier === 'genesung')) {
          apply(rule, 1);
        }
      }
    });

    value = Math.max(0, max > 0 ? Math.min(max, value) : value);
    const carryChanged = JSON.stringify(Array.from(carry, number => number ?? 0)) !== JSON.stringify(entry.recoveryCarry ?? []);
    if (value === before && !carryChanged) return;
    entry.value = value;
    entry.recoveryCarry = Array.from(carry, number => number ?? 0);
    changed = true;
    if (value !== before) {
      lines.push(game.i18n.format('SKSK.Resource.Definition.Recovered', { name: def.name, from: before, to: value }));
    }
  });

  if (changed) await actor.update({ 'system.customResources': resources });
  return lines;
}

const hasNamedEffect = (actor, name) => [...(actor.allApplicableEffects?.() ?? actor.effects)].some(effect => !effect.disabled && effect.name === name);

/** World time passed: the "time" recoveries of every actor (the ones of unlinked tokens of the open scene too). */
async function recoverTimeResources(seconds) {
  const { computePassiveManaRegenPerSegment } = await import('./rest.mjs');
  const actors = [...game.actors];
  for (const token of canvas?.scene?.tokens ?? []) if (!token.actorLink && token.actor) actors.push(token.actor);
  for (const actor of actors) {
    const due = (actor.system?.customResources ?? []).some(entry => entry.definitionId
      && getResourceDefinition(entry.definitionId)?.recovery?.some(rule => rule.mode === 'time'));
    if (!due) continue;
    const rollData = { manaRegen: Math.max(0, computePassiveManaRegenPerSegment(actor)) };
    const lines = await recoverResources(actor, { mode: 'time', seconds, rollData });
    if (lines.length) {
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }), whisper: ChatMessage.getWhisperRecipients('GM'),
        content: `<div class="sksk-chat-card sksk-action-card">${lines.map(line => `<div class="sksk-roll-line">${line}</div>`).join('')}</div>`,
      });
    }
  }
}

/**
 * Hooks keeping the granted resources in sync: an owned Class/Species/Talent
 * is added, removed or has its list of granted resources changed, the world
 * setting changes, or the world is opened. Each change is written by the
 * client that made it (items) or the active GM (setting, world start).
 */
export function registerResourceHooks() {
  const syncOwner = (item, userId) => {
    if (userId !== game.user.id) return;
    const actor = item.parent;
    if (actor?.documentName !== 'Actor' || !RESOURCE_GRANTING_TYPES.includes(item.type)) return;
    syncGrantedResources(actor);
  };
  Hooks.on('createItem', (item, options, userId) => syncOwner(item, userId));
  Hooks.on('deleteItem', (item, options, userId) => syncOwner(item, userId));
  Hooks.on('updateItem', (item, changes, options, userId) => {
    // The abilities too: an option was chosen/taken back, an ability's own grants changed. A Blutlinie's abilities count
    // from 20% share.
    if (['system.grantedResources', 'system.abilities', 'system.share'].some(path => foundry.utils.hasProperty(changes, path))) syncOwner(item, userId);
  });
  // A Class ability unlocks with the level.
  Hooks.on('updateActor', (actor, changes, options, userId) => {
    if (userId !== game.user.id || !foundry.utils.hasProperty(changes, 'system.resources.level.value')) return;
    syncGrantedResources(actor);
  });

  // Decaying resources (decayMinutes): note every increase, and write the lost value away as the time passes.
  Hooks.on('preUpdateActor', (actor, changes) => recordResourceGains(actor, changes));
  Hooks.on('updateWorldTime', (worldTime, dt) => {
    if (game.user.id !== game.users.activeGM?.id) return;
    removeDecayedResources();
    decayHalfLifeResources(dt);
    if (dt > 0) recoverTimeResources(dt);
  });

  // Called from the 'ready' hook, so the world is open already.
  if (game.user.id === game.users.activeGM?.id) syncAllActors();
}

/**
 * The definitions changed (apps/resources-config.mjs): the active GM syncs
 * all actors, everyone re-prepares and re-renders theirs.
 * @return {Promise<void>}
 */
export async function onResourceDefinitionsChanged() {
  if (game.user.id === game.users.activeGM?.id) await syncAllActors();
  for (const actor of game.actors) {
    try {
      actor.reset();
      if (actor.sheet?.rendered) actor.sheet.render();
    } catch (error) {
      console.warn('SKSK | Could not refresh', actor.name, error);
    }
  }
}
