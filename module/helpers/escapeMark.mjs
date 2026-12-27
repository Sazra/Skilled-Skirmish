/**
 * Fluchtversteck (ability kind "escapeMark"): with resourceUse.note "mark" the place of the owner's token is remembered
 * (a new mark replaces the old one); any other use teleports the token back there, at most "level" kilometres - on the
 * same scene the token moves itself, a mark on another scene is only announced.
 */
import { payPlainAbility } from './abilityRolls.mjs';
import { postActionChatCard } from './actions.mjs';
import { getActorToken } from './tokenDistance.mjs';

const FLAG = 'escapeMark';
const line = text => `<div class="sksk-roll-line">${text}</div>`;

export async function useEscapeMarkAbility(actor, item, ability) {
  const name = ability.name;
  const token = getActorToken(actor)?.document;
  if (!token) return ui.notifications.warn(game.i18n.localize('SKSK.Escape.NoToken'));
  const marking = String(ability.resourceUse.note ?? '').trim() === 'mark';
  const mark = actor.getFlag('sksk', FLAG);
  if (!marking && !mark) return ui.notifications.warn(game.i18n.format('SKSK.Escape.NoMark', { name }));
  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;

  let text;
  if (marking) {
    await actor.setFlag('sksk', FLAG, {
      scene: token.parent.id, sceneName: token.parent.name, x: token.x, y: token.y, elevation: token.elevation,
    });
    text = game.i18n.format('SKSK.Escape.Marked', { scene: foundry.utils.escapeHTML(token.parent.name) });
  } else {
    const km = actor.system.resources?.level?.value ?? 1;
    if (mark.scene === token.parent.id) {
      await token.move({ x: mark.x, y: mark.y, elevation: mark.elevation, action: 'displace' });
      text = game.i18n.format('SKSK.Escape.Returned', { km });
    } else {
      text = game.i18n.format('SKSK.Escape.OtherScene', { scene: foundry.utils.escapeHTML(mark.sceneName), km });
    }
  }
  return postActionChatCard(actor, game.i18n.format('SKSK.Ability.Used', { name }), null, 0, costLines.join('') + line(text));
}
