import { MANA_BOOST_TARGETS } from '../data/manaBoost.mjs';
import { findResource, parseCures } from './resourceUse.mjs';
import { evaluateChargeFormula, countAbilityCopies } from './abilityCharges.mjs';
import { grantBarrier } from './barrier.mjs';
import { parseFpGain, parseSpellPrice } from './variantRules.mjs';

/**
 * Selbsteffekt (data/selfEffect.mjs): an ability of the type "once" whose use puts a timed Active
 * Effect on its user - extra damage for the attacks and, if paid with Life, a lower maximum Life -
 * and ends it again when used a second time (Blutritus). The effect is removed when its time is up
 * (helpers/manaBoost.mjs#removeExpiredBoostEffects) and on a rest (helpers/rest.mjs).
 */

export const SELF_EFFECT_FLAG = 'selfEffect';

/**
 * How many minutes a self effect lasts for this actor (its formula if it has one, else the fixed minutes).
 * @param {Actor} actor
 * @param {object} selfEffect   data/selfEffect.mjs
 * @return {number}
 */
export function selfEffectMinutes(actor, selfEffect) {
  const fromFormula = String(selfEffect.minutesFormula ?? '').trim() ? evaluateChargeFormula(selfEffect.minutesFormula, actor) : 0;
  return fromFormula > 0 ? fromFormula : selfEffect.minutes;
}

/**
 * Whether a self effect has no duration for this actor (Andauernde Wut).
 * @param {Actor} actor
 * @param {object} selfEffect
 * @return {boolean}
 */
export function isSelfEffectEndless(actor, selfEffect) {
  return !!selfEffect.endless || (!!selfEffect.canBeEndless && (Number(actor?.system?.selfEffectEndless) || 0) > 0);
}

/**
 * The Active Effect duration of a self effect.
 * @param {Actor} actor
 * @param {object} selfEffect
 * @return {object}
 */
export function selfEffectDuration(actor, selfEffect) {
  if (isSelfEffectEndless(actor, selfEffect)) return {};
  if (selfEffect.untilTurn) return { value: 1, units: 'rounds', expiry: 'turnStart' };
  const rounds = Math.floor(Number(selfEffect.rounds) || 0);
  if (rounds > 0 && !selfEffect.untilUsed) return game.combat?.started ? { value: rounds, units: 'rounds' } : { value: rounds * 6, units: 'seconds' };
  if (selfEffect.untilUsed) return { value: selfEffectMinutes(actor, selfEffect), units: 'minutes', expiry: 'used' };
  return { value: selfEffectMinutes(actor, selfEffect), units: 'minutes' };
}

/**
 * A name as a key of the roll data ("@fx.blutrage"): lower case letters and digits only.
 * @param {string} name
 * @return {string}
 */
