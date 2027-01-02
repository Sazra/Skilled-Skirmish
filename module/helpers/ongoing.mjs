/**
 * After-effects of spells (data/spell.mjs#ongoing): frozen at cast time with the caster's values, carried by an Active
 * Effect (flags.sksk.ongoing) on the affected creature and worked off at turn start/end, or all at once when the
 * calendar advances outside of Combat. Deleting the Active Effect by hand ends the after-effect.
 */
import { applyResolvedDamageEntries } from './damageApplication.mjs';
import { buildDefenseProfile } from './barrierProfile.mjs';
import { computeMagicDamageReduction } from './defense.mjs';
import { getStatusStacks, setStatusStacks, increaseStatusStacks, getStatusEffectDefinitions, isStatusBlocked, getStatusEffect, setRestrainedConfig } from './statusEffects.mjs';
import { pullOffset } from './waterRules.mjs';
import { tokenCentre } from './walls.mjs';
import {
  computeDamageBonus, computeSavingThrowValue, computeSavingThrowBonusSum, resolveSpellStatusStacks, getSpellSchool,
  getSpellDurationMultiplier, SPELL_BARRIER, SPELL_MANA_RESTORE, SPELL_MANA_LOSS,
} from './spells.mjs';
import { evaluateResourceFormula } from './resourceDefinitions.mjs';
import { getDamageFactor } from './damagePercent.mjs';
import { getActorSkillLevel, isElementImmune } from './skills.mjs';
import { applyWounds } from './wounds.mjs';
import { resolveAndRollSavingThrow } from './spell-rolls.mjs';
import { requestGmAction, registerGmRelayAction } from './gmRelay.mjs';
import { tallySave } from './earthRules.mjs';
import { outcomeShare, planElapsed, metresPerUnit } from './ongoingRules.mjs';
import { parseChangeLines } from './spellRules.mjs';
import { saveScore, recommendSaveMode, automaticRollMode } from './rollRecommendation.mjs';
import { registerPendingSaveKind, offerPendingSave } from './pendingSaves.mjs';
import { isPainImmune, curseButtons, applyDecay, breakBlockedConcentration } from './curses.mjs';
import { isTimeImmune, isTimeless } from './timeSpells.mjs';
import { isSpellImmune } from './spellLinks.mjs';
import { cauterize, renderDouseButton } from './fireSpells.mjs';
import { castTags, failsByMetal, renderCoolButton } from './targetTraits.mjs';
import { stormShieldTakes } from './stormShield.mjs';
import { sendSpellEvent } from './spellEvents.mjs';
import { chooseWashWater } from './darkSpells.mjs';
import { isBloodless } from './bloodSpells.mjs';

const NO_REDUCTION = ['barrier', 'manaRestore', 'manaLoss', 'life'];

const escape = text => foundry.utils.escapeHTML(String(text ?? ''));
const line = html => `<div class="sksk-roll-line">${html}</div>`;
const format = (key, data) => game.i18n.format(`SKSK.Ongoing.${key}`, data);

/** The after-effect data of an Active Effect, or null. */
export function getOngoing(effect) {
  return effect.getFlag('sksk', 'ongoing') ?? null;
}

/**
 * The after-effects of one cast with everything of the caster worked into them.
 * @param {Item} item   The spell as cast (variants applied).
 * @param {object} options
 * @param {Array<object>} options.damages   The damage entries with the cast's element filled in.
 * @param {number} [options.overcharge=0]   Überladungen that scale the effect.
 * @param {number} [options.overchargePercent=0]   Damage per Überladung in percent.
 * @param {number} [options.overchargeBonus=0]   The fixed amount the Überladungen add to every roll.
 * @param {object} [options.dcBonus={}]   Extra DC per saving throw index.
 * @param {number} [options.extraCostTier=0]
 * @param {number[]} [options.extraCostCounts=[]]
 * @param {number} [options.rolled=0]   The damage the cast itself rolled ("@rolled").
 * @param {string} [options.choice='']   The attribute chosen at cast (Hexfluch): "[attribute]" in a change key.
 * @return {Array<{index: number, trigger: string, savingThrowIndex: number, data: object}>}
 */
