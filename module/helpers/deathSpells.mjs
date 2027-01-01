/**
 * The Death spells that need more than damage and a save: Auslöschung and Tod allem (a list of the victims), Rache der
 * Toten (damage to the maximum Life and Mana), Energie des Todes (Totenenergie into Mana), Verfluchte Magie (a curse
 * on the next spell), Untoter Champion and the scythe of Tod's Sense. The cast card carries a button for each.
 */
import { getActorCreatureCategories } from './weaponProperties.mjs';
import { getActorSkillLevel, isActorSkillUnlocked } from './skills.mjs';
import { getStatusStacks, increaseStatusStacks, isCombatActive } from './statusEffects.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { resolveClickDefender, resolveClickRoller } from './damageApplication.mjs';
import { getActorsInPlay } from './ongoing.mjs';
import { computeDamageBonus } from './spells.mjs';
import { resolveAndRollSavingThrow, rollSpellItem } from './spell-rolls.mjs';
import { chooseGenericRollMode } from './criticalRolls.mjs';
import { recommendSaveMode } from './rollRecommendation.mjs';
import { gainedMana, energyIllness, championTiers, extinctionTakes, deathToAllOutcome, manaPrice } from './deathRules.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.DeathSpell.${key}`, data) : game.i18n.localize(`SKSK.DeathSpell.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;
const button = (action, data, label) => `<button type="button" class="sksk-roll-hit-eval" data-action="${action}" data-spell="${encodeURIComponent(JSON.stringify(data))}">${label}</button>`;
const decode = element => JSON.parse(decodeURIComponent(element.dataset.spell));
const noPermission = () => ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
const post = (actor, html, rolls = []) => ChatMessage.create({
  speaker: ChatMessage.getSpeaker({ actor }), content: `<div class="sksk-chat-card sksk-action-card">${html}</div>`, rolls,
});
/** Run something on a creature: directly when allowed, else by the GM. */
async function relay(name, run, payload, actor) {
  if (actor?.isOwner) return run(payload);
  if (!requestGmAction(name, payload)) return noPermission();
}

const levelOf = actor => actor?.system.resources?.level?.value ?? 0;

/** The categories of a creature, "immortal" added for the skill Unsterblich. */
function categoriesOf(actor) {
  const categories = new Set(getActorCreatureCategories(actor));
  if (isActorSkillUnlocked(actor, 'immortal')) categories.add('immortal');
  return categories;
}

/* -------------------------------------------- */
/*  Card buttons                                */
/* -------------------------------------------- */

/**
 * The buttons of the Death spells on the cast card.
 * @param {Item} item
 * @param {{steps?: number}} [cast]   The paid extra-cost steps (Untoter Champion).
 */
export function renderDeathButtons(item, { steps = 0 } = {}) {
  const actor = item.actor;
  const rules = item.system.rules ?? {};
  if (!actor) return '';
  let html = '';
  if (rules.massKill) html += line(L('MassHint')) + button('deathMassKill', { actorUuid: actor.uuid, kind: rules.massKill, name: item.name }, L('MassKill', { name: escape(item.name) }));
  if (rules.energy) html += button('deathEnergy', { actorUuid: actor.uuid }, L('Energy'));
  if (rules.champion) html += button('deathChampion', { actorUuid: actor.uuid, itemUuid: item.uuid, steps }, L('Champion'));
  return html;
}

/* -------------------------------------------- */
/*  Auslöschung and Tod allem                   */
/* -------------------------------------------- */

export async function massKillFromChat(element) {
  const { actorUuid, kind, name } = decode(element);
  const caster = await fromUuid(actorUuid);
  if (!caster?.isOwner) return noPermission();
  const targets = [...new Set([...(game.user.targets ?? [])].map(token => token.actor))].filter(actor => actor && actor.uuid !== actorUuid);
  if (!targets.length) return ui.notifications.warn(L('NoTargets'));
  const rows = targets.map(actor => {
    const categories = categoriesOf(actor);
    const level = levelOf(actor);
    const immune = kind === 'extinction' && !!actor.system.instantDeathImmunity;
    const outcome = kind === 'all' ? deathToAllOutcome(categories) : 'kill';
    const chosen = kind === 'all' || (!immune && extinctionTakes(levelOf(caster), level, categories));
    return { actor, level, outcome, chosen };
  });
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: escape(name) },
    content: `<p>${L(kind === 'all' ? 'AllPrompt' : 'ExtinctionPrompt', { level: levelOf(caster) - 6 })}</p>${rows.map((row, i) => `<label class="sksk-check-row"><input type="checkbox" name="target${i}" ${row.chosen ? 'checked' : ''} /> ${escape(row.actor.name)} (${L('Level', { level: row.level })}) - ${L(row.outcome === 'zero' ? 'ToZero' : 'Dies')}</label><br>`).join('')}`,
    ok: { label: L('Confirm'), callback: (event, ok) => rows.map((row, i) => (ok.form.elements[`target${i}`].checked ? i : null)).filter(i => i !== null) },
    rejectClose: false,
  });
  if (!picked?.length) return;
  const victims = picked.map(i => ({ uuid: rows[i].actor.uuid, outcome: rows[i].outcome }));
  if (game.user.isGM) return massKill({ casterUuid: actorUuid, victims });
  if (!requestGmAction('massKill', { casterUuid: actorUuid, victims })) return noPermission();
}

