/** The pure text rules of self effect variants (helpers/selfEffect.mjs). */

/**
 * "precision, faith=100": percent more Fertigkeitspunkte of those skills.
 * @param {string} text
 * @return {Array<{skill: string, bonusType: string, amount: number, allowZero: boolean}>}
 */
export function parseFpGain(text) {
  const [skills, percent] = String(text ?? '').split('=');
  const amount = Math.floor(Number(percent) || 0);
  if (!amount) return [];
  return skills.split(',').map(skill => skill.trim()).filter(Boolean)
    .map(skill => ({ skill, bonusType: 'multiplicative', amount, allowZero: false }));
}

/**
 * "Senden, Nachricht=1": those spells cost no Mana and that many AP.
 * @param {string} text
 * @return {Array<{spell: string, ap: number}>}
 */
export function parseSpellPrice(text) {
  const [spells, ap] = String(text ?? '').split('=');
  if (ap === undefined || !String(ap).trim()) return [];
  const price = Math.max(0, Math.floor(Number(ap) || 0));
  return spells.split(',').map(spell => spell.trim()).filter(Boolean).map(spell => ({ spell, ap: price }));
}

/**
 * The price a set of effect prices offers for a spell name, or null (the cheapest wins).
 * @param {Array<{spell: string, ap: number}>} prices
 * @param {string} name
 * @return {{ap: number}|null}
 */
export function findSpellPrice(prices, name) {
  const wanted = String(name ?? '').trim().toLowerCase();
  const found = (prices ?? []).filter(price => price.spell.toLowerCase() === wanted).map(price => price.ap);
  return found.length ? { ap: Math.min(...found) } : null;
}