export function buildOngoingPayloads(item, { damages, overcharge = 0, overchargePercent = 0, overchargeBonus = 0, dcBonus = {}, extraCostTier = 0, extraCostCounts = [], rolled = 0, choice = '' } = {}) {
  const system = item.system;
  const actor = item.actor;
  // "@steps": how often the repeatable extra cost step was paid.
  const rollData = { ...(actor?.getRollData() ?? {}), rolled, overcharge, steps: extraCostTier > 0 ? extraCostCounts[0] ?? 1 : 0 };
  const overchargeFactor = overcharge > 0 ? (100 + overchargePercent * overcharge) / 100 : 1;
  const school = system.spellType === 'systemless' ? null : getSpellSchool(system);
  const rules = system.rules ?? {};
  const values = { rolled, tier: extraCostTier, overcharge };
  // Metal, grounding and Sturmschild (helpers/targetTraits.mjs).
  const tags = castTags(item);
  const payloads = [];
  for (const [index, entry] of (system.ongoing ?? []).entries()) {
    const gate = entry.extraCostIndex;
    if (entry.disabled || (gate !== null && gate !== undefined && extraCostTier < gate + 1)) continue;
    const own = (row) => row.trigger === 'ongoing' && (row.ongoingIndex ?? 0) === index;

    const entries = (damages ?? []).filter(own).map(damage => {
      const special = [SPELL_BARRIER, SPELL_MANA_RESTORE, SPELL_MANA_LOSS].includes(damage.damageType) || !!damage.heal;
      const bonus = computeDamageBonus(damage, actor, system) + (special ? 0 : overchargeBonus);
      const formula = Roll.replaceFormulaData(bonus ? `${damage.formula} + ${bonus}` : damage.formula, rollData, { missing: '0' });
      // The Barrier of a song grows with its Überladungen (Schützender Gesang), nothing else of it does.
      const factor = special ? (rules.song && damage.damageType === SPELL_BARRIER ? overchargeFactor : 1)
        : overchargeFactor * (actor ? Math.min(rules.noDamageBonus ? 1 : Infinity, getDamageFactor(actor, damage.damageType, 'spell')) : 1) * (system.vortexFactor ?? 1);
      return {
        formula, factor, damageType: damage.damageType, onSave: damage.onSave,
        negativeLifeShare: damage.negativeLifeShare, manaShare: damage.manaShare,
        // Perfektionierte Heilung: healing dice show their maximum.
        ...((damage.damageType === 'life' || damage.heal) && (Number(actor?.system?.healingMaximized) || 0) > 0 ? { maximize: true } : {}),
        ...(damage.heal ? { pureHeal: true } : {}),
        ...(system.ignoresBarrier ? { ignoresBarrier: true } : {}), ...(school ? { school } : {}),
        ...(rules.undeadHeal ? { undeadHeal: rules.undeadHeal } : {}), ...(rules.pain ? { pain: true } : {}),
        ...(rules.livingOnly ? { livingOnly: true } : {}),
        ...(rules.doubleUndead && !special ? { undeadDouble: true } : {}),
        ...(special || damage.damageType === 'life' ? {} : tags),
        ...(damage.damageType === SPELL_BARRIER ? {
          barrier: { stackable: !!damage.barrierStackable, value: damage.barrierDuration ?? 0, units: damage.barrierDurationUnit ?? 'rounds', name: item.name, origin: item.uuid, profile: buildDefenseProfile(item.actor) },
        } : {}),
      };
    });

    const statuses = [...(system.statusEffects ?? []).entries()]
      .filter(([, status]) => own(status) && status.statusId)
      .map(([at, status]) => ({ statusId: status.statusId, stacks: resolveSpellStatusStacks(system, at, extraCostTier, extraCostCounts) }))
      .filter(status => status.stacks > 0);

    let save = null;
    const saveEntry = entry.repeatSave === 'none' ? null : system.savingThrows?.[entry.repeatSaveIndex];
    if (saveEntry) {
      const bonusDc = (dcBonus[entry.repeatSaveIndex] ?? 0) + overcharge;
      save = {
        label: saveEntry.label || game.i18n.format('SKSK.Spell.SavingThrow.Numbered', { number: entry.repeatSaveIndex + 1 }),
        testAttributes: saveEntry.testAttributes, testSkills: saveEntry.testSkills,
        // A contest is rolled anew every time; a fixed DC is the one of the cast.
        contestBonus: saveEntry.contest ? computeSavingThrowBonusSum(saveEntry, actor) + bonusDc : null,
        dc: saveEntry.contest ? null : computeSavingThrowValue(saveEntry, actor, 0, bonusDc, system),
      };
      const blind = system.savingThrows?.[(rules.blindSave ?? 0) - 1];
      if (blind) save.blindDc = computeSavingThrowValue(blind, actor, 0, bonusDc, system);
    }

    let remaining = null;
    if (String(entry.rounds ?? '').trim()) {
      const factor = (system.metaDurationMultiplier ?? 1) * (actor ? getSpellDurationMultiplier(actor, getSpellSchool(system)) : 1);
      const base = actor ? evaluateResourceFormula(entry.rounds, actor, values) : Math.floor(Number(entry.rounds) || 0);
      remaining = Math.max(1, Math.floor(base * factor + 1e-9));
    }

    // A curse (helpers/curses.mjs): what breaking it costs and the save it is repeated with.
    let curse = null;
    if (rules.curse) {
      const curseSave = system.savingThrows?.[entry.savingThrowIndex ?? 0];
      curse = {
        breakMana: (rules.curseBreakMana ?? 0) * (1 + extraCostTier), redirectMana: (rules.curseRedirectMana ?? 0) * (1 + extraCostTier),
        dc: curseSave ? computeSavingThrowValue(curseSave, actor, 0, dcBonus[entry.savingThrowIndex ?? 0] ?? 0, system) : 0,
        testAttributes: curseSave?.testAttributes ?? {}, testSkills: curseSave?.testSkills ?? [],
        immunityMinutes: rules.immunityMinutes ?? 0, hex: !!rules.hex, recurseRp: rules.recurseRp ?? 0,
        ...(rules.curseNoRepeat ? { noRepeat: true } : {}),
      };
    }

    // A second save after a failed one (Elektrisches Feld): statuses, and the damage once more at the next turn.
    const followEntry = (entry.followSaveIndex ?? null) === null ? null : system.savingThrows?.[entry.followSaveIndex];
    const follow = followEntry ? {
      save: {
        label: followEntry.label || game.i18n.format('SKSK.Spell.SavingThrow.Numbered', { number: entry.followSaveIndex + 1 }),
        testAttributes: followEntry.testAttributes, testSkills: followEntry.testSkills, contestBonus: null,
        dc: computeSavingThrowValue(followEntry, actor, 0, (dcBonus[entry.followSaveIndex] ?? 0) + overcharge, system),
      },
      status: entry.followStatus, stacks: entry.followStacks, repeat: !!entry.followRepeat,
    } : null;

    // Fackellicht: another formula for who stands on the very centre.
    const centreEntries = entry.centreFormula && entries.length
      ? [{ ...entries[0], formula: Roll.replaceFormulaData(entry.centreFormula, rollData, { missing: '0' }) }] : null;

    payloads.push({
      index, trigger: entry.trigger, savingThrowIndex: entry.savingThrowIndex ?? 0,
      data: {
        name: item.name, label: entry.label, img: item.img, spellUuid: item.uuid, casterUuid: actor?.uuid ?? null,
        mental: !!system.mentalEffect, entries, statuses, save,
        repeatSave: save ? entry.repeatSave : 'none', timing: entry.timing, saveTiming: entry.saveTiming,
        saveApCost: entry.saveApCost, saveStatuses: (system.statusEffects ?? []).map(status => status.statusId).filter(Boolean),
        remaining, stackable: entry.stackable, concentration: entry.concentration, drainToCaster: entry.drainToCaster,
        endsEffects: entry.endsEffects, endOnSuccess: entry.endOnSuccess, onEnter: entry.onEnter,
        areaMode: entry.areaMode, onlyStatuses: entry.onlyStatuses, choice: entry.choice,
        endStatuses: entry.endsEffects
          ? (system.statusEffects ?? []).filter(status => status.trigger !== 'ongoing' && status.statusId).map(status => status.statusId) : [],
        outsideMinutes: entry.outsideMinutes, outsideFormula: entry.outsideFormula, pendingSeconds: 0,
        group: entry.group, casterBound: entry.casterBound, expireStatusId: entry.expireStatusId,
        zone: entry.zone, heatDivisor: entry.heatDivisor, resistSkill: entry.resistSkill,
        ...tags, ...(follow ? { follow } : {}), ...(entry.perTurn ? { perTurn: true } : {}),
        ...(centreEntries ? { centreEntries } : {}), ...(rules.dispelMana > 0 ? { dispelMana: rules.dispelMana } : {}),
        ...(entry.centreOnly ? { centreOnly: true } : {}),
        // Areas of the water magic: a pull, what only holds inside, an effect of the spell for a failed save.
        slot: index,
        ...(entry.pull > 0 ? { pull: entry.pull } : {}), ...(entry.outerOnly ? { outerOnly: true } : {}), ...(entry.hold ? { hold: true } : {}),
        ...(entry.failEffectId ? { failEffectId: entry.failEffectId } : {}), ...(entry.failNote ? { failNote: entry.failNote } : {}),
        // A restraint of the spell that is escaped from (its DC, for AP or at the start of the turn).
        ...(system.restrainedEscapeDc && statuses.some(status => status.statusId === 'restrained')
          ? { escape: { dc: actor ? evaluateResourceFormula(system.restrainedEscapeDc, actor) : 0, apCost: rules.escapeApCost ?? 0 } } : {}),
        // Puppenspieler: every repeated save costs the caster the Magic Resistance of the creature.
        ...(rules.manaFromTargetMr ? { saveMana: true } : {}),
        ...(rules.saveTally > 0 ? { tally: { need: rules.saveTally, passed: 0, failed: 0, status: rules.tallyStatus } } : {}),
        changes: parseChangeLines(entry.changes).map(change => ({
          key: change.key.replace('[attribute]', choice || 'str'),
          value: change.value.replace(/\{([^}]+)\}/g, (match, formula) => String(actor ? evaluateResourceFormula(formula, actor, values) : 0)),
        })),
        ...(curse ? { curse } : {}), ...(rules.pain ? { pain: true } : {}), ...(choice ? { attribute: choice } : {}),
        // Blutmagie: nothing on a creature without blood; the Geas of a Blutbindung runs as long as the generations say.
        ...(rules.needsBlood ? { needsBlood: true } : {}),
        ...(rules.bloodBinding && item.getFlag?.('sksk', 'binding')?.days > 0 ? { seconds: item.getFlag('sksk', 'binding').days * 86400 } : {}),
        ...(system.magicSchool === 'time' ? { timeMagic: true } : {}), ...(rules.ageYears > 0 ? { ageYears: rules.ageYears } : {}),
        // Dunkle Magie (helpers/darkSpells.mjs): a bond, ticks only for characters outside Combat, washing it off.
        ...(rules.bond ? { bond: true } : {}), ...(entry.outsideCharactersOnly ? { outsideCharactersOnly: true } : {}),
        ...(entry.washApCost > 0 ? { wash: washData(system, actor, entry, dcBonus, overcharge), overcharge } : {}),
        ...(rules.immuneElement ? { immuneElement: rules.immuneElement } : {}),
        ...(rules.decayDays > 0 ? { decay: { days: rules.decayDays, min: rules.decayMin ?? 0, reduction: 0, since: null } } : {}),
        // Dämonische Magie (helpers/demonSpells.mjs).
        ...(rules.startsCorruption ? { startsCorruption: true } : {}), ...(rules.restBarrier ? { restBarrier: rules.restBarrier } : {}),
        ...(entry.whileStatus ? { whileStatus: entry.whileStatus } : {}), ...(entry.sink > 0 ? { sink: entry.sink } : {}),
        ...maxLifeData(entry),
      },
    });
    // Wurm: with this status the second save is due after every tick; failed, another entry takes the place of this one.
    if (entry.followWhenStatus && followEntry) {
      const { data } = payloads.at(-1);
      data.burrow = { save: data.follow.save, whenStatus: entry.followWhenStatus, cure: entry.followCure, next: entry.followOngoing };
      delete data.follow;
    }
  }
  for (const { data } of payloads) {
    if (data.burrow && typeof data.burrow.next !== 'object') data.burrow.next = payloads.find(other => other.index === data.burrow.next)?.data ?? null;
  }
  return payloads;
}

