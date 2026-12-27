/**
 * Seelenraubendes Gift (ability field "poisonHarvest"): a creature that survives a poison of the owner loses one
 * Fertigkeitspunkt of the skill per round it was poisoned (what it lacks as damage to its maximum Life), and the owner
 * gains as many - without any FP bonus.
 *
 * Whose a poison is: a poison status put on somebody during the owner's own turn counts as the owner's; the ability
 * itself (kind "markPoison") assigns a poisoned target by hand (poisons given outside a Combat or by a reaction).
 */
import { drainPoints, poisonRounds } from './soulPoisonRules.mjs';
import { runningAbilities } from './runningAbilities.mjs';
import { increaseStatusStacks } from './statusEffects.mjs';
import { capTrainingGain } from './skillFp.mjs';
import { getSkillLabel } from './skills.mjs';

const FLAG = 'soulPoison';
const line = text => `<div class="sksk-roll-line">${text}</div>`;
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));

const isPoison = effect => [...(effect.statuses ?? [])].some(id => id in CONFIG.SKSK.poisonSeverities);
const poisonsOf = actor => [...(actor?.effects ?? [])].filter(isPoison);
const harvestOf = actor => runningAbilities(actor, ability => !!ability.poisonHarvest?.skill)[0]?.entry ?? null;

/** Write whose poison this is (and since when), once. */
async function mark(effect, source, start = game.time.worldTime) {
  if (!effect.getFlag('sksk', FLAG)) await effect.setFlag('sksk', FLAG, { source: source.uuid, start });
}

/** Register once at init (see sksk.mjs). Only the active GM writes. */
export function registerSoulPoisonHooks() {
  Hooks.on('createActiveEffect', (effect) => {
    const victim = effect.parent;
    if (game.users.activeGM !== game.user || victim?.documentName !== 'Actor' || !isPoison(effect)) return;
    const current = game.combat?.started ? game.combat.combatant?.actor : null;
    if (!current || current === victim || !harvestOf(current)) return;
    mark(effect, current).catch(error => console.warn('SKSK | marking the poison failed', error));
  });
  Hooks.on('deleteActiveEffect', (effect) => {
    const data = effect.getFlag('sksk', FLAG);
    const victim = effect.parent;
    if (game.users.activeGM !== game.user || !data || victim?.documentName !== 'Actor') return;
    // A moment later: a poison that only changed its severity has its new effect by then.
    setTimeout(() => settle(victim, data).catch(error => console.warn('SKSK | soul poison failed', error)), 500);
  });
}

async function settle(victim, data) {
  const still = poisonsOf(victim)[0];
  if (still) return still.setFlag('sksk', FLAG, data);
  if (victim.statuses.has('dead')) return;
  if ((victim.system.life?.value ?? 1) <= 0 && (victim.system.negativeLife?.value ?? 1) <= 0) return;
  const source = await fromUuid(data.source);
  const skill = source ? harvestOf(source)?.poisonHarvest.skill : '';
  if (!skill) return;

  const rounds = poisonRounds(data.start, game.time.worldTime);
  const drained = drainPoints(rounds, victim.system.skills?.[skill]);
  if (drained.missing < rounds) {
    await victim.update({ [`system.skills.${skill}.points`]: drained.points, [`system.skills.${skill}.gain`]: drained.gain });
  }
  if (drained.missing > 0) await increaseStatusStacks(victim, 'maxLifeDamage', drained.missing);
  const gained = capTrainingGain(source, skill, rounds);
  if (gained > 0) await source.update({ [`system.skills.${skill}.points`]: (source.system.skills?.[skill]?.points ?? 0) + gained });
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: source }),
    content: `<div class="sksk-chat-card sksk-action-card">${line(game.i18n.format('SKSK.SoulPoison.Drained', {
      actor: esc(source.name), target: esc(victim.name), rounds, skill: esc(game.i18n.localize(getSkillLabel(skill))), gained,
    }))}</div>`,
  });
}

/** Kind "markPoison": the targeted poisoned creature counts as poisoned by the owner from now on. */
export async function useMarkPoisonAbility(actor, item, ability) {
  const targets = [...(game.user.targets ?? [])].filter(token => token.actor && token.actor !== actor);
  if (targets.length !== 1) return ui.notifications.warn(game.i18n.localize('SKSK.SpecialAbility.OneTarget'));
  const victim = targets[0].actor;
  const poison = poisonsOf(victim)[0];
  if (!poison) return ui.notifications.warn(game.i18n.format('SKSK.SoulPoison.NotPoisoned', { target: victim.name }));
  if (!victim.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.SoulPoison.GmOnly'));
  await poison.setFlag('sksk', FLAG, { source: actor.uuid, start: game.time.worldTime });
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="sksk-chat-card sksk-action-card">${line(game.i18n.format('SKSK.SoulPoison.Marked', {
      name: esc(ability.name), actor: esc(actor.name), target: esc(victim.name),
    }))}</div>`,
  });
}
