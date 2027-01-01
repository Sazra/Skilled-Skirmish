/**
 * What a creature's body does to a spell: metal armour (or a body of metal) and good grounding. A damage entry carries
 * the spell's rule for both (entry.traits, data/spell.mjs#rules.metalTarget / groundedTarget), so that it counts
 * wherever the damage is applied - attack, save, button, after-effect, GM relay.
 */
import { parseSpec, parseHeat } from './stormRules.mjs';
import { getEquippedArmorWithProperty } from './weaponProperties.mjs';
import { getStatusStacks, increaseStatusStacks, isStatusBlocked } from './statusEffects.mjs';
import { applyOngoing } from './ongoing.mjs';
import { computeDamageBonus } from './spells.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { isHarmfulSpell } from './stormRules.mjs';
import { stormKeyOf } from './stormShield.mjs';

const L = (key, data) => (data ? game.i18n.format(`SKSK.TargetTrait.${key}`, data) : game.i18n.localize(`SKSK.TargetTrait.${key}`));
const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;

const NO_DAMAGE = new Set(['barrier', 'manaRestore', 'manaLoss', 'kill', 'negativeLife', 'hitDice', 'coat', 'life']);
const METAL_ARMOR = ['lightArmor', 'heavyArmor'];

/** Metal armour worn, or the status "Metallisch" (a creature of metal, Metallhaut). */
export function wearsMetal(actor) {
  if (!actor) return false;
  if (actor.statuses?.has('metallic')) return true;
  return getEquippedArmorWithProperty(actor, 'metallic').some(item => METAL_ARMOR.includes(item.system.armorType));
}

export const isWellGrounded = actor => !!actor?.statuses?.has('wellGrounded');

/** Whether a spell's rule lets the metal of a creature draw it in: no attack roll that could miss. */
export function drawnByMetal(actor, entries) {
  return (entries ?? []).some(entry => entry.traits?.metal?.autoHit
    && !(isWellGrounded(actor) && Number(entry.traits.grounded?.factor) === 0)) && wearsMetal(actor);
}

/**
 * The trait rules of one cast as its damage entries carry them; null without any.
 * @param {object} rules   The spell's rules.
 * @param {{name: string, casterUuid: string|null, bonus: number}} meta   bonus: the scaling of the caster, for extra fire.
 */
export function buildTraits(rules, { name, casterUuid, bonus = 0 }) {
  const metal = rules?.metalTarget ? parseSpec(rules.metalTarget) : null;
  const grounded = rules?.groundedTarget ? parseSpec(rules.groundedTarget) : null;
  if (!metal && !grounded) return null;
  if (metal?.fire && bonus) metal.fire = `${metal.fire} + ${bonus}`;
  return { name, casterUuid, ...(metal ? { metal } : {}), ...(grounded ? { grounded } : {}) };
}

/**
 * What the damage entries and after-effects of one cast carry for who is hit: its rules for metal and grounding, and
 * its mark for a Sturmschild.
 * @param {Item} item   The spell (with the variants of the cast).
 */
export function castTags(item) {
  const { actor, system } = item;
  const rules = system.rules ?? {};
  let traits = null;
  if (rules.metalTarget || rules.groundedTarget) {
    // "Skalierung": what the skills add to the spell's own damage.
    const scaled = (system.damages ?? []).find(damage => damage.attributeBonuses?.length || damage.skillBonuses?.length);
    traits = buildTraits(rules, { name: item.name, casterUuid: actor?.uuid ?? null, bonus: scaled && actor ? computeDamageBonus(scaled, actor, system) : 0 });
  }
  const stormKey = isHarmfulSpell(system) ? stormKeyOf(item) : null;
  return { ...(traits ? { traits } : {}), ...(stormKey ? { stormKey } : {}), ...(rules.unresisted ? { unresisted: true, noHeal: true } : {}) };
}

/** Whether metal makes a creature fail the save of a spell without rolling. */
export const failsByMetal = (actor, traits) => !!traits?.metal?.autoFail && wearsMetal(actor)
  && !(isWellGrounded(actor) && Number(traits.grounded?.factor) === 0);

/** Whether a creature is no target of a spell at all, being well grounded. */
export const passedByGrounded = (actor, traits) => !!traits?.grounded?.excluded && isWellGrounded(actor);

/* ---------------------------------------- Heated armour ---------------------------------------- */

/** "Abgekühlt": rain or water ends the heat. */
export function renderCoolButton(effect) {
  return `<button type="button" class="sksk-roll-hit-eval" data-action="coolArmor" data-effect="${effect.uuid}">${L('Cool')}</button>`;
}

