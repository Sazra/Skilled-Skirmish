/**
 * Areas in which ranged attacks do not work (system.rangedAttacksBlocked: 1 weapons, 2 spells with a line or projectile
 * too): whether the attacker or one of its targets is in one.
 * @param {Actor|null} attacker
 * @param {number} level   What kind of attack is made.
 * @return {boolean}
 */
export function rangedBlocked(attacker, level) {
  return [attacker, ...[...(game.user?.targets ?? [])].map(token => token.actor)]
    .some(actor => (actor?.system?.rangedAttacksBlocked ?? 0) >= level);
}