/** Damage that also takes maximum Life ("640:320": the Mana to break and to redirect the curse). */
function maxLifeData(entry) {
  if (!entry.maxLifeCurse) return {};
  const [breakMana, redirectMana] = String(entry.maxLifeCurse).split(':').map(Number);
  return {
    maxLifeDrain: true,
    curse: { breakMana: breakMana || 0, redirectMana: redirectMana || 0, dc: 0, testAttributes: {}, testSkills: [], immunityMinutes: 0, noRepeat: true },
  };
}

/** What freeing a creature from a spray costs and the save of the one who does it (Säuredusche). */
function washData(system, actor, entry, dcBonus, overcharge) {
  const save = system.savingThrows?.[entry.repeatSaveIndex];
  return {
    apCost: entry.washApCost,
    save: save ? {
      label: save.label || game.i18n.format('SKSK.Spell.SavingThrow.Numbered', { number: entry.repeatSaveIndex + 1 }),
      testAttributes: save.testAttributes, testSkills: save.testSkills, contestBonus: null,
      dc: computeSavingThrowValue(save, actor, 0, (dcBonus[entry.repeatSaveIndex] ?? 0) + overcharge, system),
    } : null,
  };
}

/** The button attribute that carries after-effects (empty without any). */
export function ongoingAttribute(payloads) {
  return payloads?.length ? ` data-ongoing="${encodeURIComponent(JSON.stringify(payloads))}"` : '';
}

/** @param {string|undefined} text */
export function parseOngoingAttribute(text) {
  if (!text) return [];
  try {
    return JSON.parse(decodeURIComponent(text));
  } catch (error) {
    return [];
  }
}

/** Put one after-effect on a creature. Returns the chat line. */
export async function applyOngoing(defender, data) {
  if (!defender.isOwner) {
    if (requestGmAction('applyOngoing', { defenderUuid: defender.uuid, data })) return line(format('Requested', { name: escape(data.name) }));
    return line(game.i18n.localize('SKSK.AttackRoll.NoPermissionToApply'));
  }
  const name = data.label ? `${data.name}: ${data.label}` : data.name;
  if (data.mental && defender.system.mentalImmunity) return line(format('Immune', { name: escape(name), target: escape(defender.name) }));
  if ((data.timeMagic && isTimeImmune(defender)) || (data.ageYears && isTimeless(defender))) {
    return line(format('Immune', { name: escape(name), target: escape(defender.name) }));
  }
  if (data.needsBlood && isBloodless(defender)) return line(game.i18n.format('SKSK.Blood.NoEffect', { name: escape(defender.name) }));
  if (data.stormKey && data.casterUuid !== defender.uuid) {
    const taken = await stormShieldTakes(defender, data.stormKey);
    if (taken.swallowed) return taken.line;
  }
  if ((data.pain && isPainImmune(defender)) || (data.curse && isSpellImmune(defender, data.name))
    || (data.immuneElement && isElementImmune(defender, data.immuneElement))) {
    return line(format('Immune', { name: escape(name), target: escape(defender.name) }));
  }
  if (data.decay) data = { ...data, decay: { ...data.decay, since: game.time.worldTime } };
  if (!data.stackable) {
    const same = other => other && (data.group ? other.group === data.group : other.name === data.name && other.label === data.label);
    const old = defender.effects.filter(effect => same(getOngoing(effect)));
    if (old.length) await defender.deleteEmbeddedDocuments('ActiveEffect', old.map(effect => effect.id));
  }
  const changes = (data.changes ?? []).map(({ key, value }) => ({ key, type: 'add', value, phase: 'initial', priority: 20 }));
  const [created] = await defender.createEmbeddedDocuments('ActiveEffect', [{
    name, img: data.img, origin: data.spellUuid, flags: { sksk: { ongoing: data, ...(data.song ? { song: data.song } : {}) } },
    ...(data.seconds > 0 ? { duration: { value: data.seconds, units: 'seconds' } } : {}),
    ...(changes.length ? { system: { changes } } : {}),
  }]);
  if (changes.length) await breakBlockedConcentration(defender);
  if (data.wash && created) await raiseOvercharge(defender, data.spellUuid);
  // What other modules make of it (Dunkle Verbindung) may add to the message.
  const added = [];
  if (created) await sendSpellEvent('ongoingApplied', { actor: defender, effect: created, data, lines: added });
  if (added.length) return line(format('Applied', { name: escape(name), target: escape(defender.name), length: data.remaining === null ? format('Unlimited', {}) : format('Rounds', { rounds: data.remaining }) })) + added.join('');
  if (data.dispelMana && created) {
    return line(format('Applied', { name: escape(name), target: escape(defender.name), length: data.remaining === null ? format('Unlimited', {}) : format('Rounds', { rounds: data.remaining }) })) + renderDouseButton(created, data.dispelMana);
  }
  if (data.curse && created) return line(format('Applied', { name: escape(name), target: escape(defender.name), length: data.remaining === null ? format('Unlimited', {}) : format('Rounds', { rounds: data.remaining }) })) + curseButtons(defender, created);
  const length = data.remaining === null ? format('Unlimited', {}) : format('Rounds', { rounds: data.remaining });
  return line(format('Applied', { name: escape(name), target: escape(defender.name), length })) + (data.coolable && created ? renderCoolButton(created) : '');
}
registerGmRelayAction('applyOngoing', async ({ defenderUuid, data }) => {
  const defender = await fromUuid(defenderUuid);
  if (defender) await applyOngoing(defender, data);
});

/** A stronger Überladung on a creature already hit raises what is on it, too; the highest one counts. */
async function raiseOvercharge(actor, spellUuid) {
  const effects = actor.effects.filter(effect => getOngoing(effect)?.spellUuid === spellUuid && getOngoing(effect).wash);
  const best = effects.map(getOngoing).reduce((top, data) => ((data.overcharge ?? 0) > (top.overcharge ?? 0) ? data : top));
  for (const effect of effects) {
    if ((getOngoing(effect).overcharge ?? 0) < (best.overcharge ?? 0)) {
      await effect.update({ 'flags.sksk.ongoing.entries': best.entries, 'flags.sksk.ongoing.overcharge': best.overcharge });
    }
  }
}

/** Put on every after-effect of this trigger (and saving throw). Returns the chat lines. */
export async function applyOngoingGroup(payloads, trigger, savingThrowIndex, defender) {
  let html = '';
  for (const payload of payloads ?? []) {
    if (payload.trigger !== trigger || (trigger === 'save' && payload.savingThrowIndex !== savingThrowIndex)) continue;
    html += await applyOngoing(defender, payload.data);
  }
  return html;
}

/** The bonus of the creature's best tested attribute or skill. */
function bestSaveBonus(actor, save) {
  const values = Object.entries(save.testAttributes ?? {}).filter(([, on]) => on).map(([key]) => actor.system.attributes?.[key]?.mod ?? 0);
  values.push(...(save.testSkills ?? []).map(skill => getActorSkillLevel(actor, skill)));
  return values.length ? Math.max(...values) : 0;
}

/** The DC of one repeated save: the cast's, or the caster's new roll of a contest. */
async function repeatDc(save) {
  if (save.contestBonus === null || save.contestBonus === undefined) return save.dc;
  return (await new Roll(`1d20 + ${save.contestBonus}`).evaluate()).total;
}

/** A save with its own DC for blinded creatures (Splittersturm). */
const saveFor = (actor, save) => (save.blindDc && actor.statuses.has('blind') ? { ...save, dc: save.blindDc } : save);

/** What a repeated save tests, for the Vorteil/Nachteil keys. */
function saveOptions(actor, data) {
  return {
    testAttributes: data.save.testAttributes, testSkills: data.save.testSkills, statuses: data.saveStatuses ?? [],
    damageTypes: (data.entries ?? []).map(entry => entry.damageType),
    fromSpell: true, spellName: data.name, getSkillLevel: skill => getActorSkillLevel(actor, skill),
  };
}

