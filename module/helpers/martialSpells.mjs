/**
 * Kampfkunst magic (data/spell.mjs#rules): the schools a spell needs, spells that are cast with an attack, effects picked
 * at the cast, the reactions against damage and attacks, and the contest for a soul. All of it is driven by the data of
 * the spells; the rules without Foundry are in martialRules.mjs.
 */
import { getActorSkillLevel, getSkillLabel } from './skills.mjs';
import { getMartialArtsAttacks } from './shapeRules.mjs';
import { hasEffectiveProperty, getActorCreatureCategories, isRangedAttackBlocked } from './weaponProperties.mjs';
import { getActorSizeCategory, computeMovementSpeeds } from './movement.mjs';
import { computeSpellManaCost, getCastOverchargeSettings, resolveSpellDamages } from './spells.mjs';
import { canUseWeaponAttack, isAttackForbidden, isActorsOwnTurn, isCombatActive } from './statusEffects.mjs';
import { rollMartialArtsAttack, rollWeaponItem, hasEnoughReactionPoints, spendReactionPoints } from './actions.mjs';
import { renderDamageRoll, rollSpellItem, renderSpellEffectApplyButtonHTML } from './spell-rolls.mjs';
import { renderApplyDamageButton } from './damageApplication.mjs';
import { rollAttributeCheck } from './reactions.mjs';
import { getActorToken, measureTokenDistance } from './tokenDistance.mjs';
import { chooseGenericRollMode, evaluateD20WithMode } from './criticalRolls.mjs';
import { formatRollCardHeading } from './rollCard.mjs';
import { evaluateResourceFormula } from './resourceDefinitions.mjs';
import { missingRequirements } from './divinationRules.mjs';
import { dodgeSaveDc, choiceMana, blockableDamage, parseOnHitSaves, reachForSize } from './martialRules.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.Martial.${key}`, data) : game.i18n.localize(`SKSK.Martial.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;
const button = (action, data, label) => `<button type="button" class="sksk-roll-hit-eval" data-action="${action}" data-payload="${encodeURIComponent(JSON.stringify(data))}">${label}</button>`;
const decode = element => JSON.parse(decodeURIComponent(element.dataset.payload));
const list = text => String(text ?? '').split(',').map(part => part.trim()).filter(Boolean);

/** The skills of a requirement ("a:2,b", "a|b:5") the actor does not meet, by their names and levels. */
function missingSchools(actor, text) {
  const name = ({ key, level }) => `${game.i18n.localize(getSkillLabel(key))}${level > 1 ? ` ${level}` : ''}`;
  return missingRequirements(text, key => getActorSkillLevel(actor, key)).map(group => group.map(name).join(' / '));
}

/** Warns and says no if the actor lacks a school the spell needs. */
export function meetsSpellRequirements(actor, item) {
  const missing = missingSchools(actor, item.system.rules?.requiresSkills);
  if (!missing.length) return true;
  ui.notifications.warn(L('MissingSchools', { name: item.name, schools: missing.join(', ') }));
  return false;
}

/**
 * The effects a cast may choose from (entries with a choiceGroup): one of each group, or with extra Mana for every
 * further one several. The choice stays on the spell until its next cast.
 * @return {Promise<{extraMana: number, line: string}|null>}   null if the prompt was closed.
 */
export async function chooseSpellEffects(actor, item) {
  const entries = (item.system.foundryEffects ?? []).map((entry, index) => ({ ...entry, index })).filter(entry => entry.choiceGroup > 0);
  if (!entries.length) return { extraMana: 0, line: '' };
  const extra = item.system.rules?.choiceExtraMana ?? 0;
  const groups = [...new Set(entries.map(entry => entry.choiceGroup))];
  const blocked = entry => missingSchools(actor, entry.requiresSkills);
  const label = entry => `${escape(entry.name)}${blocked(entry).length ? ` (${escape(L('Needs', { schools: blocked(entry).join(', ') }))})` : ''}`;
  const content = extra > 0
    ? `<p>${L('ChooseSeveral', { mana: extra })}</p>${entries.map((entry, i) => `<div class="form-group"><label>${label(entry)}</label><input type="checkbox" name="effect${entry.index}" ${i === 0 ? 'checked' : ''} ${blocked(entry).length ? 'disabled' : ''}></div>`).join('')}`
    : groups.map(group => `<div class="form-group"><label>${L('ChooseOne', { number: group })}</label><select name="group${group}">${entries.filter(entry => entry.choiceGroup === group)
      .map(entry => `<option value="${entry.index}" ${blocked(entry).length ? 'disabled' : ''}>${label(entry)}</option>`).join('')}</select></div>`).join('');
  const chosen = await foundry.applications.api.DialogV2.wait({
    window: { title: item.name },
    content,
    buttons: [{
      action: 'ok', label: L('Confirm'), default: true,
      callback: (event, pressed) => {
        const form = pressed.form.elements;
        if (extra > 0) return entries.filter(entry => form[`effect${entry.index}`]?.checked).map(entry => entry.index);
        return groups.map(group => Number(form[`group${group}`].value || -1)).filter(index => index >= 0);
      },
    }],
    rejectClose: false,
  });
  if (!Array.isArray(chosen)) return null;
  const usable = entries.filter(entry => chosen.includes(entry.index) && !blocked(entry).length);
  if (!usable.length) {
    ui.notifications.warn(L('NothingChosen'));
    return null;
  }
  await item.setFlag('sksk', 'effectChoice', usable.map(entry => entry.index));
  return {
    extraMana: choiceMana(extra, usable.length),
    line: line(L('Chosen', { names: usable.map(entry => escape(entry.name)).join(', ') })),
  };
}

