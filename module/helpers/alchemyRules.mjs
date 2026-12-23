/**
 * Pure rules of the ritual abilities (helpers/alchemyAbilities.mjs), testable without Foundry.
 */

/**
 * The "key=value" lines of the changes a bound ritual puts on its user.
 * @param {string} text
 * @return {Array<{key: string, value: string}>}
 */
export function parseBoundChanges(text) {
  return String(text ?? '').split('\n')
    .map(line => line.trim().match(/^([\w.]+)\s*=\s*(.+)$/))
    .filter(Boolean)
    .map(match => ({ key: match[1], value: match[2].trim() }));
}

/**
 * How much free Aurastabilität the changes need: what they take off system.auraStability.bonus.
 * @param {Array<{key: string, value: string}>} changes
 * @return {number}
 */
export function auraStabilityNeeded(changes) {
  const sum = changes.filter(change => change.key === 'system.auraStability.bonus')
    .reduce((total, change) => total + (Number(change.value) || 0), 0);
  return Math.max(0, -sum);
}