/** The mode of a repeated save nobody chooses one for. */
function autoSaveMode(actor, data) {
  return automaticRollMode(actor, saveScore(actor, saveOptions(actor, data)));
}

/** A repeated saving throw with its chat output; mode null = automatic. */
export async function rollRepeatSave(actor, data, mode = null) {
  // "special": a repeated save is not a new spell seen (Zauber-Gedächtnis).
  const stub = { type: 'spell', name: data.name, actor: null, system: { spellType: 'systemless', systemlessCategory: 'special', damages: [], attackRoll: {} } };
  const save = saveFor(actor, data.save);
  const result = await resolveAndRollSavingThrow(actor, stub, save, 0, 0, mode ?? autoSaveMode(actor, data), false, await repeatDc(save));
  return {
    success: result.success,
    html: `${line(`${escape(result.saveLabel)} (${escape(result.best.label)}) ${game.i18n.localize('SKSK.Spell.Roll.Vs')} DC ${result.dc}: ${result.outcome}`)}${await result.roll.render()}${result.luckHTML}`,
  };
}

/** The same save without chat output or triggers, for the many ticks of a time jump. */
function quickSave(actor, data) {
  const d20 = () => Math.ceil(CONFIG.Dice.randomUniform() * 20);
  const mode = autoSaveMode(actor, data);
  const natural = mode === 'advantage' ? Math.max(d20(), d20()) : mode === 'disadvantage' ? Math.min(d20(), d20()) : d20();
  const save = saveFor(actor, data.save);
  const dc = save.contestBonus === null || save.contestBonus === undefined ? save.dc : d20() + save.contestBonus;
  if (natural === 20) return true;
  if (natural === 1) return false;
  return natural + bestSaveBonus(actor, save) + (actor.system.saveBonusVsMagic ?? 0) + (actor.system.saveBonusAll ?? 0) >= dc;
}

/** The text of a save button on the turn-start card. */
function saveButtonLabel(data, apCost = 0) {
  const { label, dc, contestBonus } = data.save;
  const key = contestBonus === null || contestBonus === undefined ? 'SaveButton' : 'SaveButtonContest';
  return `${format(key, { save: escape(label), dc })}${apCost ? ` – ${apCost} AP` : ''}`;
}

/**
 * Roll what one tick deals.
 * @return {Promise<{entries: Array<object>, rolls: Roll[]}>}
 */
async function rollTick(data, success, outside = false) {
  const entries = [];
  const rolls = [];
  for (const entry of data.entries) {
    const share = outcomeShare(entry.onSave, success);
    if (!share) continue;
    const roll = await new Roll(outside && data.outsideFormula ? data.outsideFormula : entry.formula).evaluate({ maximize: !!entry.maximize });
    rolls.push(roll);
    let amount = Math.ceil(Math.floor(roll.total * (entry.factor ?? 1)) * share);
    // Pein: weaker with every period that passed, never below its minimum.
    if (data.decay?.reduction && amount > 0) amount = Math.max(data.decay.min, amount - data.decay.reduction);
    if (amount <= 0) continue;
    const { damageType, ignoresBarrier, school, negativeLifeShare, manaShare, barrier, undeadHeal, pain, livingOnly, pureHeal, undeadDouble } = entry;
    const type = damageType === SPELL_BARRIER ? 'barrier' : damageType === SPELL_MANA_RESTORE ? 'manaRestore'
      : damageType === SPELL_MANA_LOSS ? 'manaLoss' : damageType;
    const healDie = (type === 'life' || pureHeal) ? roll.dice[0]?.faces : null;
    entries.push({
      damageType: type, amount, ...(healDie ? { healDie } : {}),
      ...(ignoresBarrier ? { ignoresBarrier } : {}), ...(school ? { school } : {}), ...(barrier ? { barrier } : {}),
      ...(negativeLifeShare ? { negativeLifeShare } : {}), ...(manaShare ? { manaShare } : {}),
      ...(data.drainToCaster ? { drainPercent: 100, drainMana: true } : {}),
      ...(undeadHeal ? { undeadHeal } : {}), ...(pain ? { pain } : {}), ...(livingOnly ? { livingOnly } : {}),
      ...(pureHeal ? { pureHeal } : {}), ...(undeadDouble ? { undeadDouble } : {}),
    });
  }
  return { entries, rolls };
}

/** The flat magic damage reduction of the creature comes off every tick. */
function reduceByMagic(actor, entries) {
  let budget = computeMagicDamageReduction(actor);
  return entries.map(entry => {
    if (NO_REDUCTION.includes(entry.damageType) || entry.pureHeal || budget <= 0) return entry;
    const used = Math.min(budget, entry.amount);
    budget -= used;
    return { ...entry, amount: entry.amount - used };
  }).filter(entry => entry.amount > 0);
}

async function applyEntries(actor, data, entries) {
  if (!entries.length) return [];
  const caster = data.casterUuid ? await fromUuid(data.casterUuid) : null;
  const { lines } = await applyResolvedDamageEntries(actor, caster, entries, null, null, 0, { noSpecials: true, noMitigation: true, attackKind: 'spell' });
  return lines.filter(Boolean);
}

async function giveStatuses(actor, data, times, key = '') {
  const lines = [];
  for (const { statusId, stacks } of data.statuses ?? []) {
    const total = Math.min(99, stacks * times);
    if (total <= 0) continue;
    if (statusId === 'wound') {
      lines.push(await applyWounds(actor, total));
      continue;
    }
    if (statusId === 'cauterization') {
      lines.push(await cauterize(actor, { key, wounds: total }));
      continue;
    }
    if (isStatusBlocked(actor, statusId)) continue;
    await increaseStatusStacks(actor, statusId, total);
    const name = getStatusEffectDefinitions().find(def => def.id === statusId)?.name ?? statusId;
    lines.push(line(`${game.i18n.format('SKSK.Spell.StatusEffectApplied', { name, target: actor.name })}${total > 1 ? ` (×${total})` : ''}`));
  }
  return lines;
}

/** Whether the caster of a bound after-effect can no longer hold it. */
async function casterIsDown(data) {
  if (!data.casterBound) return false;
  const caster = data.casterUuid ? await fromUuid(data.casterUuid) : null;
  return !caster || isDown(caster);
}

const isDown = actor => (actor.system.life?.value ?? 0) <= 0 || actor.statuses.has('unconscious') || actor.statuses.has('dead');

/**
 * End an after-effect, together with what its spell put on the creature if it says so; one that ran out may leave a
 * status behind. Returns the further chat lines.
 */
export async function endOngoing(actor, effect, data, { expired = false } = {}) {
  await effect.delete();
  if (data.sunk > 0) await moveDown(actor, -data.sunk);
  if (data.saveMana) await endCasterEffects(data);
  const lines = expired && data.expireStatusId ? await giveStatuses(actor, { statuses: [{ statusId: data.expireStatusId, stacks: 1 }] }, 1) : [];
  // Heated armour: the next, weaker phase.
  if (expired && data.next) lines.push(await applyOngoing(actor, data.next));
  if (!data.endsEffects) return lines;
  for (const statusId of data.endStatuses ?? []) {
    if (getStatusStacks(actor, statusId) > 0) await setStatusStacks(actor, statusId, 0);
  }
  const spellEffects = actor.effects.filter(other => other.origin === data.spellUuid && !getOngoing(other));
  if (spellEffects.length) await actor.deleteEmbeddedDocuments('ActiveEffect', spellEffects.map(other => other.id));
  return lines;
}

