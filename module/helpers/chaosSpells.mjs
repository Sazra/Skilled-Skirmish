/**
 * What Chaos magic does at the cast (data/spell.mjs#rules, helpers/chaosRules.mjs): the tier chosen by the caster's level,
 * the check that lets them pick the element, the rays, the Wildmagie table and the Chaotischer Strom that interferes with
 * casting. The drifting storm and the wave are in helpers/chaosAreas.mjs.
 */
import { parseCastTiers, reachedTiers, rayFormula, cageDuration, cageSeconds, summonMana, parseSummonChoices } from './chaosRules.mjs';
import { combinedCastLevel, computeSavingThrowValue } from './spells.mjs';
import { getOtherTargetedActors } from './attackRolls.mjs';
import { registerGmRelayAction, requestGmAction } from './gmRelay.mjs';
import { getActorSkillLevel, getSkillLabel } from './skills.mjs';
import { chooseGenericRollMode, evaluateD20WithMode } from './criticalRolls.mjs';
import { rollRepeatSave } from './ongoing.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.Chaos.${key}`, data) : game.i18n.localize(`SKSK.Chaos.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;

/** The table of wild magic, by its name in the world. */
export const WILD_MAGIC_TABLE = 'Wildmagie';

/**
 * Which tier of the spell this cast is (rules.castTiers): the highest one the caster reaches unless a lower one is picked.
 * @return {Promise<number|null>}   The index of the tier, -1 for a spell without tiers, null if the dialog was closed.
 */
export async function chooseCastTier(actor, item) {
  const rules = item.system.rules ?? {};
  const reached = reachedTiers(parseCastTiers(rules.castTiers), combinedCastLevel(item.system, actor));
  if (reached.length <= 1) return reached.length ? 0 : -1;
  const rays = rules.castTierKind === 'rays';
  // Dämonische Infusion: tiers that are only a price; the cheapest is preselected.
  const mana = rules.castTierKind === 'mana';
  const selected = mana ? 0 : reached.length - 1;
  const options = reached.map((tier, index) => `<option value="${index}" ${index === selected ? 'selected' : ''}>${escape(
    mana ? `${tier.mana} Mana` : L(rays ? 'TierRays' : 'TierDice', { value: tier.value, mana: tier.mana }))}</option>`).join('');
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: item.name },
    content: `<div class="form-group"><label>${L('Tier')}</label><select name="tier" autofocus>${options}</select></div>`,
    ok: { callback: (event, button) => button.form.elements.tier.value },
    rejectClose: false,
  });
  return picked === null || picked === undefined ? null : Number(picked);
}

/**
 * The check for the element (rules.elementCheck "wil:15:magicControl:5"): from the skill level on nothing is rolled.
 * @return {Promise<{passed: boolean, html: string}|null>}   null if the roll dialog was closed.
 */
export async function rollElementCheck(actor, item) {
  const [attribute, dc, freeSkill, freeLevel] = String(item.system.rules.elementCheck).split(':');
  if (freeSkill && getActorSkillLevel(actor, freeSkill) >= Number(freeLevel)) {
    return { passed: true, html: line(L('ElementFree', { skill: game.i18n.localize(getSkillLabel(freeSkill)), level: freeLevel })) };
  }
  const mode = await chooseGenericRollMode();
  if (!mode) return null;
  const mod = actor.system.attributes?.[attribute]?.mod ?? 0;
  const { roll } = await evaluateD20WithMode(`1d20 + ${mod}`, actor.getRollData(), mode);
  const passed = roll.total >= Number(dc);
  const label = game.i18n.localize(CONFIG.SKSK.attributes[attribute] ?? attribute);
  return { passed, html: line(L(passed ? 'ElementPassed' : 'ElementFailed', { attribute: label, dc })) + await roll.render() };
}

/**
 * How many rays this cast has: the chosen tier or the roll of the spell's formula, one more per Überladung for a spell
 * whose Überladung adds an attack.
 * @return {Promise<{count: number, html: string}|null>}   null for a spell without rays.
 */
