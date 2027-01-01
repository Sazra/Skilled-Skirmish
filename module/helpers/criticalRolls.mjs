/**
 * The natural (unmodified) d20 result from a roll built as "1d20[ + ...]" -
 * every D20 roll in this system puts its d20 term first. Used to detect
 * critical successes/failures, which key off the raw die, never the roll's
 * modified total.
 * @param {Roll} roll
 * @return {number|null}
 */
export function getNaturalD20(roll) {
  const die = roll.dice?.[0];
  return die?.faces === 20 ? die.total : null;
}

const GENERIC_THRESHOLDS = Object.freeze({ success: 20, failure: 1 });

/**
 * An Angriffswurf's (attack roll's) own critical thresholds - configurable
 * per actor (system.criticalHitThreshold/criticalFailureThreshold, GM tab,
 * directly editable and equally targetable by Active Effects). Clamped to
 * their schema's own [10,20]/[1,10] range in case an Active Effect pushes a
 * value outside it. Falls back to the fixed 20/1 used by every other D20
 * roll when there's no actor at all (e.g. an unowned spell item's attack
 * roll).
 * @param {Actor|null} actor
 * @return {{success: number, failure: number}}
 */
export function getAttackCriticalThresholds(actor, comparisonType = 'armorClass') {
  if (!actor) return GENERIC_THRESHOLDS;
  // Kritische Magie / Kritische Waffen: the threshold of spell / weapon attacks is lower by an extra amount.
  const reduction = comparisonType === 'magicResistance' ? (actor.system.spellCriticalThresholdReduction ?? 0) : (actor.system.weaponCriticalThresholdReduction ?? 0);
  const success = Math.min(20, Math.max(10, (actor.system.criticalHitThreshold ?? 20) - reduction));
  const failure = Math.min(10, Math.max(1, actor.system.criticalFailureThreshold ?? 1));
  return { success, failure };
}

/**
 * Whether a natural D20 result is a critical success/failure/neither,
 * against a given pair of thresholds - success is "at or above", failure is
 * "at or below" (a tie between the two, possible only if thresholds were
 * pushed to overlap, resolves as a success).
 * @param {number|null} natural
 * @param {{success: number, failure: number}} thresholds
 * @return {"success"|"failure"|null}
 */
export function getCriticalType(natural, thresholds) {
  if (natural === null) return null;
  if (natural >= thresholds.success) return 'success';
  if (natural <= thresholds.failure) return 'failure';
  return null;
}

/**
 * Critical type for an Angriffswurf (attack roll) - see
 * getAttackCriticalThresholds for where its variable thresholds come from.
 * @param {Roll} roll
 * @param {Actor|null} actor   The attacker (whose thresholds apply).
 * @param {"armorClass"|"magicResistance"} [comparisonType]   Spell attacks use the spell threshold.
 * @return {"success"|"failure"|null}
 */
export function getAttackCriticalType(roll, actor, comparisonType = 'armorClass') {
  return getCriticalType(getNaturalD20(roll), getAttackCriticalThresholds(actor, comparisonType));
}

/**
 * Critical type for any non-attack D20 roll (attribute checks, saving
 * throws, Restrained/Poison/Concentration checks, ...) - always a fixed
 * natural 20/1, never actor-configurable (only Angriffswürfe use variable
 * thresholds).
 * @param {Roll} roll
 * @return {"success"|"failure"|null}
 */
export function getGenericCriticalType(roll) {
  return getCriticalType(getNaturalD20(roll), GENERIC_THRESHOLDS);
}

/**
 * Whether a check against a DC/AC/MR succeeds, accounting for critical
 * overrides: a critical success always succeeds and a critical failure
 * always fails, regardless of whether the rolled total would otherwise
 * have cleared (or missed) the target value.
 * @param {number} total
 * @param {number} target
 * @param {"success"|"failure"|null} criticalType
 * @return {boolean}
 */
export function resolveCheckSuccess(total, target, criticalType) {
  if (criticalType === 'success') return true;
  if (criticalType === 'failure' || criticalType === 'voluntary') return false;
  return total >= target;
}

/**
 * Wrap a block of rendered roll HTML in a green/red critical-success or
 * critical-failure div (see css/sksk.css's .sksk-critical-success/-failure,
 * which color the die's own .dice-total) - a no-op when there's nothing to
 * highlight.
 * @param {string} html
 * @param {"success"|"failure"|null} criticalType
 * @return {string}
 */
export function wrapCriticalBlock(html, criticalType) {
  if (!criticalType) return html;
  return `<div class="sksk-critical-${criticalType}">${html}</div>`;
}

/**
 * Wrap a short piece of inline text (e.g. an outcome label) the same way,
 * but as a span rather than a block.
 * @param {string} text
 * @param {"success"|"failure"|null} criticalType
 * @return {string}
 */
export function wrapCriticalInline(text, criticalType) {
  if (!criticalType) return text;
  return `<span class="sksk-critical-${criticalType}">${text}</span>`;
}

/**
 * The three ways a generic (non-Angriffswurf) D20 roll can resolve - see
 * chooseGenericRollMode/evaluateD20WithMode. Mirrors helpers/attackRolls.mjs#
 * ATTACK_MODES, kept separate since generic rolls resolve in one step
 * (mode chosen BEFORE rolling, then rolled and evaluated immediately) rather
 * than an Angriffswurf's own roll-first-evaluate-later flow.
 */
