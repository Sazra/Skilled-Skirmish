/**
 * The pure rules of bard songs (helpers/songs.mjs): what the Singing skill changes and how a song runs on.
 *
 * A song is held by the bard. Each payment covers one round (two with Singing 5), after it stops it echoes on for the
 * rounds already paid and for the rounds its Überladungen add. A record of a song:
 *   active   the bard is still singing it (and pays for it)
 *   paid     rounds of the current payment that are left, the running one included
 *   echo     rounds it goes on after that once it is no longer sung
 */

/** Singing 5: bard spells last twice as long. */
export const singingDurationFactor = level => (level >= 5 ? 2 : 1);

/** Singing 10: bard spells need no Concentration. */
export const singingNeedsConcentration = level => level < 10;

/** How many rounds one payment of a song covers. */
export const songPaymentRounds = level => singingDurationFactor(level);

/** The rounds a song echoes on after its end: so many per Überladung, doubled with Singing 5. */
export const songEchoRounds = (perOvercharge, overcharge, level) =>
  Math.max(0, Math.floor(perOvercharge || 0)) * Math.max(0, Math.floor(overcharge || 0)) * singingDurationFactor(level);

/**
 * One turn start of the bard.
 * @param {{active: boolean, paid: number, echo: number}} record
 * @return {{record: object, action: "hold"|"pay"|"echo"|"end"}}   "pay": the next round has to be paid for (on failure
 *   set active to false and call again).
 */
export function tickSong(record) {
  const paid = Math.max(0, (record.paid ?? 0) - 1);
  const next = { ...record, paid };
  if (paid > 0) return { record: next, action: 'hold' };
  if (next.active) return { record: next, action: 'pay' };
  if ((next.echo ?? 0) > 0) return { record: { ...next, echo: next.echo - 1 }, action: 'echo' };
  return { record: next, action: 'end' };
}

/**
 * The bard stops singing: what was paid for still sounds. A broken Concentration takes the further paid rounds with it,
 * the echo of the Überladungen stays.
 * @param {{paid: number, echo: number}} record
 * @param {boolean} [broken]   By a lost Concentration.
 */
export function stopSong(record, broken = false) {
  const paid = broken ? (record.echo > 0 ? Math.min(record.paid ?? 0, 1) : 0) : (record.paid ?? 0);
  return { ...record, active: false, paid };
}

/** Whether a stopped song still sounds (only in Combat do rounds pass). */
export const songStillSounds = (record, inCombat) => inCombat && ((record.paid ?? 0) > 0 || (record.echo ?? 0) > 0);

/**
 * Whom a song or an area of hearing reaches among the tokens of the scene.
 * @param {Array<{uuid: string, disposition: number}>} tokens
 * @param {number} own   The disposition of the caster.
 * @param {"allies"|"enemies"} audience
 */
export function audienceTokens(tokens, own, audience) {
  if (audience === 'enemies') return tokens.filter(token => own !== 0 && token.disposition === -own);
  return tokens.filter(token => token.disposition === own);
}