export async function rollRayCount(system, { extraCostTier = 0, extraCostCounts = [], overcharge = 0 } = {}) {
  const rules = system.rules ?? {};
  if (!rules.rays && !(rules.rayCount > 0) && rules.castTierKind !== 'rays') return null;
  let count = rules.rayCount || (rules.rays ? 0 : 1);
  let html = '';
  if (rules.rays) {
    const steps = extraCostCounts.slice(0, extraCostTier).reduce((sum, times) => sum + times, 0);
    const roll = await new Roll(rayFormula(rules.rays, steps)).evaluate();
    count += roll.total;
    html += await roll.render();
  }
  if (system.overcharge?.effect === 'extraAttack') count += overcharge;
  return { count, html: line(`<strong>${L('Rays', { count })}</strong>`) + html };
}

/** One draw from the wild magic table as a chat line. */
export async function wildMagicLine(actor, tableName = WILD_MAGIC_TABLE) {
  const table = game.tables.getName(tableName);
  if (!table) return line(L('NoTable', { name: escape(tableName) }));
  const draw = await table.draw({ displayChat: false });
  const text = draw.results.map(result => result.description || result.name || '').join(' ');
  return line(`<strong>${L('WildMagic', { name: escape(actor.name), roll: draw.roll?.total ?? '?' })}</strong>`) + line(text);
}

/**
 * Chaotischer Strom: whoever casts inside one saves; the table is drawn either way, and a failed save loses the spell.
 * @return {Promise<{replaced: boolean, html: string}>}
 */
export async function checkInterference(actor) {
  const scene = canvas.scene;
  const token = scene?.tokens.find(token => token.actor?.uuid === actor?.uuid);
  const region = token ? scene.regions.find(region => region.getFlag('sksk', 'area')?.interference && token.testInsideRegion(region)) : null;
  if (!region) return { replaced: false, html: '' };
  const [attribute, dc, table] = region.getFlag('sksk', 'area').interference.split(':');
  const result = await rollRepeatSave(actor, {
    name: region.name, entries: [], save: { testAttributes: { [attribute]: true }, testSkills: [], label: region.name, dc: Number(dc) },
  });
  const html = line(`<strong>${escape(region.name)}</strong>`) + result.html
    + line(L(result.success ? 'StreamAdds' : 'StreamReplaces')) + await wildMagicLine(actor, table || WILD_MAGIC_TABLE);
  return { replaced: !result.success, html };
}

/* -------------------------------------------- */
/*  Chaos-Käfig                                 */
/* -------------------------------------------- */

const CAGE_UNIT_KEYS = ['minutes', 'hours', 'days', 'weeks', 'months', 'years'];

/** The duration of the cage, rolled or picked by the caster, and the button that locks the targets in. */
export async function renderCageButton(item, { chosen = false } = {}) {
  let unit;
  let amount;
  let rolled = '';
  if (chosen) {
    const options = CAGE_UNIT_KEYS.map(key => `<option value="${key}">${L(`Unit.${key}`)}</option>`).join('');
    const picked = await foundry.applications.api.DialogV2.prompt({
      window: { title: item.name },
      content: `<div class="form-group"><label>${L('CageDuration')}</label><input type="number" name="amount" value="1" min="1" autofocus/><select name="unit">${options}</select></div>`,
      ok: { callback: (event, button) => ({ unit: button.form.elements.unit.value, amount: Number(button.form.elements.amount.value) }) },
      rejectClose: false,
    });
    ({ unit, amount } = picked ?? { unit: 'minutes', amount: 1 });
  } else {
    const dice = [];
    for (const die of ['1d6', '1d6', '1d20']) dice.push((await new Roll(die).evaluate()).total);
    const duration = cageDuration(...dice);
    const roll = await new Roll(duration.formula).evaluate();
    unit = duration.unit;
    amount = roll.total;
    rolled = line(`1d6: ${dice[0]}, 1d6: ${dice[1]}, 1d20: ${dice[2]} – ${duration.formula}`) + await roll.render();
  }
  const label = `${amount} ${L(`Unit.${unit}`)}`;
  const data = encodeURIComponent(JSON.stringify({ seconds: cageSeconds(unit, amount), label, name: item.name, img: item.img, casterUuid: item.actor?.uuid ?? null }));
  return rolled + line(`<strong>${L('CageLasts', { duration: label })}</strong>`)
    + `<button type="button" class="sksk-roll-hit-eval" data-action="chaosCage" data-spell="${data}">${L('CageButton')}</button>`;
}

