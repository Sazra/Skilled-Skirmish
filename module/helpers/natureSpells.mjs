/**
 * The side effects of the nature spells: poisonings with their chain, poisoned weapons. The rules that need no
 * Foundry are in natureRules.mjs.
 */
import { POISON_CHAIN, poisonUpgrade, isBreathless, dazedStacks } from './natureRules.mjs';
import { getStatusStacks, setStatusStacks, increaseStatusStacks, isStatusBlocked, getStatusEffectName } from './statusEffects.mjs';
import { getActorCreatureCategories } from './weaponProperties.mjs';
import { rollRepeatSave, applyOngoing, getActorsInPlay } from './ongoing.mjs';
import { applyResolvedDamageEntries } from './damageApplication.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { gainedMana } from './deathRules.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.Nature.${key}`, data) : game.i18n.localize(`SKSK.Nature.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;

export const isPoisoned = actor => POISON_CHAIN.some(id => getStatusStacks(actor, id) > 0);

/**
 * Whether a creature was poisoned before the cast (or hit) of this key: a poisoning of the same one does not count.
 * @param {Actor} actor
 * @param {string} key
 */
export function wasPoisoned(actor, key) {
  const noted = actor.flags?.sksk?.poisonedBy;
  return noted?.key === key ? noted.had : isPoisoned(actor);
}

/**
 * Poison a creature: a weaker poison it has moves one step up, then the new one comes on top.
 * @param {Actor} actor
 * @param {string} poison   One of POISON_CHAIN.
 * @param {number} stacks
 * @param {{cloud?: boolean, key?: string}} [options]   cloud: it has to be breathed; key: the cast or hit.
 * @return {Promise<string[]>}
 */
export async function applyPoison(actor, poison, stacks = 1, { cloud = false, key = '' } = {}) {
  const name = escape(actor.name);
  if (cloud && isBreathless(getActorCreatureCategories(actor), actor.system.noBreathing ?? 0)) return [line(L('Breathless', { name }))];
  if (isStatusBlocked(actor, poison)) {
    return [line(game.i18n.format('SKSK.StatusEffect.StatusImmune', { name: actor.name, status: getStatusEffectName(poison) }))];
  }
  if (key) await actor.setFlag('sksk', 'poisonedBy', { key, had: wasPoisoned(actor, key) });
  const lines = [];
  const upgrade = poisonUpgrade(poison, id => getStatusStacks(actor, id));
  if (upgrade && !isStatusBlocked(actor, upgrade.to)) {
    await setStatusStacks(actor, upgrade.from, getStatusStacks(actor, upgrade.from) - 1);
    await increaseStatusStacks(actor, upgrade.to, 1);
    lines.push(line(L('Upgraded', { name, from: getStatusEffectName(upgrade.from), to: getStatusEffectName(upgrade.to) })));
  }
  await increaseStatusStacks(actor, poison, stacks);
  const status = getStatusEffectName(poison);
  lines.push(`<div class="sksk-roll-line sksk-roll-status-effect">${game.i18n.format('SKSK.Spell.StatusEffectApplied', { name: status, target: actor.name })}${stacks > 1 ? ` (×${stacks})` : ''}</div>`);
  return lines;
}

/** Gift der Lähmung: dazed down to 2 AP, again after every turn whose save fails, for a minute at most. */
async function paralyse(actor, coat) {
  const stacks = dazedStacks(actor.system.actionPoints?.max);
  if (stacks <= 0) return [];
  if (isStatusBlocked(actor, 'dazed')) {
    return [line(game.i18n.format('SKSK.StatusEffect.StatusImmune', { name: actor.name, status: getStatusEffectName('dazed') }))];
  }
  await setStatusStacks(actor, 'dazed', Math.max(stacks, getStatusStacks(actor, 'dazed')));
  return [await applyOngoing(actor, {
    name: coat.name, label: '', img: coat.img, spellUuid: coat.itemUuid, casterUuid: coat.casterUuid, mental: false,
    entries: [], statuses: [], failStatuses: [{ statusId: 'dazed', stacks }],
    save: { label: coat.label, testAttributes: { con: true }, testSkills: [], dc: coat.dc, contestBonus: null },
    repeatSave: 'end', timing: 'turnEnd', saveTiming: 'turnEnd', saveStatuses: [], remaining: 10, stackable: false,
    group: 'paralysisPoison', changes: [],
  })];
}