export const GENERIC_ROLL_MODES = [
  { id: 'neutral', label: 'SKSK.GenericRoll.ModeNeutral' },
  { id: 'advantage', label: 'SKSK.GenericRoll.ModeAdvantage' },
  { id: 'disadvantage', label: 'SKSK.GenericRoll.ModeDisadvantage' },
];

/**
 * Prompt for which mode a generic (non-Angriffswurf) D20 roll should use -
 * one button per GENERIC_ROLL_MODES entry, matching helpers/skillRolls.mjs#
 * chooseSkillRollVariant's own one-click dialog pattern. Used only by
 * player-triggered rolls (skill checks, attribute checks, saving throws, a
 * manual Restrained escape attempt); fully automatic background checks
 * (Restrained's own turn-start/end timing, Poison's recheck, Concentration)
 * skip this dialog entirely and use the actor's own GM-tab preset instead -
 * see data/actor-base.mjs#genericCriticalRollMode.
 * @param {string|null} [suggestedMode]   A recommendation (see helpers/
 *   rollRecommendation.mjs) - only appends "(empfohlen)" to that one button,
 *   never preselects or forces anything.
 * @param {boolean} [options.allowFail]   A saving throw may be failed on purpose: a small button, mode "fail".
 * @return {Promise<string|null>} The chosen mode's id, or null/undefined if
 *   the dialog was closed without picking one - the caller should abort.
 */
export async function chooseGenericRollMode(suggestedMode = null, { allowFail = false } = {}) {
  const buttons = GENERIC_ROLL_MODES.map(mode => ({
    action: mode.id,
    label: mode.id === suggestedMode
      ? game.i18n.format('SKSK.GenericRoll.ModeRecommended', { mode: game.i18n.localize(mode.label) })
      : game.i18n.localize(mode.label),
    callback: () => mode.id,
  }));
  if (allowFail) buttons.push({ action: 'fail', label: '', icon: 'fa-solid fa-ban', callback: () => 'fail' });
  return foundry.applications.api.DialogV2.wait({
    window: { title: game.i18n.localize('SKSK.GenericRoll.ChooseModeTitle') },
    content: `<p>${game.i18n.localize('SKSK.GenericRoll.ChooseModePrompt')}</p>`,
    buttons,
    rejectClose: false,
    // The button to fail stays small beside the three modes.
    render: (event, dialog) => {
      const fail = (dialog.element ?? dialog).querySelector?.('button[data-action="fail"]');
      if (!fail) return;
      fail.style.flex = '0 0 2.5em';
      fail.dataset.tooltip = game.i18n.localize('SKSK.GenericRoll.FailOnPurpose');
      fail.ariaLabel = fail.dataset.tooltip;
    },
  });
}

/**
 * Roll a generic (non-Angriffswurf) D20 check under a given mode: Neutral
 * rolls a plain "1d20"; Vorteil rolls "2d20kh1" (two d20s, keep the highest)
 * and Nachteil "2d20kl1" (keep the lowest) - one single Roll either way,
 * resolved immediately, unlike an Angriffswurf's own deferred-evaluation
 * flow (see helpers/attackRolls.mjs), since a generic check's target (DC)
 * is already known at roll time.
 * @param {string} formula   A "1d20 + ..." (or "d20 + ...") formula, d20 term first.
 * @param {object} rollData
 * @param {"neutral"|"advantage"|"disadvantage"|"fail"} mode   "fail": no d20, a total of 0, criticalType "voluntary".
 * @return {Promise<{roll: Roll, criticalType: "success"|"failure"|null,
 *   doubleCritical: boolean, naturals: number[]}>}
 *   roll/criticalType are for the d20 that was kept; doubleCritical is
 *   true only when BOTH d20s (Vorteil/Nachteil only, never Neutral) were
 *   natural critical successes - see Luck's own "doubleCriticalRoll" FP
 *   trigger (helpers/skillFp.mjs), mirroring Präzision's own
 *   doubleCriticalHit rule. naturals lists every d20 actually rolled (one
 *   for Neutral, two otherwise).
 */
export async function evaluateD20WithMode(formula, rollData, mode) {
  if (mode === 'fail') return { roll: await new Roll('0').evaluate(), criticalType: 'voluntary', doubleCritical: false, naturals: [] };
  const keep = mode === 'advantage' ? 'kh1' : mode === 'disadvantage' ? 'kl1' : null;
  // Every D20 formula in this system leads with its d20 term, spelled either
  // "d20" or "1d20" - swap just that one term.
  const rollFormula = keep ? formula.replace(/^(\s*)1?d20/, (_, lead) => `${lead}2d20${keep}`) : formula;
  const roll = await new Roll(rollFormula, rollData).evaluate();
  const criticalType = getGenericCriticalType(roll);
  const naturals = (roll.dice?.[0]?.results ?? []).map(r => r.result);
  const doubleCritical = !!keep && naturals.length === 2
    && naturals.every(n => getCriticalType(n, GENERIC_THRESHOLDS) === 'success');
  return { roll, criticalType, doubleCritical, naturals };
}
