/**
 * Zones around their owner (ability kind "zone", data/abilityResources.mjs#zone; Verzerrter Raum, Zeitbruch). The running
 * zone is an effect on the owner that moves with it. Whoever starts a turn inside it (the owner too) gets what it says:
 * new Action Points, the round's entry of its table. Spells cast inside may roll more damage dice.
 */
import { gainedMana } from './deathRules.mjs';
import { payPlainAbility, evaluateAbilityFormula } from './abilityRolls.mjs';
import { postActionChatCard } from './actions.mjs';
import { computePassiveManaRegenPerSegment } from './rest.mjs';
import { getStatusEffectName, isStatusImmune, MENTAL_STATUSES } from './statusEffects.mjs';
import { getActorToken, measureTokenDistance } from './tokenDistance.mjs';
import { tableIndex } from './zoneRules.mjs';

const FLAG = 'zone';

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = text => `<div class="sksk-roll-line">${text}</div>`;

/** The running zones an actor owns. */
const zoneEffects = actor => [...(actor?.effects ?? [])].filter(effect => effect.getFlag('sksk', FLAG) && !effect.disabled && !effect.duration?.expired);

/**
 * The zones a creature stands in, its own included.
 * @param {Actor} actor
 * @return {Array<{owner: Actor, effect: ActiveEffect, zone: object}>}
 */
export function zonesAround(actor) {
  const own = getActorToken(actor);
  const result = [];
  for (const effect of zoneEffects(actor)) result.push({ owner: actor, effect, zone: effect.getFlag('sksk', FLAG) });
  if (!own) return result;
  for (const token of canvas.tokens?.placeables ?? []) {
    const owner = token.actor;
    if (!owner || token === own || owner === actor || owner.statuses.has('dead')) continue;
    for (const effect of zoneEffects(owner)) {
      const zone = effect.getFlag('sksk', FLAG);
      if (measureTokenDistance(own, token) <= zone.radius) result.push({ owner, effect, zone });
    }
  }
  return result;
}

/** The running zone of this ability, if the owner has one up. */
export const findRunningZone = (actor, item, index) => zoneEffects(actor).find(effect => effect.getFlag('sksk', FLAG).origin === `${item.uuid}#${index}`);

/** Inside a zone that sets the Action Points (Zeitbruch) nothing adds any. */
export const isActionPointsFixed = actor => zonesAround(actor).some(({ zone }) => !!String(zone.setAp ?? '').trim());

async function rollTotal(formula, actor) {
  const roll = await new Roll(String(formula), actor.getRollData()).evaluate();
  return Math.max(0, Math.floor(roll.total));
}

/** Draw the entry of the round; returns the chat line. */
async function drawEntry(effect, owner) {
  const zone = effect.getFlag('sksk', FLAG);
  if (!zone.table?.length) return '';
  const index = tableIndex(Math.random(), zone.table.length);
  await effect.setFlag('sksk', FLAG, { ...zone, current: index });
  return line(`<strong>${L('SKSK.Zone.Drawn', { name: esc(effect.name), roll: index + 1, die: zone.table.length })}</strong> ${esc(zone.table[index].text)}`);
}

/**
 * The ability is used: put the zone up, or end the running one.
 * @param {Actor} actor
 * @param {Item} item
 * @param {import("./abilityCharges.mjs").AbilityDescriptor} ability
 * @return {Promise<ChatMessage|void>}
 */
