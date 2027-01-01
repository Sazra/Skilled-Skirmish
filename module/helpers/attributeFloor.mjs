/**
 * Meisterhafte Fähigkeiten: a roll that uses a chosen attribute counts at least as much as the attribute's value (attack
 * rolls: half of it), unless it was a critical failure. The attributes are the ones with a number above 0 in the actor key
 * system.attributeRollFloor.<attribute>.
 */

/**
 * The lowest total a roll with these attributes counts as.
 * @param {Actor|null} actor
 * @param {string[]} attributeKeys   The attributes the roll uses.
 * @param {{attack?: boolean}} [options]   attack: half of the attribute value (weapon and spell attack rolls).
 * @return {number}   0 if none of the attributes has the ability.
 */
export function getAttributeRollFloor(actor, attributeKeys, { attack = false } = {}) {
  let floor = 0;
  for (const key of attributeKeys ?? []) {
    if ((Number(actor?.system?.attributeRollFloor?.[key]) || 0) <= 0) continue;
    const value = Number(actor.system.attributes?.[key]?.value) || 0;
    // Meister des Seins: attack rolls get the whole value too (system.attributeRollFloorFullAttacks).
    const half = attack && !(Number(actor?.system?.attributeRollFloorFullAttacks) > 0);
    floor = Math.max(floor, half ? Math.floor(value / 2) : value);
  }
  return floor;
}

/**
 * Raise an evaluated roll to the floor (its total changes, its dice stay as they were).
 * @param {Roll} roll
 * @param {string|null} criticalType   "failure" never gets raised.
 * @param {number} floor
 * @return {boolean}   Whether the total was raised.
 */
export function raiseRollToFloor(roll, criticalType, floor) {
  if (!(floor > 0) || criticalType === 'failure' || criticalType === 'voluntary' || !Number.isFinite(roll?.total) || roll.total >= floor) return false;
  roll._total = floor;
  return true;
}

/**
 * The chat line telling a roll was raised.
 * @param {number} floor
 * @param {boolean} [attack=false]
 * @return {string}
 */
export function floorNoteHTML(floor, attack = false) {
  return `<div class="sksk-roll-line">${game.i18n.format(attack ? 'SKSK.AttributeFloor.AttackLine' : 'SKSK.AttributeFloor.Line', { floor })}</div>`;
}
