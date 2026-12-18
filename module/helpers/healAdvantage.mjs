/**
 * Gut ausgeruht (system.healAdvantageRounds): after the actor has received healing - from a spell, a potion, a
 * Regeneration die or anything else that raises its Life - it gets Vorteil on all rolls except attacks for that many rounds
 * (system.nonAttackRollsAdvantage, helpers/rollRecommendation.mjs). The effect carries the flag below and is renewed by every
 * healing.
 */

const FLAG = 'healAdvantage';

/**
 * Put the one-round (or longer) advantage on an actor.
 * @param {Actor} actor
 * @param {number} rounds
 * @return {Promise<void>}
 */
export async function placeHealAdvantage(actor, rounds) {
  const old = actor.effects.filter(effect => effect.getFlag('sksk', FLAG)).map(effect => effect.id);
  if (old.length) await actor.deleteEmbeddedDocuments('ActiveEffect', old);
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: game.i18n.localize('SKSK.HealAdvantage.Name'),
    img: 'icons/svg/regen.svg',
    disabled: false,
    transfer: false,
    changes: [{ key: 'system.nonAttackRollsAdvantage', type: 'add', value: '1', phase: 'initial', priority: 20 }],
    // In a Combat it lasts until the actor's turn after the rounds; outside one it runs for 6 seconds per round.
    duration: game.combat?.started ? { value: rounds, units: 'rounds', expiry: 'turnStart' } : { value: rounds * 6, units: 'seconds' },
    flags: { sksk: { [FLAG]: true } },
  }]);
}

/**
 * Register the hooks that notice healing (a rise of system.life.value) and place the effect.
 */
export function registerHealAdvantageHooks() {
  Hooks.on('preUpdateActor', (actor, changes, options) => {
    const to = foundry.utils.getProperty(changes, 'system.life.value');
    if (to !== undefined && to > (actor.system.life?.value ?? 0)) options.skskHealed = true;
  });
  Hooks.on('updateActor', async (actor, changes, options, userId) => {
    if (!options.skskHealed || game.user.id !== userId) return;
    const rounds = Number(actor.system.healAdvantageRounds) || 0;
    if (rounds > 0) await placeHealAdvantage(actor, rounds);
  });
}