export function selfEffectSlug(name) {
  return String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * A name as a key of "@choice.<name>": lower case, accents dropped (ä -> a), letters and digits only.
 * @param {string} name
 * @return {string}
 */
export function choiceSlug(name) {
  return String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * "@choice.<ability>" in formulas: which option of a choice ability the actor has taken - the 1-based place
 * of the chosen option among the options of its parent ("@choice.damonischerrang" = 1/2/3 for the Dämon's
 * Rang), 0 if none is chosen. Classes and Species.
 * @param {Actor} actor
 * @return {Object<string, number>}
 */
export function getChoiceRollData(actor) {
  const choice = {};
  for (const item of actor?.items ?? []) {
    if (item.type !== 'class' && item.type !== 'species') continue;
    const abilities = item.system.abilities ?? [];
    abilities.forEach((entry, index) => {
      const parentIndex = entry.optionOf ?? -1;
      if (parentIndex < 0 || !abilities[parentIndex]) return;
      const key = choiceSlug(abilities[parentIndex].name || item.name);
      if (!(key in choice)) choice[key] = 0;
      if (!entry.chosen) return;
      const place = abilities.slice(0, index).filter(other => (other.optionOf ?? -1) === parentIndex).length + 1;
      choice[key] = place;
    });
  }
  return choice;
}

/**
 * Whether the actor carries the running effect of a self effect ability (by the ability's name).
 * @param {Actor} actor
 * @param {string} name
 * @return {boolean}
 */
export function isSelfEffectRunning(actor, name) {
  const wanted = `#${name}`;
  return !!actor?.effects?.some(effect => effect.getFlag('sksk', SELF_EFFECT_FLAG)?.origin?.endsWith(wanted));
}

/**
 * The ability's running effect on the actor.
 * @param {Actor} actor
 * @param {Item} item
 * @param {string} name
 * @return {ActiveEffect|undefined}
 */
export function findSelfEffect(actor, item, name) {
  const origin = `${item.uuid}#${name}`;
  return actor.effects.find(effect => effect.getFlag('sksk', SELF_EFFECT_FLAG)?.origin === origin);
}

/**
 * The other ways to pay an ability that the actor can afford now.
 * @param {Actor} actor
 * @param {string} text   The "Resource=Amount" lines.
 * @return {Array<{label: string, cost: number, name: string}>}
 */
export function affordableAltCosts(actor, text) {
  return parseCures(text)
    .map(entry => ({ ...entry, found: findResource(actor, entry.label) }))
    .filter(entry => entry.found && entry.found.value >= entry.cost)
    .map(entry => ({ label: entry.label, cost: entry.cost, name: entry.found.name }));
}

/**
 * Ask how to pay (a button per way).
 * @param {string} name   The ability's name.
 * @param {Array<{key: string, label: string}>} options
 * @return {Promise<string|null>}   The chosen key, null if closed.
 */
export async function promptSelfEffectPayment(name, options) {
  return foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content: `<p>${game.i18n.localize('SKSK.SelfEffect.PromptPay')}</p>`,
    buttons: options.map((option, index) => ({
      action: option.key, label: foundry.utils.escapeHTML(option.label), default: index === 0,
      callback: () => option.key,
    })),
    rejectClose: false,
  });
}

/**
 * Ask which variant of a self effect to use (a button per variant).
 * @param {string} name   The ability's name.
 * @param {Array<{label: string}>} variants
 * @return {Promise<number|null>}   The index, null if closed.
 */
export async function promptSelfEffectVariant(name, variants) {
  const index = await foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content: `<p>${game.i18n.localize('SKSK.SelfEffect.PromptVariant')}</p>`,
    buttons: variants.map((variant, position) => ({
      action: String(position), label: foundry.utils.escapeHTML(variant.label || String(position + 1)), default: position === 0,
      callback: () => position,
    })),
    rejectClose: false,
  });
  return typeof index === 'number' ? index : null;
}

/**
 * Ask which variants to take together (checkboxes, at most `max`).
 * @param {string} name   The ability's name.
 * @param {Array<{label: string}>} variants
 * @param {number} max
 * @return {Promise<number[]|null>}   The indexes, null if closed or nothing was chosen.
 */
export async function promptSelfEffectPick(name, variants, max) {
  const boxes = variants.map((variant, index) => `<label class="checkbox"><input type="checkbox" name="pick" value="${index}" /> ${foundry.utils.escapeHTML(variant.label || String(index + 1))}</label>`).join('');
  const limit = () => ui.notifications.warn(game.i18n.format('SKSK.SelfEffect.PickLimit', { max }));
  const picked = await foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content: `<p>${game.i18n.format('SKSK.SelfEffect.PromptPick', { max })}</p><div class="sksk-pick">${boxes}</div>`,
    buttons: [{
      action: 'ok', label: game.i18n.localize('SKSK.SelfEffect.Confirm'), default: true,
      callback: (event, button) => [...button.form.querySelectorAll('input[name="pick"]:checked')].map(input => Number(input.value)),
    }],
    // More boxes than allowed cannot be ticked.
    render: (event, dialog) => dialog.element.addEventListener('change', change => {
      if (change.target.name !== 'pick' || dialog.element.querySelectorAll('input[name="pick"]:checked').length <= max) return;
      change.target.checked = false;
      limit();
    }),
    rejectClose: false,
  });
  return Array.isArray(picked) && picked.length ? picked.slice(0, max) : null;
}

