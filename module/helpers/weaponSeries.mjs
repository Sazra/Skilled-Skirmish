/**
 * Weapons with several attacks in one use and with ammunition from the inventory: what a use makes (number and
 * targets of the attacks), what limits it (magazine, stock) and the one card of all attacks. The numbers are in
 * multiAttackRules.mjs, the attacks themselves in actions.mjs#rollWeaponItem.
 */
import { MULTI_ATTACK_MODES, attackCount, attackTargets, multiAttackSetting, shotsPossible, spreadEvenly } from './multiAttackRules.mjs';
import { getWeaponModel } from './models.mjs';
import { RANGED_WEAPON_TYPES } from '../data/weapon.mjs';
import { evaluateChargeFormula } from './abilityCharges.mjs';
import { peekPrimedTechnique } from './technique-rolls.mjs';
import { buildAttackPlan } from './techniqueActions.mjs';
import { ATTACK_MELEE_RANGE, hasEffectiveProperty } from './weaponProperties.mjs';
import { getActorToken, measureTokenDistance } from './tokenDistance.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.MultiAttack.${key}`, data) : game.i18n.localize(`SKSK.MultiAttack.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));

/** The multi attack of a weapon: the setting that counts, with X worked out for its wielder. */
export function weaponMultiAttack(item) {
  const setting = multiAttackSetting(item.system.multiAttack, item.system.resolvedModel);
  const max = setting.mode === 'single' || !item.actor ? 1 : Math.max(1, evaluateChargeFormula(setting.formula, item.actor));
  return { ...setting, max, active: !!item.system.multiAttack?.active };
}

/** The stacks of the wielder a weapon can shoot from: arrows for a Bow, bolts and bullets for Feuerwaffen. */
function fittingStacks(item) {
  if (!item.actor || !RANGED_WEAPON_TYPES.includes(item.system.weaponType)) return [];
  return item.actor.items.filter(other => {
    if (other.type !== 'item' || !other.system.ammunition?.enabled) return false;
    const model = getWeaponModel(other.system.ammunition.model);
    return !model || model.weaponType === item.system.weaponType;
  });
}

/** Switch the stack a weapon shoots from (Actions tab). */
export async function chooseAmmunition(item) {
  if (!item) return;
  const chosen = item.system.ammunitionItem;
  const button = (action, label) => ({ action, label, default: action === (chosen || 'none') });
  const answer = await foundry.applications.api.DialogV2.wait({
    window: { title: item.name },
    content: `<p>${L('StackHint')}</p>`,
    buttons: [
      ...fittingStacks(item).map(stack => button(stack.id, `${escape(stack.name)} (${stack.system.quantity})`)),
      button('none', L('NoStack')),
    ],
    rejectClose: false,
  });
  if (answer) await item.update({ 'system.ammunitionItem': answer === 'none' ? '' : answer });
}

/** What the weapon sheet shows for the multi attack and the ammunition stack. */
export function multiAttackSheetData(item) {
  const modes = Object.fromEntries(['inherit', ...MULTI_ATTACK_MODES].map(mode => [mode, L(`Mode.${mode}`)]));
  const own = item.system.multiAttack?.mode ?? 'inherit';
  const setting = weaponMultiAttack(item);
  const note = own === 'inherit' && setting.mode !== 'single'
    ? L('FromModel', { mode: L(`Mode.${setting.mode}`), count: setting.formula }) : '';
  const stacks = fittingStacks(item).map(stack => [stack.id, `${stack.name} (${stack.system.quantity})`]);
  const chosen = item.system.ammunitionItem;
  if (chosen && !stacks.some(([id]) => id === chosen)) stacks.push([chosen, L('AmmunitionGone')]);
  return {
    multiAttackModeChoices: modes,
    multiAttackOwn: !['inherit', 'single'].includes(own),
    multiAttackNote: note,
    ammunitionStackChoices: Object.fromEntries(stacks),
  };
}

/** For a list of weapons: whether they show the switch between one and several attacks. */
export function addMultiAttackInfo(weapon) {
  const setting = weaponMultiAttack(weapon);
  weapon.hasMultiSwitch = setting.mode === 'toggle' && setting.max > 1;
  weapon.multiAttackActive = weapon.hasMultiSwitch && setting.active;
  if (weapon.hasMultiSwitch) weapon.multiSwitchTitle = L(setting.active ? 'SwitchOn' : 'SwitchOff', { count: setting.max });
  weapon.multiAttackLabel = setting.max > 1 && (setting.mode !== 'toggle' || setting.active)
    ? L(setting.mode === 'choice' ? 'LabelUpTo' : 'Label', { count: setting.max }) : '';
  weapon.canChooseAmmunition = !!weapon.system.ammunitionItem || fittingStacks(weapon).length > 0;
  const ammunition = ammunitionState(weapon);
  weapon.ammunitionLabel = !ammunition ? '' : ammunition.missing ? L('AmmunitionGone') : `${ammunition.stack.name}: ${ammunition.stock}`;
}

export async function toggleMultiAttack(item) {
  if (item) await item.update({ 'system.multiAttack.active': !item.system.multiAttack?.active });
}

/** The magazine of a Nachladen weapon, or null. */
export function magazineState(item) {
  const reload = (item.system.effectiveProperties ?? []).find(entry => entry.property === 'reload');
  if (!reload) return null;
  const size = Math.max(1, item.system.resolvedModel?.reloadMagazineSize || 1);
  return { reload, size, remaining: item.getFlag('sksk', 'ammoRemaining') ?? size };
}

