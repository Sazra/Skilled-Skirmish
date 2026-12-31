/**
 * The rules of Kampfkunst magic that need no Foundry (helpers/martialSpells.mjs uses them).
 */

/** The DC of a save that dodges an attack: 10 and what the attack roll is above AC or Magic Resistance, never below 10. */
export const dodgeSaveDc = (total, stat) => Math.max(10, 10 + (Number(total) || 0) - (Number(stat) || 0));

/** The extra Mana for picking several effects: every one beyond the first costs so much. */
export const choiceMana = (extra, chosen) => Math.max(0, (Number(chosen) || 0) - 1) * Math.max(0, Number(extra) || 0);

/**
 * The most damage the Mana can block: the cost of blocking may be lowered or raised by the caster's Mana modifiers.
 * @param {number} mana
 * @param {number} damage
 * @param {(damage: number) => number} cost   What blocking so much damage costs.
 * @return {number}
 */
export function blockableDamage(mana, damage, cost) {
  let block = Math.max(0, Math.floor(Number(damage) || 0));
  while (block > 0 && cost(block) > mana) block--;
  return block;
}

/**
 * The saves a hit asks for: "status:attribute:dc[:rounds]", several separated by ";".
 * @param {string} text
 * @return {Array<{status: string, attribute: string, dc: number, rounds: number}>}
 */
export function parseOnHitSaves(text) {
  return String(text ?? '').split(';').map(part => part.split(':').map(value => value.trim()))
    .filter(([status, attribute, dc]) => status && attribute && Number(dc) > 0)
    .map(([status, attribute, dc, rounds]) => ({ status, attribute, dc: Number(dc), rounds: Number(rounds) || 0 }));
}

/**
 * Every poison a creature has moves one step up (Giftige Klauen), the strongest first so that nothing moves twice.
 * @param {string[]} chain   Weakest first.
 * @param {(id: string) => number} stacksOf
 * @return {Array<{from: string, to: string, stacks: number}>}
 */
export function poisonRises(chain, stacksOf) {
  const rises = [];
  for (let index = chain.length - 2; index >= 0; index--) {
    const stacks = stacksOf(chain[index]);
    if (stacks > 0) rises.push({ from: chain[index], to: chain[index + 1], stacks });
  }
  return rises;
}

/**
 * The reach of a spell by the size of the caster: "tiny:2; small:6; ...".
 * @param {string} text
 * @param {string} size
 * @return {number}   0 if the size is not named.
 */
export function reachForSize(text, size) {
  for (const part of String(text ?? '').split(';')) {
    const [key, value] = part.split(':').map(entry => entry.trim());
    if (key === size) return Number(value) || 0;
  }
  return 0;
}
