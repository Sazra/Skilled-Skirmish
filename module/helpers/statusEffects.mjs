import { handleTimeTurnStart, queueForCage } from './timeSpells.mjs';
import { offerChainSaves, handleDetectionTurnStart } from './lightSpells.mjs';
import { toxicityOnHeal, handleToxicityTurnStart, handleBurningBloodTurnStart, expireDraconicLock } from './bloodSpells.mjs';
import { cappedMana, adjustHealing, gainedMana, manaCostWith, isManaBlocked } from './deathRules.mjs';
import { postActionChatCard } from './actions.mjs';
import { checkSpellLinks } from './spellLinks.mjs';
import { techniqueCooldownStart } from './techniqueCooldown.mjs';
import { onTechniqueExpired, handleTechniqueTurnEnd } from './techniqueActions.mjs';
import { formatRollCardHeading } from './rollCard.mjs';
import { lifeAfterDamage, wouldReachZeroLife } from './lifeSaveRules.mjs';
import { getClassAbilityLevels, actorHasAdvancedClass } from './abilities.mjs';
import { getActorSkillLevel } from './skills.mjs';
import { applyHolyAura } from './holyAura.mjs';
import { handlePendingSpellTurnStart } from './spell-rolls.mjs';
import { handleChannelTurnStart, cancelChannel } from './channel.mjs';
import { handleBarrierTurnStart } from './barrier.mjs';
import { handleSongTurnStart } from './songs.mjs';
import { computePassiveManaRegenPerSegment } from './rest.mjs';
import { handlePathAbilityTurnStart } from './soulPathRolls.mjs';
import { handleAbilityTurnStart } from './abilityRolls.mjs';
import { handleShapeTurnStart } from './shapeshift.mjs';
import { gainFromTornWounds, handleTurnRegeneration } from './bloodAbilities.mjs';
import { recoverResources } from './resourceDefinitions.mjs';
import {
  resolveCheckSuccess, wrapCriticalBlock, chooseGenericRollMode, evaluateD20WithMode,
} from './criticalRolls.mjs';
import { grantSkillUsageFp, formatSkillFpGrantLine } from './skillFp.mjs';
import { computeLehrenTargetBonus } from './lehren.mjs';
import { recommendSaveMode, saveScore, getRollScore, statusSaveScore, automaticRollMode } from './rollRecommendation.mjs';
import { registerPendingSaveKind, offerPendingSave, clearPendingSaves, settlePendingSaves } from './pendingSaves.mjs';
import { applyElementalDefense } from './defense.mjs';
import { escalateStacks } from './specialRules.mjs';
import { turnAuraSections, resetAuraBoosts } from './turnAura.mjs';
import { handleZoneTurnStart } from './zones.mjs';
import { handleOngoingTurn } from './ongoing.mjs';
import { handleAreaTurn, handleAreaRounds } from './spellArea.mjs';
import { handleBallTurns } from './stormSpells.mjs';
import { handleDriftingAreas } from './chaosAreas.mjs';
import { handlePlaneTurn, handleEmbeddedTurnStart } from './spaceSpells.mjs';
import { offerLifeSaveAbility } from './lifeSave.mjs';
import { computeRollAuraMalus } from './rollAura.mjs';
import { handleInspirationAuraTurnStart } from './inspirationAura.mjs';
import { handleHuntCallTurnStart } from './beastAbilities.mjs';
import { handleAttackStackTurnStart } from './attackStack.mjs';
import { handleHoldDamageTurnStart } from './holdDamage.mjs';
import { rescueFailedSave } from './saveRescue.mjs';
import { handleDevouredTurnStart, releaseDevoured } from './devour.mjs';
import { reviveDead } from './deathAbilities.mjs';
import { sendSpellEvent } from './spellEvents.mjs';
import { choiceMana } from './martialRules.mjs';
import {
  getElementalLightStatusRollBonus, getElementalLifeChargeHeal, getElementalNatureManaGen,
} from './elementalChargeEffects.mjs';

/**
 * Movement types (CONFIG.SKSK.movementTypes) Dazed does NOT reduce.
 */
const DAZED_EXEMPT_MOVEMENT_TYPES = ['hovering'];

/**
 * Attributes whose checks Dazed applies a malus to.
 */
const DAZED_MALUS_ATTRIBUTES = ['str', 'dex', 'con', 'app'];

/**
 * A custom (GM-added) status effect's optional flat-per-stack modifier
 * fields, and the actual actor schema path each targets via a real
 * ActiveEffect change (see buildStatModifierChanges) - the "Reductions/
 * increases of max Life, max Mana, AP, RP, AC and MR can be user-defined"
 * requirement. Predefined effects manage their own consequences elsewhere
 * and never carry these.
 */
const CUSTOM_STAT_MODIFIER_FIELDS = {
  lifeBonus: 'system.life.bonus',
  manaBonus: 'system.mana.bonus',
  apBonus: 'system.actionPoints.bonus',
  rpBonus: 'system.reactionPoints.bonus',
  acBonus: 'system.customArmorClassBonus',
  mrBonus: 'system.customMagicResistanceBonus',
};

/**
 * A custom status effect's optional Base-/Spezial-/Modifikator-tier
 * attribute bonus row lists (see apps/status-effects-config.mjs,
 * data/actor-base.mjs's attributeBonuses schema), and which per-attribute
 * suffix each targets via a real ActiveEffect change - same convention as
 * CUSTOM_STAT_MODIFIER_FIELDS above, except each field is an array of
 * { attribute, bonus } rows (one change per non-zero row) rather than a
 * single flat number.
 */
const CUSTOM_ATTRIBUTE_BONUS_FIELDS = {
  baseAttributeBonuses: 'base',
  specialAttributeBonuses: 'special',
  modifierAttributeBonuses: 'modifier',
};

/**
 * A custom (GM-added) status effect's optional flat-per-stack turn-start
 * tick fields - the "damage/healing, or Mana regeneration/loss, at the
 * start of the turn" requirement for custom status effects (see
 * handleCustomTurnStart). Unlike CUSTOM_STAT_MODIFIER_FIELDS above (a
 * standing Active Effect change applied for as long as the status is
 * active), these fire once per combat turn start instead. Predefined
 * effects manage their own consequences elsewhere and never carry these.
 */
export const CUSTOM_TURN_START_FIELDS = ['lifeChangePerStack', 'manaChangePerStack'];

/**
 * The world's full list of status effect definitions - the predefined,
 * mechanically-automated ones (seeded by ensurePredefinedStatusEffects,
 * each {id, predefined: true, name, img, description}) plus any GM-added
 * custom ones (flavor-only, no automated mechanics).
 * @return {Array<{id: string, predefined: boolean, name: string, img: string, description: string}>}
 */
export function getStatusEffectDefinitions() {
  return game.settings.get('sksk', 'statusEffects') ?? [];
}

/**
 * Seed the "statusEffects" world setting with any of
 * CONFIG.SKSK.predefinedStatusEffects not already present (matched by id),
 * then re-sync name/description on every predefined entry the GM hasn't
 * customized (see the "customized" flag below) to the current locale's
 * translation - keeps a world's predefined names/descriptions correctly
 * localized as translations are added/changed, without ever overwriting an
 * intentional GM rename (see status-effects-config.mjs#onSubmit, the only
 * place "customized" is ever set true). Safe to call every "ready" hook.
 * Callers must await this before reading the setting again (e.g.
 * registerConfigStatusEffects below) - the write is a real round-trip.
 * @return {Promise<void>}
 */
export async function ensurePredefinedStatusEffects() {
  const current = game.settings.get('sksk', 'statusEffects') ?? [];
  const existingIds = new Set(current.map(e => e.id));
  const missing = CONFIG.SKSK.predefinedStatusEffects.filter(def => !existingIds.has(def.id));

  const seeded = missing.map(def => ({
    id: def.id,
    predefined: true,
    customized: false,
    name: game.i18n.localize(def.nameKey),
    img: def.img,
    description: game.i18n.localize(def.descriptionKey),
    ...(def.keyChanges ? { keyChanges: def.keyChanges.map(row => ({ ...row })) } : {}),
  }));

  let changed = seeded.length > 0;
  const refreshed = current.map(entry => {
    if (!entry.predefined || entry.customized) return entry;
    const def = CONFIG.SKSK.predefinedStatusEffects.find(d => d.id === entry.id);
    if (!def) return entry;
    const name = game.i18n.localize(def.nameKey);
    const description = game.i18n.localize(def.descriptionKey);
    if (name === entry.name && description === entry.description) return entry;
    changed = true;
    return { ...entry, name, description };
  });

  if (!changed) return;
  await game.settings.set('sksk', 'statusEffects', [...refreshed, ...seeded]);
}

/**
 * Foundry's own default status effects (CONFIG.statusEffects) that this
 * system drops from the Token HUD: they carry no rules here. Kept on purpose:
 * "dead" (CONFIG.specialStatusEffects.DEFEATED, used by the system) and
 * "fly"/"hover"/"burrow" (Foundry's own vision/movement behaviour - only
 * settable while the actor has the matching speed, see
 * STATUS_MOVEMENT_REQUIREMENTS). "prone" and "blind" are dropped too, but
 * come back as this system's own definitions of the same id (so
 * CONFIG.specialStatusEffects.BLIND keeps working).
 */
/** What the escape from Festgehalten tests, for the Vorteil/Nachteil keys. */
const RESTRAINED_SAVE = Object.freeze({ testAttributes: { str: true }, statuses: ['restrained'] });

const DROPPED_CORE_STATUS_IDS = new Set([
  'unconscious', 'sleep', 'stun', 'prone', 'restrain', 'paralysis', 'blind', 'deaf', 'silence', 'fear',
  'burning', 'frozen', 'shock', 'corrode', 'bleeding', 'disease', 'poison', 'curse', 'regen', 'degen',
  'upgrade', 'downgrade', 'invisible', 'target', 'eye', 'bless', 'fireShield', 'coldShield', 'magicShield',
  'holyShield',
]);

/**
 * Foundry's movement-related special statuses and the movement type
 * (CONFIG.SKSK.movementTypes) whose speed the actor needs to have (> 0)
 * for the status to be settable.
 */
export const STATUS_MOVEMENT_REQUIREMENTS = { fly: 'flying', hover: 'hovering', burrow: 'digging' };

/** The mental status effects: an actor with system.mentalImmunity cannot get them (sksk.mjs preCreateActiveEffect). */
export const MENTAL_STATUSES = Object.freeze(['charmed', 'feared', 'dominated', 'confused', 'madnessShort', 'madnessLong', 'madnessPermanent']);

/**
 * Whether the actor is immune against a status: an Active Effect key system.statusImmunity.<status> above 0. Statuses
 * of the world (not built into the system) have no data field, so their key is looked up in the effects themselves.
 * @param {Actor} actor
 * @param {string} id
 * @return {boolean}
 */
export function isStatusImmune(actor, id) {
  if ((actor.system.statusImmunity?.[id] ?? 0) > 0) return true;
  const key = `system.statusImmunity.${id}`;
  return (actor.appliedEffects ?? []).some(effect => (effect.system?.changes ?? effect.changes ?? [])
    .some(change => change.key === key && Number(change.value) > 0));
}

/**
 * Whether a status cannot be put on the actor at all (mental immunity or immunity against that status) - the
 * preCreateActiveEffect hook refuses it (sksk.mjs), so a chat line must not say it was applied.
 * @param {Actor} actor
 * @param {string} id
 * @return {boolean}
 */
export function isStatusBlocked(actor, id) {
  return (!!actor.system.mentalImmunity && MENTAL_STATUSES.includes(id)) || isStatusImmune(actor, id);
}

/**
 * The stacks at which a status turns into another one: the world's definition first, else the built-in one.
 * @param {string} id
 * @return {{at: number, to: string}|null}
 */
function getEscalation(id) {
  const world = getStatusEffectDefinitions().find(d => d.id === id);
  const builtIn = CONFIG.SKSK.predefinedStatusEffects.find(d => d.id === id);
  const at = Math.floor(Number(world?.escalateAt) || Number(builtIn?.escalateAt) || 0);
  const to = String(world?.escalateTo || builtIn?.escalateTo || '').trim();
  return at > 1 && to && to !== id ? { at, to } : null;
}

/**
 * Draw from the random table of a status (Settings > Status Effects, a table name or UUID) for every new stack.
 * @param {string} reference
 * @param {number} times
 * @return {Promise<void>}
 */
async function drawStatusTable(reference, times) {
  const wanted = String(reference ?? '').trim();
  if (!wanted || times <= 0) return;
  const table = game.tables.getName(wanted) ?? (wanted.includes('.') ? await fromUuid(wanted) : game.tables.get(wanted));
  if (!table) return void ui.notifications.warn(game.i18n.format('SKSK.StatusEffect.NoTable', { table: wanted }));
  try {
    for (let i = 0; i < times; i++) await table.draw();
  } catch (error) {
    // A player may lack the right to draw from the table; the status itself still counts.
    console.warn('sksk | could not draw from the table of a status', error);
  }
}

/**
 * Register every status effect definition into Foundry's own
 * CONFIG.statusEffects (id/name/img only) so they show up as normal
 * toggleable icons on the Token HUD, in addition to this system's own
 * stack-aware handling below. Also drops Foundry's own rule-less default
 * statuses (DROPPED_CORE_STATUS_IDS) - the system's own "prone"/"blind"
 * replace the core ones of the same id. Safe to call every "ready" hook.
 */
export function registerConfigStatusEffects() {
  // CONFIG.statusEffects is a Proxy over an array that is also addressable
  // by status id (Foundry v14) - go through its own id-keyed delete/assign
  // (splice would desync the id lookup).
  for (const id of DROPPED_CORE_STATUS_IDS) {
    if (id in CONFIG.statusEffects) delete CONFIG.statusEffects[id];
  }
  for (const def of getStatusEffectDefinitions()) {
    CONFIG.statusEffects[def.id] = { id: def.id, name: def.name, img: def.img };
  }
}

/**
 * A status effect definition's current display name (GM-editable, so never
 * hardcoded/localized directly outside of the seed step above).
 * @param {string} id
 * @return {string}
 */
export function getStatusEffectName(id) {
  return getStatusEffectDefinitions().find(d => d.id === id)?.name || id;
}

/**
 * The clamped result of applying `delta` to a resource's current value -
 * healing/gain clamps at `max` (never exceeds it); damage/loss only floors
 * at 0, without an upper clamp. A plain clamp(value + delta, 0, max) would
 * be wrong for damage whenever `max` has shrunk below the resource's
 * current value since it was last clamped (e.g. Cauterization/Adrenalin/
 * Schaden am maximalen Leben reducing max Life via an Active Effect, or
 * anything reducing max Mana) - it would incorrectly snap the value up to
 * that lower max as a side effect of unrelated damage, rather than simply
 * reducing it further.
 * @param {number} value
 * @param {number} max
 * @param {number} delta
 * @return {number}
 */
function clampResourceChange(value, max, delta) {
  return delta > 0 ? Math.max(0, Math.min(max, value + delta)) : Math.max(0, value + delta);
}

