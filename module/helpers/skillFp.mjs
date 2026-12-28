import {
  getSkillLabel, getActorSkillLevel, findSkillDefinition, getSkillPointThreshold, computeSkillBonusTotals, getSkillTrainingLimit,
} from './skills.mjs';
import { getExtraFaithList, getActorPatron, getActorPatrons, isPatronSkill } from './religion.mjs';
import { grantHeroPointOnCritical } from './heroPoints.mjs';
import { lineRankBonuses, FP_BONUS_TYPES } from './bloodlines.mjs';

/**
 * The training limit for new FP (helpers/skills.mjs#getSkillTrainingLimit - Resistances: 3 levels above the permanent
 * level): pending "gain" and integrated points together never accumulate beyond what the limit level needs. Mirrors
 * getSkillLevel's baseline-subtraction math. Points already on the skill stay as they are (the level they give is
 * limited as well). A no-op for a skill without a limit.
 * @param {Actor} actor
 * @param {string} skillKey
 * @param {number} amount   The FP amount that would otherwise be granted.
 * @return {number} The amount actually still grantable - may be less, or 0.
 */
export function capTrainingGain(actor, skillKey, amount) {
  const maxLevel = findSkillDefinition(skillKey)?.maxLevel;
  if (maxLevel !== 5 && maxLevel !== 10) return amount;
  const total = computeSkillBonusTotals(actor)[skillKey] ?? 0;
  const limit = getSkillTrainingLimit(actor, skillKey, total);
  if (limit >= maxLevel && !(skillKey in (CONFIG.SKSK.skills.resistances ?? {}))) return amount;
  const bonus = Math.max(0, Math.min(maxLevel, total));
  const baseline = bonus > 0 ? getSkillPointThreshold(bonus, maxLevel) : 0;
  const maxAllowedPoints = getSkillPointThreshold(limit, maxLevel) - baseline;
  if (Number.isNaN(maxAllowedPoints)) return amount;

  const data = actor.system.skills?.[skillKey] ?? {};
  const alreadyAccumulated = (data.points ?? 0) + (data.gain ?? 0);
  const room = Math.max(0, maxAllowedPoints - alreadyAccumulated);
  return Math.min(amount, room);
}

/**
 * Every fpGainBonuses entry targeting the given skill, gathered from both
 * delivery paths: an owned item's own system.fpGainBonuses array (item.mjs/
 * weapon.mjs/armor.mjs/species.mjs/class.mjs/talent.mjs/soulPath.mjs), and
 * any active (non-disabled, not suppressed) ActiveEffect on the actor - also the ones an owned
 * Class/Species/Talent transfers to it - carrying a flags.sksk.fpGainBonuses array - the latter is how a custom Status Effect
 * delivers the same bonus shape, pre-scaled by its own stack count at
 * application time (see helpers/statusEffects.mjs#setStatusStacks).
 * @param {Actor} actor
 * @param {string} skillKey
 * @return {Array<{skill: string, bonusType: string, amount: number, allowZero: boolean}>}
 */