async function massKill({ casterUuid, victims }) {
  const caster = await fromUuid(casterUuid);
  const lines = [];
  for (const { uuid, outcome } of victims) {
    const actor = await fromUuid(uuid);
    if (!actor) continue;
    await actor.update(outcome === 'zero' ? { 'system.life.value': 0 } : { 'system.life.value': 0, 'system.negativeLife.value': 0 });
    lines.push(line(L(outcome === 'zero' ? 'FellToZero' : 'Died', { name: escape(actor.name) })));
  }
  await post(caster, lines.join(''));
}
registerGmRelayAction('massKill', massKill);

/* -------------------------------------------- */
/*  Rache der Toten                             */
/* -------------------------------------------- */

/**
 * The damage (and Mana price) of Rache der Toten against the one targeted creature with Massaker: its Massaker level
 * times the caster's level, plus the scaling of the spell's first damage entry.
 * @return {{amount: number, target: Actor}|null}   null (with a warning): no suitable target.
 */
export function revengeTarget(item, actor) {
  const target = [...(game.user.targets ?? [])].map(token => token.actor).find(other => other && other !== actor);
  if (!target || getActorSkillLevel(target, 'massacre') < 1) {
    ui.notifications.warn(L('RevengeTarget'));
    return null;
  }
  const scaling = item.system.damages?.[0] ? computeDamageBonus(item.system.damages[0], actor, item.system) : 0;
  return { target, amount: getActorSkillLevel(target, 'massacre') * levelOf(actor) + scaling };
}

export function renderRevengeButton(item, amount, target) {
  return line(L('RevengeLine', { name: escape(target.name), amount }))
    + button('deathRevengeSave', { itemUuid: item.uuid, amount }, L('RevengeSave'));
}

export async function revengeSaveFromChat(element) {
  const { itemUuid, amount } = decode(element);
  const item = await fromUuid(itemUuid);
  const save = item?.system.savingThrows?.[0];
  const actor = resolveClickRoller();
  if (!save) return ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.ItemNotFound'));
  if (!actor) return ui.notifications.warn(game.i18n.localize('SKSK.Spell.Roll.NoCharacter'));
  const mode = await chooseGenericRollMode(recommendSaveMode(actor, {
    testAttributes: save.testAttributes, testSkills: save.testSkills, fromSpell: true, spellName: item.name,
    getSkillLevel: key => getActorSkillLevel(actor, key),
  }), { allowFail: true });
  if (!mode) return;
  const r = await resolveAndRollSavingThrow(actor, item, save, 0, 0, mode, false);
  let html = line(`<strong>${escape(r.saveLabel)}</strong> (DC ${r.dc}): ${r.outcome}`) + await r.roll.render() + r.luckHTML;
  if (!r.success) html += await applyRevenge(actor, item, amount);
  await post(actor, html, [r.roll]);
}

const revengeEffect = actor => actor?.effects.find(effect => effect.getFlag('sksk', 'revenge'));
const revengeChanges = amount => ['system.life.bonus', 'system.mana.bonus']
  .map(key => ({ key, type: 'add', value: String(-amount), phase: 'initial', priority: 20 }));

/** Take so much off the maximum Life and Mana; a creature that has no more of either dies. */
async function applyRevenge(actor, item, amount) {
  const dies = amount >= actor.system.life.max || amount >= actor.system.mana.max;
  const old = revengeEffect(actor);
  const total = (old?.getFlag('sksk', 'revenge')?.amount ?? 0) + amount;
  const data = { name: `${item.name} (${total})`, img: item.img, flags: { sksk: { revenge: { amount: total } } }, system: { changes: revengeChanges(total) } };
  if (old) await old.update(data);
  else await actor.createEmbeddedDocuments('ActiveEffect', [data]);
  if (dies) {
    await actor.update({ 'system.life.value': 0, 'system.negativeLife.value': 0 });
    return line(L('RevengeKills', { name: escape(actor.name) }));
  }
  await actor.update({
    'system.life.value': Math.min(actor.system.life.value, actor.system.life.max),
    'system.mana.value': Math.min(actor.system.mana.value, actor.system.mana.max),
  });
  return line(L('RevengeApplied', { name: escape(actor.name), amount }));
}