/**
 * Ask for the number X of a variant (1 to max).
 * @param {string} name   The ability's name.
 * @param {string} label   The variant's label.
 * @param {number} max
 * @return {Promise<number|null>}
 */
export async function promptSelfEffectAmount(name, label, max) {
  const limit = Math.max(1, Math.floor(max) || 1);
  const value = await foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content: `<p>${foundry.utils.escapeHTML(label)}: ${game.i18n.format('SKSK.SelfEffect.PromptAmount', { max: limit })}</p>
      <div class="form-group"><input type="number" name="amount" value="1" min="1" max="${limit}" step="1" autofocus /></div>`,
    buttons: [{
      action: 'ok', label: game.i18n.localize('SKSK.SelfEffect.Confirm'), default: true,
      callback: (event, button) => Math.max(1, Math.min(limit, Math.floor(Number(button.form.elements.amount.value)) || 1)),
    }],
    rejectClose: false,
  });
  return typeof value === 'number' ? value : null;
}

/**
 * Ask for an attribute (a button each).
 * @param {string} name   The ability's name.
 * @return {Promise<string|null>}   The attribute key.
 */
export async function promptSelfEffectAttribute(name) {
  return foundry.applications.api.DialogV2.wait({
    window: { title: foundry.utils.escapeHTML(name) },
    content: `<p>${game.i18n.localize('SKSK.SelfEffect.PromptAttribute')}</p>`,
    buttons: Object.entries(CONFIG.SKSK.attributes).map(([key, label], index) => ({
      action: key, label: game.i18n.localize(label), default: index === 0, callback: () => key,
    })),
    rejectClose: false,
  });
}

/**
 * The effect of a chosen variant as a self effect to place: the variant's own duration, damage, changes, target and
 * reminder, "{x}" and "{attr}" filled in.
 * @param {object} effect   The ability's self effect.
 * @param {object} variant
 * @param {number} amount
 * @param {string} attribute
 * @return {object}
 */
export function expandSelfEffectVariant(effect, variant, amount, attribute) {
  const fill = text => String(text ?? '').replaceAll('{x}', String(amount)).replaceAll('{attr}', attribute);
  return {
    ...effect,
    untilTurn: !!variant.untilTurn, untilUsed: !!variant.untilUsed, minutes: variant.minutes || 1, minutesFormula: variant.minutesFormula || '',
    target: variant.target || effect.target, damage: fill(variant.damage), changes: fill(variant.changes), reminder: fill(variant.reminder),
    variantKey: variant.stackable ? fill(variant.label) : '',
    fpGain: variant.fpGain ?? '', spellPrice: variant.spellPrice ?? '', fpTransfer: variant.fpTransfer ?? 0,
    nameSuffix: [fill(variant.label), variant.askAmount?.trim() ? String(amount) : ''].filter(Boolean).join(' '),
  };
}

/**
 * Put the effect on the actor (replacing a leftover one of the same ability).
 * @param {Actor} actor
 * @param {Item} item
 * @param {string} name   The ability's name.
 * @param {object} selfEffect   data/selfEffect.mjs
 * @param {number} lifeReduction   The maximum Life lost while it lasts (0 = none).
 * @return {Promise<string>}   The damage as it is written in the effect's name ("" = none).
 */