function collectSkillFpGainBonusEntries(actor, skillKey) {
  const entries = [];
  for (const item of actor.items) {
    for (const entry of item.system.fpGainBonuses ?? []) {
      if (entry.skill === skillKey) entries.push(entry);
    }
  }
  for (const effect of actor.allApplicableEffects?.() ?? actor.effects) {
    if (effect.disabled || effect.isSuppressed) continue;
    for (const entry of effect.getFlag('sksk', 'fpGainBonuses') ?? []) {
      if (entry.skill === skillKey) entries.push(entry);
    }
  }
  // Blutlinien with a chosen skill (Für Großes bestimmt): extra or percent FP by the blood grade.
  for (const item of actor.items) {
    if (item.type !== 'bloodline') continue;
    for (const row of lineRankBonuses(item, actor.items)) {
      if (row.key !== skillKey || !FP_BONUS_TYPES.includes(row.type)) continue;
      entries.push({ skill: skillKey, bonusType: row.type === 'fpExtra' ? 'positive' : 'multiplicative', amount: row.bonus, allowZero: false });
    }
  }
  // Priester (Stimme des Glaubens): more FP in the skills the Patron favors.
  const patronPercent = Number(actor.system?.patronSkillFpPercent) || 0;
  if (patronPercent > 0) {
    if (isPatronSkill(getActorPatron(actor), skillKey)) {
      entries.push({ skill: skillKey, bonusType: 'multiplicative', amount: patronPercent, allowZero: false });
    } else if ((Number(actor.system?.extraPatronClassEffects) || 0) > 0
      && getActorPatrons(actor).some(({ kind, deity }) => kind === 'extraPatron' && isPatronSkill(deity, skillKey))) {
      // Niedere Gunst: a Zusatzpatron counts too, at half strength.
      entries.push({ skill: skillKey, bonusType: 'multiplicative', amount: Math.floor(patronPercent / 2), allowZero: false });
    }
  }
  return evaluateFpAmounts(actor, entries);
}

/**
 * An amount may be a formula ("1 + min(@bloodGrade, 1)", Wachstum of a Blutlinie): it is worked out now, and an entry
 * that comes to 0 is dropped (a 0 percent entry would still raise the floor of the multiplicative step).
 * @param {Actor} actor
 * @param {object[]} entries
 * @return {object[]}
 */
function evaluateFpAmounts(actor, entries) {
  let data = null;
  return entries.flatMap((entry) => {
    if (typeof entry.amount !== 'string' || Number.isFinite(Number(entry.amount))) return [entry];
    let amount = 0;
    try {
      data ??= actor.getRollData();
      amount = new Roll(entry.amount, data).evaluateSync({ strict: false }).total;
    } catch (error) {
      console.warn(`SKSK | Bad FP bonus formula "${entry.amount}"`, error);
    }
    return Number.isFinite(amount) && amount !== 0 ? [{ ...entry, amount }] : [];
  });
}

/**
 * Whether the actor's skill already stands at its maximum level.
 * @param {Actor} actor
 * @param {string} skillKey
 * @return {boolean}
 */
function isSkillAtMaxLevel(actor, skillKey) {
  const maxLevel = findSkillDefinition(skillKey)?.maxLevel;
  return Number.isFinite(maxLevel) && getActorSkillLevel(actor, skillKey) >= maxLevel;
}

/**
 * The extra percentage on every Seelenmacht (Soul Power) gain: the multiplicative fpGainBonuses entries of
 * active effects that carry "soulPowerAtMax" (Dämon Seelenwuchs) count for Seelenmacht instead of their skill
 * once that skill is at its maximum level.
 * @param {Actor} actor
 * @return {number}   The percent, 0 if none.
 */
function getSoulPowerGainPercent(actor) {
  let percent = 0;
  for (const effect of actor.allApplicableEffects?.() ?? actor.effects) {
    if (effect.disabled || effect.isSuppressed) continue;
    for (const entry of effect.getFlag('sksk', 'fpGainBonuses') ?? []) {
      if (entry.soulPowerAtMax && entry.bonusType === 'multiplicative' && isSkillAtMaxLevel(actor, entry.skill)) percent += Number(entry.amount) || 0;
    }
  }
  return percent;
}

/**
 * Seelenmacht gains scaled by getSoulPowerGainPercent.
 * @param {Actor} actor
 * @param {number} amount
 * @return {number}
 */
function applySoulPowerGainBonus(actor, amount) {
  const percent = getSoulPowerGainPercent(actor);
  return percent ? Math.floor(amount * (1 + percent / 100)) : amount;
}

