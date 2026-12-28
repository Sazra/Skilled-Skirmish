/**
 * A status that follows a self effect once it ends, however it ends (Adrenalinrausch: Erschöpfung; the effect carries
 * flags.sksk.selfEffect.end {status, stacks}). Register once at init (see sksk.mjs); only the active GM writes.
 */
import { SELF_EFFECT_FLAG } from './selfEffect.mjs';
import { increaseStatusStacks } from './statusEffects.mjs';

export function registerSelfEffectEndHook() {
  Hooks.on('deleteActiveEffect', (effect) => {
    const end = effect.getFlag('sksk', SELF_EFFECT_FLAG)?.end;
    const actor = effect.parent;
    if (!end || game.users.activeGM !== game.user || actor?.documentName !== 'Actor') return;
    increaseStatusStacks(actor, end.status, end.stacks).catch(error => console.warn('SKSK | status after an effect failed', error));
  });
}
