/**
 * Percent damage modifiers of an actor, read from its prepared data:
 * - system.damagePercent.<damageType>: +N% for every damage instance of that type (Elementarstärkung: +50%);
 * - system.spellDamageHalved: above 0, spell damage is halved (Fluch der magischen Impotenz).
 * Both apply to the main damage of a weapon, Martial Arts or spell attack (not to Zusatzschaden).
 */

/**
 * The factor the main damage of one damage instance is multiplied by.
 * @param {Actor|null} actor
 * @param {string} damageType
 * @param {"weapon"|"martialArts"|"spell"} kind
 * @return {number}   1 = unchanged.
 */
export function getDamageFactor(actor, damageType, kind) {
  const system = actor?.system;
  if (!system) return 1;
  let factor = 1 + (Number(system.damagePercent?.[damageType]) || 0) / 100;
  if (kind === 'spell' && (Number(system.spellDamageHalved) || 0) > 0) factor *= 0.5;
  return Math.max(0, factor);
}

/**
 * A damage amount with the actor's percent modifiers applied (rounded down).
 * @param {Actor|null} actor
 * @param {string} damageType
 * @param {number} amount
 * @param {"weapon"|"martialArts"|"spell"} kind
 * @return {{amount: number, factor: number, line: string}}   line: a chat line, "" if nothing changed.
 */
export function applyDamageFactor(actor, damageType, amount, kind) {
  const factor = getDamageFactor(actor, damageType, kind);
  if (factor === 1) return { amount, factor, line: '' };
  const changed = Math.floor(amount * factor);
  const percent = Math.round((factor - 1) * 100);
  const line = `<div class="sksk-roll-line">${game.i18n.format('SKSK.DamagePercent.Line', { percent: `${percent > 0 ? '+' : ''}${percent}`, amount: changed })}</div>`;
  return { amount: changed, factor, line };
}