/**
 * Applies every fpGainBonuses entry targeting skillKey to a base FP amount,
 * in this order:
 * 1. forceZero on ANY contributing entry short-circuits everything to 0.
 * 2. positive entries add flat, summed.
 * 3. negative entries subtract flat, in two independent groups by their own
 *    allowZero flag - the allow-zero group is subtracted first (floored at
 *    0), then the disallow-zero group (floored at 1) - each group's floor
 *    only applies if that group actually has entries, so an empty
 *    disallow-zero group never forces a floor of 1 by itself.
 * 4. multiplicative entries' (signed) percentages sum additively into one
 *    combined percentage (e.g. +50 and -20 -> +30), applied as
 *    total * (1 + combined/100), floored - the most restrictive allowZero
 *    among contributing multiplicative entries governs this step's own
 *    floor (0 if all allow zero, else 1).
 * A final Math.max(0, ...) guards against any residual negative value.
 * @param {Actor} actor
 * @param {string} skillKey
 * @param {number} baseAmount
 * @param {number} [flatCount=1]   How many times each flat (positive/
 *   negative) entry applies - 1 for an ordinary single usage grant; Training
 *   passes floor(hours / 2) (see applyTrainingFpGainBonus). 0 skips the flat
 *   steps (and their floors) entirely. Multiplicative percentages are never
 *   scaled by this - they act on the whole running total either way.
 * @return {number}
 */
function applySkillFpGainBonus(actor, skillKey, baseAmount, flatCount = 1, percent = 0) {
  // Transzendentes Wachstum: every gain (use, training, rest) counts that many times, after all bonuses.
  return applySkillFpGainEntries(actor, skillKey, baseAmount, flatCount, percent) * (actor.system.skillFpGainMultiplier ?? 1);
}

function applySkillFpGainEntries(actor, skillKey, baseAmount, flatCount, percent) {
  // An entry that turns into a Seelenmacht bonus at the maximum level (Seelenwuchs) no longer counts for the skill.
  const maxed = isSkillAtMaxLevel(actor, skillKey);
  const entries = collectSkillFpGainBonusEntries(actor, skillKey).filter(entry => !(maxed && entry.soulPowerAtMax));
  if (percent) entries.push({ bonusType: 'multiplicative', amount: percent, allowZero: true });
  if (!entries.length) return baseAmount;
  if (entries.some(e => e.bonusType === 'forceZero')) return 0;

  const sum = (arr) => arr.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const flatSum = (arr) => sum(arr) * flatCount;
  let total = baseAmount;

  total += flatSum(entries.filter(e => e.bonusType === 'positive'));

  const negAllowZero = entries.filter(e => e.bonusType === 'negative' && e.allowZero);
  const negDisallowZero = entries.filter(e => e.bonusType === 'negative' && !e.allowZero);
  if (negAllowZero.length && flatCount > 0) total = Math.max(0, total - flatSum(negAllowZero));
  if (negDisallowZero.length && flatCount > 0) total = Math.max(1, total - flatSum(negDisallowZero));

  const mult = entries.filter(e => e.bonusType === 'multiplicative');
  if (mult.length) {
    const combinedPercent = sum(mult);
    const floor = mult.some(e => !e.allowZero) ? 1 : 0;
    total = Math.max(floor, Math.floor(total * (1 + combinedPercent / 100)));
  }

  return Math.max(0, total);
}

/**
 * Training's own FP gain for one skill, with fpGainBonuses applied: the
 * method's raw (possibly fractional) hours * rate is kept unrounded going
 * in, so a multiplicative bonus acts on every hour's yield (the percentage
 * scales the whole running total, same as per hour); a flat positive/
 * negative entry instead counts once per full 2 hours trained
 * (floor(hours / 2) times, see applySkillFpGainBonus's flatCount). Floored
 * only at the very end. 0 if there's nothing to train (no hours or rate),
 * so a bonus never conjures FP from a session that earned none.
 * @param {Actor} actor
 * @param {string} skillKey
 * @param {number} hours
 * @param {number} rate   FP per hour.
 * @param {number} [percent]   Further multiplicative bonus of this training (system.trainingFpPercent.<category>).
 * @return {number}
 */