/** "In den Käfig sperren": the targeted creatures. */
export async function cageFromChat(button) {
  const data = JSON.parse(decodeURIComponent(button.dataset.spell));
  const caster = data.casterUuid ? await fromUuid(data.casterUuid) : null;
  const targets = getOtherTargetedActors(caster);
  if (!targets.length) return ui.notifications.warn(L('CageNoTarget'));
  for (const target of targets) {
    const order = { ...data, actorUuid: target.uuid };
    if (game.user.isGM) await cageCreature(order);
    else if (!requestGmAction('chaosCage', order)) ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  }
}

/** The creature leaves the world until the time is up: its tokens are hidden, time stands still for it. */
async function cageCreature({ actorUuid, seconds, label, name, img }) {
  const actor = await fromUuid(actorUuid);
  if (!actor) return;
  const tokens = (canvas.scene?.tokens.filter(token => token.actor?.uuid === actor.uuid && !token.hidden) ?? []);
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: `${L('Caged')} (${label})`, img: img || 'icons/svg/cage.svg', description: `<p>${escape(name)}</p>`,
    flags: { sksk: { frozen: {}, chaosCage: { until: game.time.worldTime + seconds, tokens: tokens.map(token => token.uuid) } } },
  }]);
  for (const token of tokens) await token.update({ hidden: true });
  await ChatMessage.create({ content: `<div class="sksk-chat-card sksk-action-card">${line(L('CageClosed', { name: escape(actor.name), duration: label }))}</div>` });
}
registerGmRelayAction('chaosCage', cageCreature);

/** Is the creature locked in a Chaos-Käfig (no food, water or exhaustion meanwhile)? */
export const isChaosCaged = actor => !!actor?.effects?.some(effect => effect.flags?.sksk?.chaosCage);

/** The cage opens when its time is up, and whenever its effect is removed. */
export function registerChaosHooks() {
  Hooks.on('updateWorldTime', async () => {
    if (game.user.id !== game.users.activeGM?.id) return;
    const actors = new Map(game.actors.map(actor => [actor.uuid, actor]));
    for (const token of game.scenes.contents.flatMap(scene => scene.tokens.contents)) {
      if (token.actor && !token.actorLink) actors.set(token.actor.uuid, token.actor);
    }
    for (const actor of actors.values()) {
      const over = actor.effects.filter(effect => effect.flags?.sksk?.chaosCage && effect.flags.sksk.chaosCage.until <= game.time.worldTime);
      for (const effect of over) await effect.delete();
    }
  });
  Hooks.on('deleteActiveEffect', async (effect) => {
    const cage = effect.flags?.sksk?.chaosCage;
    if (!cage || game.user.id !== game.users.activeGM?.id) return;
    for (const uuid of cage.tokens ?? []) await (await fromUuid(uuid))?.update({ hidden: false });
    await ChatMessage.create({ content: `<div class="sksk-chat-card sksk-action-card">${line(L('CageOpened', { name: escape(effect.parent?.name ?? '?') }))}</div>` });
  });
}

/* -------------------------------------------- */
/*  Chaosbeschwörung                            */
/* -------------------------------------------- */

/**
 * Which Leerenspawn of which level, and what binding it costs (rules.summonChoices, rules.summonMana).
 * @return {Promise<{level: number, mana: number, html: string}|null>}   null if the cast does not happen.
 */
export async function chooseSummon(actor, item) {
  const rules = item.system.rules;
  if (item.system.sustaining) {
    ui.notifications.warn(L('SummonBound'));
    return null;
  }
  const choices = parseSummonChoices(rules.summonChoices);
  const options = choices.map((choice, index) => `<option value="${index}">${escape(choice.name)}${choice.level ? ` (Level ${choice.level}, ${choice.mana} Mana)` : ''}</option>`).join('');
  const prices = [1, 6, 12, 18, 24, 25].map(level => `${level}: ${summonMana(level, rules.summonMana)}`).join(' | ');
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: item.name },
    content: `<div class="form-group"><label>${L('SummonCreature')}</label><select name="creature" autofocus>${options}</select></div>
      <div class="form-group"><label>${L('SummonLevel')}</label><input type="number" name="level" value="1" min="1" max="25"/></div>
      <p class="hint">${L('SummonPrices', { prices })}</p>`,
    ok: { callback: (event, button) => ({ creature: Number(button.form.elements.creature.value), level: Number(button.form.elements.level.value) }) },
    rejectClose: false,
  });
  if (!picked) return null;
  const choice = choices[picked.creature];
  const level = choice.level || Math.min(25, Math.max(1, Math.floor(picked.level) || 1));
  const mana = choice.mana || summonMana(level, rules.summonMana);
  if (rules.noAltResource && (actor.system.mana?.value ?? 0) < mana) {
    ui.notifications.warn(L('SummonNoMana', { mana }));
    return null;
  }
  return { level, mana, html: line(`<strong>${L('Summoned', { name: escape(choice.name), level, mana })}</strong>`) };
}