/** A Genesungspause gives back part of it (like the damage of Adrenalin). Returns the line of the Pause card or ''. */
export async function healRevengeDamage(actor, amount) {
  const effect = revengeEffect(actor);
  const current = effect?.getFlag('sksk', 'revenge')?.amount ?? 0;
  const healed = Math.min(current, Math.max(0, amount));
  if (!healed) return '';
  const left = current - healed;
  if (left <= 0) await effect.delete();
  else {
    await effect.update({ name: effect.name.replace(/\(\d+\)$/, `(${left})`), 'flags.sksk.revenge.amount': left, 'system.changes': revengeChanges(left) });
  }
  return L('RevengeHealed', { amount: healed });
}

/* -------------------------------------------- */
/*  Energie des Todes                           */
/* -------------------------------------------- */

export async function deathEnergyFromChat(element) {
  const { actorUuid } = decode(element);
  const actor = await fromUuid(actorUuid);
  if (!actor?.isOwner) return noPermission();
  const amount = await foundry.applications.api.DialogV2.prompt({
    window: { title: L('Energy') },
    content: `<p>${L(getActorSkillLevel(actor, 'magicControl') >= 10 ? 'EnergyChoose' : 'EnergyAll')}</p><div class="form-group"><label>${L('EnergyAmount')}</label><input type="number" name="amount" value="0" min="0" step="1" autofocus /></div>`,
    ok: { callback: (event, ok) => Number(ok.form.elements.amount.value) },
    rejectClose: false,
  });
  if (!(amount > 0)) return;
  const mana = actor.system.mana;
  const restored = Math.max(0, Math.min(mana.max - mana.value, gainedMana(actor, Math.floor(amount / 10))));
  const day = Math.floor(game.time.worldTime / 86400);
  const state = actor.getFlag('sksk', 'deathEnergy');
  const today = state?.day === day ? state.restored : 0;
  if (restored) await actor.update({ 'system.mana.value': mana.value + restored });
  await actor.setFlag('sksk', 'deathEnergy', { day, restored: today + restored });
  let html = line(L('EnergyLine', { name: escape(actor.name), energy: amount, mana: restored }));
  const categories = getActorCreatureCategories(actor);
  if (!categories.has('undead') && !categories.has('construct') && energyIllness(mana.max, restored, today)) {
    await increaseStatusStacks(actor, 'dryAgony', 1);
    html += line(L('EnergyIll', { name: escape(actor.name), stacks: getStatusStacks(actor, 'dryAgony') }));
  }
  await post(actor, html);
}

/* -------------------------------------------- */
/*  Verfluchte Magie                            */
/* -------------------------------------------- */

/** Ask which mastered curse goes onto the next spell. Returns the spell or null. */
export async function pickCurse(actor) {
  const curses = actor.items.filter(item => item.type === 'spell' && item.system.rules?.curse);
  if (!curses.length) {
    ui.notifications.warn(L('NoCurse'));
    return null;
  }
  const id = await foundry.applications.api.DialogV2.prompt({
    window: { title: L('CurseTitle') },
    content: `<div class="form-group"><label>${L('Curse')}</label><select name="curse">${curses.map(item => `<option value="${item.id}">${escape(item.name)} (${item.system.manaCost} Mana, ${item.system.apCost} AP)</option>`).join('')}</select></div>`,
    ok: { callback: (event, ok) => ok.form.elements.curse.value },
    rejectClose: false,
  });
  return id ? actor.items.get(id) : null;
}

/* -------------------------------------------- */
/*  Untoter Champion                            */
/* -------------------------------------------- */

export async function championFromChat(element) {
  const { actorUuid, itemUuid, steps } = decode(element);
  const caster = await fromUuid(actorUuid);
  if (!caster?.isOwner) return noPermission();
  const target = resolveClickDefender(caster);
  if (!target || target === caster) return ui.notifications.warn(L('NoTargets'));
  if (!getActorCreatureCategories(target).has('undead')) return ui.notifications.warn(L('NotUndead', { name: target.name }));
  const payload = { casterUuid: actorUuid, targetUuid: target.uuid, itemUuid, steps };
  if (game.user.isGM) return crownChampion(payload);
  if (!requestGmAction('crownChampion', payload)) return noPermission();
}