export function applyTrainingFpGainBonus(actor, skillKey, hours, rate, percent = 0) {
  const base = hours * rate;
  if (!(base > 0)) return 0;
  return Math.floor(applySkillFpGainBonus(actor, skillKey, base, Math.floor(hours / 2), percent));
}

/**
 * Where a Training grant for one skill actually lands, mirroring the two
 * special cases grantSkillUsageFp already applies to usage FP: Seelenstärke
 * (soulforce) at level 5+ has nowhere left to put FP, so it goes to
 * Seelenmacht (Soul Power) instead; any Resistance is capped by
 * capTrainingGain (possibly down to 0). Every other skill passes through
 * unchanged.
 * @param {Actor} actor
 * @param {string} skillKey
 * @param {number} amount   Already bonus-adjusted (see applyTrainingFpGainBonus).
 * @return {{amount: number, soulPower: boolean}}
 */
export function resolveTrainingFpDestination(actor, skillKey, amount) {
  if (skillKey === 'soulforce' && getActorSkillLevel(actor, 'soulforce') >= 5) return { amount: applySoulPowerGainBonus(actor, amount), soulPower: true };
  return { amount: capTrainingGain(actor, skillKey, amount), soulPower: false };
}

/**
 * The GM-configured FP-per-usage rates (world setting, edited via the
 * Skill Usage FP settings menu - see apps/skill-usage-fp-config.mjs), keyed
 * by skill then by trigger (e.g. {axe: {skillCheck: 1, weaponAttack: 2}}).
 * A rate may be fractional - floored at grant time, see grantSkillUsageFp.
 * @return {Object<string, Object<string, number>>}
 */
export function getSkillUsageFpSettings() {
  return game.settings.get('sksk', 'skillUsageFp') ?? {};
}

/**
 * A single skill's configured FP rate for one usage trigger (e.g. "axe"/
 * "weaponAttack"), 0 if unset.
 * @param {string} skillKey
 * @param {string} trigger
 * @return {number}
 */
export function getSkillFpRate(skillKey, trigger) {
  return Number(getSkillUsageFpSettings()[skillKey]?.[trigger]) || 0;
}

/**
 * Grant pending FP ("gain" - see data/actor-base.mjs, integrated into real
 * skill points on the next Anpassungs-/Genesungspause, same as
 * helpers/training.mjs) to a Character for using a skill, per the GM's
 * configured skillUsageFp rate for the given trigger - floor(rate *
 * multiplier), e.g. a per-spell-level rate times the spell's own level.
 * NPCs never generate FP this way (same restriction as Training).
 * @param {Actor} actor
 * @param {string} skillKey
 * @param {string} trigger        E.g. "skillCheck", "weaponAttack", "hitTaken",
 *   "spellCastPerLevelInCombat", "attributeRoll" - see apps/skill-usage-fp-config.mjs.
 * @param {number} [multiplier=1]
 * @return {Promise<{label: string, amount: number}|null>} What was granted,
 *   for the caller to append a chat line with (see formatSkillFpGrantLine) -
 *   null if nothing was (NPC, no configured rate, floors to 0, or a
 *   Resistance already at its own level-3 gain cap - see capTrainingGain).
 */