/** Damage and statuses of one tick, by the outcome of its save (null: it has none). */
async function dealTick(actor, data, success) {
  // Sturmschild: nothing of the tick reaches the wearer.
  if (data.stormKey && data.casterUuid !== actor.uuid) {
    const taken = await stormShieldTakes(actor, data.stormKey);
    if (taken.swallowed) return [taken.line];
  }
  const rolled = await rollTick(data, success);
  const { rolls } = rolled;
  // Hitzeresistenz and the like take a point off per level (Fackellicht).
  const resisted = data.resistSkill ? Math.max(0, getActorSkillLevel(actor, data.resistSkill)) : 0;
  const key = `${data.spellUuid}|${foundry.utils.randomID()}`;
  const entries = rolled.entries.map(entry => ({
    ...entry, amount: Math.max(0, entry.amount - resisted), ...(['fire', 'acid'].includes(entry.damageType) ? { fireKey: key } : {}),
  })).filter(entry => entry.amount > 0);
  const lines = [];
  for (const roll of rolls) lines.push(await roll.render());
  if (data.maxLifeDrain) lines.push(...await drainMaxLife(actor, data, reduceByMagic(actor, entries)));
  else lines.push(...await applyEntries(actor, data, reduceByMagic(actor, entries)));
  if (success !== true) {
    lines.push(...await holdingStatuses(actor, data, key));
    lines.push(...await failedSave(actor, data, success));
    lines.push(...await pullCreature(actor, data));
    if (success === false) lines.push(...await stopCreature(actor, data.areaStop));
  } else if (data.hold) lines.push(...await releaseHeld(actor, data.areaGroup));
  if (data.follow && success === false) {
    lines.push(await offerPendingSave(actor, 'followSave', { name: data.name, data }, { label: saveButtonLabel({ ...data, save: data.follow.save }) }));
  }
  if (data.burrow && getStatusStacks(actor, data.burrow.whenStatus) > 0) {
    lines.push(await offerPendingSave(actor, 'burrow', { name: data.name, data }, { label: saveButtonLabel({ ...data, save: data.burrow.save }) }));
  }
  return lines;
}

/** Damage that also takes maximum Life: it adds up on the curse it comes from. */
async function drainMaxLife(actor, data, entries) {
  if (!entries.length) return [];
  const caster = data.casterUuid ? await fromUuid(data.casterUuid) : null;
  const { lines, damageDealt } = await applyResolvedDamageEntries(actor, caster, entries, null, null, 0, { noSpecials: true, noMitigation: true, attackKind: 'spell' });
  const result = lines.filter(Boolean);
  const effect = actor.effects.find(other => getOngoing(other)?.maxLifeDrain && getOngoing(other).spellUuid === data.spellUuid);
  if (!effect || !(damageDealt > 0)) return result;
  const total = (getOngoing(effect).maxLifeTaken ?? 0) + damageDealt;
  const changes = [{ key: 'system.life.bonus', value: String(-total) }];
  await effect.update({ 'flags.sksk.ongoing.maxLifeTaken': total, 'flags.sksk.ongoing.changes': changes, 'system.changes': changes.map(change => ({ ...change, type: 'add', phase: 'initial', priority: 20 })) });
  result.push(line(game.i18n.format('SKSK.Demon.MaxLifeTaken', { name: escape(actor.name), amount: damageDealt, total })));
  if ((actor.system.life?.max ?? 1) <= 0) result.push(line(`<strong>${game.i18n.format('SKSK.Demon.Reborn', { name: escape(actor.name) })}</strong>`));
  return result;
}

// Wurm: the projection works its way into the severely poisoned creature.
registerPendingSaveKind('burrow', {
  suggest: (actor, { data }) => recommendSaveMode(actor, saveOptions(actor, { ...data, save: data.burrow.save })),
  resolve: async (actor, { name, data }, mode) => {
    const save = await rollRepeatSave(actor, { ...data, save: data.burrow.save }, mode);
    const lines = [tickHeading(name, actor), save.html];
    const effects = actor.effects.filter(effect => getOngoing(effect)?.spellUuid === data.spellUuid && getOngoing(effect).burrow);
    if (!save.success && effects.length) {
      if (data.burrow.cure) await setStatusStacks(actor, data.burrow.cure, 0);
      for (const effect of effects) await effect.delete();
      if (data.whileStatus) await setStatusStacks(actor, data.whileStatus, 0);
      lines.push(line(game.i18n.format('SKSK.Demon.Burrowed', { name: escape(actor.name) })));
      if (data.burrow.next) lines.push(await applyOngoing(actor, data.burrow.next));
    }
    return { html: lines.join(''), done: true };
  },
});

// The second save after a failed one: its failure stacks statuses and brings the damage back at the next turn.
registerPendingSaveKind('followSave', {
  suggest: (actor, { data }) => recommendSaveMode(actor, saveOptions(actor, { ...data, save: data.follow.save })),
  resolve: async (actor, { name, data }, mode) => {
    const save = await rollRepeatSave(actor, { ...data, save: data.follow.save }, mode);
    const lines = [tickHeading(name, actor), save.html];
    if (!save.success) {
      const { status, stacks, repeat } = data.follow;
      if (status && stacks > 0) lines.push(...await giveStatuses(actor, { statuses: [{ statusId: status, stacks }] }, 1));
      if (repeat) {
        const { follow, traits, areaStop, areaPull, areaGroup, ...rest } = data;
        lines.push(await applyOngoing(actor, {
          ...rest, label: format('Again', {}), save: null, repeatSave: 'none', statuses: [], timing: 'turnStart', remaining: 1,
          stackable: true, onEnter: false, changes: [], casterBound: false, concentration: false,
        }));
      }
    }
    return { html: lines.join(''), done: true };
  },
});

/** The statuses of a tick; those of a holding area do not pile up and are noted, a restraint gets its escape DC. */
async function holdingStatuses(actor, data, key) {
  const had = new Set((data.statuses ?? []).map(status => status.statusId).filter(id => getStatusStacks(actor, id) > 0));
  const given = data.hold ? { ...data, statuses: (data.statuses ?? []).filter(status => !had.has(status.statusId)) } : data;
  const lines = await giveStatuses(actor, given, 1, key);
  for (const { statusId } of given.statuses ?? []) {
    if (had.has(statusId) || !(getStatusStacks(actor, statusId) > 0)) continue;
    if (statusId === 'restrained' && data.escape?.dc > 0) {
      await setRestrainedConfig(actor, { dc: data.escape.dc, timing: data.escape.apCost > 0 ? 'apCost' : 'start', apCost: data.escape.apCost });
    }
    if (data.hold && data.areaGroup) await getStatusEffect(actor, statusId)?.setFlag('sksk', 'heldBy', data.areaGroup);
  }
  return lines;
}

/** A failed save: the spell's item effect on the creature (Wasserwand: slowed) and its note. */
async function failedSave(actor, data, success) {
  // A holding area without a save of its own puts its effect on everyone in it (Dämonische Domäne).
  if (success !== false && !(data.hold && !data.save)) return [];
  const lines = data.failNote ? [line(escape(data.failNote))] : [];
  if (!data.failEffectId) return lines;
  const spell = await fromUuid(data.spellUuid);
  const effect = spell?.effects.get(data.failEffectId);
  if (!effect) return lines;
  const source = effect.toObject();
  delete source._id;
  source.origin = data.spellUuid;
  source.transfer = false;
  if (data.hold && data.areaGroup) source.flags = foundry.utils.mergeObject(source.flags ?? {}, { sksk: { heldBy: data.areaGroup } });
  const old = actor.effects.filter(other => other.origin === data.spellUuid && other.name === source.name).map(other => other.id);
  if (old.length) await actor.deleteEmbeddedDocuments('ActiveEffect', old);
  await actor.createEmbeddedDocuments('ActiveEffect', [source]);
  lines.push(line(game.i18n.format('SKSK.Spell.EffectApplied', { name: escape(source.name), target: escape(actor.name) })));
  return lines;
}

/** A pull towards the middle of the area (Flutsturm, Reißende Ströme): the token is moved there. */
async function pullCreature(actor, data) {
  const pull = data.areaPull;
  if (!(data.pull > 0) || !pull) return [];
  const scene = game.scenes.get(pull.sceneId);
  const token = scene?.tokens.get(pull.tokenId);
  if (!token) return [];
  const scale = scene.grid.size / (scene.grid.distance * metresPerUnit(scene.grid.units));
  const { dx, dy } = pullOffset(tokenCentre(token), pull, data.pull * scale);
  if (!dx && !dy) return [];
  await token.update({ x: Math.round(token._source.x + dx), y: Math.round(token._source.y + dy) });
  return [line(game.i18n.format('SKSK.Water.Pulled', { name: escape(actor.name), metres: Math.round(Math.hypot(dx, dy) / scale * 10) / 10 }))];
}