/* -------------------------------------------- */
/*  Spells cast with an attack                   */
/* -------------------------------------------- */

// A ranged one is no choice with a creature in reach: the attack would be refused after the spell was paid.
const infusionWeapons = actor => actor.items.filter(item => item.type === 'weapon' && item.system.equipped && hasEffectiveProperty(item.system, 'infusion')
  && !(hasEffectiveProperty(item.system, 'ranged') && isRangedAttackBlocked(actor)));

/**
 * Which attack a spell is cast with, and whether another spell is added to it.
 * @return {Promise<{kind: 'martial'|'weapon', index?: number, weaponId?: string, addon: Item|null, extraMana: number}|null>}
 *   null if nothing can attack or the prompt was closed.
 */
export async function chooseStrike(actor, item) {
  if (!canUseWeaponAttack(actor)) {
    ui.notifications.warn(game.i18n.localize('SKSK.StatusEffect.AttackBlocked'));
    return null;
  }
  if (isAttackForbidden(actor)) return null;
  // A counter is a single unarmed attack, nothing comes on top.
  const counter = !!item.system.rules?.counterStrike;
  const attacks = getMartialArtsAttacks(actor).map((attack, index) => ({ value: `martial:${index}`, label: attack.name || String(index + 1) }));
  const weapons = counter ? [] : infusionWeapons(actor).map(weapon => ({ value: `weapon:${weapon.id}`, label: weapon.name }));
  const options = [...attacks, ...weapons];
  if (!options.length) {
    ui.notifications.warn(L('NoAttack'));
    return null;
  }
  const addons = counter || item.system.rules?.strikeAddon ? []
    : actor.items.filter(other => other.type === 'spell' && other.id !== item.id && other.system.rules?.strikeAddon && !missingSchools(actor, other.system.rules.requiresSkills).length);
  let picked = { value: options[0].value, addonId: '' };
  if (options.length > 1 || addons.length) {
    const select = `<div class="form-group"><label>${game.i18n.localize('SKSK.WeaponAttack.PickAttack')}</label><select name="attack">${options
      .map(option => `<option value="${option.value}">${escape(option.label)}</option>`).join('')}</select></div>`;
    const extras = addons.map(addon => `<div class="form-group"><label>${escape(L('Addon', { name: addon.name, mana: computeSpellManaCost(addon.system, actor).cost }))}</label><input type="checkbox" name="addon-${addon.id}"></div>`).join('');
    picked = await foundry.applications.api.DialogV2.wait({
      window: { title: item.name },
      content: select + extras,
      buttons: [{
        action: 'ok', label: game.i18n.localize('SKSK.WeaponAttack.Confirm'), default: true,
        callback: (event, pressed) => ({
          value: pressed.form.elements.attack.value,
          addonId: addons.find(addon => pressed.form.elements[`addon-${addon.id}`]?.checked)?.id ?? '',
        }),
      }],
      rejectClose: false,
    });
    if (!picked?.value) return null;
  }
  const [kind, id] = picked.value.split(':');
  const addon = picked.addonId ? actor.items.get(picked.addonId) : null;
  return {
    kind, ...(kind === 'martial' ? { index: Number(id) } : { weaponId: id }),
    addon, extraMana: addon ? computeSpellManaCost(addon.system, actor).cost : 0,
  };
}

/** Whether a damage row grows with attributes and skills (and so takes the bonuses of spell damage). */
const isScaled = damage => !!(damage.attributeBonuses?.length || damage.skillBonuses?.length);

