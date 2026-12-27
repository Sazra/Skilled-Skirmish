import { activeEntries } from './attackStatus.mjs';
import { isAbilityAvailable } from './abilityChoice.mjs';
import { useOnceAbility } from './abilityRolls.mjs';
import { getChargeState, readAbility } from './abilityCharges.mjs';
import { evaluateChargeFormula } from './abilityCharges.mjs';
import { rollAttributeCheck } from './reactions.mjs';
import { lifeSaveDc, wouldReachZeroLife } from './lifeSaveRules.mjs';

/**
 * Unsterbliche Wut (the lifeSave field of an ability, data/abilityResources.mjs): damage that would take the owner's Life to 0 lets
 * it roll a saving throw first. On a success it cannot fall to 0 Life until its next turn (an Active Effect that sets
 * system.lifeFloor to 1, which helpers/statusEffects.mjs#applyLifeChange respects). Every use - succeeded or not - raises the DC of the
 * next one by the ability's dcStep, until a rest resets system.lifeSaveUses (helpers/rest.mjs).
 */

const FLAG = 'lifeSave';

/**
 * The life save of an actor (its first ability with one that counts now).
 * @param {Actor|null} actor
 * @return {{name: string, attribute: string, baseDc: number, dcStep: number}|null}
 */
export function findLifeSave(actor) {
  const [first] = activeEntries(actor, 'lifeSave').filter(entry => entry.data.mode !== 'use');
  if (!first) return null;
  const formula = String(first.data.dc ?? '').trim() || '10';
  return { name: first.name, attribute: first.data.attribute || 'con', baseDc: evaluateChargeFormula(formula, actor), dcStep: first.data.dcStep ?? 0 };
}

/**
 * Dem Tod trotzen (lifeSave mode "use"): ask whether to use the ability now; using it pays its price (in a Combat off the
 * own turn its RP) and starts its self effect, which holds the Life at 1. No charge or RP left = no question.
 * @param {Actor} defender
 */
export async function offerLifeSaveAbility(defender) {
  if (!defender.isOwner) return;
  for (const item of defender.items) {
    for (const [index, entry] of (item.system.abilities ?? []).entries()) {
      if (!entry.lifeSave?.enabled || entry.lifeSave.mode !== 'use' || !isAbilityAvailable(defender, item, index)) continue;
      const ability = readAbility(item, index);
      const charges = getChargeState(defender, ability);
      if (charges.has && charges.current <= 0) continue;
      // The price is paid in RP on the own turn too.
      const inCombat = !!game.combat?.started;
      if (inCombat && defender.system.reactionPoints.value < ability.rpCost) continue;
      const ownTurn = inCombat && game.combat.combatant?.actor === defender;
      const yes = await foundry.applications.api.DialogV2.confirm({
        window: { title: ability.name },
        content: `<p>${game.i18n.format('SKSK.LifeSave.Ask', {
          actor: foundry.utils.escapeHTML(defender.name), name: foundry.utils.escapeHTML(ability.name), rp: ability.rpCost,
          current: charges.current, max: charges.max,
        })}</p>`,
        rejectClose: false,
      });
      if (!yes) continue;
      await useOnceAbility(defender, item, index);
      if (ownTurn && ability.rpCost > 0) {
        await defender.update({ 'system.reactionPoints.value': Math.max(0, defender.system.reactionPoints.value - ability.rpCost) });
      }
      return;
    }
  }
}

/**
 * Called before damage is applied: if it would take the defender's Life to 0 and the defender has a life save that is not already
 * protecting it, roll the save. Puts the protecting effect on a success.
 * @param {Actor} defender
 * @param {number} netDelta   The Life change the damage causes (negative).
 * @return {Promise<string[]>}   The chat lines ([] if nothing happened).
 */
export async function tryLifeSave(defender, netDelta) {
  if (!wouldReachZeroLife(defender.system.life.value, netDelta)) return [];
  if ((defender.system.lifeFloor ?? 0) > 0) return [];
  await offerLifeSaveAbility(defender);
  if ((defender.system.lifeFloor ?? 0) > 0) return [];
  const save = findLifeSave(defender);
  if (!save) return [];
  const uses = defender.system.lifeSaveUses ?? 0;
  const dc = lifeSaveDc(save.baseDc, save.dcStep, uses);
  const { success, html } = await rollAttributeCheck(defender, save.attribute, dc);
  await defender.update({ 'system.lifeSaveUses': uses + 1 });
  const name = foundry.utils.escapeHTML(save.name);
  if (!success) return [html, `<div class="sksk-roll-line"><strong>${game.i18n.format('SKSK.LifeSave.Failed', { name, actor: foundry.utils.escapeHTML(defender.name) })}</strong></div>`];
  const old = defender.effects.filter(effect => effect.getFlag('sksk', FLAG)).map(effect => effect.id);
  if (old.length) await defender.deleteEmbeddedDocuments('ActiveEffect', old);
  await defender.createEmbeddedDocuments('ActiveEffect', [{
    name: save.name,
    img: 'icons/svg/regen.svg',
    disabled: false,
    transfer: false,
    changes: [{ key: 'system.lifeFloor', type: 'add', value: '1', phase: 'initial', priority: 20 }],
    // In a Combat until the owner's next turn; outside one for one round (6 seconds).
    duration: game.combat?.started ? { value: 1, units: 'rounds', expiry: 'turnStart' } : { value: 6, units: 'seconds' },
    flags: { sksk: { [FLAG]: true } },
  }]);
  return [html, `<div class="sksk-roll-line"><strong>${game.i18n.format('SKSK.LifeSave.Succeeded', { name, actor: foundry.utils.escapeHTML(defender.name) })}</strong></div>`];
}
