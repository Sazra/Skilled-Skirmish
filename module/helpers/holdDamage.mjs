/**
 * Crunch (ability field "holdDamage" {status, damage, damageType}): a creature the owner holds takes damage at the start of
 * its own turns. A status given to another creature during the owner's turn is marked as the owner's hold
 * (flags.sksk.heldBy on the status effect); the kind "markStatus" marks the targeted creature's status by hand.
 */
import { runningAbilities } from './runningAbilities.mjs';
import { evaluateChargeFormula } from './abilityCharges.mjs';
import { applyResolvedDamageEntries } from './damageApplication.mjs';
import { payPlainAbility } from './abilityRolls.mjs';

const FLAG = 'heldBy';
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = text => `<div class="sksk-roll-line">${text}</div>`;

const holdsOf = actor => runningAbilities(actor, entry => !!entry.holdDamage?.status && !!entry.holdDamage.damage);
const statusEffectsOf = (actor, status) => [...(actor?.effects ?? [])].filter(effect => !effect.disabled && effect.statuses?.has(status));

export function registerHoldDamageHooks() {
  Hooks.on('createActiveEffect', (effect) => {
    const held = effect.parent;
    if (game.users.activeGM !== game.user || held?.documentName !== 'Actor') return;
    const current = game.combat?.started ? game.combat.combatant?.actor : null;
    if (!current || current === held) return;
    if (!holdsOf(current).some(found => effect.statuses?.has(found.entry.holdDamage.status))) return;
    effect.setFlag('sksk', FLAG, current.uuid).catch(error => console.warn('SKSK | marking a hold failed', error));
  });
}

/**
 * The damage of everyone holding this creature, at the start of its turn.
 * @param {Actor} actor
 * @return {Promise<string[]>}   Lines for the turn-start card.
 */
export async function handleHoldDamageTurnStart(actor) {
  const lines = [];
  for (const effect of actor.effects.filter(entry => !entry.disabled && entry.getFlag('sksk', FLAG))) {
    const holder = fromUuidSync(effect.getFlag('sksk', FLAG));
    if (!holder) continue;
    for (const { item, index, entry } of holdsOf(holder)) {
      const rules = entry.holdDamage;
      if (!effect.statuses?.has(rules.status)) continue;
      // "@ac": the holder's Armor Class.
      const formula = String(rules.damage).replaceAll('@ac', String(holder.system.armorClass ?? 0));
      const amount = Math.max(0, Math.floor(evaluateChargeFormula(formula, holder, item.system.abilities[index].name, item)));
      if (!amount) continue;
      const damageType = rules.damageType || 'blunt';
      lines.push(game.i18n.format('SKSK.Beast.HoldDamage', {
        name: esc(entry.name), holder: esc(holder.name), amount, type: game.i18n.localize(CONFIG.SKSK.damageTypes[damageType] ?? damageType),
      }));
      const result = await applyResolvedDamageEntries(actor, holder, [{ damageType, amount }], null, null, 0, { noSpecials: true });
      lines.push(...result.lines);
    }
  }
  return lines;
}

/** Kind "markStatus": the targeted creature's status counts as given by the user (held before the Combat, another turn). */
export async function useMarkStatusAbility(actor, item, ability) {
  const statuses = holdsOf(actor).map(found => found.entry.holdDamage.status);
  const target = [...(game.user.targets ?? [])].map(token => token.actor)
    .find(other => other && other !== actor && statuses.some(status => statusEffectsOf(other, status).length));
  if (!target) return ui.notifications.warn(game.i18n.format('SKSK.Beast.NeedHeld', { name: ability.name }));
  if (!target.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  if (await payPlainAbility(actor, ability) === null) return;
  for (const status of statuses) {
    for (const effect of statusEffectsOf(target, status)) await effect.setFlag('sksk', FLAG, actor.uuid);
  }
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="sksk-chat-card sksk-action-card">${line(game.i18n.format('SKSK.Beast.Held', { actor: esc(actor.name), target: esc(target.name) }))}</div>`,
  });
}