/**
 * Directly apply a Life change (damage or healing) to system.life.value,
 * clamped via clampResourceChange - every turn-start effect that affects
 * current Life (Poison, Frostbite, Wound, custom Life ticks) goes through
 * this rather than only narrating the amount in chat, as does the
 * Angriffswurf "Apply Damage" button (see helpers/damageApplication.mjs).
 * Damage that would take Life below 0 doesn't just get floored away -
 * whatever's left over once Life hits 0 is drained from
 * system.negativeLife.value instead, regardless of which of the above dealt
 * it. system.negativeLife.value is a REMAINING buffer (like a second Life
 * pool that only kicks in once Life itself is empty) - full (its own max)
 * means still safely clinging on, 0 means truly dead (see
 * helpers/statusEffects.mjs#handleTenacityTurnStart, which reads it the same
 * way, and helpers/damageApplication.mjs#applyDamageFromChat's own death
 * check). Overflow only ever drains whatever Negative Life the actor has
 * right now - it is never refilled to its max first, not even by the hit
 * that takes Life from above 0 down to 0 - see helpers/rest.mjs#applyRest,
 * the only place that ever refills it. Healing never interacts with
 * Negative Life here (Rest already handles healing it directly, on its own
 * tiers).
 * With system.invertedCycle (Zyklus umkehren) damage heals and healing harms - except for a `cost`: Life paid as a price
 * is paid all the same.
 *
 * @param {Actor} actor
 * @param {number} delta   Positive to heal, negative to damage.
 * @param {{cost?: boolean, noBond?: boolean}} [options]   noBond: what a dark bond passes on is not passed on again.
 * @return {Promise<{lifeDelta: number, negativeLifeDelta: number}>} The
 *   amounts actually applied to each (may differ from delta once clamped);
 *   negativeLifeDelta is the (always non-negative) magnitude of NEW damage
 *   absorbed into the Negative Life buffer this call, i.e. positive when
 *   Negative Life worsens.
 */
export async function applyLifeChange(actor, delta, { cost = false, lifeSaveOffered = false, noBond = false } = {}) {
  if (!delta) return { lifeDelta: 0, negativeLifeDelta: 0 };
  // Zeitkäfig: what happens to the creature waits.
  if (!cost && await queueForCage(actor, { kind: 'life', delta })) return { lifeDelta: 0, negativeLifeDelta: 0 };
  if (!cost && isCycleInverted(actor)) delta = -delta;
  // Heilungsreduzierung and Verfall (helpers/deathRules.mjs): every healing passes here.
  if (!cost && delta > 0) {
    const healing = adjustHealing(actor.system, delta);
    if (healing.reducedBy) await postCurseLine(actor, 'HealingReduced', { amount: healing.reducedBy });
    if (healing.harms && healing.amount) {
      await postCurseLine(actor, 'HealingHarms', { amount: healing.amount });
      delta = -healing.amount;
    } else delta = healing.amount;
    // Bluttoxizität: half the healing from stage 2, none at stage 4.
    const toxic = delta > 0 ? getStatusStacks(actor, 'bloodToxicity') : 0;
    if (toxic >= 2) delta = toxic >= 4 ? 0 : Math.floor(delta / 2);
    if (!delta) return { lifeDelta: 0, negativeLifeDelta: 0 };
  }
  // Dem Tod trotzen: whatever damage would take the Life to 0 (poison, Wounds ...) - asked once; an attack's damage was
  // asked about already (helpers/lifeSave.mjs#tryLifeSave).
  // Schutz gegen den Tod: 1 Life stays and the protection is used up.
  const ward = !cost && (actor.system.deathWard ?? 0) > 0 && wouldReachZeroLife(actor.system.life.value, delta);
  if (!cost && !lifeSaveOffered && !ward && !(actor.system.lifeFloor > 0) && wouldReachZeroLife(actor.system.life.value, delta)) {
    await offerLifeSaveAbility(actor);
  }
  const life = actor.system.life;
  let newLifeValue = clampResourceChange(life.value, life.max, delta);
  // Unsterbliche Wut: while system.lifeFloor is above 0 damage cannot take the Life below it (and so no Negative Life is drained).
  // A creature that is already below the floor (at 0) is not protected any more.
  const wantedFloor = delta < 0 ? Math.max(ward ? 1 : 0, Number(actor.system.lifeFloor) || 0) : 0;
  const floor = life.value >= wantedFloor ? wantedFloor : 0;
  if (floor > 0) newLifeValue = lifeAfterDamage(life.value, newLifeValue - life.value, floor);
  const lifeDelta = newLifeValue - life.value;

  const updates = {};
  if (lifeDelta) updates['system.life.value'] = newLifeValue;

  let negativeLifeDelta = 0;
  if (delta < 0 && floor <= 0) {
    const overflow = -delta + lifeDelta; // damage magnitude Life itself couldn't absorb
    if (overflow > 0) {
      const negativeLife = actor.system.negativeLife;
      // Only ever drains whatever Negative Life the actor currently has -
      // never refilled to its max first, whether Life just hit 0 with this
      // very change or was already there.
      const newNegativeLifeValue = Math.max(0, negativeLife.value - overflow);
      negativeLifeDelta = negativeLife.value - newNegativeLifeValue;
      if (newNegativeLifeValue !== negativeLife.value) updates['system.negativeLife.value'] = newNegativeLifeValue;
    }
  }

  if (Object.keys(updates).length) await actor.update(updates);
  if (ward) {
    const used = actor.effects.filter(effect => effect.getFlag('sksk', 'deathWard'));
    if (used.length) await actor.deleteEmbeddedDocuments('ActiveEffect', used.map(effect => effect.id));
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `<div class="sksk-chat-card sksk-action-card"><div class="sksk-roll-line">${game.i18n.format('SKSK.Treatment.WardUsed', { target: foundry.utils.escapeHTML(actor.name) })}</div></div>`,
    });
  }
  // Dunkle Verbindung (helpers/darkSpells.mjs) passes on what really changed.
  if (!noBond && (lifeDelta || negativeLifeDelta)) await sendSpellEvent('lifeChanged', { actor, lifeDelta, negativeLifeDelta });
  if (!cost && lifeDelta > 0) await toxicityOnHeal(actor);
  return { lifeDelta, negativeLifeDelta };
}