/** Dornenwand: the movement ends where it met the wall. */
async function stopCreature(actor, stop) {
  if (!stop) return [];
  const token = game.scenes.get(stop.sceneId)?.tokens.get(stop.tokenId);
  if (!token) return [];
  const centre = tokenCentre(token);
  await token.update({ x: Math.round(token._source.x + stop.x - centre.x), y: Math.round(token._source.y + stop.y - centre.y) }, { skskCarried: true });
  return [line(game.i18n.format('SKSK.Nature.Stopped', { name: escape(actor.name) }))];
}

/** What an area holds on a creature goes (it left, the area went, or it passed the save). */
export async function releaseHeld(actor, group) {
  if (!group) return [];
  const held = actor.effects.filter(effect => effect.getFlag('sksk', 'heldBy') === group);
  if (!held.length) return [];
  const names = held.map(effect => effect.name).join(', ');
  await actor.deleteEmbeddedDocuments('ActiveEffect', held.map(effect => effect.id));
  return [line(game.i18n.format('SKSK.Water.Released', { name: escape(actor.name), effects: escape(names) }))];
}

/**
 * Puppenspieler: the Mana for one repeated save. Without enough of it the spell ends.
 * @return {Promise<{ended: boolean, lines: string[]}>}
 */
async function paySaveMana(actor, effect, data) {
  if (!data.saveMana) return { ended: false, lines: [] };
  const caster = data.casterUuid ? await fromUuid(data.casterUuid) : null;
  const cost = Math.max(0, actor.system.magicResistance ?? 0);
  if (!caster || caster.system.mana.value < cost) {
    const lines = [line(game.i18n.format('SKSK.Water.NoSaveMana', { caster: escape(caster?.name ?? '?'), name: escape(effect.name) }))];
    lines.push(...await endOngoing(actor, effect, data));
    return { ended: true, lines };
  }
  if (caster.isOwner) await caster.update({ 'system.mana.value': caster.system.mana.value - cost });
  else requestGmAction('paySaveMana', { casterUuid: caster.uuid, cost });
  return { ended: false, lines: [line(game.i18n.format('SKSK.Water.SaveMana', { caster: escape(caster.name), mana: cost }))] };
}
registerGmRelayAction('paySaveMana', async ({ casterUuid, cost }) => {
  const caster = await fromUuid(casterUuid);
  if (caster) await caster.update({ 'system.mana.value': Math.max(0, caster.system.mana.value - cost) });
});

/** Puppenspieler over: the caster's own effects of the spell go as well. */
async function endCasterEffects(data) {
  const caster = data.casterUuid ? await fromUuid(data.casterUuid) : null;
  if (!caster) return;
  if (!caster.isOwner) return void requestGmAction('endPuppet', { casterUuid: data.casterUuid, spellUuid: data.spellUuid });
  const own = caster.effects.filter(effect => effect.origin === data.spellUuid && !getOngoing(effect)).map(effect => effect.id);
  if (own.length) await caster.deleteEmbeddedDocuments('ActiveEffect', own);
}
registerGmRelayAction('endPuppet', ({ casterUuid, spellUuid }) => endCasterEffects({ casterUuid, spellUuid }));

const tickHeading = (name, actor) => line(`<strong>${format('Tick', { name: escape(name), target: escape(actor.name) })}</strong>`);
const endedLine = (name, actor) => line(format('Ended', { name: escape(name), target: escape(actor.name) }));

/**
 * What the outcome of the ending save does: it ends the after-effect, unless the spell counts its saves (Fleisch zu
 * Stein): then enough passed ones free the creature, enough failed ones give it the status.
 * @return {Promise<{ended: boolean, lines: string[]}>}
 */
export async function concludeEndSave(actor, effect, data, success) {
  if (!data.tally) return { ended: success, lines: [] };
  const counted = tallySave(data.tally, success);
  await effect.update({ 'flags.sksk.ongoing.tally.passed': counted.passed, 'flags.sksk.ongoing.tally.failed': counted.failed });
  const lines = [line(format('Tally', { name: escape(effect.name), passed: counted.passed, failed: counted.failed, need: data.tally.need }))];
  if (counted.result === 'lost' && data.tally.status) {
    lines.push(...await giveStatuses(actor, { statuses: [{ statusId: data.tally.status, stacks: 1 }] }, 1));
    // The stone stays; only the after-effect ends.
    await effect.update({ 'flags.sksk.ongoing.endsEffects': false });
    data.endsEffects = false;
  }
  return { ended: counted.result !== 'open', lines };
}

/** Höllengreifer: lower the creature's token by so many metres (negative: back up). */
async function moveDown(actor, metres) {
  const token = canvas.scene?.tokens.find(other => other.actor?.uuid === actor.uuid);
  if (token?.isOwner) await token.update({ elevation: (token.elevation ?? 0) - metres });
}

/**
 * One after-effect at one moment of a turn; returns the lines of the turn card (empty: nothing happened). A save due at
 * the start of the own turn (or bought with AP) is offered as a button, every other one is rolled here.
 */
async function tickEffect(actor, effect, phase) {
  const data = foundry.utils.deepClone(getOngoing(effect));
  const ownTurnStart = phase === 'turnStart';
  const damageNow = data.timing === phase;
  // One button for all sprays of one spell on the creature, whatever else the turn brings.
  const washable = ownTurnStart && data.wash && actor.effects.find(other => getOngoing(other)?.spellUuid === data.spellUuid)?.id === effect.id
    ? [await offerPendingSave(actor, 'washOff', { spellUuid: data.spellUuid, name: data.name }, {
      label: format('WashButton', { name: escape(data.name), ap: data.wash.apCost }), apCost: data.wash.apCost, group: `wash-${data.spellUuid}`,
    })] : [];
  const bought = data.saveTiming === 'ap';
  const endSaveNow = data.repeatSave === 'end' && (bought ? ownTurnStart : (data.saveTiming || data.timing) === phase);
  // Wurm: nothing more once the creature got free.
  if (data.whileStatus && (damageNow || endSaveNow) && !(getStatusStacks(actor, data.whileStatus) > 0)) {
    await endOngoing(actor, effect, data);
    return [endedLine(effect.name, actor)];
  }
  // Höllengreifer: pulled further down at the end of every turn.
  if (phase === 'turnEnd' && data.sink > 0) {
    const sunk = (data.sunk ?? 0) + data.sink;
    await moveDown(actor, data.sink);
    await effect.update({ 'flags.sksk.ongoing.sunk': sunk });
    return [line(game.i18n.format('SKSK.Demon.Sunk', { name: escape(actor.name), metres: sunk }))];
  }
  if (!damageNow && !endSaveNow) return washable;
  const decayed = ownTurnStart ? await applyDecay(actor, effect, data) : [];
  // A curse that only changes values does nothing at a turn.
  if (!endSaveNow && !data.entries.length && !data.statuses?.length && data.remaining === null) return decayed;
  if (await casterIsDown(data)) {
    await endOngoing(actor, effect, data);
    return [endedLine(effect.name, actor)];
  }
  // A mere enhancement (no damage, no statuses, no save) only counts down until it runs out.
  if (!endSaveNow && !data.entries.length && !data.statuses?.length && data.remaining !== null && data.remaining > 1) {
    await effect.update({ 'flags.sksk.ongoing.remaining': data.remaining - 1 });
    return [];
  }

  const lines = [tickHeading(effect.name, actor), ...decayed, ...washable];
  const pending = { effectId: effect.id, name: effect.name, data };
  let waiting = false;
  let passed = false;
  if (damageNow) {
    if (data.remaining !== null) data.remaining -= 1;
    if (data.repeatSave === 'each' && ownTurnStart) {
      lines.push(await offerPendingSave(actor, 'ongoingTick', pending, { label: saveButtonLabel(data) }));
      waiting = true;
    } else {
      let success = null;
      if (data.repeatSave === 'each') {
        const save = await rollRepeatSave(actor, data);
        success = save.success;
        lines.push(save.html);
      }
      passed = success === true && !!data.endOnSuccess;
      lines.push(...await dealTick(actor, data, success));
    }
  }
  const expired = data.remaining !== null && data.remaining <= 0;
  let ended = (expired && !waiting) || passed;
  if (endSaveNow && !expired) {
    if (ownTurnStart) {
      const apCost = bought ? data.saveApCost : 0;
      lines.push(await offerPendingSave(actor, 'ongoingEnd', pending, { label: saveButtonLabel(data, apCost), apCost }));
    } else {
      const paid = await paySaveMana(actor, effect, data);
      lines.push(...paid.lines);
      if (paid.ended) return lines;
      const save = await rollRepeatSave(actor, data);
      lines.push(save.html);
      const concluded = await concludeEndSave(actor, effect, data, save.success);
      lines.push(...concluded.lines);
      ended = concluded.ended;
      // Gift der Lähmung: what a failed save at the end of the turn brings back.
      if (!save.success && data.failStatuses) lines.push(...await giveStatuses(actor, { statuses: data.failStatuses }, 1));
    }
  }
  if (damageNow) await effect.update({ 'flags.sksk.ongoing.remaining': data.remaining });
  if (ended) lines.push(endedLine(effect.name, actor), ...await endOngoing(actor, effect, data, { expired }));
  return lines;
}