export async function grantSkillUsageFp(actor, skillKey, trigger, multiplier = 1) {
  // Every critical success of a d20 roll passes here: Held gets a heroic point back.
  if (actor && skillKey === 'luck' && trigger === 'criticalRoll') await grantHeroPointOnCritical(actor);
  if (!actor || actor.type !== 'character') return null;
  let amount = Math.floor(getSkillFpRate(skillKey, trigger) * multiplier);
  if (amount <= 0) return null;

  amount = applySkillFpGainBonus(actor, skillKey, amount);
  if (amount <= 0) return null;

  // Once Seelenstärke reaches its own max level (5), it has nowhere left
  // to put further FP - redirected into its own "Seelenmacht" (Soul
  // Power) pool instead (data/actor-base.mjs#soulPower), at the same
  // amount, regardless of which trigger granted it (meditationUsedInCombat
  // today, potentially others later). Never applies to soulPowerTraded
  // itself (see tradeSoulPowerForFp below) - that trigger is only ever
  // reachable below level 5 to begin with (the trade button hides once
  // level 5 is hit), but excluded explicitly rather than relying on that
  // alone, since redirecting a Seelenmacht->FP trade straight back into
  // Seelenmacht would be a nonsensical no-op loop.
  if (skillKey === 'soulforce' && trigger !== 'soulPowerTraded' && getActorSkillLevel(actor, 'soulforce') >= 5) {
    amount = applySoulPowerGainBonus(actor, amount);
    const currentPower = actor.system.soulPower.value;
    await actor.update({ 'system.soulPower.value': currentPower + amount });
    return { label: game.i18n.localize('SKSK.Resource.SoulPower'), amount };
  }

  amount = capTrainingGain(actor, skillKey, amount);
  if (amount <= 0) return null;

  const current = actor.system.skills?.[skillKey]?.gain ?? 0;
  await actor.update({ [`system.skills.${skillKey}.gain`]: current + amount });
  return { label: game.i18n.localize(getSkillLabel(skillKey)), amount };
}

/**
 * The prayer FP of a Zusatzpatron slot: like grantSkillUsageFp's "prayer" grant for Glaube, but into the
 * slot's own pending gain (system.religion.extraFaith, see helpers/religion.mjs#getExtraFaithList).
 * @param {Actor} actor
 * @param {number} index   The Zusatzpatron slot.
 * @param {number} hours
 * @return {Promise<{label: string, amount: number}|null>}
 */
export async function grantExtraPatronPrayerFp(actor, index, hours) {
  if (!actor || actor.type !== 'character') return null;
  let amount = Math.floor(getSkillFpRate('faith', 'prayer') * hours);
  if (amount <= 0) return null;
  amount = applySkillFpGainBonus(actor, 'faith', amount);
  if (amount <= 0) return null;
  const list = getExtraFaithList(actor);
  if (!list[index]) return null;
  list[index].gain += amount;
  await actor.update({ 'system.religion.extraFaith': list });
  return { label: game.i18n.localize(getSkillLabel('faith')), amount };
}

/**
 * Seelenmacht's own trade-in: while the GM tab's own soulPowerMechanicEnabled
 * switch is on and Seelenstärke hasn't reached its own max level (5) yet
 * (data/actor-base.mjs), converts the actor's ENTIRE current Seelenmacht
 * (Soul Power) pool into Seelenstärke's own pending FP, at the GM-
 * configured "soulPowerTraded" rate (apps/skill-usage-fp-config.mjs) -
 * i.e. floor(rate * poolAmount), same "per-unit rate times an amount"
 * shape grantSkillUsageFp's own multiplier already uses elsewhere (e.g. a
 * per-spell-level rate times the spell's own level). The pool is only
 * ever cleared if FP was actually granted - an unconfigured (0) rate
 * leaves it untouched rather than destroying it for nothing. Once
 * Seelenstärke is at level 5, its own FP converts INTO Seelenmacht
 * instead (see grantSkillUsageFp) - trading no longer makes sense there,
 * so this becomes a no-op (the sheet's own trade button hides too).
 * @param {Actor} actor
 * @return {Promise<{label: string, amount: number}|null>}
 */
export async function tradeSoulPowerForFp(actor) {
  if (!actor || actor.type !== 'character') return null;
  if (!actor.system.soulPowerMechanicEnabled) return null;
  if (getActorSkillLevel(actor, 'soulforce') >= 5) return null;

  const pool = actor.system.soulPower.value;
  if (pool <= 0) return null;

  const grant = await grantSkillUsageFp(actor, 'soulforce', 'soulPowerTraded', pool);
  if (!grant) return null;

  await actor.update({ 'system.soulPower.value': 0 });
  return grant;
}