export async function useZoneAbility(actor, item, ability) {
  const config = item.system.abilities?.[ability.index]?.zone;
  if (!config) return;
  const name = ability.name;
  const post = html => postActionChatCard(actor, L('SKSK.Ability.Used', { name }), null, 0, html);
  const running = findRunningZone(actor, item, ability.index);
  if (running) {
    await running.delete();
    return post(line(L('SKSK.SelfEffect.Ended', { name })));
  }

  const costLines = await payPlainAbility(actor, ability);
  if (costLines === null) return;
  const rounds = Math.max(1, await rollTotal(config.rounds || '10', actor));
  const table = (config.table ?? []).map(entry => ({
    ...entry, dc: entry.saveAttribute ? Math.floor(evaluateAbilityFormula(entry.dc || '10', actor)) : 0,
  }));
  const [effect] = await actor.createEmbeddedDocuments('ActiveEffect', [{
    name,
    img: item.img || 'icons/svg/aura.svg',
    origin: item.uuid,
    description: ability.description ?? '',
    duration: game.combat?.started ? { value: rounds, units: 'rounds' } : { value: rounds * 6, units: 'seconds' },
    flags: {
      sksk: {
        [FLAG]: {
          origin: `${item.uuid}#${ability.index}`, radius: config.radius, setAp: config.setAp, diceSchool: config.diceSchool,
          diceType: config.diceType, dice: config.dice, table, current: null,
        },
      },
    },
  }]);
  const drawn = await drawEntry(effect, actor);
  return post(costLines.join('') + line(L('SKSK.Zone.Up', { radius: config.radius, rounds })) + drawn);
}

/**
 * A creature's turn begins: draw the entry of its own zones, then apply every zone it stands in.
 * @param {Actor} actor
 * @return {Promise<{lines: string[], sections: string[]}>}   For the turn-start card.
 */
export async function handleZoneTurnStart(actor) {
  const lines = [];
  const sections = [];
  for (const effect of [...actor.effects]) {
    if (!effect.getFlag('sksk', FLAG)) continue;
    if (effect.duration?.expired) await effect.delete();
    else lines.push(await drawEntry(effect, actor));
  }

  for (const { owner, effect, zone } of zonesAround(actor)) {
    if (String(zone.setAp ?? '').trim()) {
      const ap = await rollTotal(zone.setAp, actor);
      await actor.update({ 'system.actionPoints.value': ap });
      lines.push(line(L('SKSK.Zone.ActionPoints', { name: esc(effect.name), ap, formula: esc(zone.setAp) })));
    }
    const entry = zone.current === null || zone.current === undefined ? null : zone.table?.[zone.current];
    if (!entry) continue;
    if (entry.manaRegen) {
      const mana = actor.system.mana;
      const gain = Math.max(0, Math.min(mana.max - mana.value, gainedMana(actor, computePassiveManaRegenPerSegment(actor))));
      if (gain) await actor.update({ 'system.mana.value': mana.value + gain });
      lines.push(line(L('SKSK.Zone.Mana', { name: esc(effect.name), amount: gain })));
    }
    const immune = entry.status && (isStatusImmune(actor, entry.status) || (actor.system.mentalImmunity && MENTAL_STATUSES.includes(entry.status)));
    if (entry.saveAttribute && !immune) {
      const label = L(CONFIG.SKSK.attributes[entry.saveAttribute] ?? entry.saveAttribute);
      const payload = encodeURIComponent(JSON.stringify({
        attackerUuid: owner.uuid, rollerUuid: actor.uuid, name: effect.name, attribute: entry.saveAttribute, dc: entry.dc,
        failStatus: entry.status, auraSave: true,
      }));
      sections.push(`${line(`${esc(effect.name)}: ${esc(entry.text)}${entry.status ? ` (${esc(getStatusEffectName(entry.status))})` : ''}`)}
        <button type="button" class="sksk-roll-save" data-action="rollWeaponSave" data-payload="${payload}">
          ${L('SKSK.WeaponAttack.SaveButton', { attribute: label, dc: entry.dc })}
        </button>`);
    } else if (!entry.manaRegen && owner !== actor) {
      lines.push(line(`${esc(effect.name)}: ${esc(entry.text)}`));
    }
  }
  return { lines: lines.filter(Boolean), sections };
}

/**
 * How many more damage dice a spell of this school and damage type rolls for a caster inside a zone (Zeitbruch).
 * @param {Actor|null} actor
 * @param {string} school
 * @param {string} damageType
 * @return {Promise<number>}
 */
export async function zoneBonusDice(actor, school, damageType) {
  if (!actor || !canvas?.ready) return 0;
  let total = 0;
  for (const { zone } of zonesAround(actor)) {
    if (!String(zone.dice ?? '').trim() || (zone.diceSchool && zone.diceSchool !== school) || (zone.diceType && zone.diceType !== damageType)) continue;
    total += await rollTotal(zone.dice, actor);
  }
  return total;
}
