/**
 * Blutrausch (ability field "attackStack" {max, keep}): in a Combat every weapon or unarmed attack adds 1 to the hit bonus
 * of the following ones, up to `max`. After `keep` whole rounds without an attack the bonus is gone. The count lives in an
 * effect on the attacker (flags.sksk.attackStack).
 */
import { runningAbilities } from './runningAbilities.mjs';
import { evaluateChargeFormula } from './abilityCharges.mjs';
import { stackIsLost } from './attackStackRules.mjs';

const FLAG = 'attackStack';

const stackAbility = actor => runningAbilities(actor, ability => !!String(ability.attackStack?.max ?? '').trim())[0] ?? null;
const stackEffect = actor => [...(actor?.effects ?? [])].find(effect => effect.getFlag('sksk', FLAG)) ?? null;
const isWeaponKind = kind => ['martialArts', 'meleeWeapon', 'rangedWeapon'].includes(kind);

/** The ability and its current numbers, or null. */
function stackState(actor) {
  if (!game.combat?.started) return null;
  const found = stackAbility(actor);
  if (!found) return null;
  const rules = found.entry.attackStack;
  const max = Math.max(0, Math.floor(evaluateChargeFormula(rules.max, actor)));
  const keep = Math.max(1, Math.floor(evaluateChargeFormula(String(rules.keep || '1'), actor)));
  const effect = stackEffect(actor);
  const data = effect?.getFlag('sksk', FLAG) ?? null;
  const lost = !data || data.combatId !== game.combat.id || stackIsLost(data.round, game.combat.round, keep);
  return { found, max, effect, count: lost ? 0 : Math.min(max, data.count) };
}

/** The hit bonus the actor has for this attack. */
export function attackStackBonus(actor, kind) {
  if (!actor || !isWeaponKind(kind)) return 0;
  return stackState(actor)?.count ?? 0;
}

/** An attack was made: one more for the next. */
export async function noteStackAttack(actor, kind) {
  if (!actor?.isOwner || !isWeaponKind(kind)) return;
  const state = stackState(actor);
  if (!state || state.max <= 0) return;
  const count = Math.min(state.max, state.count + 1);
  const { item, entry } = state.found;
  const data = {
    name: `${entry.name} (+${count})`,
    flags: { sksk: { [FLAG]: { count, combatId: game.combat.id, round: game.combat.round } } },
  };
  if (state.effect) return state.effect.update(data);
  return actor.createEmbeddedDocuments('ActiveEffect', [{ ...data, img: item.img || 'icons/svg/sword.svg', origin: item.uuid }]);
}

/** At the start of the actor's turn: drop a bonus that has run out. */
export async function handleAttackStackTurnStart(actor) {
  const effect = stackEffect(actor);
  if (!effect) return;
  const state = stackState(actor);
  if (!state || state.count <= 0) await effect.delete();
}