/**
 * Render a grantSkillUsageFp result as plain (unwrapped) text - for
 * callers that build their own list of plain-text lines and wrap each in
 * "sksk-roll-line" themselves (e.g. helpers/rest.mjs#applyRest), unlike
 * formatSkillFpGrantLine below which wraps it itself. Empty string if
 * nothing was granted.
 * @param {{label: string, amount: number}|null} grant
 * @return {string}
 */
export function formatSkillFpGrantText(grant) {
  if (!grant) return '';
  return game.i18n.format('SKSK.SkillFp.Gained', { skill: grant.label, amount: grant.amount });
}

/**
 * Render a grantSkillUsageFp result as a chat-card line - a permanent no-op.
 * FP gains are only ever surfaced in chat for Training (helpers/
 * training.mjs builds its own lines directly, with its own localization key,
 * never through this function), everywhere else FP is granted silently (the
 * underlying grantSkillUsageFp/grantFlatSkillFp call this wraps still runs
 * and still updates the skill's pending FP - only the chat-card line is
 * suppressed). Kept as a function (rather than deleting every call site) so
 * the many callers building "does this grant produce a line?" HTML don't
 * all need editing individually.
 * @param {{label: string, amount: number}|null} grant
 * @return {string}
 */
export function formatSkillFpGrantLine(grant) {
  return '';
}

/**
 * Grant a flat, pre-determined amount of pending FP to a Character for
 * using a skill - unlike grantSkillUsageFp, this isn't scaled by any GM-
 * configured rate (there is none to look up); the amount is decided
 * entirely by the caller, e.g. Mana Core's own per-item/per-spell
 * "manaCoreFpGrant" field (see data/spell.mjs, data/item.mjs). Floored,
 * Character-only, same as grantSkillUsageFp.
 * @param {Actor} actor
 * @param {string} skillKey
 * @param {number} amount
 * @return {Promise<{label: string, amount: number}|null>}
 */
export async function grantFlatSkillFp(actor, skillKey, amount) {
  if (!actor || actor.type !== 'character') return null;
  let flatAmount = Math.floor(Number(amount) || 0);
  if (flatAmount <= 0) return null;

  flatAmount = applySkillFpGainBonus(actor, skillKey, flatAmount);
  flatAmount = capTrainingGain(actor, skillKey, flatAmount);
  if (flatAmount <= 0) return null;

  const current = actor.system.skills?.[skillKey]?.gain ?? 0;
  await actor.update({ [`system.skills.${skillKey}.gain`]: current + flatAmount });
  return { label: game.i18n.localize(getSkillLabel(skillKey)), amount: flatAmount };
}

/**
 * Reflexe's own "Reflexaktion" FP trigger: once per Combat turn, the first
 * time a Character with Reflexes at level 1+ has spent at least 4 AP that
 * turn (tracked against system.actionPoints.max as the turn's starting
 * baseline - AP is always refilled to max at turn start, see
 * helpers/statusEffects.mjs#handleActionPointsTurnStart, which also resets
 * system.reflexActionGranted back to false there). Safe to call after
 * every AP-spending action; a no-op once already granted this turn.
 * @param {Actor} actor
 * @return {Promise<{label: string, amount: number}|null>}
 */
export async function checkReflexActionTrigger(actor) {
  if (!actor || actor.type !== 'character') return null;
  if (actor.system.reflexActionGranted) return null;
  if (getActorSkillLevel(actor, 'reflexes') < 1) return null;

  const ap = actor.system.actionPoints;
  const spent = ap.max - ap.value;
  if (spent < 4) return null;

  const grant = await grantSkillUsageFp(actor, 'reflexes', 'reflexActionUsed');
  if (!grant) return null;
  await actor.update({ 'system.reflexActionGranted': true });
  return grant;
}