/* -------------------------------------------- */
/*  Wunsch                                      */
/* -------------------------------------------- */

const IMITATED_LEVEL = 10;

const schoolKeys = () => [...Object.keys(CONFIG.SKSK.simpleMagicSchools), ...Object.keys(CONFIG.SKSK.advancedMagicSchools)];

/** Every school scaling of a spell counts as level 10 ("die Zauberschulen-spezifische Skalierung wird mit 10 ersetzt"). */
function fixSchoolScaling(value, schools) {
  if (Array.isArray(value)) return value.map(entry => fixSchoolScaling(entry, schools));
  if (typeof value === 'string') return schools.reduce((text, school) => text.replaceAll(`@skills.${school}`, String(IMITATED_LEVEL)), value);
  if (!value || typeof value !== 'object') return value;
  const result = Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, fixSchoolScaling(entry, schools)]));
  if (schools.includes(result.skill) && 'formula' in result) {
    result.formula = String(result.formula).replaceAll('@value', String(IMITATED_LEVEL));
  }
  return result;
}

/** The spell as Wunsch casts it: mastered, for 2 AP (a ritual keeps its time), without sacrifice or medium. */
function imitation(actor, source, wish) {
  const schools = schoolKeys();
  const data = fixSchoolScaling(source.system.toObject(), schools);
  const ritual = !!data.castingMethods?.ritual;
  data.mastered = true;
  if (!ritual) Object.assign(data, { apCost: 2, apCostUnit: 'ap', apCostFixed: true, apCostVariable: false });
  data.castingMethods = { ...wish.system.toObject().castingMethods, ritual, concentration: !!data.castingMethods?.concentration, sacrifice: false, medium: false };
  data.rules.schoolLevelOverride = IMITATED_LEVEL;
  data.rules.patronSchool = wish.system.combinedSchool;
  const system = new source.system.constructor(data, { parent: source });
  // The save DCs are worked out from the real spell (so are the card's buttons): the difference travels with the cast.
  data.rules.dcShift = (system.savingThrows ?? []).map((save, index) => `${index}:${Math.max(0,
    computeSavingThrowValue(save, actor, 0, 0, system) - computeSavingThrowValue(source.system.savingThrows[index], actor, 0, 0, source.system))}`).join(',');
  data.savingThrows = source.system.toObject().savingThrows;
  const shifted = new source.system.constructor(data, { parent: source });
  return new Proxy(source, {
    get(target, prop) {
      if (prop === 'actor') return actor;
      if (prop === 'system') return shifted;
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

/**
 * Wunsch: imitate a spell on the sheet, or speak a free wish.
 * @return {Promise<Item|false|null>}   The spell to cast; false for a free wish; null if the dialog was closed.
 */
export async function chooseImitation(actor, wish) {
  const spells = actor.items.filter(other => other.type === 'spell' && other.id !== wish.id && !other.system.rules?.imitate)
    .sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
  const options = spells.map(spell => `<option value="${spell.id}">${escape(spell.name)}</option>`).join('');
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: wish.name },
    content: `<div class="form-group"><label>${L('Imitate')}</label><select name="spell" autofocus><option value="">${L('FreeWish')}</option>${options}</select></div>`,
    ok: { callback: (event, button) => button.form.elements.spell.value },
    rejectClose: false,
  });
  if (picked === null || picked === undefined) return null;
  return picked ? imitation(actor, actor.items.get(picked), wish) : false;
}