/** One damage row of a spell cast with an attack. */
async function rollStrikeRow(actor, spell, row, overcharge, maximize = false) {
  if (isScaled(row)) return renderDamageRoll(row, actor, overcharge, spell.system, null, null, getCastOverchargeSettings(spell.system, actor, false), maximize);
  // A plain "+5": no spell damage bonuses, the attack has its own.
  const roll = await new Roll(String(row.formula), actor.getRollData()).evaluate({ maximize });
  const oc = getCastOverchargeSettings(spell.system, actor, false);
  const amount = Math.floor(roll.total * (100 + oc.damagePercent * overcharge) / 100);
  const type = game.i18n.localize(CONFIG.SKSK.damageTypes[row.damageType] ?? row.damageType);
  return { html: `${line(`${escape(spell.name)}: <strong>${amount}</strong> ${type}`)}`, entry: { damageType: row.damageType, amount } };
}

/**
 * What a spell brings to the attack it is cast with (helpers/actions.mjs#rollMartialArtsAttack, rollWeaponItem).
 * @param {Actor} actor
 * @param {Item} item   The spell as it is cast.
 * @param {Item|null} addon   A spell added to it (Explosionsschlag).
 * @param {number} overcharge
 */
function buildStrike(actor, item, addon, overcharge) {
  const spells = [item, ...(addon ? [addon] : [])];
  const rules = item.system.rules ?? {};
  return {
    name: spells.map(spell => spell.name).join(' + '),
    itemUuid: item.uuid,
    overcharge,
    defense: rules.strikeBaseAc ? { ac: 'baseMagic' } : (rules.strikeBigAcIgnore > 0 ? { acIgnoreBig: rules.strikeBigAcIgnore } : null),
    without: spells.flatMap(spell => list(spell.system.rules?.strikeWithout)),
    /**
     * Roll the damage of the spell for an attack of one damage type.
     * @return {Promise<{html: string, entries: object[], hit: object}>}   entries go with the attack, hit is what a hit also does.
     */
    async roll(attackType, { maximize = false } = {}) {
      let html = '';
      const entries = [];
      const area = [];
      let radius = 0;
      for (const spell of spells) {
        const spellRules = spell.system.rules ?? {};
        const rows = resolveSpellDamages(spell.system.damages, attackType, spell.system).filter(row => row.trigger === 'attack');
        for (const row of rows) {
          const { html: rolled, entry } = await rollStrikeRow(actor, spell, row, overcharge, maximize);
          html += rolled;
          if (spellRules.targetAcShare > 0) {
            entry.targetAcShare = spellRules.targetAcShare;
            if (spellRules.acShareWithoutMagic) entry.acShareWithoutMagic = true;
          }
          if (spellRules.strikeArea > 0) {
            area.push(entry);
            radius = Math.max(radius, spellRules.strikeArea);
          } else entries.push({ ...entry, melee: true });
        }
      }
      const effect = (item.system.foundryEffects ?? []).some(entry => entry.trigger === 'attack')
        || (item.system.statusEffects ?? []).some(entry => entry.trigger === 'attack')
        ? { itemUuid: item.uuid, casterUuid: actor.uuid } : null;
      return { html, entries, hit: { area: area.length ? { radius, entries: area } : null, effect } };
    },
  };
}

/** The buttons of a card for targets the attack did not resolve by itself: the effect of a hit and the area. */
export function renderStrikeButtons(item, strikePart, resolved) {
  if (!strikePart || resolved) return '';
  const { area, effect } = strikePart.hit;
  return (effect && item ? renderSpellEffectApplyButtonHTML(item, 'attack') : '')
    + (area ? line(L('AreaOnHit', { radius: area.radius })) + renderApplyDamageButton(item?.actor, area.entries, null, null, 'armorClass') : '');
}

/** Make the attack a spell is cast with. */
export async function performStrike(actor, item, choice, { overcharge = 0 } = {}) {
  const strike = buildStrike(actor, item, choice.addon, overcharge);
  strike.item = item;
  if (choice.kind === 'weapon') {
    const weapon = actor.items.get(choice.weaponId);
    return weapon ? rollWeaponItem(weapon, { spell: strike }) : null;
  }
  return rollMartialArtsAttack(actor, choice.index, { free: true, spell: strike });
}

/* -------------------------------------------- */
/*  Saves a hit asks for                         */
/* -------------------------------------------- */

