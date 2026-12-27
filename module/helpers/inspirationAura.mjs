/**
 * Majestätische Aura (ability field "inspirationAura"): an ally that starts its turn within the radius and holds no
 * Inspiration die gets one from the owner, for one of the owner's Inspiration charges. With Heldenhafte Aura
 * (system.inspirationAllyRange above 0) one charge covers every such die of a round.
 */
import { getInspirationDieSize, setInspirationDie, getInspirationBarrier, giveInspirationBarrier } from './inspiration.mjs';
import { runningAbilities } from './runningAbilities.mjs';
import { getActorToken, measureTokenDistance } from './tokenDistance.mjs';

/**
 * @param {Actor} actor   The creature whose turn starts.
 * @return {Promise<string[]>}   Lines for the turn-start card.
 */
export async function handleInspirationAuraTurnStart(actor) {
  if (!canvas?.ready || (actor.system.inspirationDie?.size ?? 0) > 0) return [];
  const own = getActorToken(actor);
  if (!own) return [];
  for (const token of canvas.tokens?.placeables ?? []) {
    const granter = token.actor;
    if (token === own || !granter || granter === actor || token.document.disposition !== own.document.disposition) continue;
    for (const { item, index, entry } of runningAbilities(granter, ability => ability.inspirationAura?.radius > 0)) {
      if (measureTokenDistance(own, token) > entry.inspirationAura.radius) continue;
      const die = getInspirationDieSize(granter);
      if (!die) continue;
      const heroic = (Number(granter.system.inspirationAllyRange) || 0) > 0;
      const stamp = game.combat?.started ? `${game.combat.id}:${game.combat.round}` : '';
      const covered = heroic && !!stamp && granter.getFlag('sksk', 'auraInspiration') === stamp;
      if (!covered) {
        const charges = granter.system.inspirationCharges?.value ?? 0;
        if (charges < 1) continue;
        await granter.update({ 'system.inspirationCharges.value': charges - 1, 'flags.sksk.auraInspiration': stamp });
      }
      await setInspirationDie(actor, { size: die, grantedByUuid: granter.uuid, grantedByName: granter.name });
      await giveInspirationBarrier(actor, getInspirationBarrier(granter), granter);
      return [game.i18n.format('SKSK.InspirationAura.Given', {
        name: foundry.utils.escapeHTML(item.system.abilities[index].name), granter: foundry.utils.escapeHTML(granter.name), die,
      })];
    }
  }
  return [];
}