export async function coolArmorFromChat(element) {
  const effect = await fromUuid(element.dataset.effect);
  if (!effect) return ui.notifications.warn(L('NotHot'));
  const name = effect.parent.name;
  if (effect.parent.isOwner) await effect.delete();
  else if (!requestGmAction('coolArmor', { effectUuid: effect.uuid })) return ui.notifications.warn(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker(),
    content: `<div class="sksk-chat-card sksk-action-card">${line(L('Cooled', { name: escape(name) }))}</div>`,
  });
}
registerGmRelayAction('coolArmor', async ({ effectUuid }) => (await fromUuid(effectUuid))?.delete());

/** The after-effect of armour that is hot: one phase after another, until it is cooled. */
export function heatedArmorData(phases, { casterUuid = null, source = '' } = {}) {
  let next = null;
  for (let at = phases.length - 1; at >= 0; at--) {
    const phase = phases[at];
    next = {
      name: L('HeatedArmor'), label: '', img: 'icons/svg/fire.svg', spellUuid: null, casterUuid,
      entries: [{ formula: phase.formula, factor: 1, damageType: 'fire', onSave: 'none' }],
      statuses: phase.cauter ? [{ statusId: 'cauterization', stacks: 1 }] : [],
      save: null, repeatSave: 'none', timing: 'turnStart', remaining: phase.rounds, stackable: false, group: 'heatedArmor',
      changes: [], coolable: true, source, ...(next ? { next } : {}),
    };
  }
  return next;
}

/** Make the armour of a creature hot ("5x1d6", "2x12d6+cauter|5x1d6"). Returns the chat line. */
export async function heatArmor(defender, spec, meta = {}) {
  const data = heatedArmorData(parseHeat(spec), meta);
  return data ? applyOngoing(defender, data) : '';
}

/**
 * What metal and grounding make of the damage entries of one application.
 * @return {Promise<{entries: object[], lines: string[], after: () => Promise<string[]>}>}   after: what comes with the
 *   damage (heated armour, Benommenheit), once it is dealt.
 */
export async function applyTargetTraits(defender, entries) {
  const marked = entries.filter(entry => entry.traits && !NO_DAMAGE.has(entry.damageType));
  const result = { entries, lines: [], after: async () => [] };
  if (!marked.length) return result;
  const metal = wearsMetal(defender);
  const grounded = isWellGrounded(defender);
  if (!metal && !grounded) return result;

  const heats = new Map();
  const dazes = new Map();
  const fires = new Map();
  const notes = new Set();
  const changed = [];
  for (const entry of entries) {
    const traits = entry.traits;
    if (!traits || NO_DAMAGE.has(entry.damageType)) {
      changed.push(entry);
      continue;
    }
    let next = { ...entry };
    delete next.traits;
    const ground = grounded ? traits.grounded : null;
    if (ground) {
      const factor = ground.factor === undefined ? 1 : Number(ground.factor);
      next.amount = Math.floor(next.amount * factor);
      if (ground.as) next.damageType = ground.as;
      notes.add(factor === 0 ? L('GroundedNone') : ground.as ? L('GroundedAs', { percent: Math.round(factor * 100) }) : L('GroundedShare', { percent: Math.round(factor * 100) }));
    }
    const shut = !!ground && Number(ground.factor) === 0;
    if (metal && traits.metal && !shut) {
      const factor = Number(traits.metal.factor ?? 1);
      if (factor !== 1) {
        next.amount = Math.floor(next.amount * factor);
        notes.add(L('MetalFactor', { factor }));
      }
      if (traits.metal.heat) heats.set(traits.metal.heat, traits);
      if (traits.metal.daze) dazes.set(traits.name, Number(traits.metal.daze) || 0);
      if (traits.metal.fire) fires.set(traits.name, { formula: traits.metal.fire, flags: next });
    }
    if (next.amount > 0) changed.push(next);
  }
  for (const [, { formula, flags }] of fires) {
    const roll = await new Roll(formula).evaluate();
    result.lines.push(await roll.render());
    changed.push({ damageType: 'fire', amount: roll.total, ...(flags.school ? { school: flags.school } : {}), ...(flags.castKey ? { castKey: flags.castKey } : {}) });
    notes.add(L('MetalFire', { amount: roll.total }));
  }
  result.entries = changed;
  result.lines.unshift(...[...notes].map(note => line(`${escape(defender.name)}: ${note}`)));
  result.after = async () => {
    const lines = [];
    for (const [spec, traits] of heats) lines.push(await heatArmor(defender, spec, { casterUuid: traits.casterUuid, source: traits.name }));
    for (const [, stacks] of dazes) {
      if (stacks <= 0 || isStatusBlocked(defender, 'dazed')) continue;
      await increaseStatusStacks(defender, 'dazed', stacks);
      lines.push(line(L('MetalDaze', { name: escape(defender.name), stacks, total: getStatusStacks(defender, 'dazed') })));
    }
    return lines;
  };
  return result;
}