/** The saves the effects of an actor add to a hit (system.onHitSave.<kinds>), for renderOnHitSaveHTML. */
export function effectOnHitSaves(actor, ...kinds) {
  const keys = kinds.map(kind => `system.onHitSave.${kind}`);
  const saves = [];
  for (const effect of actor?.appliedEffects ?? []) {
    for (const change of effect.changes ?? []) {
      if (!keys.includes(change.key)) continue;
      for (const save of parseOnHitSaves(change.value)) {
        // One effect with both keys asks only once.
        if (saves.some(other => other.name === effect.name && other.status === save.status)) continue;
        saves.push({ ...save, name: effect.name, stacks: 1 });
      }
    }
  }
  return saves;
}

/* -------------------------------------------- */
/*  Reactions                                    */
/* -------------------------------------------- */

/**
 * Flexibilität: a creature that would be hit may spend RP on a Geschicklichkeit save - success: no hit, failure: half
 * the damage.
 * @return {Promise<{used: boolean, dodged: boolean, html: string}>}
 */
export async function offerSaveDodge({ defender, total, comparisonType }) {
  const none = { used: false, dodged: false, html: '' };
  const cost = Number(defender.system.dodgeSaveRp) || 0;
  if (!cost || (isCombatActive() && (isActorsOwnTurn(defender) || (defender.system.reactionPoints?.value ?? 0) < cost))) return none;
  const stat = comparisonType === 'magicResistance' ? defender.system.magicResistance : defender.system.armorClass;
  const dc = dodgeSaveDc(total, stat);
  const answer = await foundry.applications.api.DialogV2.confirm({
    window: { title: L('DodgeTitle') },
    content: `<p>${L('DodgePrompt', { name: escape(defender.name), total, dc, cost })}</p>`,
    rejectClose: false,
  });
  if (!answer) return none;
  if (!hasEnoughReactionPoints(defender, cost)) return none;
  await defender.update(spendReactionPoints(defender, cost));
  const check = await rollAttributeCheck(defender, 'dex', dc);
  return {
    used: true, dodged: check.success,
    html: line(L('DodgeUsed', { name: escape(defender.name), cost })) + check.html + line(L(check.success ? 'Dodged' : 'DodgeHalf')),
  };
}

/**
 * Härten: damage that gets through may be negated with as much Mana.
 * @return {Promise<{blocked: number, html: string}>}
 */
export async function offerManaBlock(defender, damage) {
  const none = { blocked: 0, html: '' };
  const spell = defender.items.find(item => item.type === 'spell' && item.system.rules?.blockDamage);
  if (!spell || damage <= 0 || !defender.isOwner || missingSchools(defender, spell.system.rules.requiresSkills).length) return none;
  const rp = spell.system.apCost ?? 0;
  // A spell for RP can only be cast in a Combat, outside the own turn.
  if (!isCombatActive() || isActorsOwnTurn(defender) || (defender.system.reactionPoints?.value ?? 0) < rp) return none;
  const price = amount => computeSpellManaCost(spell.system, defender, 0, 0, [], amount).cost;
  const block = blockableDamage(defender.system.mana.value, damage, price);
  if (block <= 0) return none;
  const answer = await foundry.applications.api.DialogV2.confirm({
    window: { title: escape(spell.name) },
    content: `<p>${L('BlockPrompt', { name: escape(defender.name), damage, block, mana: price(block), rp })}</p>`,
    rejectClose: false,
  });
  if (!answer) return none;
  // Only a cast that posted its card counts: a refused one answers with a notice.
  const cast = await rollSpellItem(spell, 0, 0, -1, [], block);
  if (cast?.documentName !== 'ChatMessage') return none;
  return { blocked: block, html: line(L('Blocked', { name: escape(defender.name), block, spell: escape(spell.name) })) };
}

/** Konter: the button a creature gets on an attack against it. */
export function renderCounterButton(defender, attacker) {
  const spell = defender?.items.find(item => item.type === 'spell' && item.system.rules?.counterStrike);
  if (!spell || !attacker || attacker === defender) return '';
  return button('martialCounter', { spellUuid: spell.uuid, attackerUuid: attacker.uuid }, escape(L('Counter', { name: spell.name })));
}