// The save that decides a tick: it is dealt once it is rolled.
registerPendingSaveKind('ongoingTick', {
  suggest: (actor, { data }) => recommendSaveMode(actor, saveOptions(actor, data)),
  resolve: async (actor, { effectId, name, data }, mode) => {
    const save = await rollRepeatSave(actor, data, mode);
    const lines = [tickHeading(name, actor), save.html, ...await dealTick(actor, data, save.success)];
    const effect = actor.effects.get(effectId);
    const passed = !!data.endOnSuccess && save.success;
    if (effect && (passed || (data.remaining !== null && data.remaining <= 0))) {
      lines.push(endedLine(name, actor), ...await endOngoing(actor, effect, data, { expired: !passed }));
    }
    return { html: lines.join(''), done: true };
  },
});

const washEffects = (actor, spellUuid) => actor.effects.filter(effect => getOngoing(effect)?.spellUuid === spellUuid && getOngoing(effect).wash);

/**
 * Säuredusche: a sprayed creature frees itself or another sprayed one with water. A failed save gives the helper the
 * same damage once more and a cauterized Wound.
 */
registerPendingSaveKind('washOff', {
  suggest: (actor, { spellUuid }) => {
    const data = getOngoing(washEffects(actor, spellUuid)[0] ?? { getFlag: () => null });
    return data?.wash?.save ? recommendSaveMode(actor, saveOptions(actor, { ...data, save: data.wash.save })) : null;
  },
  resolve: async (actor, { spellUuid, name }, mode) => {
    const targeted = [...(game.user.targets ?? [])].map(token => token.actor).find(other => other && washEffects(other, spellUuid).length);
    const target = targeted ?? actor;
    const effects = washEffects(target, spellUuid);
    if (!effects.length) return { html: line(format('WashNothing', { name: escape(target.name), spell: escape(name) })), done: true };
    const data = getOngoing(effects[0]);
    const water = await chooseWashWater(actor, name);
    if (!water) {
      // Nothing done: the AP come back.
      if (game.combat?.started) await actor.update({ 'system.actionPoints.value': actor.system.actionPoints.value + data.wash.apCost });
      return { html: '', done: false };
    }
    const lines = [tickHeading(effects[0].name, actor), line(water)];
    const save = data.wash.save ? await rollRepeatSave(actor, { ...data, save: data.wash.save }, mode) : { success: true, html: '' };
    lines.push(save.html);
    if (save.success) {
      if (target.isOwner) await endWashed(target, spellUuid);
      else requestGmAction('endWashed', { actorUuid: target.uuid, spellUuid });
      lines.push(line(format('Washed', { name: escape(target.name), spell: escape(name) })));
    } else {
      const rolls = [];
      const entries = [];
      for (const effect of effects) {
        const rolled = await rollTick(getOngoing(effect), false);
        rolls.push(...rolled.rolls);
        entries.push(...rolled.entries);
      }
      const key = `${spellUuid}|${foundry.utils.randomID()}`;
      for (const roll of rolls) lines.push(await roll.render());
      lines.push(...await applyEntries(actor, data, reduceByMagic(actor, entries.map(entry => ({ ...entry, fireKey: key })))));
      lines.push(await cauterize(actor, { key, wounds: 1 }));
    }
    return { html: lines.filter(Boolean).join(''), done: save.success };
  },
});

async function endWashed(actor, spellUuid) {
  await actor.deleteEmbeddedDocuments('ActiveEffect', washEffects(actor, spellUuid).map(effect => effect.id));
}
registerGmRelayAction('endWashed', async ({ actorUuid, spellUuid }) => {
  const actor = await fromUuid(actorUuid);
  if (actor) await endWashed(actor, spellUuid);
});

// The save that ends the after-effect.
registerPendingSaveKind('ongoingEnd', {
  suggest: (actor, { data }) => recommendSaveMode(actor, saveOptions(actor, data)),
  resolve: async (actor, { effectId, name, data }, mode) => {
    const effect = actor.effects.get(effectId);
    if (!effect) return { html: '', done: true };
    const current = foundry.utils.deepClone(getOngoing(effect)) ?? data;
    const paid = await paySaveMana(actor, effect, current);
    if (paid.ended) return { html: [tickHeading(name, actor), ...paid.lines].join(''), done: true };
    const save = await rollRepeatSave(actor, current, mode);
    const lines = [tickHeading(name, actor), ...paid.lines, save.html];
    const concluded = await concludeEndSave(actor, effect, current, save.success);
    lines.push(...concluded.lines);
    if (concluded.ended) lines.push(endedLine(name, actor), ...await endOngoing(actor, effect, current));
    return { html: lines.join(''), done: concluded.ended };
  },
});

/**
 * Everything that ticks at this moment of a creature's turn: its own after-effects and, at the start of its turn, those
 * it cast on others with "start of the caster's turn".
 * @param {Actor} actor
 * @param {"turnStart"|"turnEnd"} phase
 * @param {Combat|null} [combat]
 * @return {Promise<string[]>}   One HTML section per after-effect.
 */
export async function handleOngoingTurn(actor, phase, combat = game.combat) {
  const sections = [];
  const run = async (target, moment, filter = () => true) => {
    for (const effect of target.effects.filter(effect => getOngoing(effect) && filter(getOngoing(effect)))) {
      const lines = await tickEffect(target, effect, moment);
      if (lines.length) sections.push(lines.join(''));
    }
  };
  await run(actor, phase);
  if (phase !== 'turnStart') return sections;
  const others = new Map((combat?.combatants ?? []).filter(c => c.actor).map(c => [c.actor.uuid, c.actor]));
  for (const target of others.values()) {
    await run(target, 'casterTurnStart', data => data.timing === 'casterTurnStart' && data.casterUuid === actor.uuid);
  }
  return sections;
}

/**
 * One tick of the after-effect that lies in a spell's area, for a creature standing in it (helpers/spellArea.mjs). A
 * save that would end it only spares the creature this tick.
 * @param {object} [options]
 * @param {boolean} [options.offer=false]   The creature's turn starts: it rolls the save from the card.
 * @return {Promise<string>}   The section of the turn card.
 */
export async function tickAreaPayload(actor, data, name, { offer = false } = {}) {
  if (data.mental && actor.system.mentalImmunity) return '';
  const lines = [tickHeading(name, actor)];
  // Breathing or holding the breath is the creature's own choice (Atmosphärenbruch); nobody choosing means holding it.
  if (data.choice === 'breathe') {
    if (!offer) return '';
    const group = foundry.utils.randomID();
    for (const breathe of [true, false]) {
      lines.push(await offerPendingSave(actor, 'breathe', { name, data, breathe }, {
        label: format(breathe ? 'Breathe' : 'HoldBreath', { formula: data.entries.map(entry => entry.formula).join(' + ') }), group,
      }));
    }
    return lines.join('');
  }
  // Metal armour: no save, the damage lands.
  const forced = !!data.save && failsByMetal(actor, data.traits);
  if (data.save && offer && !forced) {
    lines.push(await offerPendingSave(actor, 'areaTick', { name, data }, { label: saveButtonLabel(data) }));
    return lines.join('');
  }
  let success = null;
  if (forced) {
    success = false;
    lines.push(line(game.i18n.format('SKSK.TargetTrait.MetalFails', { name: escape(actor.name) })));
  } else if (data.save) {
    const save = await rollRepeatSave(actor, data);
    success = save.success;
    lines.push(save.html);
  }
  lines.push(...await dealTick(actor, data, success));
  return lines.join('');
}