/** Gift der Giftschwäche: one Weakness against poison for a minute; the same again does not add to it. */
async function weakenToPoison(actor, coat) {
  const old = actor.effects.filter(effect => effect.flags?.sksk?.poisonWeakness).map(effect => effect.id);
  if (old.length) await actor.deleteEmbeddedDocuments('ActiveEffect', old);
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: coat.name, img: coat.img, origin: coat.itemUuid, duration: { value: 1, units: 'minutes' },
    system: { changes: [{ key: 'system.skillLevelBonus.poisonWeakness', type: 'add', value: '1', phase: 'initial', priority: 20 }] },
    flags: { sksk: { poisonWeakness: true } },
  }]);
  return [line(game.i18n.format('SKSK.Spell.EffectApplied', { name: escape(coat.name), target: escape(actor.name) }))];
}

/** Heilendes Totem: the offer to heal a creature that is in it at its turn or steps in. */
export function totemOffer(region, token) {
  const totem = region.getFlag('sksk', 'area')?.totem;
  if (!totem || !(totem.charges > 0) || !token.actor || token.actor.getFlag('sksk', 'column')) return '';
  const categories = getActorCreatureCategories(token.actor);
  if (categories.has('undead') || categories.has('construct')) return '';
  if (game.combat?.started && totem.used?.[token.id] === game.combat.round) return '';
  const data = encodeURIComponent(JSON.stringify({ sceneId: region.parent.id, regionId: region.id, tokenId: token.id }));
  return `${line(`<strong>${escape(region.name)}</strong> – ${L('TotemOffer', { name: escape(token.name), charges: totem.charges })}`)}
    <button type="button" class="sksk-apply-damage" data-action="totemHeal" data-spell="${data}">${L('TotemButton', { name: escape(token.name) })}</button>`;
}

/** The caster's choice: spend a charge of the totem on this creature. */
export async function totemHealFromChat(element) {
  const data = JSON.parse(decodeURIComponent(element.dataset.spell));
  const region = game.scenes.get(data.sceneId)?.regions.get(data.regionId);
  if (!region) return ui.notifications.warn(L('TotemGone'));
  const caster = await fromUuid(region.getFlag('sksk', 'area')?.casterUuid);
  if (!game.user.isGM && !caster?.isOwner) return ui.notifications.warn(L('TotemCaster'));
  if (game.user.isGM) return totemHeal(data);
  if (!requestGmAction('totemHeal', data)) ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
}

async function totemHeal({ sceneId, regionId, tokenId }) {
  const scene = game.scenes.get(sceneId);
  const region = scene?.regions.get(regionId);
  const token = scene?.tokens.get(tokenId);
  const area = region?.getFlag('sksk', 'area');
  if (!area?.totem || !token?.actor) return ui.notifications.warn(L('TotemGone'));
  if (game.combat?.started && area.totem.used?.[tokenId] === game.combat.round) return ui.notifications.warn(L('TotemUsed'));
  const caster = await fromUuid(area.casterUuid);
  const roll = await new Roll(area.totem.formula).evaluate({ maximize: (Number(caster?.system.healingMaximized) || 0) > 0 });
  const left = area.totem.charges - 1;
  if (left > 0) await region.update({ 'flags.sksk.area.totem.charges': left, [`flags.sksk.area.totem.used.${tokenId}`]: game.combat?.round ?? 0 });
  const { lines } = await applyResolvedDamageEntries(token.actor, caster, [{ damageType: area.totem.damageType, amount: roll.total, pureHeal: true }], null, null, 0, { noSpecials: true, noMitigation: true, attackKind: 'spell' });
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: token.actor }), rolls: [roll],
    content: `<div class="sksk-chat-card sksk-action-card">${line(`<strong>${escape(region.name)}</strong> – ${L('TotemLeft', { charges: left })}`)}${await roll.render()}${lines.filter(Boolean).join('')}</div>`,
  });
  if (left <= 0) await region.delete();
}
registerGmRelayAction('totemHeal', totemHeal);

