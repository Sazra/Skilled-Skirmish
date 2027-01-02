/**
 * Sturmschild: armour class and magic resistance, lightning back at who attacks in melee, and it swallows what fire,
 * air and storm spells do to its wearer - each cast makes it one level stronger once, however often that cast strikes.
 */
import { STORM_SHIELD_SCHOOLS, stormShieldValues, isHarmfulSpell } from './stormRules.mjs';
import { getSpellSchool } from './spells.mjs';
import { resolveClickDefender } from './damageApplication.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.Storm.${key}`, data) : game.i18n.localize(`SKSK.Storm.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;
const NOT_HARMFUL = new Set(['barrier', 'manaRestore', 'manaLoss', 'life', 'hitDice', 'negativeLife']);

export const stormShieldOf = actor => actor?.effects.find(effect => !effect.disabled && effect.getFlag('sksk', 'stormShield')) ?? null;

/** What marks the damage and effects of one cast for the shield; null for spells it does not care about. */
export function stormKeyOf(item) {
  const school = getSpellSchool(item.system);
  return STORM_SHIELD_SCHOOLS.includes(school) ? `${school}|${item.uuid}|${item.getFlag?.('sksk', 'stormCast') ?? ''}` : null;
}

/** The mark for a save button against a status of this cast, if the shield would take that. */
export const stormSaveKey = item => (isHarmfulSpell(item.system) ? stormKeyOf(item) : null);

/** Note a new cast, so that the shield counts it once. */
export async function markStormCast(item) {
  if (item.actor && item.isOwner && STORM_SHIELD_SCHOOLS.includes(getSpellSchool(item.system))) await item.setFlag?.('sksk', 'stormCast', foundry.utils.randomID());
}

function shieldChanges(state) {
  const { formula, dc } = stormShieldValues(state.level, state.die);
  const change = (key, value, phase = 'initial') => ({ key, type: 'add', value, phase, priority: 20 });
  return [
    change('system.armorClass', String(state.defense), 'final'),
    change('system.magicResistance', String(state.defense), 'final'),
    change('system.retaliation.melee', `${formula}[electricity]`),
    change('system.retaliation.save', `con ${dc} dazed 0`),
  ];
}

/** Put the shield on the targeted creature (the caster without a target). Returns the chat lines of the cast. */
export async function castStormShield(item) {
  const actor = item.actor;
  const target = resolveClickDefender(actor) ?? actor;
  const rules = item.system.rules ?? {};
  const state = { level: 0, die: rules.stormShield, defense: rules.shieldDefense || 0, seen: [], casterUuid: actor.uuid, spellUuid: item.uuid };
  const data = { targetUuid: target.uuid, state, name: item.name, img: item.img, group: rules.shieldGroup ?? '' };
  if (target.isOwner) await putStormShield(data);
  else if (!requestGmAction('stormShield', data)) return line(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  if (target !== actor) {
    // The caster keeps the action to reinforce it.
    const old = actor.effects.filter(effect => effect.getFlag('sksk', 'shieldTarget'));
    if (old.length) await actor.deleteEmbeddedDocuments('ActiveEffect', old.map(effect => effect.id));
    await actor.createEmbeddedDocuments('ActiveEffect', [{
      name: `${item.name} (${target.name})`, img: item.img, origin: item.uuid, duration: { value: 1, units: 'minutes' },
      flags: { sksk: { shieldTarget: target.uuid } },
    }]);
  }
  return line(L('ShieldUp', { name: escape(target.name), formula: stormShieldValues(0, state.die).formula }));
}

async function putStormShield({ targetUuid, state, name, img, group }) {
  const target = await fromUuid(targetUuid);
  if (!target) return;
  // Shields of one group do not stack, whatever their kind.
  const old = target.effects.filter(effect => {
    if (effect.getFlag('sksk', 'stormShield') || effect.getFlag('sksk', 'fireShield')) return true;
    if (!group || !effect.origin) return false;
    try {
      return fromUuidSync(effect.origin)?.system?.rules?.shieldGroup === group;
    } catch {
      return false;
    }
  }).map(effect => effect.id);
  if (old.length) await target.deleteEmbeddedDocuments('ActiveEffect', old);
  await target.createEmbeddedDocuments('ActiveEffect', [{
    name, img, origin: state.spellUuid, duration: { value: 1, units: 'minutes' },
    flags: { sksk: { stormShield: state } }, system: { changes: shieldChanges(state) },
  }]);
}
registerGmRelayAction('stormShield', putStormShield);

/** One more level. Returns the chat line. */
export async function reinforceStormShield(target) {
  const effect = stormShieldOf(target);
  if (!effect) return line(L('NoShield', { name: escape(target.name) }));
  if (!target.isOwner) {
    requestGmAction('stormShieldUp', { targetUuid: target.uuid });
    return line(L('ShieldRequested'));
  }
  const state = { ...effect.getFlag('sksk', 'stormShield') };
  state.level += 1;
  await effect.update({ 'flags.sksk.stormShield.level': state.level, 'system.changes': shieldChanges(state) });
  const { formula, dc } = stormShieldValues(state.level, state.die);
  return line(L('ShieldStronger', { name: escape(target.name), level: state.level, formula, dc }));
}
registerGmRelayAction('stormShieldUp', async ({ targetUuid }) => {
  const target = await fromUuid(targetUuid);
  if (!target) return;
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: target }), content: `<div class="sksk-chat-card sksk-action-card">${await reinforceStormShield(target)}</div>` });
});

/**
 * Whether the shield of a creature takes what a cast does to it (stormKey: stormKeyOf). The first time it grows.
 * @return {Promise<{swallowed: boolean, line: string}>}
 */
export async function stormShieldTakes(defender, stormKey) {
  const effect = stormKey ? stormShieldOf(defender) : null;
  if (!effect) return { swallowed: false, line: '' };
  const seen = effect.getFlag('sksk', 'stormShield').seen ?? [];
  let html = line(L('ShieldSwallowed', { name: escape(defender.name) }));
  if (!seen.includes(stormKey) && defender.isOwner) {
    await effect.setFlag('sksk', 'stormShield.seen', [...seen, stormKey].slice(-20));
    html += await reinforceStormShield(defender);
  }
  return { swallowed: true, line: html };
}

/** The damage entries of an application without what the shield swallows. */
export async function stormShieldFilter(defender, entries) {
  const result = { entries, lines: [] };
  if (!stormShieldOf(defender)) return result;
  const keys = [...new Set(entries.filter(entry => entry.stormKey && !NOT_HARMFUL.has(entry.damageType)).map(entry => entry.stormKey))];
  for (const key of keys) {
    const taken = await stormShieldTakes(defender, key);
    if (!taken.swallowed) continue;
    result.entries = result.entries.filter(entry => entry.stormKey !== key || NOT_HARMFUL.has(entry.damageType));
    result.lines.push(taken.line);
  }
  return result;
}