registerPendingSaveKind('breathe', {
  noMode: true,
  suggest: () => null,
  resolve: async (actor, { name, data, breathe }, mode) => {
    if (mode === null) return { html: '', done: true };
    const lines = breathe ? await dealTick(actor, data, null) : [line(format('HeldBreath', { target: escape(actor.name) }))];
    return { html: [tickHeading(name, actor), ...lines].join(''), done: true };
  },
});

registerPendingSaveKind('areaTick', {
  suggest: (actor, { data }) => recommendSaveMode(actor, saveOptions(actor, data)),
  resolve: async (actor, { name, data }, mode) => {
    const save = await rollRepeatSave(actor, data, mode);
    return { html: [tickHeading(name, actor), save.html, ...await dealTick(actor, data, save.success)].join(''), done: true };
  },
});

/** Every creature an after-effect can sit on: all world actors and the unlinked tokens of the active Scene. */
export function getActorsInPlay() {
  const actors = new Map(game.actors.map(actor => [actor.uuid, actor]));
  for (const token of canvas.scene?.tokens ?? []) {
    if (token.actor && !token.actorLink) actors.set(token.actor.uuid, token.actor);
  }
  return [...actors.values()];
}

/** A caster who lost Concentration: the after-effects bound to it end everywhere. */
export async function endConcentrationOngoing(caster, actors) {
  for (const actor of actors) {
    for (const effect of actor.effects.filter(effect => getOngoing(effect)?.concentration && getOngoing(effect).casterUuid === caster.uuid)) {
      await endOngoing(actor, effect, getOngoing(effect));
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        content: `<div class="sksk-chat-card sksk-action-card">${line(format('Ended', { name: escape(effect.name), target: escape(actor.name) }))}</div>`,
      });
    }
  }
}

/** A caster who went down: the after-effects bound to them end everywhere. */
async function endCasterBoundOngoing(caster) {
  for (const actor of getActorsInPlay()) {
    for (const effect of actor.effects.filter(effect => getOngoing(effect)?.casterBound && getOngoing(effect).casterUuid === caster.uuid)) {
      const name = effect.name;
      await endOngoing(actor, effect, getOngoing(effect));
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        content: `<div class="sksk-chat-card sksk-action-card">${endedLine(name, actor)}</div>`,
      });
    }
  }
}

/** Pulse heals and the like end as soon as their caster goes down (one client does it). */
export function registerCasterBoundHooks() {
  const check = actor => {
    if (actor && game.user === game.users.activeGM && isDown(actor)) endCasterBoundOngoing(actor);
  };
  Hooks.on('updateActor', (actor, changes) => {
    if (changes.system?.life?.value !== undefined) check(actor);
  });
  Hooks.on('createActiveEffect', effect => {
    if (effect.parent?.documentName === 'Actor' && (effect.statuses.has('unconscious') || effect.statuses.has('dead'))) check(effect.parent);
  });
}

function addToTotals(totals, entries) {
  for (const entry of entries) {
    const { amount, ...rest } = entry;
    const key = JSON.stringify(rest);
    totals.set(key, { ...rest, amount: (totals.get(key)?.amount ?? 0) + amount });
  }
}

/** Outside of Combat Pein hurts a character this often: every time segment of a Pause. */
const DECAY_OUTSIDE_MINUTES = 30;

/**
 * Pein outside of Combat: no turns pass for it, but a character still suffers its damage every 30 minutes - which can
 * kill. NPCs only get used to the pain.
 */
async function advanceDecay(actor, effect, data, seconds) {
  const lines = await applyDecay(actor, effect, data);
  if (actor.type !== 'character' || !data.entries.length) return lines;
  const plan = planElapsed({ seconds, pending: data.pendingSeconds, outsideMinutes: DECAY_OUTSIDE_MINUTES });
  await effect.update({ 'flags.sksk.ongoing.pendingSeconds': plan.pending });
  if (!plan.ticks || isDead(actor)) return lines;
  const totals = new Map();
  for (let tick = 0; tick < plan.ticks; tick++) {
    const { entries } = await rollTick(data, null);
    addToTotals(totals, reduceByMagic(actor, entries));
  }
  lines.push(line(`<strong>${format('Elapsed', { name: escape(effect.name), target: escape(actor.name), ticks: plan.ticks })}</strong>`));
  lines.push(...await applyEntries(actor, data, [...totals.values()]));
  return lines;
}

const isDead = actor => actor.system.life.value <= 0 && actor.system.negativeLife.value <= 0;

/**
 * A Pause without Calendaria: the time passes for Pein alone (with Calendaria the world time does it).
 * @param {Actor} actor
 * @param {number} seconds
 * @returns {Promise<string[]>}
 */
export async function advanceDecayByPause(actor, seconds) {
  const lines = [];
  for (const effect of actor.effects.filter(effect => getOngoing(effect)?.decay)) {
    lines.push(...await advanceEffect(actor, effect, seconds));
  }
  return lines;
}

/** All ticks of a passage of world time for one after-effect, applied in one go. Returns the lines. */
async function advanceEffect(actor, effect, seconds) {
  const data = foundry.utils.deepClone(getOngoing(effect));
  if (await casterIsDown(data)) {
    await endOngoing(actor, effect, data);
    return [line(format('Ended', { name: escape(effect.name), target: escape(actor.name) }))];
  }
  if (data.decay) return advanceDecay(actor, effect, data, seconds);
  // Siechender Fluch and the like only gnaw at characters outside Combat.
  if (data.outsideCharactersOnly && actor.type !== 'character') return [];
  // An after-effect that only changes values just runs out.
  if (!data.entries.length && !data.statuses?.length && data.remaining === null) return [];
  const plan = planElapsed({ seconds, pending: data.pendingSeconds, outsideMinutes: data.outsideMinutes, remaining: data.remaining });
  if (!data.entries.length && !data.statuses?.length && !plan.expired) {
    await effect.update({ 'flags.sksk.ongoing.pendingSeconds': plan.pending, 'flags.sksk.ongoing.remaining': plan.remaining });
    return [];
  }
  if (!plan.ticks && !plan.expired) {
    await effect.update({ 'flags.sksk.ongoing.pendingSeconds': plan.pending, 'flags.sksk.ongoing.remaining': plan.remaining });
    return [];
  }
  const totals = new Map();
  let ticks = 0;
  let statusTimes = 0;
  let ended = plan.expired;
  while (ticks < plan.ticks) {
    ticks += 1;
    const success = data.repeatSave === 'each' ? quickSave(actor, data) : null;
    const { entries } = await rollTick(data, success, data.outsideMinutes > 0);
    addToTotals(totals, reduceByMagic(actor, entries));
    if (success !== true) statusTimes += 1;
    if (success === true && data.endOnSuccess) {
      ended = true;
      break;
    }
    if (data.repeatSave === 'end' && quickSave(actor, data)) {
      ended = true;
      break;
    }
  }
  const lines = [line(`<strong>${format('Elapsed', { name: escape(effect.name), target: escape(actor.name), ticks })}</strong>`)];
  lines.push(...await applyEntries(actor, data, [...totals.values()]));
  lines.push(...await giveStatuses(actor, data, statusTimes));
  if (ended) {
    lines.push(endedLine(effect.name, actor), ...await endOngoing(actor, effect, data, { expired: true }));
  } else {
    await effect.update({ 'flags.sksk.ongoing.pendingSeconds': plan.pending, 'flags.sksk.ongoing.remaining': plan.remaining });
  }
  return lines;
}

/**
 * World time passed outside of Combat.
 * @param {number} seconds
 * @param {Actor[]} actors
 */
export async function advanceOngoingByTime(seconds, actors) {
  for (const actor of actors) {
    for (const effect of actor.effects.filter(effect => getOngoing(effect))) {
      const lines = await advanceEffect(actor, effect, seconds);
      if (!lines.length) continue;
      const owners = game.users.filter(user => !user.isGM && actor.testUserPermission(user, 'OWNER')).map(user => user.id);
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        content: `<div class="sksk-chat-card sksk-action-card">${lines.join('')}</div>`,
        whisper: [...ChatMessage.getWhisperRecipients('GM').map(user => user.id), ...owners],
      });
    }
  }
}