/** Energiestrudel: the vortex of someone else the caster stands in. */
export function vortexAt(actor) {
  const scene = canvas.scene;
  const token = scene?.tokens.find(entry => entry.actor?.uuid === actor.uuid);
  if (!token) return null;
  return scene.regions.find(region => {
    const area = region.getFlag('sksk', 'area');
    return !!area?.vortex && !area.ring && area.casterUuid !== actor.uuid && token.testInsideRegion(region);
  }) ?? null;
}

/**
 * Casting inside a vortex: a contest against its creator. A lost one negates the spell, a passed one halves its
 * damage; the Mana spent goes to the creator, whole or half.
 * @return {Promise<{negated: boolean, html: string}>}
 */
export async function contestVortex(actor, region, manaPaid) {
  const area = region.getFlag('sksk', 'area');
  const { bonus, label, testAttributes } = area.vortex;
  const save = await rollRepeatSave(actor, { name: region.name, save: { label, testAttributes, testSkills: [], contestBonus: bonus, dc: null } });
  const mana = save.success ? Math.ceil(manaPaid / 2) : manaPaid;
  if (mana > 0) {
    const creator = await fromUuid(area.casterUuid);
    if (creator?.isOwner) await gainMana({ actorUuid: creator.uuid, mana });
    else if (creator) requestGmAction('natureMana', { actorUuid: creator.uuid, mana });
  }
  const result = L(save.success ? 'VortexHalved' : 'VortexNegated', { name: escape(actor.name) });
  return { negated: !save.success, html: `${line(`<strong>${escape(region.name)}</strong>`)}${save.html}${line(result)}${mana > 0 ? line(L('VortexMana', { mana })) : ''}` };
}

async function gainMana({ actorUuid, mana }) {
  const actor = await fromUuid(actorUuid);
  const pool = actor?.system.mana;
  if (pool) await actor.update({ 'system.mana.value': Math.min(pool.max, pool.value + gainedMana(actor, mana)) });
}
registerGmRelayAction('natureMana', gainMana);

/** Ursprüngliche Waffe: the Mana a successful hit gives the wielder of the weapon. */
export async function hitMana({ actorUuid, amount }) {
  const actor = await fromUuid(actorUuid);
  if (!actor) return '';
  if (actor.isOwner) await gainMana({ actorUuid, mana: amount });
  else if (!requestGmAction('natureMana', { actorUuid, mana: amount })) return '';
  return line(L('HitMana', { name: escape(actor.name), mana: amount }));
}

/** Gutbeeren vanish a day after they were made. */
export function registerNatureHooks() {
  Hooks.on('updateWorldTime', async (worldTime, dt) => {
    if (game.user.id !== game.users.activeGM?.id || !(dt > 0)) return;
    for (const actor of getActorsInPlay()) {
      const gone = actor.items.filter(item => (item.getFlag('sksk', 'berry')?.expires ?? Infinity) <= worldTime).map(item => item.id);
      if (gone.length) await actor.deleteEmbeddedDocuments('Item', gone);
    }
  });
}

/**
 * A hit with a coated weapon got through: the creature saves once for every coating, or suffers it.
 * @param {Actor} actor
 * @param {Array<object>} coats   {kind, poison, dc, label, name, img, itemUuid, casterUuid, key}
 * @return {Promise<string[]>}
 */
export async function applyCoats(actor, coats) {
  const lines = [];
  for (const coat of coats) {
    const save = await rollRepeatSave(actor, {
      name: coat.name, save: { label: coat.label, testAttributes: { con: true }, testSkills: [], dc: coat.dc, contestBonus: null },
      saveStatuses: coat.poison ? [coat.poison] : [], entries: coat.kind === 'poison' ? [{ damageType: 'poison' }] : [],
    });
    lines.push(line(`<strong>${escape(coat.name)}</strong> – ${escape(actor.name)}`), save.html);
    if (save.success) continue;
    if (coat.kind === 'paralysis') lines.push(...await paralyse(actor, coat));
    else if (coat.kind === 'weakness') lines.push(...await weakenToPoison(actor, coat));
    else lines.push(...await applyPoison(actor, coat.poison, 1, { key: coat.key }));
  }
  return lines;
}