export async function placeSelfEffect(actor, item, name, selfEffect, lifeReduction) {
  // A stackable variant only replaces its own earlier effect (and the effects of no variant); any other use replaces every effect of the ability.
  const variantKey = selfEffect.variantKey ?? '';
  const old = actor.effects.filter((effect) => {
    const flag = effect.getFlag('sksk', SELF_EFFECT_FLAG);
    return flag?.origin === `${item.uuid}#${name}` && (!variantKey || !(flag.variantKey ?? '') || flag.variantKey === variantKey);
  });
  if (old.length) await actor.deleteEmbeddedDocuments('ActiveEffect', old.map(effect => effect.id));

  // "@copies": how often the owner has the ability (mergeCopies); it is written into the values, which have no such data.
  const copies = countAbilityCopies(actor, name);
  const withCopies = text => String(text ?? '').replace(/@copies\b/g, String(copies)).trim();
  const formula = withCopies(selfEffect.damage);
  const changes = formula
    ? (MANA_BOOST_TARGETS[selfEffect.target] ?? MANA_BOOST_TARGETS.martialArtsAndWeapons)
      .map(key => ({ key, mode: CONST.ACTIVE_EFFECT_MODES.OVERRIDE, value: formula }))
    : [];
  // More changes written as "key=value" lines (the same lines as "Resource=Amount": parseCures).
  for (const line of String(selfEffect.changes ?? '').split('\n')) {
    const match = line.trim().match(/^([\w.]+)\s*=\s*(.+)$/);
    // A formula with attribute modifiers only resolves once those are computed (phase "final").
    if (match) changes.push({ key: match[1], mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: withCopies(match[2]), ...(match[2].includes('@attributes') ? { phase: 'final' } : {}) });
  }
  if (lifeReduction > 0) changes.push({ key: 'system.life.bonus', mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: String(-lifeReduction) });
  const size = String(selfEffect.size ?? '').trim();
  if (size) changes.push({ key: 'system.sizeCategoryMin', mode: CONST.ACTIVE_EFFECT_MODES.OVERRIDE, value: size });

  // The Barrier of the effect: how much, and how much of it comes back every turn.
  const amountOf = formula => (String(formula ?? '').trim() ? Math.floor(evaluateChargeFormula(formula, actor)) : 0);
  const barrier = { max: amountOf(selfEffect.barrier), regen: amountOf(selfEffect.barrierRegen), source: `${item.id}:${name}` };

  let label = '';
  if (formula) {
    try {
      label = new Roll(formula, actor.getRollData()).formula;
    } catch (error) {
      label = formula;
    }
  }
  const endStacks = String(selfEffect.endStatus ?? '').trim()
    ? Math.floor(evaluateChargeFormula(String(selfEffect.endStacks || '1'), actor)) : 0;
  const apBefore = actor.system.actionPoints?.max ?? 0;
  await actor.createEmbeddedDocuments('ActiveEffect', [{
    name: label ? `${name}: +${label}` : (selfEffect.nameSuffix ? `${name}: ${selfEffect.nameSuffix}` : name),
    description: String(selfEffect.reminder ?? '').trim(),
    img: item.img || 'icons/svg/aura.svg',
    origin: item.uuid,
    disabled: false,
    transfer: false,
    changes,
    statuses: String(selfEffect.statuses ?? '').split(',').map(status => status.trim()).filter(Boolean),
    duration: selfEffectDuration(actor, selfEffect),
    flags: {
      sksk: {
        [SELF_EFFECT_FLAG]: {
          origin: `${item.uuid}#${name}`, gainResource: selfEffect.gainResource ?? '', lifeReduction, variantKey,
          ...(selfEffect.persistent ? { persistent: true } : {}),
          ...(barrier.max > 0 ? { barrier } : {}), ...(selfEffect.attacks?.length ? { attacks: selfEffect.attacks } : {}),
          ...(endStacks > 0 ? { end: { status: String(selfEffect.endStatus).trim(), stacks: endStacks } } : {}),
        },
        ...variantFlags(selfEffect),
      },
    },
  }]);

  // The lower maximum may be below what is left: Foundry never clamps that on its own.
  const clamp = {};
  if (actor.system.life.value > actor.system.life.max) clamp['system.life.value'] = actor.system.life.max;
  if (actor.system.negativeLife.value > actor.system.negativeLife.max) clamp['system.negativeLife.value'] = actor.system.negativeLife.max;
  // Adrenalinrausch: a higher maximum of Action Points is there at once, not only from the next turn.
  const apGained = (actor.system.actionPoints?.max ?? 0) - apBefore;
  if (apGained > 0) clamp['system.actionPoints.value'] = (actor.system.actionPoints.value ?? 0) + apGained;
  if (Object.keys(clamp).length) await actor.update(clamp);
  return label;
}