/** The stack a weapon shoots from: null if it uses nothing up, "missing" if the chosen stack is gone. */
export function ammunitionState(item) {
  if (!item.actor || !item.system.ammunitionItem || !RANGED_WEAPON_TYPES.includes(item.system.weaponType)) return null;
  const stack = item.system.ammunitionStack;
  return stack ? { stack, stock: stack.system.quantity } : { missing: true, stock: 0 };
}

export function warnNoAmmunition(item, ammunition) {
  ui.notifications.warn(ammunition.missing ? L('AmmunitionMissing', { weapon: item.name })
    : L('OutOfAmmunition', { name: ammunition.stack.name, weapon: item.name }));
}

/** One shot is taken from the stack. Returns the line for the card. */
export async function useAmmunition({ stack }) {
  const left = Math.max(0, stack.system.quantity - 1);
  await stack.update({ 'system.quantity': left });
  return `<div class="sksk-roll-line">${L('AmmunitionLeft', { name: escape(stack.name), count: left })}</div>`;
}

/** The targeted tokens of other creatures, one per creature. */
function targetTokens(actor) {
  const seen = new Set();
  return Array.from(game.user.targets ?? []).filter(token => {
    if (!token.actor || token.actor === actor || seen.has(token.actor.uuid)) return false;
    seen.add(token.actor.uuid);
    return true;
  });
}

/** The targets a weapon can attack: a ranged one not those at melee distance. All of them if none is farther away. */
function reachableTargets(item, tokens) {
  const own = hasEffectiveProperty(item.system, 'ranged') ? getActorToken(item.actor) : null;
  if (!own) return tokens;
  const far = tokens.filter(token => measureTokenDistance(own, token) > ATTACK_MELEE_RANGE);
  return far.length ? far : tokens;
}

/** Put the user's targets back the way they were. */
export function restoreTargets(tokens) {
  for (const token of Array.from(game.user.targets)) token.setTarget(false, { releaseOthers: false });
  for (const token of tokens) token.setTarget(true, { releaseOthers: false });
}

async function ask(title, content, read) {
  const answer = await foundry.applications.api.DialogV2.wait({
    window: { title },
    content,
    buttons: [
      { action: 'ok', label: game.i18n.localize('SKSK.MultiAttack.Attack'), default: true, callback: (event, button) => read(button.form.elements) },
      { action: 'cancel', label: game.i18n.localize('Cancel'), callback: () => null },
    ],
    rejectClose: false,
  });
  return answer === 'cancel' ? null : answer ?? null;
}

const numberField = (name, label, value, max, min) => `<div class="form-group"><label>${label}</label>
  <input type="number" name="${name}" value="${value}" min="${min}" max="${max}" step="1" /></div>`;

/** "1 to X": how many attacks this time. */
function askCount(item, max) {
  return ask(item.name, numberField('count', L('HowMany', { max }), max, max, 1), form => Number(form.count.value));
}

/** Several targets: how many attacks go at each of them. */
function askDistribution(item, tokens, count) {
  const even = spreadEvenly(count, tokens.length);
  const content = `<p>${L('Distribute', { count })}</p>`
    + tokens.map((token, index) => numberField(`target${index}`, escape(token.name), even[index], count, 0)).join('');
  return ask(item.name, content, form => tokens.map((token, index) => Number(form[`target${index}`].value)));
}

/**
 * What a use of the weapon itself makes.
 * @param {Item} item
 * @param {{magazine: number|null, stock: number|null}} limits
 * @return {Promise<{count: number, hitBonus: number, targets: Token[]|null}|null>}   targets: the target of every
 *   attack, null for "as targeted". The whole result is null if the user gave up.
 */
export async function planSeries(item, limits) {
  const one = { count: 1, hitBonus: 0, targets: null };
  const setting = weaponMultiAttack(item);
  if (setting.max <= 1) return one;
  // A Technique with several attacks brings its own number.
  const technique = peekPrimedTechnique(item.actor, 'weapon', item);
  if (technique && (buildAttackPlan(item.actor, technique, item).attacks ?? 1) > 1) return one;

  const wanted = attackCount({ mode: setting.mode, max: setting.max, active: setting.active, chosen: setting.max });
  const possible = shotsPossible(wanted, limits);
  if (possible <= 1) return one;
  const all = targetTokens(item.actor);
  // The attacks only go at targets the weapon reaches; the others are left out of the distribution.
  const targets = reachableTargets(item, all);
  const narrowed = targets.length < all.length;
  if (narrowed) {
    const names = all.filter(token => !targets.includes(token)).map(token => token.name).join(', ');
    ui.notifications.warn(L('TooClose', { names }));
  }
  if (targets.length > 1) {
    const perTarget = await askDistribution(item, targets, possible);
    if (!perTarget) return null;
    const assigned = attackTargets(perTarget, possible);
    if (!assigned.length) return null;
    return { count: assigned.length, hitBonus: assigned.length > 1 ? setting.hitBonus : 0, targets: assigned.map(index => targets[index]) };
  }
  let count = possible;
  if (setting.mode === 'choice') {
    const chosen = await askCount(item, possible);
    if (chosen === null) return null;
    count = attackCount({ mode: 'choice', max: possible, chosen });
  }
  return { count, hitBonus: count > 1 ? setting.hitBonus : 0, targets: narrowed ? Array(count).fill(targets[0]) : null };
}

/** The one card of all attacks of a use. */
export function postWeaponCard(actor, title, blocks) {
  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: title,
    content: `<div class="sksk-chat-card sksk-action-card">${blocks.join('')}</div>`,
  };
  ChatMessage.applyRollMode(messageData, game.settings.get('core', 'rollMode'));
  return ChatMessage.create(messageData);
}
