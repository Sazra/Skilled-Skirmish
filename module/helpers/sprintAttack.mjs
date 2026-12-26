/**
 * The Sturmangriff of a weapon attack ability (data/weaponAttack.mjs "sprint", Breche die Linie): the owner sprints up
 * to a multiple of its walking speed and attacks. The distance it moved adds damage and sets the difficulty of the
 * target's saving throw, which happens whether the attack hits or not.
 */
import { computeMovementSpeeds } from './movement.mjs';

/**
 * A formula with "@distance" (the metres moved) on top of the actor's roll data, as a whole number of at least 0.
 * @param {string} formula
 * @param {object} rollData
 * @param {number} distance
 * @return {number}
 */
function evaluateSprintFormula(formula, rollData, distance) {
  const text = String(formula ?? '').trim();
  if (!text) return 0;
  try {
    const total = new Roll(text, { ...rollData, distance }).evaluateSync({ strict: false }).total;
    return Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  } catch (error) {
    console.warn(`SKSK | Bad sprint formula "${text}"`, error);
    return 0;
  }
}

/**
 * What a sprint of this distance gives.
 * @param {{damage?: string, status?: string, attribute?: string, dc?: string}} sprint
 * @param {string} name   The ability's name.
 * @param {number} distance   Metres moved.
 * @param {object} rollData
 * @return {{distance: number, damageBonus: number, save: object|null}}
 */
export function sprintValues(sprint, name, distance, rollData) {
  const dc = evaluateSprintFormula(sprint.dc, rollData, distance);
  const save = sprint.status && dc > 0
    ? { name, status: sprint.status, stacks: 1, attribute: sprint.attribute || 'str', dc }
    : null;
  return { distance, damageBonus: evaluateSprintFormula(sprint.damage, rollData, distance), save };
}

/**
 * Ask how far the owner moved and work out what that gives. Null if cancelled.
 * @param {Actor} actor
 * @param {{speedFactor?: number, damage?: string, status?: string, attribute?: string, dc?: string}} sprint
 * @param {string} name
 * @return {Promise<ReturnType<typeof sprintValues>|null>}
 */
export async function promptSprint(actor, sprint, name) {
  const max = Math.floor((computeMovementSpeeds(actor).walking ?? 0) * (Number(sprint.speedFactor) || 0));
  const answer = await foundry.applications.api.DialogV2.wait({
    window: { title: name },
    rejectClose: false,
    content: `<div class="form-group"><label>${game.i18n.format('SKSK.WeaponAttack.SprintDistance', { max: max || '—' })}</label>
      <input type="number" name="distance" min="0"${max ? ` max="${max}"` : ''} step="1" value="${max}" autofocus /></div>`,
    buttons: [{
      action: 'ok', label: game.i18n.localize('SKSK.ManaBoost.Confirm'), default: true,
      callback: (event, button) => button.form.elements.distance.value,
    }],
  });
  if (answer === null || answer === undefined) return null;
  let distance = Math.max(0, Math.floor(Number(answer) || 0));
  if (max) distance = Math.min(distance, max);
  return sprintValues(sprint, name, distance, actor.getRollData());
}