async function crownChampion({ casterUuid, targetUuid, itemUuid, steps }) {
  const caster = await fromUuid(casterUuid);
  const target = await fromUuid(targetUuid);
  const item = await fromUuid(itemUuid);
  if (!caster || !target) return;
  const lines = [];
  // Only one champion: the old one is lost and turns against the caster.
  for (const actor of new Set([...game.actors, ...getActorsInPlay()])) {
    const old = actor.effects.filter(effect => effect.getFlag('sksk', 'champion')?.casterUuid === casterUuid);
    if (!old.length) continue;
    await actor.deleteEmbeddedDocuments('ActiveEffect', old.map(effect => effect.id));
    if (actor.uuid !== targetUuid) lines.push(line(L('ChampionLost', { name: escape(actor.name), caster: escape(caster.name) })));
  }
  const tiers = championTiers(steps);
  const change = (key, value) => ({ key, type: 'add', value, phase: 'initial', priority: 20 });
  await target.createEmbeddedDocuments('ActiveEffect', [{
    name: `${item?.name ?? L('ChampionName')} (${caster.name})`, img: item?.img ?? 'icons/svg/terror.svg', origin: itemUuid,
    flags: { sksk: { champion: { casterUuid, regenDice: tiers.regenDice } } },
    system: { changes: [
      change('system.extraDamage.weapons', '1d6[death]'), change('system.extraDamage.martialArts', '1d6[death]'),
      ...(tiers.meleeDice > 1 ? [change('system.extraDamage.meleeWeapons', `${tiers.meleeDice - 1}d6[death]`)] : []),
      change('system.extraDamage.spells', `${tiers.magicDice}d6[death]`),
      change('system.saveBonusAll', String(tiers.saveBonus)),
    ] },
  }]);
  const wil = caster.system.attributes?.wil?.mod ?? 0;
  lines.push(line(L('ChampionLine', { name: escape(target.name), regen: tiers.regenDice, melee: tiers.meleeDice, magic: tiers.magicDice, save: tiers.saveBonus, wil })));
  await post(caster, lines.join(''));
}
registerGmRelayAction('crownChampion', crownChampion);

/* -------------------------------------------- */
/*  Tod's Sense                                 */
/* -------------------------------------------- */

/** The temporary action of Tod's Sense: the medium becomes the scythe, or goes back. */
export async function conjureScythe(actor, item) {
  const old = actor.items.filter(weapon => weapon.type === 'weapon' && weapon.getFlag('sksk', 'scythe')?.spellUuid === item.uuid);
  if (old.length) {
    await actor.deleteEmbeddedDocuments('Item', old.map(weapon => weapon.id));
    return line(L('ScytheGone', { name: escape(actor.name) }));
  }
  const level = getActorSkillLevel(actor, 'death');
  await actor.createEmbeddedDocuments('Item', [{
    name: L('ScytheName'), type: 'weapon', img: item.img,
    system: {
      weaponType: 'polearms', weight: 0, equipped: true,
      diceOverride: level ? `3d10 + ${level}` : '3d10',
      damageTypeOverride: { enabled: true, damageType: 'death' },
      attributeOverride: { enabled: true, attributes: { wil: true } },
      propertyOverrides: [{ property: 'specialized', mode: 'add' }, { property: 'twoHanded', mode: 'add' }],
      description: L('ScytheNote'),
    },
    flags: { sksk: { scythe: { spellUuid: item.uuid, materialBonus: level } } },
  }]);
  return line(L('ScytheMade', { name: escape(actor.name) }));
}

/* -------------------------------------------- */
/*  Hexfluch: the next victim                   */
/* -------------------------------------------- */

/** Lay the curse again after its target died: the RP are paid here, the Mana by the cast. */
export async function curseRecurseFromChat(element) {
  const { itemUuid, rp } = decode(element);
  const item = await fromUuid(itemUuid);
  const actor = item?.actor;
  if (!actor?.isOwner) return noPermission();
  if (manaPrice(actor, item.system.manaCost ?? 0) === null) return;
  if (isCombatActive()) {
    const points = actor.system.reactionPoints.value;
    if (points < rp) return ui.notifications.warn(game.i18n.localize('SKSK.Ongoing.NoRp'));
    await actor.update({ 'system.reactionPoints.value': points - rp });
  }
  // Paid already: the cast costs no AP or RP of its own.
  return rollSpellItem(item, 0, 0, -1, [], null, 1, null, null, false, false, false, true);
}

export const deathSpellActions = {
  deathMassKill: massKillFromChat, deathEnergy: deathEnergyFromChat, deathChampion: championFromChat,
  deathRevengeSave: revengeSaveFromChat, curseRecurse: curseRecurseFromChat,
};
