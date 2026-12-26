/**
 * The resource use kind "toggleAbility" (Flossen und Füße): every use switches the ability between off and on, and
 * it stays that way. Movement entries (and whatever else asks for the ability's key) follow. In a fight the change
 * takes `rate` rounds; a marker on the actor counts them and deleting it by hand calls the change off. `note` names
 * the two states, "on, off".
 */
import { evaluateChargeFormula, readAbility, updateAbility } from './abilityCharges.mjs';
import { payPlainAbility } from './abilityRolls.mjs';
import { postActionChatCard } from './actions.mjs';
import { isCombatActive } from './statusEffects.mjs';
import { registerTimedMarker, markerDuration, isTimeUp } from './timedMarkers.mjs';

const FLAG = 'pendingToggle';
const line = text => `<div class="sksk-roll-line">${text}</div>`;

/** The names of the two states of an ability. */
function stateName(note, on) {
  const [onName, offName] = String(note ?? '').split(',').map(part => part.trim());
  return (on ? onName : offName) || game.i18n.localize(on ? 'SKSK.Toggle.On' : 'SKSK.Toggle.Off');
}

/** Switch the ability and say so in the chat. */
async function flip(actor, item, index) {
  const ability = readAbility(item, index);
  if (!ability) return;
  const on = !item.system.abilities[index].active;
  await updateAbility(ability, { active: on });
  await postActionChatCard(actor, ability.name, null, 0,
    line(game.i18n.format('SKSK.Toggle.Now', { state: foundry.utils.escapeHTML(stateName(ability.resourceUse.note, on)) })));
}

export async function useToggleAbility(actor, item, ability) {
  const use = ability.resourceUse;
  const name = ability.name;
  const { index } = ability;
  const pending = actor.effects.find(effect => {
    const data = effect.getFlag('sksk', FLAG);
    return data?.itemId === item.id && data.index === index;
  });
  if (pending) return ui.notifications.warn(game.i18n.format('SKSK.Toggle.Pending', { name }));
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;

  const rounds = evaluateChargeFormula(use.rate, actor, name, item);
  if (isCombatActive() && rounds > 0) {
    await actor.createEmbeddedDocuments('ActiveEffect', [{
      name: game.i18n.format('SKSK.Toggle.Marker', { name }),
      img: item.img,
      origin: item.uuid,
      duration: markerDuration(rounds),
      flags: { sksk: { [FLAG]: { itemId: item.id, index } } },
    }]);
    return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0,
      costLines.join('') + line(game.i18n.format('SKSK.Toggle.After', { rounds })));
  }
  await postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0, costLines.join(''));
  return flip(actor, item, index);
}

registerTimedMarker(FLAG, async (effect) => {
  // Removed by hand while the fight goes on: the change is called off.
  if (!isTimeUp(effect) && game.combat?.started) return;
  const actor = effect.parent;
  const data = effect.getFlag('sksk', FLAG);
  const item = actor?.items?.get(data.itemId);
  if (item) await flip(actor, item, data.index);
});
