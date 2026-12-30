/**
 * Reflektieren: the damage a failed spell attack did not do to its target.
 * @param {Array<{damageType: string, amount: number}>} entries   The damage the spell would have dealt.
 * @param {boolean} improvedMagicResistance   The target takes nothing on a failed attack (Verbesserte Magieresistenz), so all of it is resisted.
 *   Otherwise a failed spell attack still deals half the damage (rounded up) and the rest is resisted.
 * @return {Array<{damageType: string, amount: number}>}
 */
export function resistedDamageEntries(entries, improvedMagicResistance = false) {
  const damage = (entries ?? []).filter(entry => !['barrier', 'manaRestore', 'manaLoss', 'kill', 'hitDice', 'negativeLife'].includes(entry.damageType) && entry.amount > 0);
  if (improvedMagicResistance) return damage.map(entry => ({ ...entry }));
  return damage.map(entry => ({ ...entry, amount: entry.amount - Math.ceil(entry.amount / 2) })).filter(entry => entry.amount > 0);
}