export async function counterFromChat(element) {
  const { spellUuid, attackerUuid } = decode(element);
  const spell = await fromUuid(spellUuid);
  if (!spell?.actor?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const attacker = await fromUuid(attackerUuid);
  const token = getActorToken(attacker);
  // The counter goes against who attacked.
  if (token) token.setTarget(true, { releaseOthers: true });
  return rollSpellItem(spell);
}

/** The creatures within the radius of an area that goes off around the creature that was hit, the attacker excepted. */
export function actorsAround(target, attacker, radius) {
  const center = getActorToken(target);
  if (!center) return [target];
  const others = (canvas.tokens?.placeables ?? []).filter(token => token.actor && token !== center && token.actor !== attacker
    && measureTokenDistance(center, token) <= radius).map(token => token.actor);
  return [...new Set([target, ...others])];
}

/* -------------------------------------------- */
/*  Lines and buttons on the spell card          */
/* -------------------------------------------- */

/** Reach by size, the noted values and the contest for a soul. */
export function renderMartialLines(actor, item) {
  const rules = item.system.rules ?? {};
  let html = '';
  if (actor && rules.sizeRanges) {
    const reach = reachForSize(rules.sizeRanges, getActorSizeCategory(actor));
    if (reach) html += line(L('Reach', { reach }));
  }
  if (actor && rules.cardNote) {
    html += line(escape(rules.cardNote.replace(/\{([^}]+)\}/g, (match, formula) => String(evaluateResourceFormula(formula, actor)))));
  }
  if (actor && rules.soulContest) html += button('soulContest', { spellUuid: item.uuid }, escape(L('SoulContest')));
  return html;
}

/** Schritt: the metres of the move (at most twice the walking speed). */
export async function promptMetres(actor, item) {
  const max = 2 * (computeMovementSpeeds(actor).walking ?? 0);
  return foundry.applications.api.DialogV2.wait({
    window: { title: item.name },
    content: `<div class="form-group"><label>${L('Metres', { max, mana: item.system.rules.manaPerMetre })}</label><input type="number" name="metres" min="1" max="${max}" value="${max}"></div>`,
    buttons: [{
      action: 'ok', label: L('Confirm'), default: true,
      callback: (event, pressed) => Math.min(max, Math.max(0, Math.floor(Number(pressed.form.elements.metres.value)) || 0)),
    }],
    rejectClose: false,
  });
}

/** Seelenschmetterer: what the loss of the soul means for the target. */
function soulFate(target) {
  const categories = getActorCreatureCategories(target);
  if (categories.has('drake')) return 'SoulImmune';
  if (getActorSkillLevel(target, 'corpusImmortalis') > 0) return 'SoulReforms';
  if (categories.has('demon')) return 'SoulDemon';
  return 'SoulCatatonic';
}

export async function soulContestFromChat(element) {
  const { spellUuid } = decode(element);
  const spell = await fromUuid(spellUuid);
  const actor = spell?.actor;
  if (!actor?.isOwner) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  const targets = [...(game.user.targets ?? [])].map(token => token.actor).filter(other => other && other !== actor);
  if (targets.length !== 1) return ui.notifications.warn(game.i18n.format('SKSK.Water.NeedTarget', { name: spell.name }));
  const [target] = targets;
  const mode = await chooseGenericRollMode();
  if (!mode) return;
  const mod = (who, attribute) => who.system.attributes?.[attribute]?.mod ?? 0;
  const { roll: own } = await evaluateD20WithMode(`1d20 + ${mod(actor, 'dex')} + ${mod(actor, 'wil')}`, actor.getRollData(), mode);
  const theirs = await new Roll(`1d20 + ${mod(target, 'aur')} + ${mod(target, 'con')}`, target.getRollData()).evaluate();
  // A tie goes to the target.
  const won = own.total > theirs.total;
  let result = line(L('SoulRolls', { caster: escape(actor.name), own: own.total, target: escape(target.name), theirs: theirs.total }))
    + await own.render() + await theirs.render();
  if (won) {
    const fate = soulFate(target);
    result += line(`<strong>${L(fate, { name: escape(target.name), life: Math.floor((target.system.life?.max ?? 0) / 2) })}</strong>`);
    if (fate === 'SoulReforms') {
      // 1d100 days, 8 less per level; the soul takes twice as long.
      const roll = await new Roll('1d100').evaluate();
      const days = Math.max(0, roll.total - getActorSkillLevel(target, 'corpusImmortalis') * 8);
      result += line(L('SoulDays', { days, soul: days * 2 }));
    }
    if (fate !== 'SoulImmune') result += line(L('SoulNobodyDies'));
  } else {
    const damage = await new Roll('35d20').evaluate();
    result += line(`<strong>${L('SoulBacklash')}</strong>`) + await damage.render()
      + renderApplyDamageButton(actor, [{ damageType: 'aether', amount: damage.total, magical: true }]);
  }
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="sksk-chat-card sksk-action-card">${formatRollCardHeading(spell.name)}${result}</div>`,
  });
}