/** A short note that a curse changed something (helpers/deathRules.mjs). */
export async function postCurseLine(actor, key, data = {}) {
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="sksk-chat-card sksk-action-card"><div class="sksk-roll-line">${game.i18n.format(`SKSK.Curse.${key}`, { name: foundry.utils.escapeHTML(actor.name), ...data })}</div></div>`,
  });
}

/** Zyklus umkehren: damage heals, healing harms, spells give Mana. */
export function isCycleInverted(actor) {
  return (Number(actor?.system?.invertedCycle) || 0) > 0;
}

/**
 * Pay a Mana cost (e.g. casting a spell) - drains system.mana.value first;
 * whatever the cost exceeds that by is deducted from Life instead (and
 * Negative Life too, once Life bottoms out - see applyLifeChange), rather
 * than blocking the action outright.
 * @param {Actor} actor
 * @param {number} cost
 * @return {Promise<{manaPaid: number, lifeDelta: number, negativeLifeDelta: number}>}
 */
export async function payManaCost(actor, cost) {
  const amount = Math.max(0, Math.round(Number(cost) || 0));
  if (!amount) return { manaPaid: 0, lifeDelta: 0, negativeLifeDelta: 0 };

  const mana = actor.system.mana;
  const manaPaid = Math.min(mana.value, amount);
  if (manaPaid) await actor.update({ 'system.mana.value': mana.value - manaPaid });

  const deficit = amount - manaPaid;
  const { lifeDelta, negativeLifeDelta } = deficit > 0
    ? await applyLifeChange(actor, -deficit, { cost: true })
    : { lifeDelta: 0, negativeLifeDelta: 0 };

  return { manaPaid, lifeDelta, negativeLifeDelta };
}

/**
 * The extra chat line noting Negative Life overflow (see applyLifeChange),
 * or '' if none occurred - shared by every turn-start Life-damage handler
 * below (and by helpers/spell-rolls.mjs, for Mana shortfalls paid from
 * Life). For an NPC, reports the overflow happened without the real amount
 * - same secrecy as formatTurnStartLifeLine/helpers/damageApplication.mjs#
 * applyResolvedDamageEntries, so players can't reverse-engineer its exact
 * Life total from the chat log.
 * @param {Actor} actor
 * @param {number} negativeLifeDelta
 * @return {string}
 */
export function negativeLifeOverflowHTML(actor, negativeLifeDelta) {
  if (!negativeLifeDelta) return '';
  if (actor?.type === 'npc') {
    return `<div class="sksk-roll-line">${game.i18n.localize('SKSK.StatusEffect.NpcNegativeLifeOverflow')}</div>`;
  }
  return `<div class="sksk-roll-line">${game.i18n.format('SKSK.StatusEffect.NegativeLifeOverflow', { amount: negativeLifeDelta })}</div>`;
}

/**
 * NPC-facing chat line per helpers/defense.mjs#applyElementalDefense
 * outcome - mirrors helpers/damageApplication.mjs's own
 * NPC_DAMAGE_OUTCOME_KEYS, just phrased for a turn-start tick line (which
 * also names the status effect causing it) rather than an Apply-Damage
 * button click.
 */
const NPC_TURN_START_OUTCOME_KEYS = {
  normal: 'SKSK.StatusEffect.NpcTurnStartDamage',
  resisted: 'SKSK.StatusEffect.NpcTurnStartResisted',
  weakened: 'SKSK.StatusEffect.NpcTurnStartWeakened',
  immune: 'SKSK.StatusEffect.NpcTurnStartImmune',
  absorbed: 'SKSK.StatusEffect.NpcTurnStartAbsorbed',
};

/**
 * Plain-text (no wrapping div) version of negativeLifeOverflowHTML above,
 * for descriptionLines (see formatTurnStartLifeLine's own callers below) -
 * that array is joined with spaces into a single shared div rather than
 * one div per line, unlike the "lines"/"parts" arrays negativeLifeOverflowHTML
 * itself feeds elsewhere.
 * @param {Actor} actor
 * @param {number} negativeLifeDelta
 * @return {string}
 */
function formatNegativeLifeOverflowLine(actor, negativeLifeDelta) {
  if (!negativeLifeDelta) return '';
  return actor.type === 'npc'
    ? game.i18n.localize('SKSK.StatusEffect.NpcNegativeLifeOverflow')
    : game.i18n.format('SKSK.StatusEffect.NegativeLifeOverflow', { amount: negativeLifeDelta });
}

/**
 * A single turn-start Life-change chat line (Poison/Frostbite/Wound/
 * Custom status ticks below): the real signed amount for a Character, or
 * (for an NPC) a qualitative-only outcome, so players can't reverse-
 * engineer its exact Life total from the combined turn-start card - same
 * secrecy helpers/damageApplication.mjs#applyResolvedDamageEntries already
 * gives the "Apply Damage" button. Only Poison's own damage actually runs
 * through helpers/defense.mjs#applyElementalDefense (Resistance/Weakness/
 * Immunity/Absorption all being meaningful for its own damage type), so
 * it's the only caller that ever passes a real outcome - every other tick
 * hits Life directly and just reports the generic damage/healing case
 * (outcome left null, which falls back to "normal"/its own healing key).
 * @param {Actor} actor
 * @param {number} amount   Positive.
 * @param {boolean} healing
 * @param {string} status
 * @param {"normal"|"resisted"|"weakened"|"immune"|"absorbed"|null} [outcome]
 * @return {string}
 */
function formatTurnStartLifeLine(actor, amount, healing, status, outcome = null) {
  if (actor.type !== 'npc') {
    const key = healing ? 'SKSK.StatusEffect.TurnStartHealing' : 'SKSK.StatusEffect.TurnStartDamage';
    return game.i18n.format(key, { amount, status });
  }
  const key = outcome ? NPC_TURN_START_OUTCOME_KEYS[outcome]
    : (healing ? 'SKSK.StatusEffect.NpcTurnStartHealing' : 'SKSK.StatusEffect.NpcTurnStartDamage');
  return game.i18n.format(key, { status });
}

/**
 * How much actual damage a single applyLifeChange call dealt (Life
 * consumed plus any Negative Life overflow, combined into one positive
 * magnitude) - 0 for a pure heal. Used to accumulate a Combat turn's total
 * damage for Concentration's check (see checkConcentration) - every
 * turn-start caller sums every Life-damage source together rather than
 * checking once per source; helpers/damageApplication.mjs#
 * applyDamageFromChat instead calls it once per Apply-Damage click, on
 * that click's own net Life change.
 * @param {{lifeDelta: number, negativeLifeDelta: number}} change
 * @return {number}
 */
export function damageDealtFrom({ lifeDelta, negativeLifeDelta }) {
  return Math.max(0, -lifeDelta) + negativeLifeDelta;
}

/**
 * Real ActiveEffect "changes" (key/mode/value) for a custom (GM-added,
 * non-predefined) status effect's optional flat stat modifiers - each
 * configured per-stack amount is multiplied by the current stack count.
 * @param {object|undefined} def
 * @param {number} stacks
 * @return {Array<object>}
 */
function buildStatModifierChanges(def, stacks) {
  if (!def) return [];
  return [...buildCustomModifierChanges(def, stacks), ...buildKeyChanges(def, stacks)];
}

/**
 * The freely chosen Active Effect keys of a status effect definition (its
 * "keyChanges" rows: key + mode + value, any status incl. predefined):
 * "Add" scales with the stack count (value x stacks), "Multiply" compounds
 * per stack (value ^ stacks); every other mode (override, upgrade,
 * downgrade) and any non-numeric value is passed through unchanged.
 * @param {object|undefined} def
 * @param {number} stacks
 * @return {Array<object>}
 */
function buildKeyChanges(def, stacks) {
  const modes = CONST.ACTIVE_EFFECT_MODES;
  const changes = [];
  for (const row of def?.keyChanges ?? []) {
    const key = String(row.key ?? '').trim();
    if (!key) continue;
    const mode = Number(row.mode ?? modes.ADD);
    const raw = String(row.value ?? '').trim();
    const number = Number(raw);
    let value = raw;
    if (raw !== '' && Number.isFinite(number)) {
      if (mode === modes.ADD) value = String(number * stacks);
      else if (mode === modes.MULTIPLY) value = String(Math.pow(number, stacks));
    }
    changes.push({ key, mode, value });
  }
  return changes;
}

function buildCustomModifierChanges(def, stacks) {
  if (!def || def.predefined) return [];
  const changes = [];
  for (const [field, key] of Object.entries(CUSTOM_STAT_MODIFIER_FIELDS)) {
    const perStack = Number(def[field]) || 0;
    if (!perStack) continue;
    changes.push({ key, mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: String(perStack * stacks) });
  }
  for (const [field, tier] of Object.entries(CUSTOM_ATTRIBUTE_BONUS_FIELDS)) {
    for (const row of def[field] ?? []) {
      const perStack = Number(row.bonus) || 0;
      if (!perStack || !row.attribute) continue;
      changes.push({
        key: `system.attributeBonuses.${row.attribute}.${tier}`,
        mode: CONST.ACTIVE_EFFECT_MODES.ADD,
        value: String(perStack * stacks),
      });
    }
  }
  return changes;
}

/**
 * An actor's ActiveEffect backing one status id, if any - the single
 * source of truth for that status's presence/stack count (see
 * getStatusStacks/setStatusStacks below), rather than a separate schema
 * counter, per the system's "use Foundry's own Effects system" design.
 * @param {Actor} actor
 * @param {string} id
 * @return {ActiveEffect|null}
 */
export function getStatusEffect(actor, id) {
  return actor.effects.find(e => e.statuses.has(id)) ?? null;
}

/**
 * An actor's current stack count for a status id - 0 if absent or
 * disabled (a disabled effect doesn't apply, so it doesn't count).
 * @param {Actor} actor
 * @param {string} id
 * @return {number}
 */
export function getStatusStacks(actor, id) {
  const effect = getStatusEffect(actor, id);
  if (!effect || effect.disabled) return 0;
  return effect.getFlag('sksk', 'stacks') ?? 1;
}

/**
 * Set an actor's stack count for a status id to an exact value - creates,
 * updates, or (at 0) deletes the backing ActiveEffect as needed, keeping
 * its name in sync (e.g. "Dazed (3)"). Exhaustion's own special case (life/
 * negative life set to 0 at stack 10, since the character dies) lives here
 * so every path that changes exhaustion (Rest healing, manual GM edits,
 * this function's own callers) triggers it uniformly.
 * @param {Actor} actor
 * @param {string} id
 * @param {number} stacks
 * @return {Promise<void>}
 */
export async function setStatusStacks(actor, id, stacks) {
  let clamped = Math.max(0, Math.round(stacks));
  // A Wound is no counter: every new one rolls its damage (helpers/wounds.mjs), also when a weapon's status effect, an
  // ability or the sheet adds it like any other status.
  if (id === 'wound' && clamped > 0) {
    const more = clamped - getStatusStacks(actor, id);
    if (more > 0) await announceWounds(actor, more);
    return;
  }
  if (id === 'exhaustion') clamped = Math.min(clamped, 10);
  if (id === 'bloodToxicity') clamped = Math.min(clamped, 4);
  // Pestilenz: the symptom stage goes up to 20 (helpers/pestilence.mjs).
  if (id === 'pestilence') clamped = Math.min(clamped, 20);
  // A status definition may cap its stacks (Fluch der Starrheit: 5) and give them a lifetime (Flüche: 1 minute).
  const limits = getStatusEffectDefinitions().find(d => d.id === id);
  const maxStacks = Math.max(0, Math.floor(Number(limits?.maxStacks) || 0));
  if (maxStacks > 0) clamped = Math.min(clamped, maxStacks);
  const durationMinutes = Math.max(0, Number(limits?.durationMinutes) || 0);
  const effect = getStatusEffect(actor, id);
  const before = getStatusStacks(actor, id);
  if (clamped > before && await queueForCage(actor, { kind: 'status', id, stacks: clamped - before })) return;

  if (clamped <= 0) {
    if (effect) await effect.delete();
    return;
  }
  // Concentration cannot be started while the actor's key says so (Blutrage).
  if (id === 'concentration' && !effect && actor.system.concentrationBlocked) {
    ui.notifications.warn(game.i18n.format('SKSK.StatusEffect.ConcentrationBlocked', { name: actor.name }));
    return;
  }

  const def = getStatusEffectDefinitions().find(d => d.id === id);
  const name = `${def?.name || id} (${clamped})`;
  const changes = buildStatModifierChanges(def, clamped);
  // Bluttoxizität, stage 4: +5 on every physical attribute.
  if (id === 'bloodToxicity' && clamped >= 4) {
    for (const key of ['str', 'dex', 'con', 'per', 'app']) changes.push({ key: `system.attributeBonuses.${key}.special`, mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: '5' });
  }
  // fpGainBonuses can't be reduced to an ADD-mode system.changes key (see
  // buildStatModifierChanges' own doc comment) - baked into a flag instead,
  // pre-scaled by the current stack count same as changes' own per-stack
  // amounts. Read back by helpers/skillFp.mjs#collectSkillFpGainBonusEntries.
  const fpGainBonuses = (def?.fpGainBonuses ?? [])
    .filter(row => row.skill)
    .map(row => ({ ...row, amount: (Number(row.amount) || 0) * clamped }));

  // A status with a lifetime: every new stack refreshes the time (the expired effect is removed again by
  // helpers/manaBoost.mjs#removeExpiredBoostEffects, flag statusDuration).
  // Less than a minute is meant in rounds of 6 seconds (0.1 = one round, "Erschüttert"): in a Combat counted as rounds.
  let lifetime = null;
  if (durationMinutes >= 1) lifetime = { value: durationMinutes, units: 'minutes' };
  else if (durationMinutes > 0) {
    const rounds = Math.max(1, Math.round(durationMinutes * 10));
    lifetime = game.combat?.started ? { value: rounds, units: 'rounds' } : { value: rounds * 6, units: 'seconds' };
  }
  if (effect) {
    const update = { name, disabled: false, changes, 'flags.sksk.stacks': clamped, 'flags.sksk.fpGainBonuses': fpGainBonuses };
    if (lifetime) Object.assign(update, { duration: lifetime, 'start.time': game.time.worldTime, 'flags.sksk.statusDuration': true });
    await effect.update(update);
  } else {
    await actor.createEmbeddedDocuments('ActiveEffect', [{
      name, img: def?.img || 'icons/svg/aura.svg', statuses: [id],
      origin: actor.uuid, flags: { sksk: { stacks: clamped, fpGainBonuses, ...(lifetime ? { statusDuration: true } : {}) } }, changes,
      ...(lifetime ? { duration: lifetime } : {}),
    }]);
  }

  if (id === 'exhaustion' && clamped >= 10) {
    await actor.update({ 'system.life.value': 0, 'system.negativeLife.value': 0 });
  }

  // New stacks: a form drawn from the status's table, and enough of them turn into the next status (Wahnsinn).
  if (clamped > before && getStatusEffect(actor, id)) {
    await drawStatusTable(def?.rollTable, clamped - before);
    const rule = getEscalation(id);
    const { keep, gained } = escalateStacks(clamped, rule?.at ?? 0);
    if (gained) {
      await setStatusStacks(actor, id, keep);
      await increaseStatusStacks(actor, rule.to, gained);
    }
  }
}

/** Roll and apply new Wounds and say so in the chat (imported late: wounds.mjs imports this file). */
async function announceWounds(actor, count) {
  const { applyWounds } = await import('./wounds.mjs');
  const content = await applyWounds(actor, count);
  if (content) await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content });
}

/**
 * A Wound that came without its damage (the Token HUD's status toggle) gets it rolled now.
 * @param {ActiveEffect} effect
 * @return {Promise<void>}
 */
export async function rollBareWound(effect) {
  const actor = effect.parent;
  if (!effect.statuses.has('wound') || effect.getFlag('sksk', 'value') !== undefined) return;
  if (isCycleInverted(actor)) return void await effect.delete();
  const { rollWoundDamage } = await import('./wounds.mjs');
  const { total, roll } = await rollWoundDamage(actor);
  const name = getStatusEffectDefinitions().find(def => def.id === 'wound')?.name ?? 'Wound';
  await effect.update({ name: `${name} (${total})`, 'flags.sksk.value': total });
  const summary = game.i18n.format('SKSK.Wound.Applied', { name, target: actor.name, count: 1, gained: total, total: getStatusInstancesTotal(actor, 'wound') });
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `${roll ? await roll.render() : ''}<div class="sksk-roll-line sksk-roll-status-effect">${summary}</div>`,
  });
}

/**
 * Increase a status's stack count - for a Poison severity (CONFIG.SKSK.
 * poisonSeverities), this also (re)synchronizes its shared recheck timer,
 * per the design spreadsheet ("a new stack resets the time until the
 * saving throw").
 * @param {Actor} actor
 * @param {string} id
 * @param {number} [amount]
 * @return {Promise<void>}
 */
export async function increaseStatusStacks(actor, id, amount = 1) {
  await setStatusStacks(actor, id, getStatusStacks(actor, id) + amount);

  const poisonDef = CONFIG.SKSK.poisonSeverities[id];
  if (poisonDef && poisonDef.intervalRounds > 1) {
    const effect = getStatusEffect(actor, id);
    const round = game.combat?.round ?? 0;
    await effect?.setFlag('sksk', 'nextCheckRound', round + poisonDef.intervalRounds);
  }
}

/**
 * Decrease a status's stack count (floored at 0, deleting the backing
 * effect once it reaches 0).
 * @param {Actor} actor
 * @param {string} id
 * @param {number} [amount]
 * @return {Promise<void>}
 */
export async function decreaseStatusStacks(actor, id, amount = 1) {
  await setStatusStacks(actor, id, getStatusStacks(actor, id) - amount);
}

/**
 * Create a new, independent instance of a multi-instance status effect
 * (Wound/Schaden am maximalen Leben) - unlike every other status effect,
 * each occurrence keeps its own value rather than sharing one "stacks"
 * counter, so several can coexist and each is removed individually (via
 * the normal Effects tab). Schaden am maximalen Leben's instance directly
 * reduces max Life via a real ActiveEffect change (system.life.bonus, ADD
 * mode) - Foundry's own effect-application pipeline then automatically
 * cascades into max Negative Life too, once Tenacity's buffer is
 * exhausted (see helpers/life.mjs#computeMaxNegativeLife).
 * @param {Actor} actor
 * @param {string} id   "wound" or "maxLifeDamage".
 * @param {number} value
 * @return {Promise<ActiveEffect>}
 */
export async function addStatusInstance(actor, id, value) {
  // A Wound is no longer an instance of its own: every Wound adds its damage
  // to the one Wound status (see addWoundValue).
  if (id === 'wound') return addWoundValue(actor, value);
  const amount = Math.max(0, Math.round(Number(value) || 0));
  const def = getStatusEffectDefinitions().find(d => d.id === id);
  const name = `${def?.name || id} (${amount})`;
  const changes = id === 'maxLifeDamage'
    ? [{ key: 'system.life.bonus', mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: String(-amount) }]
    : [];
  const [effect] = await actor.createEmbeddedDocuments('ActiveEffect', [{
    name, img: def?.img || 'icons/svg/aura.svg', statuses: [id],
    origin: actor.uuid, flags: { sksk: { value: amount } }, changes,
  }]);
  return effect;
}

/**
 * Add the damage of a suffered Wound to the actor's Wound status. Every
 * Wound's damage is rolled when it is suffered (see helpers/wounds.mjs) and
 * the values are summed up in ONE Wound status effect (named "Wunde (N)",
 * value in flags.sksk.value) - at the start of its turn the creature suffers
 * that sum (see handleWoundTurnStart). An older world may still hold several
 * separate Wound instances; the value is merged into the first of them and
 * the others keep counting in the sum.
 * @param {Actor} actor
 * @param {number} value   The rolled damage of the new Wound.
 * @return {Promise<ActiveEffect|null>}   The Wound effect (null for a value of 0).
 */
export async function addWoundValue(actor, value) {
  const amount = Math.max(0, Math.round(Number(value) || 0));
  if (!amount) return null;
  const def = getStatusEffectDefinitions().find(d => d.id === 'wound');
  const existing = getStatusInstances(actor, 'wound')[0] ?? null;
  const newTotal = (existing?.getFlag('sksk', 'value') ?? 0) + amount;
  const name = `${def?.name || 'wound'} (${newTotal})`;
  if (existing) {
    await existing.update({ name, 'flags.sksk.value': newTotal });
    return existing;
  }
  const [effect] = await actor.createEmbeddedDocuments('ActiveEffect', [{
    name, img: def?.img || 'icons/svg/blood.svg', statuses: ['wound'],
    origin: actor.uuid, flags: { sksk: { value: newTotal } }, changes: [],
  }]);
  return effect;
}

/**
 * Every independent instance of a multi-instance status effect currently
 * on the actor (see addStatusInstance).
 * @param {Actor} actor
 * @param {string} id
 * @return {ActiveEffect[]}
 */
export function getStatusInstances(actor, id) {
  return actor.effects.filter(e => e.statuses.has(id) && !e.disabled);
}

/**
 * The summed value of every instance of a multi-instance status effect -
 * Wound's own per-turn damage, or Schaden am maximalen Leben's total (for
 * display; the actual max-Life reduction is automatic via each instance's
 * own ActiveEffect change, not this sum).
 * @param {Actor} actor
 * @param {string} id
 * @return {number}
 */
export function getStatusInstancesTotal(actor, id) {
  return getStatusInstances(actor, id).reduce((sum, e) => sum + (e.getFlag('sksk', 'value') ?? 0), 0);
}

/**
 * Apply (or merge into an existing) Cauterization - unlike every other
 * status effect, a second application doesn't create a separate instance
 * or bump a shared stack count; it merges into the existing one's value
 * instead. Like Adrenalin/Schaden am maximalen Leben, its value reduces
 * max Life via a real ActiveEffect change (system.life.bonus) - not
 * Negative Life (an earlier description of this had a typo).
 * @param {Actor} actor
 * @param {number} value
 * @return {Promise<void>}
 */
export async function applyCauterization(actor, value) {
  return applyMergedLifeDamage(actor, 'cauterization', value);
}

/**
 * Shared merge-value status effect logic behind applyCauterization and
 * applyAdrenalinDamage - unlike a stack count or a multi-instance status
 * (Wound/Schaden am maximalen Leben), a second application doesn't create
 * a separate instance or bump a shared stack count; it merges into the
 * existing one's value instead. The value reduces max Life via a real
 * ActiveEffect change (system.life.bonus) - not Negative Life directly
 * (though Negative Life cascades in too, once Tenacity's buffer is
 * exhausted - see helpers/life.mjs). Cauterization and Adrenalin Damage
 * are kept as two separate status ids specifically so either can be
 * healed/cleared independently of the other (see clearAdrenalinDamage).
 * Once the effect's own update/creation resolves, Life and Negative Life
 * have already been re-derived against the newly-reduced max (see data/
 * actor-base.mjs#prepareDerivedData) - if either's current value now
 * exceeds its own max, it's clamped straight down to it, same as any other
 * source of max-Life reduction would need to (Foundry never does this on
 * its own for an Active-Effect-driven max change).
 * @param {Actor} actor
 * @param {string} id
 * @param {number} value
 * @return {Promise<void>}
 */
async function applyMergedLifeDamage(actor, id, value) {
  const amount = Math.max(0, Math.round(Number(value) || 0));
  if (!amount) return;

  const effect = getStatusEffect(actor, id);
  const def = getStatusEffectDefinitions().find(d => d.id === id);
  const newTotal = (effect?.getFlag('sksk', 'value') ?? 0) + amount;
  const name = `${def?.name || id} (${newTotal})`;
  const changes = [{ key: 'system.life.bonus', mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: String(-newTotal) }];

  if (effect) {
    await effect.update({ name, changes, 'flags.sksk.value': newTotal });
  } else {
    await actor.createEmbeddedDocuments('ActiveEffect', [{
      name, img: def?.img || 'icons/svg/aura.svg', statuses: [id],
      origin: actor.uuid, flags: { sksk: { value: newTotal } }, changes,
    }]);
  }

  const clampUpdates = {};
  if (actor.system.life.value > actor.system.life.max) clampUpdates['system.life.value'] = actor.system.life.max;
  if (actor.system.negativeLife.value > actor.system.negativeLife.max) {
    clampUpdates['system.negativeLife.value'] = actor.system.negativeLife.max;
  }
  if (Object.keys(clampUpdates).length) await actor.update(clampUpdates);
}

/**
 * Apply (or merge into an existing) Adrenalin Damage - see
 * applyMergedLifeDamage. Kept separate from the general Schaden am
 * maximalen Leben status (see addStatusInstance) specifically so any
 * qualifying Pause can reliably clear exactly the portion of max-Life
 * damage Adrenalin itself caused (see clearAdrenalinDamage), without
 * touching max-Life damage from any other source.
 * @param {Actor} actor
 * @param {number} value
 * @return {Promise<void>}
 */
export async function applyAdrenalinDamage(actor, value) {
  return applyMergedLifeDamage(actor, 'adrenalinDamage', value);
}

/**
 * Adrenalin Damage's current accumulated value (see applyAdrenalinDamage)
 * - 0 if none.
 * @param {Actor} actor
 * @return {number}
 */
export function getAdrenalinDamage(actor) {
  return getStatusEffect(actor, 'adrenalinDamage')?.getFlag('sksk', 'value') ?? 0;
}

/**
 * Reduce Adrenalin Damage's accumulated value by `amount` (see
 * applyAdrenalinDamage) - floored at 0, deleting the backing Active
 * Effect entirely once it reaches 0 (restoring however much max Life, and
 * max Negative Life once Tenacity's buffer is exhausted, that portion was
 * reducing). Distinct from Adrenalin's used-count reset (see
 * helpers/rest.mjs#applyRest): the used count drives future (uses-1)d4
 * rolls and resets to 0 at any qualifying Pause, while this only reduces
 * the damage already dealt, and only at Anpassungspause/Genesungspause.
 * @param {Actor} actor
 * @param {number} amount
 * @return {Promise<number>} The amount actually reduced (less than
 *   requested if less than that remained).
 */
export async function reduceAdrenalinDamage(actor, amount) {
  const reduceBy = Math.max(0, Math.round(Number(amount) || 0));
  if (!reduceBy) return 0;

  const effect = getStatusEffect(actor, 'adrenalinDamage');
  if (!effect) return 0;
  const current = effect.getFlag('sksk', 'value') ?? 0;
  const applied = Math.min(current, reduceBy);
  const newTotal = current - applied;

  if (newTotal <= 0) {
    await effect.delete();
  } else {
    const def = getStatusEffectDefinitions().find(d => d.id === 'adrenalinDamage');
    const name = `${def?.name || 'adrenalinDamage'} (${newTotal})`;
    const changes = [{ key: 'system.life.bonus', mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: String(-newTotal) }];
    await effect.update({ name, changes, 'flags.sksk.value': newTotal });
  }

  return applied;
}

/**
 * Apply one stack of Frostbite - capped at (Constitution modifier + 4); a
 * stack that would exceed the cap applies 1 Dazed stack instead.
 * @param {Actor} actor
 * @return {Promise<void>}
 */
export async function applyFrostbiteStack(actor) {
  const conMod = actor.system.attributes?.con?.mod ?? 0;
  const cap = conMod + 4;
  const current = getStatusStacks(actor, 'frostbite');
  if (current >= cap) {
    await increaseStatusStacks(actor, 'dazed', 1);
  } else {
    await increaseStatusStacks(actor, 'frostbite', 1);
  }
}

/**
 * The flat Cold damage Frostbite deals each round (regardless of its own
 * stack count, like Poison's damage dice) - double the first Class's own
 * flat life value, plus the second Class's (once unlocked, same threshold
 * as Life/Regeneration - see helpers/life.mjs/actions.mjs).
 * @param {Actor} actor
 * @return {number}
 */
function computeFrostbiteDamage(actor) {
  const level = actor.system.resources?.level?.value ?? 1;
  const hasAdvancedClass = actorHasAdvancedClass(actor);
  let total = 0;
  for (const item of actor.items) {
    if (item.type !== 'class' || !item.system.life) continue;
    if (item.system.classType === 'first') {
      total += 2 * item.system.life;
    } else if (item.system.classType === 'second') {
      const [threshold] = getClassAbilityLevels('second', hasAdvancedClass);
      if (level >= threshold) total += item.system.life;
    }
  }
  return total;
}

/**
 * The id of a status that keeps the actor from attacking at all and from harming anyone (Friedlich), or null.
 * @param {Actor|null} actor
 * @return {string|null}
 */
export function getAttackBlockingStatus(actor) {
  return CONFIG.SKSK.predefinedStatusEffects.find(def => def.blocksAllAttacks && actor?.statuses?.has(def.id))?.id ?? null;
}

/** getAttackBlockingStatus with the warning every attack shows before anything is paid. */
export function isAttackForbidden(actor) {
  const status = getAttackBlockingStatus(actor);
  if (status) ui.notifications.warn(game.i18n.format('SKSK.StatusEffect.AttackForbidden', { name: actor.name, status: getStatusEffectName(status) }));
  return !!status;
}

/**
 * Whether the actor may currently use a weapon attack (incl. Martial Arts
 * Attacks) - blocked while Prone or Restrained.
 * @param {Actor} actor
 * @return {boolean}
 */
export function canUseWeaponAttack(actor) {
  return getStatusStacks(actor, 'prone') <= 0 && getStatusStacks(actor, 'restrained') <= 0 && !isImmobilised(actor);
}

/** Chained (Himmelskettensiegel): no movement at all. */
function isImmobilised(actor) {
  return CONFIG.SKSK.predefinedStatusEffects.some(def => def.immobilises && actor?.statuses?.has(def.id));
}

/**
 * Whether the actor may currently cast a spell with the Movement casting
 * method (system.castingMethods.movement) - blocked while Prone or
 * Restrained.
 * @param {Actor} actor
 * @return {boolean}
 */
export function canCastMovementSpell(actor) {
  return getStatusStacks(actor, 'prone') <= 0 && getStatusStacks(actor, 'restrained') <= 0 && !isImmobilised(actor);
}

/**
 * Whether the actor may currently use the Move action - blocked only
 * while Restrained (a Prone creature can still move, e.g. crawl).
 * @param {Actor} actor
 * @return {boolean}
 */
export function canMove(actor) {
  return getStatusStacks(actor, 'restrained') <= 0 && !isImmobilised(actor);
}

/**
 * Whether it's currently the given actor's own Combat turn - true whenever
 * there's no active/started Combat at all (no "own turn" concept to speak
 * of, so the AP-only path always applies), otherwise true only while this
 * actor's own combatant is the current one. Reaction Points (see
 * helpers/actions.mjs#hasEnoughReactionPoints and callers) are only ever
 * spendable when this returns false.
 * @param {Actor} actor
 * @return {boolean}
 */
export function isActorsOwnTurn(actor) {
  const combat = game.combat;
  if (!combat?.started) return true;
  return combat.combatant?.actor?.uuid === actor.uuid;
}

/**
 * Whether a Combat encounter is currently active/started at all, regardless
 * of whose turn it is - false outside of Combat entirely (no encounter, or
 * one that hasn't been started yet via the Combat Tracker's own "Begin
 * Combat" button). Every AP/RP cost check in the system (see helpers/
 * actions.mjs#hasEnoughActionPoints/spendActionPoints/
 * hasEnoughReactionPoints/spendReactionPoints and every caller that mirrors
 * them - spells, Techniques, Soul Path abilities, Source, Totem,
 * Inspiration) is waived while this is false: every such action can be
 * freely used with no AP/RP actually deducted, and a Technique it triggers
 * never starts its own cooldown either (see helpers/technique-rolls.mjs) -
 * mana and every other resource cost are NOT affected by this and still
 * apply normally regardless of Combat state.
 * @return {boolean}
 */
export function isCombatActive() {
  return !!game.combat?.started;
}

/**
 * Flag (or unflag) one specific active status instance to bypass Spezial-
 * Boni on its own automatic save - Poison (per severity), Concentration,
 * and Restrained are the only predefined statuses with such a save (see
 * handlePoisonTurnStart/checkConcentration/attemptRestrainedEscape, and the
 * matching checkbox on their own row in actor-effects.hbs). A no-op if the
 * status isn't currently active (nothing to flag).
 * @param {Actor} actor
 * @param {string} id
 * @param {boolean} value
 * @return {Promise<void>}
 */
export async function setStatusIgnoreSpecialBonus(actor, id, value) {
  const effect = getStatusEffect(actor, id);
  if (!effect) return;
  await effect.setFlag('sksk', 'ignoreSpecialBonusOnSave', value);
}

/**
 * Apply Restrained with its own escape-check configuration - unlike a
 * plain stack count, this status carries a difficulty and a timing choice
 * (an AP cost the restrained creature can spend any time to attempt an
 * escape, or an automatic check at the start or end of its own Combat
 * turn), so applying/editing it goes through its own function rather than
 * increaseStatusStacks.
 * @param {Actor} actor
 * @param {{dc: number, timing: ("apCost"|"start"|"end"), apCost: number, source?: object}} config   source: what holds
 *   the creature ({itemUuid, failFormula, failType, endsConstruct}, helpers/earthSpells.mjs).
 * @return {Promise<void>}
 */
export async function setRestrainedConfig(actor, config) {
  const def = getStatusEffectDefinitions().find(d => d.id === 'restrained');
  const flags = {
    sksk: {
      stacks: 1,
      dc: Math.max(0, Math.round(Number(config.dc) || 0)),
      timing: ['apCost', 'start', 'end'].includes(config.timing) ? config.timing : 'start',
      apCost: Math.max(0, Math.round(Number(config.apCost) || 0)),
      source: config.source ?? null,
    },
  };
  const effect = getStatusEffect(actor, 'restrained');
  if (effect) {
    await effect.update({ name: def?.name || 'restrained', img: def?.img, flags });
  } else {
    await actor.createEmbeddedDocuments('ActiveEffect', [{
      name: def?.name || 'restrained', img: def?.img || 'icons/svg/aura.svg',
      statuses: ['restrained'], origin: actor.uuid, flags,
    }]);
  }
}

let restrainedHook = null;
/** What else an escape check of a spell's restraint does (registered by helpers/earthSpells.mjs). */
export function registerRestrainedHook(hook) {
  restrainedHook = hook;
}

/**
 * The shared logic behind Restrained's escape check (Strength) against its
 * own configured DC - success removes the status entirely (matching
 * Poison's "a passed check cures it" convention); failure leaves it in
 * place. Used by every timing (automatic start/end-of-turn, with mode
 * omitted - falls back to the actor's own GM-tab preset, system.
 * genericCriticalRollMode; and the player-triggered "apCost" one, which
 * instead prompts fresh every time - see attemptRestrainedEscapeManual).
 * Only rolls/resolves the check - never posts a chat card itself, since the
 * turn-start timing folds its result into the combined turn-start card
 * (see handleRestrainedTurnStart/postCombatTurnStartCard) while every other
 * timing still posts its own (see attemptRestrainedEscape).
 * @param {Actor} actor
 * @param {"neutral"|"advantage"|"disadvantage"} [mode]
 * @param {boolean} [forceIgnoreSpecial]   Shift+click on the player-
 *   triggered escape button (see attemptRestrainedEscapeManual) - excludes
 *   Spezial-Boni for this one roll regardless of the instance's own flag.
 * @return {Promise<{roll: Roll, criticalType: string|null, dc: number, outcome: string, luckHTML: string}|null>}
 */
async function resolveRestrainedEscapeCheck(actor, mode = null, forceIgnoreSpecial = false) {
  const effect = getStatusEffect(actor, 'restrained');
  if (!effect) return null;

  const resolvedMode = mode ?? automaticRollMode(actor, saveScore(actor, RESTRAINED_SAVE));
  const dc = effect.getFlag('sksk', 'dc') ?? 0;
  // A GM can flag this Restrained instance to bypass Spezial-Boni on its
  // own escape check - see setStatusIgnoreSpecialBonus.
  const ignoreSpecial = forceIgnoreSpecial || effect.getFlag('sksk', 'ignoreSpecialBonusOnSave');
  const strMod = actor.system.attributes?.str?.[ignoreSpecial ? 'modExcludingSpecial' : 'mod'] ?? 0;
  // The Elementarist ability's own Himmlische-Magie(Licht)-Ladungen bonus -
  // applies to every roll against a status effect (see also
  // handlePoisonTurnStart/checkConcentration below).
  const formula = applyHolyAura(applyD20Malus(`1d20 + ${strMod + getElementalLightStatusRollBonus(actor)}`, actor, 'str'), actor);
  const result = await evaluateD20WithMode(formula, actor.getRollData(), resolvedMode);
  const { roll, criticalType, doubleCritical } = result;
  const success = resolveCheckSuccess(roll.total, dc, criticalType) || await rescueFailedSave(actor, criticalType);

  const source = effect.getFlag('sksk', 'source');
  if (success) await setStatusStacks(actor, 'restrained', 0);
  // What holds it may hurt on a failed attempt or give way with a passed one.
  if (source) await restrainedHook?.(actor, success, source);

  const outcomeKey = criticalType === 'success' ? 'SKSK.Spell.Roll.CriticalSuccess'
    : criticalType === 'failure' ? 'SKSK.Spell.Roll.CriticalFailure'
    : success ? 'SKSK.Spell.Roll.Success' : 'SKSK.Spell.Roll.Failure';
  const outcome = game.i18n.localize(outcomeKey);
  // Luck's own "criticalRoll"/"doubleCriticalRoll" FP - any generic (non-
  // Angriffswurf) D20 roll's critical success/double critical, see
  // helpers/criticalRolls.mjs#evaluateD20WithMode.
  let luckHTML = criticalType === 'success'
    ? formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'luck', 'criticalRoll'))
    : '';
  if (doubleCritical) {
    luckHTML += formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'luck', 'doubleCriticalRoll'));
  }
  return { roll, criticalType, dc, outcome, luckHTML };
}

/**
 * Attempt Restrained's escape check and post its own chat card - used by
 * the player-triggered "apCost" timing (see attemptRestrainedEscapeManual)
 * and the "end" turn timing (see handleRestrainedTurnEnd). The "start" turn
 * timing instead folds the same check into the combined turn-start card -
 * see handleRestrainedTurnStart.
 * @param {Actor} actor
 * @param {"neutral"|"advantage"|"disadvantage"} [mode]
 * @param {boolean} [forceIgnoreSpecial]
 * @return {Promise<void>}
 */
export async function attemptRestrainedEscape(actor, mode = null, forceIgnoreSpecial = false) {
  const result = await resolveRestrainedEscapeCheck(actor, mode, forceIgnoreSpecial);
  if (!result) return;
  const { roll, criticalType, dc, outcome, luckHTML } = result;
  const descriptionHTML = `<div class="sksk-roll-description">${game.i18n.format('SKSK.StatusEffect.RestrainedEscapeDescription', { name: actor.name })}</div>`;
  const extraHTML = `${descriptionHTML}<div class="sksk-roll-line">${game.i18n.format('SKSK.StatusEffect.RestrainedCheck', { dc })}: ${outcome}</div>${luckHTML}`;
  await postActionChatCard(actor, getStatusEffectName('restrained'), roll, 0, extraHTML, criticalType);
}

/**
 * Player-triggered escape attempt (Restrained's "apCost" timing) - spends
 * its configured AP cost first (if any), aborting if the actor can't
 * afford it, then prompts for Neutral/Vorteil/Nachteil (unlike the
 * automatic start/end-of-turn timings, which use the actor's own GM-tab
 * preset instead - see attemptRestrainedEscape).
 * @param {Actor} actor
 * @param {boolean} [ignoreSpecial=false]   Shift+click on the escape
 *   button (see sheets/actor-sheet.mjs#attemptRestrainedEscape).
 * @return {Promise<void>}
 */
export async function attemptRestrainedEscapeManual(actor, ignoreSpecial = false) {
  const effect = getStatusEffect(actor, 'restrained');
  if (!effect) return;

  // Outside of Combat entirely (see isCombatActive above), AP is never
  // checked/spent at all - mirrors helpers/technique-rolls.mjs#
  // payTechniqueCost's own outside-Combat waiver.
  const combatActive = isCombatActive();
  const apCost = effect.getFlag('sksk', 'apCost') ?? 0;
  const ap = actor.system.actionPoints.value;
  if (combatActive && apCost > 0 && ap < apCost) return ui.notifications.warn(game.i18n.localize('SKSK.Action.NotEnoughAP'));

  const mode = await chooseGenericRollMode(recommendSaveMode(actor, RESTRAINED_SAVE));
  if (!mode) return;

  if (combatActive && apCost > 0) await actor.update({ 'system.actionPoints.value': ap - apCost });
  await attemptRestrainedEscape(actor, mode, ignoreSpecial);
}

/**
 * Exhaustion's own D20 malus - -1 per level (level 10 adds no further
 * malus on top of level 9's, since a creature reaching level 10 dies
 * outright - see setStatusStacks), applying to every D20 roll.
 * @param {Actor} actor
 * @return {number}
 */
export function computeExhaustionD20Malus(actor) {
  const stacks = getStatusStacks(actor, 'exhaustion');
  return stacks > 0 ? -Math.min(stacks, 9) : 0;
}

/**
 * Dazed's own D20 malus on Strength/Dexterity/Constitution/Appearance
 * checks specifically - -1 per stack, capped at that attribute's own
 * modifier + 5.
 * @param {Actor} actor
 * @param {string} attributeKey
 * @return {number}
 */
export function computeDazedAttributeMalus(actor, attributeKey) {
  if (!DAZED_MALUS_ATTRIBUTES.includes(attributeKey)) return 0;
  const stacks = getStatusStacks(actor, 'dazed');
  if (stacks <= 0) return 0;
  const mod = actor.system.attributes?.[attributeKey]?.mod ?? 0;
  return -Math.min(stacks, mod + 5);
}

/**
 * The total flat bonus/malus any D20 roll for this actor should carry -
 * Exhaustion's universal malus, plus Dazed's attribute-specific one when
 * attributeKey is one of Str/Dex/Con/App, plus any Lehren bonus targeting
 * "allRolls" (see helpers/lehren.mjs) - unlike the other two, this last one
 * can be positive.
 * @param {Actor} actor
 * @param {string|null} [attributeKey]
 * @return {number}
 */
export function computeD20Malus(actor, attributeKey = null) {
  const lehrenBonus = computeLehrenTargetBonus(actor, 'allRolls');
  const allRollsBonus = actor.system.allRollsBonus ?? 0;
  return computeExhaustionD20Malus(actor) + (attributeKey ? computeDazedAttributeMalus(actor, attributeKey) : 0) + lehrenBonus + allRollsBonus + computeRollAuraMalus(actor);
}

/**
 * Append this actor's current D20 malus (if any) to a roll formula.
 * @param {string} formula
 * @param {Actor} actor
 * @param {string|null} [attributeKey]
 * @return {string}
 */
export function applyD20Malus(formula, actor, attributeKey = null) {
  const malus = computeD20Malus(actor, attributeKey);
  if (!malus) return formula;
  return `${formula} ${malus < 0 ? '-' : '+'} ${Math.abs(malus)}`;
}

/**
 * Reduce a computeMovementSpeeds() result for Dazed - every movement type
 * except Hovering drops by 1 per stack, floored at half of that type's own
 * (already-computed) speed. Called as the final step of
 * helpers/movement.mjs#computeMovementSpeeds.
 * @param {Actor} actor
 * @param {Object<string, number>} speeds
 * @return {Object<string, number>}
 */
export function applyDazedMovementReduction(actor, speeds) {
  const stacks = getStatusStacks(actor, 'dazed');
  if (stacks <= 0) return speeds;

  const reduced = { ...speeds };
  for (const key of Object.keys(reduced)) {
    if (DAZED_EXEMPT_MOVEMENT_TYPES.includes(key)) continue;
    const original = reduced[key];
    reduced[key] = Math.max(Math.floor(original / 2), original - stacks);
  }
  return reduced;
}

/**
 * Dazed's own combat-turn-start handling: deduct AP equal to its stacks
 * (at most however much keeps at least 2 AP left), removing that many
 * stacks - repeating on however many of the creature's later turns it
 * takes to work off entirely. Returns its finding rather than posting its
 * own chat card - folded into the combined turn-start card instead, see
 * postCombatTurnStartCard (via handleActionPointsTurnStart).
 * @param {Actor} actor
 * @return {Promise<string[]>} descriptionLines
 */
async function handleDazedTurnStart(actor) {
  const stacks = getStatusStacks(actor, 'dazed');
  if (stacks <= 0) return [];

  const ap = actor.system.actionPoints.value;
  // A slow (Zeitmagie) that leaves 2 Action Points lets Dazed take one of them; one that leaves a single one ends the
  // turn and all the stacks with it.
  const slowed = (actor.system.actionPointLoss ?? 0) > 0;
  const max = actor.system.actionPoints.max;
  if (slowed && max <= 1) {
    await actor.update({ 'system.actionPoints.value': 0 }, { skskNoUse: true });
    await setStatusStacks(actor, 'dazed', 0);
    return [game.i18n.localize('SKSK.Time.DazedEndsTurn')];
  }
  const deduct = Math.min(stacks, Math.max(0, ap - (slowed && max <= 2 ? 1 : 2)));
  if (deduct <= 0) return [];

  await actor.update({ 'system.actionPoints.value': ap - deduct }, { skskNoUse: true });
  await setStatusStacks(actor, 'dazed', stacks - deduct);

  return [game.i18n.format('SKSK.StatusEffect.DazedApDrained', { amount: deduct })];
}

/**
 * AP/RP's own combat-turn-start handling, in a fixed order since each
 * step spends from whatever the step before it left behind: 1) AP and RP
 * are refilled to their max, 2) Dazed's own drain applies against that
 * fresh AP (see handleDazedTurnStart), 3) any pending spell's AP debt is
 * paid down against whatever AP steps 1-2 left behind (see
 * handlePendingSpellTurnStart, which still posts its own separate card -
 * paying down spell debt is a distinct action, not a passive tick) - a
 * Concentration break from this same turn's damage (checked afterwards, in
 * handleCombatTurnStart) already zeroes that debt itself if it occurs, so
 * paying it down first here doesn't conflict with that.
 * @param {Actor} actor
 * @return {Promise<{descriptionLines: string[], sections: string[]}>} Zone and Dazed lines, save buttons of zones
 */
async function handleActionPointsTurnStart(actor) {
  const ap = actor.system.actionPoints;
  const rp = actor.system.reactionPoints;
  const updates = {};
  if (ap.value !== ap.max) updates['system.actionPoints.value'] = ap.max;
  if (rp.value !== rp.max) updates['system.reactionPoints.value'] = rp.max;
  // Reflexe's own "Reflexaktion" FP trigger (see helpers/skillFp.mjs#
  // checkReflexActionTrigger) fires at most once per turn - reset here,
  // before AP is actually spent on anything this turn.
  if (actor.system.reflexActionGranted) updates['system.reflexActionGranted'] = false;
  if (Object.keys(updates).length) await actor.update(updates);

  // Zones (Zeitbruch may set the Action Points anew) before Dazed and owed AP take their part.
  const zones = await handleZoneTurnStart(actor);
  const descriptionLines = [...zones.lines, ...await handleDazedTurnStart(actor)];
  await handlePendingSpellTurnStart(actor);
  await handleChannelTurnStart(actor);
  return { descriptionLines, sections: zones.sections };
}

/**
 * An empty "nothing happened" result shape shared by every turn-start
 * Life/Mana tick handler below (Poison/Frostbite/Wound/Custom) - each
 * returns this same shape so handleCombatTurnStart can fold all four into
 * one combined chat card instead of each posting its own (see
 * postCombatTurnStartCard).
 * @typedef {{damage: number, descriptionLines: string[], extraSections: string[]}} TurnStartTickResult
 */

/**
 * Poison's own combat-turn-start handling: for every Poison severity
 * currently active on the actor, roll its damage die and apply it EVERY
 * round (through helpers/defense.mjs#applyElementalDefense's own "poison"
 * damage type, same as any other typed damage - Giftresistenz/-schwäche/
 * -immunität/-absorption all apply, and a landed hit grants Poison
 * Resistance its own "damageTaken" FP, mirroring helpers/
 * damageApplication.mjs#applyDamageFromChat), independent of the automatic
 * Constitution check against its DC, which only runs once its own recheck
 * timer allows (every round for Mild; every 3/5/10 rounds, first
 * triggering that many rounds after being poisoned, for Medium/Severe/
 * Deadly - damage still applies on every round in between, only the check
 * itself waits). A passed check cures that severity entirely; a failed one
 * just reschedules the next recheck (Mild has none to reschedule - it
 * always triggers). Returns its findings rather than posting its own chat
 * card - see postCombatTurnStartCard, the sole caller (via
 * handleCombatTurnStart).
 * @param {Actor} actor
 * @param {number} round
 * @return {Promise<TurnStartTickResult>}
 */
async function handlePoisonTurnStart(actor, round) {
  let totalDamage = 0;
  const descriptionLines = [];
  const extraSections = [];
  for (const [severityId, def] of Object.entries(CONFIG.SKSK.poisonSeverities)) {
    const effect = getStatusEffect(actor, severityId);
    if (!effect) continue;
    const statusName = getStatusEffectName(severityId);
    // Every stack rolls its own die; the one save of the turn takes one stack off.
    const stacks = Math.max(1, getStatusStacks(actor, severityId));

    const damageRoll = await new Roll(`${stacks}d${def.damageDie}`, actor.getRollData()).evaluate();
    const { amount: adjustedAmount, healing, outcome: damageOutcome } = applyElementalDefense(actor, 'poison', damageRoll.total);
    if (adjustedAmount > 0) {
      const lifeChange = await applyLifeChange(actor, healing ? adjustedAmount : -adjustedAmount);
      const { negativeLifeDelta } = lifeChange;
      totalDamage += damageDealtFrom(lifeChange);
      descriptionLines.push(formatTurnStartLifeLine(actor, adjustedAmount, healing, statusName, damageOutcome));
      if (negativeLifeDelta) descriptionLines.push(formatNegativeLifeOverflowLine(actor, negativeLifeDelta));
      if (!healing) await grantSkillUsageFp(actor, 'poisonResistance', 'damageTaken', adjustedAmount);
      const tickStatus = effect.getFlag('sksk', 'tickStatus');
      if (tickStatus && !healing && !isStatusImmune(actor, tickStatus)) {
        await increaseStatusStacks(actor, tickStatus, 1);
        descriptionLines.push(game.i18n.format('SKSK.PoisonTick.Status', { status: getStatusEffectName(tickStatus), poison: statusName }));
      }
    }

    const nextCheckRound = effect.getFlag('sksk', 'nextCheckRound') ?? round;
    const triggers = def.intervalRounds <= 1 || round >= nextCheckRound;
    if (!triggers) continue;

    // A GM can flag this specific poison instance to bypass Spezial-Boni on
    // its own recheck (e.g. a poison meant to ignore temporary buffs) - see
    // setStatusIgnoreSpecialBonus.
    const ignoreSpecial = effect.getFlag('sksk', 'ignoreSpecialBonusOnSave');
    const conMod = actor.system.attributes?.con?.[ignoreSpecial ? 'modExcludingSpecial' : 'mod'] ?? 0;
    // The Elementarist ability's own Himmlische-Magie(Licht)-Ladungen bonus
    // - see resolveRestrainedEscapeCheck above.
    const checkFormula = applyHolyAura(applyD20Malus(`1d20 + ${conMod + getElementalLightStatusRollBonus(actor)}`, actor, 'con'), actor);
    // Fully automatic (turn-start) check - uses the actor's own GM-tab
    // preset (system.genericCriticalRollMode) rather than a per-check
    // dialog, see helpers/criticalRolls.mjs#evaluateD20WithMode.
    const checkMode = automaticRollMode(actor, saveScore(actor, { testAttributes: { con: true }, statuses: [severityId] }));
    const checkResult = await evaluateD20WithMode(checkFormula, actor.getRollData(), checkMode);
    const { roll: checkRoll, criticalType, doubleCritical } = checkResult;
    const success = resolveCheckSuccess(checkRoll.total, def.dc, criticalType) || await rescueFailedSave(actor, criticalType);

    if (success) await setStatusStacks(actor, severityId, getStatusStacks(actor, severityId) - 1);
    if (def.intervalRounds > 1 && getStatusStacks(actor, severityId) > 0) {
      await getStatusEffect(actor, severityId)?.setFlag('sksk', 'nextCheckRound', round + def.intervalRounds);
    }

    const checkRendered = wrapCriticalBlock(await checkRoll.render(), criticalType);
    const outcomeKey = criticalType === 'success' ? 'SKSK.Spell.Roll.CriticalSuccess'
      : criticalType === 'failure' ? 'SKSK.Spell.Roll.CriticalFailure'
      : success ? 'SKSK.Spell.Roll.Success' : 'SKSK.Spell.Roll.Failure';
    const outcome = game.i18n.localize(outcomeKey);
    // Luck's own "criticalRoll"/"doubleCriticalRoll" FP - any generic (non-
    // Angriffswurf) D20 roll's critical success/double critical, see
    // helpers/criticalRolls.mjs#evaluateD20WithMode.
    let luckHTML = criticalType === 'success'
      ? formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'luck', 'criticalRoll'))
      : '';
    if (doubleCritical) {
      luckHTML += formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'luck', 'doubleCriticalRoll'));
    }
    extraSections.push(`
      <div class="sksk-roll-line"><strong>${statusName}</strong> - ${game.i18n.format('SKSK.StatusEffect.PoisonCheck', { dc: def.dc })}: ${outcome}</div>
      ${checkRendered}
      ${luckHTML}
    `);
  }
  return { damage: totalDamage, descriptionLines, extraSections };
}

/**
 * Frostbite's own combat-turn-start handling: a flat Cold damage tick,
 * applied directly to system.life.value (clamped to [0, max]), regardless
 * of its own stack count - see computeFrostbiteDamage. Returns its findings
 * rather than posting its own chat card - see postCombatTurnStartCard.
 * @param {Actor} actor
 * @return {Promise<TurnStartTickResult>}
 */
async function handleFrostbiteTurnStart(actor) {
  if (getStatusStacks(actor, 'frostbite') <= 0) return { damage: 0, descriptionLines: [], extraSections: [] };
  const damage = computeFrostbiteDamage(actor);
  const lifeChange = await applyLifeChange(actor, -damage);
  const typeLabel = game.i18n.localize(CONFIG.SKSK.damageTypes.cold);
  const statusName = getStatusEffectName('frostbite');
  const descriptionLines = [formatTurnStartLifeLine(actor, damage, false, `${statusName} (${typeLabel})`)];
  if (lifeChange.negativeLifeDelta) {
    descriptionLines.push(formatNegativeLifeOverflowLine(actor, lifeChange.negativeLifeDelta));
  }
  return { damage: damageDealtFrom(lifeChange), descriptionLines, extraSections: [] };
}

/**
 * Wound's own combat-turn-start handling: the summed damage value of
 * every Wound instance currently on the actor, applied directly to
 * system.life.value (clamped to [0, max]). Returns its findings rather than
 * posting its own chat card - see postCombatTurnStartCard.
 * @param {Actor} actor
 * @return {Promise<TurnStartTickResult>}
 */
async function handleWoundTurnStart(actor) {
  // Blutfluch (system.woundDamagePercent): Wounds hurt that much more.
  const total = Math.floor(getStatusInstancesTotal(actor, 'wound') * (100 + (Number(actor.system.woundDamagePercent) || 0)) / 100);
  if (!total) return { damage: 0, descriptionLines: [], extraSections: [] };
  const lifeChange = await applyLifeChange(actor, -total);
  const descriptionLines = [formatTurnStartLifeLine(actor, total, false, getStatusEffectName('wound'))];
  if (lifeChange.negativeLifeDelta) {
    descriptionLines.push(formatNegativeLifeOverflowLine(actor, lifeChange.negativeLifeDelta));
  }
  // Reißende Fänge: whoever tore these Wounds may gain from the damage.
  descriptionLines.push(...await gainFromTornWounds(actor));
  return { damage: damageDealtFrom(lifeChange), descriptionLines, extraSections: [] };
}

/**
 * Custom (GM-added) status effects' own combat-turn-start handling: for
 * every custom definition carrying a non-zero lifeChangePerStack and/or
 * manaChangePerStack, scaled by the actor's current stack count for that
 * status (see CUSTOM_TURN_START_FIELDS). Life change is applied directly
 * to system.life.value (clamped to [0, max]) via applyLifeChange, matching
 * every other Life-affecting status effect in this system (Wound,
 * Frostbite, Poison). Mana LOSS cascades into Life (and Negative Life, once
 * Life bottoms out) via payManaCost, matching every other way Mana can be
 * spent/drained in this system (spell casting, manual sheet edits - see
 * sheets/actor-sheet.mjs#spillManaOverflow) rather than simply discarding
 * whatever Mana couldn't absorb, as an earlier version of this function did.
 * Mana GAIN is simply clamped to max (no cascade needed for a gain).
 * Returns its findings rather than posting its own chat card - see
 * postCombatTurnStartCard.
 * @param {Actor} actor
 * @return {Promise<TurnStartTickResult>}
 */
async function handleCustomTurnStart(actor) {
  let totalDamage = 0;
  const descriptionLines = [];
  for (const def of getStatusEffectDefinitions()) {
    if (def.predefined) continue;
    const stacks = getStatusStacks(actor, def.id);
    if (stacks <= 0) continue;
    const statusName = getStatusEffectName(def.id);

    const requestedLifeChange = (Number(def.lifeChangePerStack) || 0) * stacks;
    if (requestedLifeChange) {
      const lifeChange = await applyLifeChange(actor, requestedLifeChange);
      const { lifeDelta, negativeLifeDelta } = lifeChange;
      const total = lifeDelta - negativeLifeDelta;
      if (total) {
        descriptionLines.push(formatTurnStartLifeLine(actor, Math.abs(total), total > 0, statusName));
        if (negativeLifeDelta) descriptionLines.push(formatNegativeLifeOverflowLine(actor, negativeLifeDelta));
      }
      totalDamage += damageDealtFrom(lifeChange);
    }

    const manaChange = (Number(def.manaChangePerStack) || 0) * stacks;
    if (manaChange > 0) {
      const mana = actor.system.mana;
      const newValue = clampResourceChange(mana.value, mana.max, manaChange);
      const applied = newValue - mana.value;
      if (applied) {
        await actor.update({ 'system.mana.value': mana.value + gainedMana(actor, applied) });
        descriptionLines.push(game.i18n.format('SKSK.StatusEffect.TurnStartManaGain', { amount: gainedMana(actor, applied), status: statusName }));
      }
    } else if (manaChange < 0) {
      const { manaPaid, lifeDelta, negativeLifeDelta } = await payManaCost(actor, -manaChange);
      if (manaPaid) descriptionLines.push(game.i18n.format('SKSK.StatusEffect.TurnStartManaLoss', { amount: manaPaid, status: statusName }));
      if (lifeDelta) {
        totalDamage += damageDealtFrom({ lifeDelta, negativeLifeDelta });
        descriptionLines.push(formatTurnStartLifeLine(actor, -lifeDelta, false, statusName));
        if (negativeLifeDelta) descriptionLines.push(formatNegativeLifeOverflowLine(actor, negativeLifeDelta));
      }
    }
  }
  return { damage: totalDamage, descriptionLines, extraSections: [] };
}

/**
 * Restrained's own combat-turn-start handling: the escape check due at the start of the turn (and the one bought with
 * AP) is offered as a button on the turn-start card (helpers/pendingSaves.mjs); one nobody clicks is rolled at the end
 * of the turn.
 * @param {Actor} actor
 * @return {Promise<string[]>} extraSections
 */
async function handleRestrainedTurnStart(actor) {
  const effect = getStatusEffect(actor, 'restrained');
  const timing = effect?.getFlag('sksk', 'timing');
  if (timing !== 'start' && timing !== 'apCost') return [];
  const apCost = timing === 'apCost' ? effect.getFlag('sksk', 'apCost') ?? 0 : 0;
  const statusName = getStatusEffectName('restrained');
  const dc = effect.getFlag('sksk', 'dc') ?? 0;
  const label = `${game.i18n.format('SKSK.StatusEffect.RestrainedCheck', { dc })}${apCost ? ` – ${apCost} AP` : ''}`;
  return [`<div class="sksk-roll-line"><strong>${statusName}</strong></div>${await offerPendingSave(actor, 'restrained', {}, { label, apCost })}`];
}

registerPendingSaveKind('restrained', {
  suggest: actor => recommendSaveMode(actor, RESTRAINED_SAVE),
  resolve: async (actor, data, mode) => {
    const result = await resolveRestrainedEscapeCheck(actor, mode);
    if (!result) return { html: '', done: true };
    const { roll, criticalType, dc, outcome, luckHTML } = result;
    return {
      html: `
        <div class="sksk-roll-line"><strong>${getStatusEffectName('restrained')}</strong> - ${game.i18n.format('SKSK.StatusEffect.RestrainedCheck', { dc })}: ${outcome}</div>
        ${wrapCriticalBlock(await roll.render(), criticalType)}
        ${luckHTML}
      `,
      done: getStatusStacks(actor, 'restrained') <= 0,
    };
  },
});

/**
 * Restrained's own combat-turn-end handling: an automatic escape check,
 * only when its own configured timing is "end" - folded into the combined
 * turn-end card (see postCombatTurnEndCard/handleCombatTurnEnd) rather than
 * posting its own, mirroring handleRestrainedTurnStart's own identical
 * "start" treatment.
 * @param {Actor} actor
 * @return {Promise<string[]>} extraSections
 */
async function handleRestrainedTurnEnd(actor) {
  const effect = getStatusEffect(actor, 'restrained');
  if (!effect || effect.getFlag('sksk', 'timing') !== 'end') return [];
  const result = await resolveRestrainedEscapeCheck(actor);
  if (!result) return [];
  const { roll, criticalType, dc, outcome, luckHTML } = result;
  const statusName = getStatusEffectName('restrained');
  return [`
    <div class="sksk-roll-line"><strong>${statusName}</strong> - ${game.i18n.format('SKSK.StatusEffect.RestrainedCheck', { dc })}: ${outcome}</div>
    ${wrapCriticalBlock(await roll.render(), criticalType)}
    ${luckHTML}
  `];
}

/**
 * Instabil (Unstable): every round an equipped item with this property rolls a
 * d10 - on a 10 it takes another form by itself. WHICH form is left to the
 * GM, so this only announces the result.
 * @param {Actor} actor
 * @return {Promise<string[]>}   Chat sections for the combined turn-start card.
 */
async function handleUnstableTurnStart(actor) {
  const sections = [];
  for (const item of actor.items) {
    if (!['weapon', 'armor'].includes(item.type) || !item.system.equipped) continue;
    if (!(item.system.effectiveProperties ?? []).some(entry => entry.property === 'unstable')) continue;
    const roll = await new Roll('1d10').evaluate();
    const changing = roll.total === 10 ? `<div class="sksk-roll-line"><strong>${game.i18n.format('SKSK.WeaponProperty.UnstableChanges', { item: item.name })}</strong></div>` : '';
    sections.push(`<div class="sksk-roll-line"><strong>${item.name}</strong> - ${game.i18n.localize('SKSK.WeaponProperty.UnstableRoll')}</div>${await roll.render()}${changing}`);
  }
  return sections;
}

/**
 * Concentration's own damage-response check - exported for reuse anywhere
 * else in the system that deals real damage to an actor (not just the
 * turn-start sources below), per the "implement this in the background,
 * we'll use it in various places" requirement. A no-op if the actor isn't
 * Concentrating or no damage was actually dealt. DC is (damage / 2,
 * rounded down, minimum 5); the roll is 1d20 + Constitution modifier +
 * Concentration skill level. Failure breaks Concentration outright
 * (removes the status); success leaves it in place.
 * @param {Actor} actor
 * @param {number} damage
 * @param {{disadvantage?: boolean}} [options]   disadvantage: the check is rolled
 *   with disadvantage (Magiestörend weapons) - it cancels an advantage preset.
 * @return {Promise<void>}
 */
export async function checkConcentration(actor, damage, { disadvantage = false, autoFail = false } = {}) {
  if (damage <= 0 || getStatusStacks(actor, 'concentration') <= 0) return false;

  const dc = Math.max(5, Math.floor(damage / 2));
  // A GM can flag this Concentration instance to bypass Spezial-Boni on its
  // own check - see setStatusIgnoreSpecialBonus.
  const ignoreSpecial = getStatusEffect(actor, 'concentration')?.getFlag('sksk', 'ignoreSpecialBonusOnSave');
  const conMod = actor.system.attributes?.con?.[ignoreSpecial ? 'modExcludingSpecial' : 'mod'] ?? 0;
  const concentrationLevel = getActorSkillLevel(actor, 'concentration');
  // The Elementarist ability's own Himmlische-Magie(Licht)-Ladungen bonus -
  // see resolveRestrainedEscapeCheck above.
  const formula = applyD20Malus(`1d20 + ${conMod} + ${concentrationLevel} + ${getElementalLightStatusRollBonus(actor)} + ${Number(actor.system.concentrationBonus) || 0}`, actor, 'con');
  // Fully automatic (damage-triggered) check: the GM-tab preset and the Vorteil/Nachteil keys decide the mode.
  const autoMode = automaticRollMode(actor, getRollScore(actor, { attributes: ['con'], skillKey: 'concentration' }) + statusSaveScore(actor, 'concentration'));
  const checkMode = disadvantage ? (autoMode === 'advantage' ? 'neutral' : 'disadvantage') : autoMode;
  const result = await evaluateD20WithMode(formula, actor.getRollData(), checkMode);
  const { roll, criticalType, doubleCritical } = result;
  const success = !autoFail && (resolveCheckSuccess(roll.total, dc, criticalType) || await rescueFailedSave(actor, criticalType));

  // A failed check breaks Concentration outright - if a spell (see
  // helpers/spell-rolls.mjs#rollSpellItem) was still being paid off, in AP
  // instalments or a "minutes"-unit ritual's own round countdown, that
  // cancels it too: its remaining debt is forgiven, but the Mana it
  // already cost at cast time is not refunded.
  let cancelledSpell = false;
  let cancelledChannel = false;
  if (!success) {
    cancelledChannel = await cancelChannel(actor);
    await setStatusStacks(actor, 'concentration', 0);
    if (actor.system.pendingSpell?.apCost || actor.system.pendingSpell?.roundsRemaining) {
      await actor.update({ 'system.pendingSpell': { itemId: '', apCost: 0, roundsRemaining: 0 } });
      cancelledSpell = true;
    }
  }

  const outcomeKey = criticalType === 'success' ? 'SKSK.Spell.Roll.CriticalSuccess'
    : criticalType === 'failure' ? 'SKSK.Spell.Roll.CriticalFailure'
    : success ? 'SKSK.Spell.Roll.Success' : 'SKSK.Spell.Roll.Failure';
  const outcome = game.i18n.localize(autoFail ? 'SKSK.SpellLink.AutoFail' : outcomeKey);
  // Its own dedicated rate only while a Combat is active (isCombatActive) -
  // outside of Combat this counts as a plain "skillCheck", same as a
  // manually rolled Concentration check (helpers/skillRolls.mjs#
  // rollSkillCheck), since the two are considered equivalent there.
  const concentrationTrigger = isCombatActive() ? 'concentrationCheckInCombat' : 'skillCheck';
  const fpGrant = await grantSkillUsageFp(actor, 'concentration', concentrationTrigger);
  // Luck's own "criticalRoll"/"doubleCriticalRoll" FP - any generic (non-
  // Angriffswurf) D20 roll's critical success/double critical, see
  // helpers/criticalRolls.mjs#evaluateD20WithMode.
  let luckHTML = criticalType === 'success'
    ? formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'luck', 'criticalRoll'))
    : '';
  if (doubleCritical) {
    luckHTML += formatSkillFpGrantLine(await grantSkillUsageFp(actor, 'luck', 'doubleCriticalRoll'));
  }
  const extraHTML = `
    <div class="sksk-roll-line">${game.i18n.format('SKSK.StatusEffect.ConcentrationCheck', { dc })}: ${outcome}</div>
    ${cancelledSpell ? `<div class="sksk-roll-line">${game.i18n.localize('SKSK.Spell.Roll.SpellCancelled')}</div>` : ''}
    ${cancelledChannel ? `<div class="sksk-roll-line">${game.i18n.localize('SKSK.Channel.Cancelled')}</div>` : ''}
    ${formatSkillFpGrantLine(fpGrant)}
    ${luckHTML}
  `;
  await postActionChatCard(actor, getStatusEffectName('concentration'), roll, 0, extraHTML, criticalType);
  return !success;
}

/**
 * Aktiver Manakern's own activation - grants max AND current Mana equal to
 * (Manakern skill level * 50), then starts Concentration (unless already
 * active from something else, e.g. a sustained spell), since this status'
 * own upkeep depends entirely on Concentration staying up - see
 * deactivateActiveManaCore/handleConcentrationEnded below for the reverse.
 * The max-Mana portion is a real ActiveEffect change on this same effect
 * (system.mana.bonus, ADD - see helpers/mana.mjs#computeMaxMana), applied
 * first so the current-Mana clamp below already sees the raised max; the
 * current-Mana portion is a direct actor update, since there's no "current
 * value" concept an ActiveEffect change could represent.
 *
 * Fires from the "activeManaCore" createActiveEffect hook (see sksk.mjs),
 * so this runs the same whether the status was toggled on from this
 * system's own UI (helpers/statusEffects.mjs#setStatusStacks) or Foundry's
 * native Token HUD (Actor#toggleStatusEffect) - both ultimately create the
 * same kind of ActiveEffect, so hooking its own lifecycle covers every
 * entry point uniformly rather than only the ones this system's own code
 * happens to call directly.
 * @param {Actor} actor
 * @param {ActiveEffect} effect   The just-created activeManaCore effect.
 * @return {Promise<void>}
 */
export async function activateActiveManaCore(actor, effect) {
  const bonus = getActorSkillLevel(actor, 'manaCore') * 50;
  await effect.update({
    changes: [...(effect.changes ?? []), { key: 'system.mana.bonus', mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: String(bonus) }],
  });
  const mana = actor.system.mana;
  await actor.update({ 'system.mana.value': cappedMana(mana, bonus) });
  if (getStatusStacks(actor, 'concentration') <= 0) {
    await setStatusStacks(actor, 'concentration', 1);
  }
}

/**
 * Aktiver Manakern's own deactivation, however it happened (manually
 * toggled off, or auto-cleared because Concentration broke - see
 * handleConcentrationEnded below): its own Mana-capacity bonus is already
 * gone by the time this runs (the backing ActiveEffect - and the
 * system.mana.bonus change it carried, see activateActiveManaCore above -
 * no longer exists), so current Mana simply clamps down to the new, lower
 * max - "überschüssiges Mana über dem Wert ohne diesen Effekt geht
 * verloren", rather than being preserved or refunded anywhere.
 * @param {Actor} actor
 * @return {Promise<void>}
 */
export async function deactivateActiveManaCore(actor) {
  const mana = actor.system.mana;
  if (mana.value > mana.max) await actor.update({ 'system.mana.value': mana.max });
}

/**
 * If Concentration just ended (its own backing ActiveEffect deleted - see
 * the "concentration" deleteActiveEffect hook in sksk.mjs) while Aktiver
 * Manakern is currently active, that status depends entirely on
 * Concentration staying up, so it's cleared too - which itself triggers
 * deactivateActiveManaCore above, via that same status' own
 * deleteActiveEffect hook (setStatusStacks deletes its backing effect,
 * firing the hook again for THAT deletion).
 * @param {Actor} actor
 * @return {Promise<void>}
 */
export async function handleConcentrationEnded(actor) {
  if (getStatusStacks(actor, 'activeManaCore') > 0) {
    await setStatusStacks(actor, 'activeManaCore', 0);
  }
}

/**
 * Schleichen's own "im Kampf getarnt" FP trigger: while the Concealed
 * status (see CONFIG.SKSK.predefinedStatusEffects) is active, grant
 * Stealth's "stealthRound" FP every time this actor's own Combat turn
 * begins - always silent (no chat card at all, not even folded into the
 * combined turn-start card), same as every other skill-usage FP grant
 * outside of Training (see helpers/skillFp.mjs#formatSkillFpGrantLine).
 * @param {Actor} actor
 * @return {Promise<void>}
 */
async function handleStealthTurnStart(actor) {
  // Andauernde Tarnung: the attacks of earlier turns no longer count.
  if (actor.getFlag('sksk', 'concealedAttacks')?.length) await actor.unsetFlag('sksk', 'concealedAttacks');
  if (getStatusStacks(actor, 'concealed') <= 0) return;
  await grantSkillUsageFp(actor, 'stealth', 'stealthRound');
}

/**
 * Zähigkeit's own "0 Leben, aber noch negatives Leben" FP trigger: grants
 * Tenacity's "zeroLifeRound" FP at the start of this actor's own Combat
 * turn whenever it's at 0 Life but still has Negative Life left (i.e.
 * still clinging on, not yet truly downed/dead) - always silent, same as
 * handleStealthTurnStart above.
 * @param {Actor} actor
 * @return {Promise<void>}
 */
async function handleTenacityTurnStart(actor) {
  if (actor.system.life.value > 0 || actor.system.negativeLife.value <= 0) return;
  await grantSkillUsageFp(actor, 'tenacity', 'zeroLifeRound');
}

/**
 * Totem's own per-round Mana upkeep: at this actor's own Combat turn start,
 * drains every still-active totem's own manaCostPerRound from system.mana
 * (processed in list order, sharing the one Mana pool) - a totem that can't
 * be paid for is auto-deactivated (its linked ActiveEffect's disabled flag
 * flips back to true) instead of ever pushing Mana negative. Returns its
 * findings rather than posting its own chat card - folded into the
 * combined turn-start card instead, see postCombatTurnStartCard. See apps/
 * totem-dialog.mjs#toggleTotemActive for the player-triggered activate/
 * deactivate flow this mirrors.
 * @param {Actor} actor
 * @return {Promise<string[]>} descriptionLines
 */
async function handleTotemTurnStart(actor) {
  const totems = actor.system.totems ?? [];
  if (!totems.some(entry => entry.active)) return [];

  let mana = actor.system.mana.value;
  const updated = [];
  const deactivatedNames = [];
  for (const entry of totems) {
    if (!entry.active) { updated.push(entry); continue; }
    const cost = manaCostWith(actor.system, entry.manaCostPerRound ?? 0);
    if (mana >= cost && !(cost > 0 && isManaBlocked(actor.system))) {
      mana -= cost;
      updated.push(entry);
    } else {
      updated.push({ ...entry, active: false });
      deactivatedNames.push(entry.name || '?');
      const effect = entry.effectId ? actor.effects.get(entry.effectId) : null;
      if (effect) await effect.update({ disabled: true });
    }
  }

  const updates = { 'system.totems': updated };
  if (mana !== actor.system.mana.value) updates['system.mana.value'] = mana;
  await actor.update(updates);

  return deactivatedNames.map(name => game.i18n.format('SKSK.TotemDialog.AutoDeactivated', { name }));
}

/**
 * The Elementarist ability's own turn-start effects (helpers/
 * elementalChargeEffects.mjs) - Lebensmagie-Ladungen heal 1 Leben each,
 * Naturmagie-Ladungen generate 1 Mana each (both already scaled for
 * Trickkunst-Ladungen/Spezialisierung by their own getter). Folded into the
 * combined turn-start card like every other passive tick here, rather than
 * posting its own.
 * @param {Actor} actor
 * @return {Promise<string[]>}   Description lines for any heal/Mana gained.
 */
async function handleElementalChargeTurnStart(actor) {
  const lines = [];

  const heal = getElementalLifeChargeHeal(actor);
  if (heal > 0) {
    const { lifeDelta } = await applyLifeChange(actor, heal);
    if (lifeDelta > 0) {
      lines.push(game.i18n.format('SKSK.StatusEffect.ElementalChargeLifeHeal', { amount: lifeDelta }));
    }
  }

  const manaGen = getElementalNatureManaGen(actor);
  if (manaGen > 0) {
    const oldValue = actor.system.mana.value;
    const newValue = cappedMana(actor.system.mana, gainedMana(actor, manaGen));
    if (newValue !== oldValue) {
      await actor.update({ 'system.mana.value': newValue });
      lines.push(game.i18n.format('SKSK.StatusEffect.ElementalChargeManaGen', { amount: newValue - oldValue }));
    }
  }

  return lines;
}

/**
 * system.manaRegenTurnStart (an Active Effect target, e.g. the Druid's
 * Naturstrom): Mana regained at the start of this actor's own Combat turn.
 * Outside of Combat the same amount is counted once per 10 minutes - see
 * helpers/passiveRegen.mjs.
 * @param {Actor} actor
 * @return {Promise<string[]>}   Description lines for the Mana gained.
 */
async function handleManaRegenTurnStart(actor) {
  // Entspannende Melodie (system.songManaRegen): so many times the own passive regeneration on top.
  const song = (actor.system.songManaRegen ?? 0) > 0
    ? actor.system.songManaRegen * Math.max(0, computePassiveManaRegenPerSegment(actor)) : 0;
  const amount = (actor.system.manaRegenTurnStart ?? 0) + song;
  if (amount <= 0) return [];
  const mana = actor.system.mana;
  const newValue = clampResourceChange(mana.value, mana.max, gainedMana(actor, amount));
  if (newValue === mana.value) return [];
  await actor.update({ 'system.mana.value': newValue });
  return [game.i18n.format('SKSK.StatusEffect.TurnStartManaRegen', { amount: newValue - mana.value })];
}

/**
 * system.lifeRegenTurnStart (an Active Effect target): Life regained at the start of this actor's own
 * Combat turn. Outside of Combat helpers/passiveRegen.mjs counts it (or the out-of-combat keys).
 * @param {Actor} actor
 * @return {Promise<string[]>}   Description lines for the Life gained.
 */
async function handleLifeRegenTurnStart(actor) {
  let amount = Math.max(0, actor.system.lifeRegenTurnStart ?? 0);
  // Untoter Champion: dice plus the Constitution modifier.
  for (const effect of actor.effects ?? []) {
    const dice = effect.disabled ? 0 : effect.flags?.sksk?.champion?.regenDice ?? 0;
    if (!dice) continue;
    // Lied der Linderung: more dice of the same size.
    const roll = await new Roll(`${dice + (Number(actor.system.healExtraDice) || 0)}d4 + ${actor.system.attributes?.con?.mod ?? 0}`).evaluate();
    amount += Math.max(0, roll.total);
  }
  if (amount <= 0) return [];
  const { lifeDelta } = await applyLifeChange(actor, amount);
  return lifeDelta > 0 ? [game.i18n.format('SKSK.StatusEffect.TurnStartLifeRegen', { amount: lifeDelta })] : [];
}

/**
 * system.manaCostPerRound / system.lifeCostPerRound (Active Effect targets): Mana and Life lost at the start of
 * every one of this actor's own Combat turns. Mana beyond 0 is taken from the Life; Life is paid like damage, so
 * once it is 0 the rest comes off the Negative Life.
 * @param {Actor} actor
 * @return {Promise<string[]>}   Description lines for what was paid.
 */
async function handleRoundCostTurnStart(actor) {
  const lines = [];
  // Manaverschwendung raises running costs too; under Sperre the Life is not taken instead.
  const manaCost = isManaBlocked(actor.system) ? 0 : manaCostWith(actor.system, Math.max(0, actor.system.manaCostPerRound ?? 0));
  let lifeCost = Math.max(0, actor.system.lifeCostPerRound ?? 0);
  if (manaCost > 0) {
    // What the Mana cannot pay comes off the Life instead.
    const mana = actor.system.mana;
    const paid = Math.min(mana.value, manaCost);
    if (paid > 0) {
      await actor.update({ 'system.mana.value': mana.value - paid });
      lines.push(game.i18n.format('SKSK.StatusEffect.TurnStartManaCost', { amount: paid }));
    }
    lifeCost += manaCost - paid;
  }
  // Life is paid like damage: what it cannot pay comes off the Negative Life.
  if (lifeCost > 0) {
    await applyLifeChange(actor, -lifeCost, { cost: true });
    lines.push(game.i18n.format('SKSK.StatusEffect.TurnStartLifeCost', { amount: lifeCost }));
  }
  return lines;
}

/**
 * Drains manaCost from CURRENT mana, once per Combat turn start, for every
 * sustaining Spell Item on this actor whose manaCostPerRound is set (see
 * data/spell.mjs#sustaining/manaCostPerRound/upkeep) - same per-round-
 * drain/auto-deactivate pattern as handleTotemTurnStart above. Upkeep
 * itself (a continuous max-mana reduction) needs no turn-start handling -
 * see helpers/mana.mjs#computeMaxMana, which reads system.sustaining
 * directly every time max mana is recomputed.
 * @param {Actor} actor
 * @return {Promise<string[]>}   Description lines for any auto-deactivation.
 */
async function handleSpellUpkeepTurnStart(actor) {
  // Songs pay for themselves (helpers/songs.mjs#handleSongTurnStart).
  const spells = actor.items.filter(i => i.type === 'spell' && i.system.sustaining && i.system.manaCostPerRound && !i.system.rules?.song);
  if (!spells.length) return [];

  let mana = actor.system.mana.value;
  let life = 0;
  const deactivatedNames = [];
  const itemUpdates = [];
  for (const item of spells) {
    // Manastärkung: every further effect picked at the cast costs its Mana each round too.
    const picked = item.getFlag('sksk', 'effectChoice')?.length ?? 0;
    const cost = manaCostWith(actor.system, (item.system.manaCostVariable ? (item.system.variableManaPaid ?? 0) : (item.system.manaCost ?? 0))
      + choiceMana(item.system.rules?.choiceExtraMana, picked));
    // Dualfokus: as much Life as Mana - if either is not there, the spell ends.
    const lifeCost = item.system.rules?.upkeepLife ? cost : 0;
    if (mana >= cost && !(cost > 0 && isManaBlocked(actor.system)) && actor.system.life.value - life >= lifeCost) {
      mana -= cost;
      life += lifeCost;
    } else {
      itemUpdates.push({ _id: item.id, 'system.sustaining': false });
      deactivatedNames.push(item.name);
    }
  }

  if (mana !== actor.system.mana.value) await actor.update({ 'system.mana.value': mana });
  if (life > 0) await applyLifeChange(actor, -life, { cost: true });
  if (itemUpdates.length) await actor.updateEmbeddedDocuments('Item', itemUpdates);

  return [...(life > 0 ? [game.i18n.format('SKSK.StatusEffect.TurnStartLifeCost', { amount: life })] : []),
    ...deactivatedNames.map(name => game.i18n.format('SKSK.Spell.UpkeepAutoDeactivated', { name }))];
}

/**
 * Whether a Technique's own "active" flag represents a genuine duration-
 * ticking buff (stand, or an "effect" targeting its own wielder) rather
 * than a "primed, awaiting the next weapon/Martial Arts attack" marker
 * (attackBonus, or an "effect" targeting the attack's own target) - see
 * data/technique.mjs.
 * @param {Item} item
 * @return {boolean}
 */
function techniqueHasDuration(item) {
  return item.system.category === 'stand' || (item.system.category === 'effect' && item.system.effectTarget === 'self');
}

/**
 * Technique's own per-round ticking, at this actor's own Combat turn start:
 * every still-active stand/self-effect Technique's own duration counts down
 * by 1, auto-deactivating (disabling its own linked ActiveEffect, starting
 * its own cooldown, per techniqueCooldownStart's "+1 grace round"
 * rule) once it hits 0 - see helpers/technique-rolls.mjs#
 * toggleStandTechnique for the player-triggered equivalent (which starts
 * the same cooldown, but posts its own separate "Deaktiviert" card instead
 * of announcing it here - the cooldown announcement below is specific to
 * natural expiry, the only cooldown-starting event that happens silently
 * during turn-start processing). Every Technique currently on cooldown
 * (inactive, roundsRemaining > 0) also counts down by 1 - regardless of
 * which of the four ways it went on cooldown (expiry here, manual
 * deactivation, consumption, or direct-effect activation - see
 * technique-rolls.mjs) - granting Technique's own "techniqueCooldownRound"
 * FP for each round elapsed, always silent (see handleStealthTurnStart
 * above), but now reporting how many rounds remain (or that it's ready
 * again) as a description line either way. Primed-but-not-duration-based
 * Techniques (attackBonus, or an "effect" targeting the attack's own
 * target) aren't touched here at all - they stay primed until consumed by
 * this actor's next weapon/Martial Arts attack (helpers/actions.mjs) or
 * manually cancelled. Returns its findings rather than posting its own
 * chat card - folded into the combined turn-start card instead, see
 * postCombatTurnStartCard.
 * @param {Actor} actor
 * @return {Promise<string[]>} descriptionLines
 */
async function handleTechniqueTurnStart(actor) {
  const techniques = actor.items.filter(i => i.type === 'technique');
  if (!techniques.length) return [];

  const descriptionLines = [];
  for (const item of techniques) {
    if (item.system.active && techniqueHasDuration(item)) {
      const remaining = (item.system.roundsRemaining ?? 0) - 1;
      if (remaining > 0) {
        await item.update({ 'system.roundsRemaining': remaining });
      } else {
        const effect = item.system.effectId ? actor.effects.get(item.system.effectId) : null;
        if (effect) await effect.update({ disabled: true });
        const cooldownStart = techniqueCooldownStart(item);
        await item.update({ 'system.active': false, 'system.roundsRemaining': cooldownStart });
        descriptionLines.push(game.i18n.format('SKSK.Technique.Expired', { name: item.name }));
        descriptionLines.push(...await onTechniqueExpired(actor, item));
        if (cooldownStart > 0) {
          descriptionLines.push(game.i18n.format('SKSK.Technique.CooldownStarted', { name: item.name, rounds: item.system.cooldownRounds }));
        }
      }
      continue;
    }

    if (!item.system.active && (item.system.roundsRemaining ?? 0) > 0) {
      await grantSkillUsageFp(actor, 'technique', 'techniqueCooldownRound');
      const remaining = Math.max(0, item.system.roundsRemaining - 1);
      await item.update({ 'system.roundsRemaining': remaining });
      // Treibende Melodie: the round it saved still gives its FP.
      if (remaining === 0 && item.getFlag('sksk', 'songCut')) {
        await grantSkillUsageFp(actor, 'technique', 'techniqueCooldownRound');
        await item.unsetFlag('sksk', 'songCut');
      }
      descriptionLines.push(remaining > 0
        ? game.i18n.format('SKSK.Technique.CooldownRemaining', { name: item.name, rounds: remaining })
        : game.i18n.format('SKSK.Technique.CooldownComplete', { name: item.name }));
    }
  }

  return descriptionLines;
}

/**
 * Advance every Technique an actor owns by a number of Combat-round-sized
 * time steps that elapsed OUTSIDE the Combat tracker's own per-turn ticking
 * (see handleTechniqueTurnStart) - helpers/calendarIntegration.mjs turns
 * Calendaria's world-time advances into rounds (CONFIG.time.roundTime
 * seconds each, 6 by default) and calls this: a still-active stand/self-
 * effect Technique counts its remaining duration down, auto-deactivating
 * (disabling its own linked ActiveEffect) once the elapsed rounds cover it,
 * starting its cooldown - with whatever rounds were left over beyond the
 * duration already counted against that cooldown, unlike turn-start
 * ticking there's no "+1 grace round" here, since no turn-start tick
 * follows - and a Technique already on cooldown simply counts it down.
 * Unlike a manual Deactivate outside Combat (see helpers/technique-rolls.mjs#
 * resolveCooldownStart's own outside-Combat waiver),
 * natural expiry through elapsed time DOES start a cooldown, whether or not
 * a Combat is running. Grants no cooldown-round FP (only a real Combat round
 * does, see handleTechniqueTurnStart). A primed attackBonus/attackTarget
 * Technique has no duration and is left alone.
 * @param {Actor} actor
 * @param {number} rounds   Whole rounds that elapsed (> 0).
 * @return {Promise<string[]>} description lines for whatever changed state.
 */
export async function advanceTechniquesByRounds(actor, rounds) {
  const lines = [];
  if (!(rounds > 0)) return lines;

  for (const item of actor.items.filter(i => i.type === 'technique')) {
    const remaining = item.system.roundsRemaining ?? 0;

    if (item.system.active && techniqueHasDuration(item)) {
      if (rounds < remaining) {
        await item.update({ 'system.roundsRemaining': remaining - rounds });
        continue;
      }
      const effect = item.system.effectId ? actor.effects.get(item.system.effectId) : null;
      if (effect && !effect.disabled) await effect.update({ disabled: true });
      const cooldown = item.flags?.sksk?.cooldownOverride ?? item.system.cooldownRounds ?? 0;
      const cooldownLeft = Math.max(0, cooldown - (rounds - remaining));
      await item.update({ 'system.active': false, 'system.roundsRemaining': cooldownLeft });
      lines.push(game.i18n.format('SKSK.Technique.Expired', { name: item.name }));
      lines.push(...await onTechniqueExpired(actor, item));
      if (cooldown > 0) {
        lines.push(game.i18n.format('SKSK.Technique.CooldownStarted', { name: item.name, rounds: cooldown }));
        lines.push(cooldownLeft > 0
          ? game.i18n.format('SKSK.Technique.CooldownRemaining', { name: item.name, rounds: cooldownLeft })
          : game.i18n.format('SKSK.Technique.CooldownComplete', { name: item.name }));
      }
      continue;
    }

    if (!item.system.active && remaining > 0) {
      const cooldownLeft = Math.max(0, remaining - rounds);
      await item.update({ 'system.roundsRemaining': cooldownLeft });
      lines.push(cooldownLeft > 0
        ? game.i18n.format('SKSK.Technique.CooldownRemaining', { name: item.name, rounds: cooldownLeft })
        : game.i18n.format('SKSK.Technique.CooldownComplete', { name: item.name }));
    }
  }
  return lines;
}

/**
 * Which of "SKSK.StatusEffect.TurnStartBeginsMale"/"...Female" an actor's
 * own system.gender (see data/actor-base.mjs, Character tab's Data section)
 * resolves to - male/genderless use the male form, female/hermaphrodite use
 * the female form, per the design's own pairing (there's no third/neutral
 * form for this particular line).
 * @param {Actor} actor
 * @return {string}
 */
function turnStartBeginsKeyFor(actor) {
  return actor.system.gender === 'female' || actor.system.gender === 'hermaphrodite'
    ? 'SKSK.StatusEffect.TurnStartBeginsFemale'
    : 'SKSK.StatusEffect.TurnStartBeginsMale';
}

/**
 * Post the ONE combined turn-start chat card announcing whichever actor's
 * Combat turn is beginning (see handleCombatTurnStart) - headed with the
 * actor's own name (not a status effect's; the description below never
 * repeats it), always posted so a GM always sees whose turn started, even
 * on a turn where nothing at all ticked (the plain, gendered "begins their
 * turn" line below - see turnStartBeginsKeyFor). Whenever Poison/Frostbite/
 * Wound/custom status effects actually had something to report this turn,
 * that plain line is replaced by a single joined description sentence
 * covering every damage/healing/Mana tick instead, followed by each Poison
 * severity's own passive save roll block, if any triggered this round.
 * @param {Actor} actor
 * @param {string[]} descriptionLines
 * @param {string[]} extraSections
 * @return {Promise<ChatMessage>}
 */
async function postCombatTurnStartCard(actor, descriptionLines, extraSections) {
  const description = descriptionLines.length
    ? descriptionLines.join(' ')
    : game.i18n.localize(turnStartBeginsKeyFor(actor));

  const parts = [formatRollCardHeading(actor.name), `<div class="sksk-roll-description">${description}</div>`];
  parts.push(...extraSections);

  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: actor.name,
    content: `<div class="sksk-chat-card sksk-action-card">${parts.join('')}</div>`,
    rolls: [],
  };
  ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
  return ChatMessage.create(messageData);
}

/**
 * The temporary effects an actor carries at the start of its turn (a running self effect or boost, a timed buff), as one
 * section of the turn-start card - so the user and the GM are reminded of them (an aura that still has to be paid or that
 * grows every round). Not listed: status effects (they have their own lines), the dodge state and managed talent effects.
 * @param {Actor} actor
 * @return {string}   The HTML section, "" if there is nothing to list.
 */
export function handleActiveEffectReminder(actor) {
  const esc = foundry.utils.escapeHTML;
  const lines = [];
  for (const effect of actor.effects) {
    if (effect.disabled || effect.transfer || effect.statuses?.size) continue;
    const flags = effect.flags?.sksk ?? {};
    if (flags.dodge || flags.skillChoiceEffect || flags.elementChoiceEffect || flags.companionOf) continue;
    let temporary = false;
    try { temporary = !!effect.isTemporary; } catch (error) { temporary = false; }
    if (!temporary) continue;
    let remaining = '';
    try { remaining = effect.duration?.label ?? ''; } catch (error) { remaining = ''; }
    const text = String(effect.description ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    lines.push(`<div class="sksk-roll-line"><strong>${esc(effect.name)}</strong>${remaining ? ` (${esc(remaining)})` : ''}${text ? `: ${esc(text)}` : ''}</div>`);
  }
  if (!lines.length) return '';
  return `<div class="sksk-roll-description"><strong>${game.i18n.localize('SKSK.SelfEffect.ActiveReminder')}</strong></div>${lines.join('')}`;
}

/**
 * Called once for whichever actor's Combat turn is beginning (see the
 * "combatTurnChange" hook in sksk.mjs) - refills AP/RP and pays down any
 * pending spell's AP debt (see handleActionPointsTurnStart, which also
 * returns Dazed's own AP-drain line), then every active Poison severity's
 * damage/check cycle, Frostbite's damage tick, Wound's summed damage,
 * custom status effects' own Life/Mana turn-start ticks (see
 * handlePoisonTurnStart/handleFrostbiteTurnStart/handleWoundTurnStart/
 * handleCustomTurnStart), Restrained's automatic escape check (only if
 * timed to "start" - see handleRestrainedTurnStart), Totem's per-round Mana
 * upkeep (auto-deactivating any totem it can't afford), and Technique's own
 * duration/cooldown ticking (auto-deactivating any expired stand/self-
 * effect; its own cooldown-round FP grant is silent, see
 * handleTechniqueTurnStart) - all folded into ONE combined chat card (see
 * postCombatTurnStartCard) instead of each posting its own: a single
 * heading with the actor's own name, one joined description sentence
 * covering every damage/healing/Mana/Dazed/Totem/Technique-expiry line, and
 * every Poison/Restrained passive save roll block. Concentration's check
 * runs against however much of the Poison/Frostbite/Wound/custom damage
 * actually landed (checked once for the round's total, not once per
 * source - Dazed/Restrained/Totem/Technique don't deal Life damage, so they
 * don't factor in here). Schleichen's Concealed-status FP trigger and
 * Zähigkeit's 0-Life FP trigger are always silent (no chat card at all, see
 * handleStealthTurnStart/handleTenacityTurnStart) - not folded into the
 * card since there's nothing to show. A bound Soul Path's own active Path
 * Abilities' duration/cooldown ticking (helpers/soulPathRolls.mjs#
 * handlePathAbilityTurnStart, same shape as Technique's own stand ticking,
 * minus the cooldown-round FP grant - no such trigger exists for Path
 * Abilities) is folded in too, same as the Elementarist ability's own
 * Lebensmagie-heal/Naturmagie-Mana-Ladungen effects (see
 * handleElementalChargeTurnStart) and every active Class/Species/Talent
 * "Fähigkeit"'s own identically-shaped duration/cooldown ticking (see
 * helpers/abilityRolls.mjs#handleAbilityTurnStart).
 * @param {Actor} actor
 * @param {number} round
 * @return {Promise<void>}
 */
export async function handleCombatTurnStart(actor, round) {
  // Saving throws offered on an earlier turn card are over (helpers/pendingSaves.mjs).
  await clearPendingSaves(actor);
  // Spell effects that have run out (helpers/spellLinks.mjs).
  await checkSpellLinks();
  // Momentum (Kinetiker): the distance moved is counted anew every turn.
  if ((actor.system.momentum ?? 0) > 0) await actor.update({ 'system.momentum': 0 });
  // Wiedergeburt des Phönix: a dead one comes back before its turn goes on.
  await reviveDead(actor);
  // Zeitmagie (helpers/timeSpells.mjs): what waited for this turn starts; in stopped time nothing else happens.
  const time = await handleTimeTurnStart(actor);
  if (time.frozen) {
    await postCombatTurnStartCard(actor, [], time.lines);
    return;
  }
  const { descriptionLines: dazedLines, sections: zoneSections } = await handleActionPointsTurnStart(actor);
  const devoured = await handleDevouredTurnStart(actor);
  const unstableSections = await handleUnstableTurnStart(actor);

  const poison = await handlePoisonTurnStart(actor, round);
  const frostbite = await handleFrostbiteTurnStart(actor);
  const wound = await handleWoundTurnStart(actor);
  const custom = await handleCustomTurnStart(actor);
  await expireDraconicLock(actor);
  const burning = await handleBurningBloodTurnStart(actor);
  const toxicity = await handleToxicityTurnStart(actor);
  const restrainedSections = [...await handleRestrainedTurnStart(actor), ...await offerChainSaves(actor)];
  // Erkenne ...: what is sensed now.
  await handleDetectionTurnStart(actor);
  const totemLines = await handleTotemTurnStart(actor);
  const techniqueLines = await handleTechniqueTurnStart(actor);
  const spellUpkeepLines = [...await handleSongTurnStart(actor), ...await handleSpellUpkeepTurnStart(actor)];
  const elementalChargeLines = await handleElementalChargeTurnStart(actor);
  const pathAbilityLines = await handlePathAbilityTurnStart(actor);
  const abilityLines = await handleAbilityTurnStart(actor);
  abilityLines.push(...await handleTurnRegeneration(actor));
  abilityLines.push(...await handleShapeTurnStart(actor));
  abilityLines.push(...await handleInspirationAuraTurnStart(actor));
  abilityLines.push(...await handleHuntCallTurnStart(actor));
  await handleAttackStackTurnStart(actor);
  abilityLines.push(...await handleHoldDamageTurnStart(actor));
  const barrierLines = await handleBarrierTurnStart(actor);
  const manaRegenLines = [...await handleManaRegenTurnStart(actor), ...await handleLifeRegenTurnStart(actor), ...await handleRoundCostTurnStart(actor)];

  const totalDamage = poison.damage + frostbite.damage + wound.damage + custom.damage + burning.damage + toxicity.damage;
  const descriptionLines = [
    ...dazedLines,
    ...poison.descriptionLines, ...frostbite.descriptionLines, ...wound.descriptionLines, ...custom.descriptionLines,
    ...burning.descriptionLines, ...toxicity.descriptionLines,
    ...totemLines, ...techniqueLines, ...spellUpkeepLines, ...elementalChargeLines, ...pathAbilityLines, ...abilityLines, ...barrierLines, ...manaRegenLines,
    ...devoured.lines,
  ];
  const extraSections = [
    ...poison.extraSections, ...frostbite.extraSections, ...wound.extraSections, ...custom.extraSections,
    ...restrainedSections, ...unstableSections, ...zoneSections, ...devoured.sections,
  ];
  extraSections.push(...time.lines);
  const lifeLeft = () => actor.system.life.value + actor.system.negativeLife.value;
  const beforeAreas = lifeLeft();
  // After-effects of spells and the areas the creature starts its turn in (helpers/ongoing.mjs, spellArea.mjs).
  extraSections.push(...await handleBallTurns(actor), ...await handleAreaRounds(actor), ...await handleOngoingTurn(actor, 'turnStart'), ...await handleAreaTurn(actor, 'turnStart'));
  // Raummagie: back from the other plane, and the crushing of an obstacle one is stuck in.
  extraSections.push(...await handlePlaneTurn(actor, 'turnStart'), ...await handleEmbeddedTurnStart(actor));
  // Über-Beschleunigung: what hurts at a turn start hurts twice.
  const times = actor.system.turnDamageMultiplier ?? 0;
  const hurt = totalDamage + Math.max(0, beforeAreas - lifeLeft());
  if (times > 1 && hurt > 0) {
    await applyLifeChange(actor, -hurt * (times - 1));
    extraSections.push(`<div class="sksk-roll-line">${game.i18n.format('SKSK.Time.DoubleDamage', { amount: hurt * (times - 1) })}</div>`);
  }
  const reminder = handleActiveEffectReminder(actor);
  if (reminder) extraSections.push(reminder);
  // Auras: the creature's own widened ones end, the ones it stands in ask for their saving throw.
  await resetAuraBoosts(actor);
  extraSections.push(...turnAuraSections(actor));
  await postCombatTurnStartCard(actor, descriptionLines, extraSections);

  await checkConcentration(actor, totalDamage);
  await handleStealthTurnStart(actor);
  await handleTenacityTurnStart(actor);
}

/**
 * A further turn in the time a Momentstop holds: the points are back and the creature's own statuses act, nothing of
 * the surroundings does.
 * @param {Actor} actor
 * @param {string} title   The line over the card.
 * @param {string} tail    What follows (the button of the next turn).
 */
export async function handleFrozenSelfTurn(actor, title, tail = '') {
  const { descriptionLines: dazedLines, sections } = await handleActionPointsTurnStart(actor);
  const round = game.combat?.round ?? 0;
  const poison = await handlePoisonTurnStart(actor, round);
  const frostbite = await handleFrostbiteTurnStart(actor);
  const wound = await handleWoundTurnStart(actor);
  const custom = await handleCustomTurnStart(actor);
  const ticks = [poison, frostbite, wound, custom];
  await postCombatTurnStartCard(actor, [title, ...dazedLines, ...ticks.flatMap(tick => tick.descriptionLines)],
    [...ticks.flatMap(tick => tick.extraSections), ...sections, tail]);
}

/**
 * Post the combined turn-end chat card, mirroring postCombatTurnStartCard's
 * own shape but only ever called when there's actually something to show
 * (unlike the turn-start card, there's no "begins their turn" filler line
 * to fall back on here) - see handleCombatTurnEnd, currently its only
 * caller.
 * @param {Actor} actor
 * @param {string[]} extraSections
 * @return {Promise<ChatMessage>}
 */
async function postCombatTurnEndCard(actor, extraSections) {
  const parts = [formatRollCardHeading(actor.name), ...extraSections];
  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: actor.name,
    content: `<div class="sksk-chat-card sksk-action-card">${parts.join('')}</div>`,
    rolls: [],
  };
  ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
  return ChatMessage.create(messageData);
}

/**
 * Called once for whichever actor's Combat turn is ending (the OUTGOING
 * combatant, right before the "combatTurn" hook's own turn advances) -
 * runs Restrained's automatic escape check (if timed to "end"), folded into
 * one combined turn-end card (see postCombatTurnEndCard) rather than
 * posting its own - only posted at all when there's actually something to
 * report (currently only ever Restrained's own check).
 * @param {Actor} actor
 * @return {Promise<void>}
 */
export async function handleCombatTurnEnd(actor) {
  // Statuses that last until the end of this creature's turn (helpers/rogueAbilities.mjs).
  for (const effect of actor.effects.filter(entry => entry.getFlag('sksk', 'endsAtTurnEnd') !== undefined)) {
    const skip = Number(effect.getFlag('sksk', 'endsAtTurnEnd')) || 0;
    if (skip > 0) await effect.setFlag('sksk', 'endsAtTurnEnd', skip - 1);
    else await effect.delete();
  }
  const extraSections = await settlePendingSaves(actor);
  extraSections.push(...await handleRestrainedTurnEnd(actor));
  extraSections.push(...await handleTechniqueTurnEnd(actor));
  extraSections.push(...await handleOngoingTurn(actor, 'turnEnd'), ...await handleAreaTurn(actor, 'turnEnd'));
  // Chaossturm: it drifts after its caster's turn.
  extraSections.push(...await handleDriftingAreas(actor));
  extraSections.push(...await handlePlaneTurn(actor, 'turnEnd'));
  // Resources (Ressourcen-Definitionen) with a "turn end" recovery rule (Blutdurst falls to 0).
  const resourceLines = await recoverResources(actor, { mode: 'turnEnd' });
  if (resourceLines.length) extraSections.push(...resourceLines.map(line => `<div class="sksk-roll-line">${line}</div>`));
  if (extraSections.length) await postCombatTurnEndCard(actor, extraSections);
}