/** The further flags of a variant: more Fertigkeitspunkte, spell prices, moving Fertigkeitspunkte (Das schwarze Buch). */
function variantFlags(selfEffect) {
  const flags = {};
  const gains = parseFpGain(selfEffect.fpGain);
  if (gains.length) flags.fpGainBonuses = gains;
  const prices = parseSpellPrice(selfEffect.spellPrice);
  if (prices.length) flags.spellPrice = prices;
  if (selfEffect.fpTransfer > 0) flags.fpTransfer = { max: selfEffect.fpTransfer, used: false };
  return flags;
}

/**
 * Give the Barrier of a just placed self effect.
 * @param {Actor} actor
 * @param {Item} item
 * @param {string} name   The ability's name.
 * @param {object} selfEffect
 * @return {Promise<string>}   The chat line ("" = no Barrier).
 */
export async function grantSelfEffectBarrier(actor, item, name, selfEffect) {
  const barrier = findSelfEffect(actor, item, name)?.getFlag('sksk', SELF_EFFECT_FLAG)?.barrier;
  if (!barrier) return '';
  const { line } = await grantBarrier(actor, { amount: barrier.max, duration: selfEffectDuration(actor, selfEffect), name, source: barrier.source });
  return line;
}

/**
 * The start of the owner's turn: lost Barrier of a running self effect comes back, up to what it started with.
 * @param {Actor} actor
 * @return {Promise<string[]>}   Chat lines.
 */
export async function refillSelfEffectBarriers(actor) {
  const lines = [];
  for (const effect of actor.effects) {
    const barrier = effect.getFlag('sksk', SELF_EFFECT_FLAG)?.barrier;
    if (!barrier?.regen || effect.disabled || effect.duration?.expired) continue;
    const layer = actor.effects.find(other => other.getFlag('sksk', 'barrier')?.source === barrier.source);
    const current = layer?.getFlag('sksk', 'barrier').amount ?? 0;
    const amount = Math.min(barrier.max, current + barrier.regen);
    if (amount <= current) continue;
    const name = effect.name;
    if (layer) await layer.update({ name: layer.name.replace(/\(\d+\)\s*$/, `(${amount})`), 'flags.sksk.barrier.amount': amount });
    else {
      // The layer was used up: a new one that ends with the effect.
      const rounds = Math.ceil(effect.duration?.remaining ?? 1);
      const { outcome } = await grantBarrier(actor, { amount, duration: { value: Math.max(1, rounds), units: 'rounds' }, name, source: barrier.source });
      // A stronger Barrier of another source stays.
      if (outcome === 'rejected') continue;
    }
    lines.push(game.i18n.format('SKSK.SelfEffect.BarrierBack', { name: foundry.utils.escapeHTML(name), amount: amount - current, total: amount }));
  }
  return lines;
}

/** A self effect takes its Barrier with it when it goes. */
export function registerSelfEffectHooks() {
  Hooks.on('deleteActiveEffect', async (effect) => {
    if (game.user !== game.users.activeGM) return;
    const barrier = effect.getFlag('sksk', SELF_EFFECT_FLAG)?.barrier;
    const actor = effect.parent;
    if (!barrier || !actor?.effects) return;
    const ids = actor.effects.filter(other => other.getFlag('sksk', 'barrier')?.source === barrier.source).map(other => other.id);
    if (ids.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
  });
}

/**
 * Remove every self effect the actor carries (a rest) - the maximum Life comes back with them.
 * @param {Actor|null} actor
 * @return {Promise<void>}
 */
export async function removeSelfEffects(actor) {
  if (!actor) return;
  // A persistent one (Das schwarze Buch) stays through a rest; it ends with its owner's death.
  const ids = actor.effects.filter(effect => effect.getFlag('sksk', SELF_EFFECT_FLAG) && !effect.getFlag('sksk', SELF_EFFECT_FLAG).persistent).map(effect => effect.id);
  if (ids.length) await actor.deleteEmbeddedDocuments('ActiveEffect', ids);
}
