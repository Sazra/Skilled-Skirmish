import { getActorSkillLevel, getSkillLevel } from './skills.mjs';

/**
 * The Religion (Patrone/Glaube) system's shared logic - resolving an
 * actor's (or a Glaubensklasse's) chosen Patron from the world's
 * "deities" setting (see helpers/settings.mjs, apps/deities-config.mjs),
 * and computing the roll/damage bonuses a Patron's favored skills/elements
 * grant. "Glaube" (the existing `faith` skill) is the governing stat for
 * every bonus here - there is no separate "Gunst" skill. The main Patron
 * uses the actor's own Glaube skill; every Zusatzpatron slot has its own
 * Gunst level (system.religion.extraFaith, points + pending gain per slot).
 */

/**
 * The world's full list of configured Deities.
 * @returns {object[]}
 */
export function getWorldDeities() {
  return game.settings.get('sksk', 'deities') ?? [];
}

/**
 * @param {string} id
 * @returns {object|null}
 */
export function getDeityById(id) {
  if (!id) return null;
  return getWorldDeities().find(d => d.id === id) ?? null;
}

/**
 * The kinds of deity choice an actor can have. "patron" (exactly one) and "extraPatron" give the Patron
 * bonuses below; "pactPartner" / "extraPactPartner" are the partners of a Paktgebundener (they give no
 * Patron bonuses, only their own abilities and Kampfstärke ratings). Slots for every kind but "patron" come
 * from the actor's system.patronSlots (effect keys of species/classes/talents).
 */
/**
 * How many numbered pact abilities every deity has as Paktpartner (deity.pactAbilities): 1 Kanalisiere
 * Göttlichkeit, 2 Leihmacht, 3 Größere Macht, 4 Herald (Rasse und Heraldsfähigkeit).
 */
export const PACT_ABILITY_COUNT = 4;

export const DEITY_KINDS = ['patron', 'pactPartner', 'extraPatron', 'extraPactPartner'];

/** The system.religion field each kind is stored in ("patron" is a single id, the others id arrays). */
const KIND_FIELDS = {
  patron: 'patronId',
  pactPartner: 'pactPartnerIds',
  extraPatron: 'extraPatronIds',
  extraPactPartner: 'extraPactPartnerIds',
};

/**
 * @param {string} kind
 * @returns {string} the field name under system.religion
 */
export function getDeityKindField(kind) {
  return KIND_FIELDS[kind];
}

/**
 * Whether a kind is one of the Patron kinds (gives Patron bonuses) - the others are pact partners.
 * @param {string} kind
 * @returns {boolean}
 */
export function isPatronKind(kind) {
  return kind === 'patron' || kind === 'extraPatron';
}

/**
 * Whether a deity may be chosen for a kind: Patron kinds need "canBePatron" (on unless switched off),
 * pact partner kinds need "canBePactPartner" (off unless switched on).
 * @param {object} deity
 * @param {string} kind
 * @returns {boolean}
 */
export function canDeityServeAs(deity, kind) {
  return isPatronKind(kind) ? deity?.canBePatron !== false : !!deity?.canBePactPartner;
}

/**
 * How many slots the actor has per kind: one Patron, the rest from system.patronSlots.
 * @param {Actor} actor
 * @returns {{patron: number, pactPartner: number, extraPatron: number, extraPactPartner: number}}
 */
export function getDeitySlotCounts(actor) {
  const slots = actor?.system?.patronSlots ?? {};
  const count = key => Math.max(0, Math.floor(Number(slots[key]) || 0));
  return { patron: 1, pactPartner: count('pactPartner'), extraPatron: count('extraPatron'), extraPactPartner: count('extraPactPartner') };
}

/**
 * Every slot the actor has, in kind order, with the deity chosen in it (null while empty or if the chosen
 * deity no longer exists).
 * @param {Actor} actor
 * @returns {Array<{kind: string, index: number, deityId: string, deity: object|null}>}
 */
export function getActorDeitySlots(actor) {
  const counts = getDeitySlotCounts(actor);
  const religion = actor?.system?.religion ?? {};
  const slots = [];
  for (const kind of DEITY_KINDS) {
    const stored = kind === 'patron' ? [religion.patronId ?? ''] : (religion[KIND_FIELDS[kind]] ?? []);
    for (let index = 0; index < counts[kind]; index++) {
      const deityId = stored[index] ?? '';
      slots.push({ kind, index, deityId, deity: getDeityById(deityId) });
    }
  }
  return slots;
}

/**
 * How often per day the actor can use the Kanalisiere Göttlichkeit of its Patron: the number in "(Nx am Tag)" in the first line of
 * the text of the Patron's ability 2 (0 if the text has none - passive effects, no text yet, no Patron).
 * @param {Actor|null} actor
 * @returns {number}
 */
export function getPatronChannelUses(actor) {
  const patron = actor ? getActorPatron(actor) : null;
  const text = String(patron?.abilities?.[1]?.description ?? '').split('\n')[0];
  const match = text.match(/\((\d+)\s*x\s*am Tag\)/i);
  return match ? Number(match[1]) : 0;
}

/**
 * The Paktpartner a "Paktgebundene Klasse" (class.pactPartnerClass) takes its life die, starting skills and
 * ability texts from: the first chosen partner of the actor (null while none is chosen).
 * @param {Actor} actor
 * @param {Item} classItem
 * @returns {object|null}
 */
export function getClassPactPartner(actor, classItem) {
  if (!classItem?.system?.pactPartnerClass) return null;
  const slot = getActorDeitySlots(actor).find(entry => entry.kind === 'pactPartner' && entry.deity);
  return slot?.deity ?? null;
}

/**
 * The life die of a class for this actor: the class's own value, or - for a Paktgebundene Klasse - the one of
 * the chosen Paktpartner (0 while there is none).
 * @param {Actor} actor
 * @param {Item} classItem
 * @returns {number}
 */
export function getEffectiveClassLife(actor, classItem) {
  const die = !classItem?.system?.pactPartnerClass
    ? (classItem?.system?.life ?? 0)
    : Math.max(0, Math.floor(Number(getClassPactPartner(actor, classItem)?.pactLifeDie) || 0));
  return stepLifeDie(die, actor?.system?.lifeDieStep);
}

const LIFE_DIE_STEPS = [4, 6, 8, 10, 12];

/**
 * A life die raised by steps (Voller Leben: lifeDieStep): d4 -> d6 -> d8 -> d10 -> d12; d12 and dice that are no standard die stay.
 * @param {number} die
 * @param {number} [steps]
 * @return {number}
 */
export function stepLifeDie(die, steps = 0) {
  const count = Math.floor(Number(steps) || 0);
  const index = LIFE_DIE_STEPS.indexOf(Number(die));
  if (count <= 0 || index < 0) return die;
  return LIFE_DIE_STEPS[Math.min(LIFE_DIE_STEPS.length - 1, index + count)];
}

/**
 * The starting skill levels of a Paktgebundene Klasse, from the chosen Paktpartner.
 * @param {Actor} actor
 * @param {Item} classItem
 * @returns {Array<{skill: string, bonus: number}>}
 */
export function getClassPactSkillBonuses(actor, classItem) {
  return (getClassPactPartner(actor, classItem)?.pactSkills ?? []).filter(entry => entry?.skill);
}

/**
 * The actor's own main Patron (system.religion.patronId), or null.
 * @param {Actor} actor
 * @returns {object|null}
 */
export function getActorPatron(actor) {
  return getDeityById(actor?.system.religion?.patronId);
}

/**
 * Every Patron the actor has chosen: the main Patron and the Zusatzpatrone.
 * @param {Actor} actor
 * @returns {Array<{kind: string, deity: object}>}
 */
export function getActorPatrons(actor) {
  return getActorDeitySlots(actor).filter(slot => slot.deity && isPatronKind(slot.kind)).map(({ kind, index, deity }) => ({ kind, index, deity }));
}

/**
 * The Gunst records of the actor's Zusatzpatron slots (points and pending gain each), one per slot, padded
 * with empty ones - a pure read.
 * @param {Actor} actor
 * @returns {Array<{points: number, gain: number}>}
 */
export function getExtraFaithList(actor) {
  const stored = actor?.system?.religion?.extraFaith ?? [];
  return Array.from({ length: getDeitySlotCounts(actor).extraPatron }, (_, i) => ({
    points: Math.max(0, Number(stored[i]?.points) || 0),
    gain: Math.max(0, Number(stored[i]?.gain) || 0),
  }));
}

/**
 * The Gunst (faith) level of one Patron slot: the main Patron uses the actor's Glaube skill, every
 * Zusatzpatron slot its own level from its own points (same 10-level progression as the skill).
 * @param {Actor} actor
 * @param {string} kind    "patron" or "extraPatron".
 * @param {number} [index] Slot index within its kind.
 * @returns {number}
 */
export function getPatronGunstLevel(actor, kind, index = 0) {
  if (kind !== 'extraPatron') return getActorSkillLevel(actor, 'faith');
  // Niedere Gunst: the Gunst of a Zusatzpatron starts at a minimum level.
  return Math.max(Math.max(0, Math.floor(Number(actor?.system?.extraPatronGunstMin) || 0)), getSkillLevel(getExtraFaithList(actor)[index]?.points ?? 0, 10, 0));
}

/**
 * The pending Gunst gain of Zusatzpatrone that a Pause would integrate (see helpers/rest.mjs), with
 * the levels before and after and the full list as it would be written back.
 * @param {Actor} actor
 * @returns {{entries: Array<{index: number, beforeLevel: number, afterLevel: number}>, list: Array<{points: number, gain: number}>}}
 */
export function computeExtraFaithIntegration(actor) {
  const current = getExtraFaithList(actor);
  const entries = [];
  const list = current.map((record, index) => {
    if (record.gain <= 0) return record;
    entries.push({
      index,
      beforeLevel: getSkillLevel(record.points, 10, 0),
      afterLevel: getSkillLevel(record.points + record.gain, 10, 0),
    });
    return { points: record.points + record.gain, gain: 0 };
  });
  return { entries, list };
}

/**
 * Every deity the actor has chosen in any slot, once per (deity, Patron/pact partner role) - the sources
 * of Kampfstärke ratings.
 * @param {Actor} actor
 * @returns {Array<{role: "patron"|"pactPartner", kind: string, deity: object}>} kind: the first slot kind the deity was found in
 */
export function getActorRatedDeities(actor) {
  const seen = new Set();
  const result = [];
  for (const { kind, deity } of getActorDeitySlots(actor)) {
    if (!deity) continue;
    const role = isPatronKind(kind) ? 'patron' : 'pactPartner';
    const key = `${role}:${deity.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ role, kind, deity });
  }
  return result;
}

/**
 * The effective Patron for one of an actor's Glaubensklasse Class items -
 * the class's own faithPatronId if set, otherwise the actor's own Patron.
 * @param {Actor} actor
 * @param {Item} classItem
 * @returns {object|null}
 */
export function getEffectiveClassPatron(actor, classItem) {
  const classPatronId = classItem?.system.faithPatronId;
  return classPatronId ? getDeityById(classPatronId) : getActorPatron(actor);
}

/**
 * @param {object|null} patron
 * @param {string} skillKey
 * @returns {boolean}
 */
export function isPatronSkill(patron, skillKey) {
  return !!skillKey && !!patron?.skills?.includes(skillKey);
}

/**
 * @param {object|null} patron
 * @param {string} damageType
 * @returns {boolean}
 */
export function isPatronElement(patron, damageType) {
  return !!damageType && !!patron?.elements?.includes(damageType);
}

/**
 * What a Patron slot is worth for the actor: that slot's own Gunst level (see getPatronGunstLevel), scaled
 * by the actor's patronBonus (effect keys: mainMultiplier/mainFlat for the main Patron, extraMultiplier/
 * extraFlat for Zusatzpatrone; multiplier 1 and flat 0 by default). Floored, never below 0.
 * @param {Actor} actor
 * @param {string} kind   A Patron kind.
 * @param {number} [index] Slot index within its kind.
 * @returns {number}
 */
export function getPatronBonusLevel(actor, kind, index = 0) {
  const bonus = actor?.system?.patronBonus ?? {};
  const prefix = kind === 'extraPatron' ? 'extra' : 'main';
  const multiplier = Number(bonus[`${prefix}Multiplier`] ?? 1);
  const flat = Number(bonus[`${prefix}Flat`] ?? 0);
  return Math.max(0, Math.floor(getPatronGunstLevel(actor, kind, index) * multiplier) + flat);
}

/**
 * The highest Patron bonus among the actor's Patrons for which the predicate holds (0 if none).
 * @param {Actor} actor
 * @param {(deity: object) => boolean} matches
 * @returns {number}
 */
function bestPatronBonus(actor, matches) {
  let best = 0;
  for (const { kind, index, deity } of getActorPatrons(actor)) {
    if (matches(deity)) best = Math.max(best, getPatronBonusLevel(actor, kind, index));
  }
  return best;
}

/**
 * The flat roll bonus a check/attack roll of the given skill gets from the
 * actor's Patrons - their Glaube (faith) bonus level (see getPatronBonusLevel) if that skill is one of a
 * Patron's favored skills, the highest of all matching Patrons (never added up), otherwise 0.
 * @param {Actor} actor
 * @param {string} skillKey
 * @returns {number}
 */
export function computePatronRollBonus(actor, skillKey) {
  return bestPatronBonus(actor, deity => isPatronSkill(deity, skillKey));
}

/**
 * The flat damage bonus a weapon/spell damage roll gets from the actor's
 * Patrons - the Glaube bonus level (see getPatronBonusLevel) if either the roll's skill (weaponType/
 * magicSchool/combinedSchool) is one of a Patron's favored skills, OR (only if the skill didn't already
 * match) the roll's damage type is one of the Patron's favored elements. The highest of all matching Patrons
 * - never added up, and a skill+element match on the same roll grants the bonus exactly once.
 * @param {Actor} actor
 * @param {{skillKey?: string, damageType?: string}} options
 * @returns {number}
 */
export function computePatronDamageBonus(actor, { skillKey, damageType } = {}) {
  return bestPatronBonus(actor, deity => isPatronSkill(deity, skillKey) || isPatronElement(deity, damageType));
}

/**
 * The Patron damage bonus of a combined school with its own rule (helpers/spellLinkRules.mjs#COMBINED_SCHOOL_RULES): only
 * a Patron who has the school itself as Patron ability, or one of the school's element.
 * @param {Actor} actor
 * @param {string} school
 * @param {string[]} elements
 * @returns {number}
 */
export function computePatronCombinedBonus(actor, school, elements) {
  return bestPatronBonus(actor, deity => deity.combinedSchoolOverride === school || deity.faithMagic === school
    || isPatronSkill(deity, school) || elements.some(element => isPatronElement(deity, element)));
}

/**
 * The highest combined-magic-school-override level any of the actor's
 * "active" Patrons (their own Religion choice incl. Zusatzpatrone, plus every owned
 * Glaubensklasse Class item's own effective Patron) grants for the given
 * combined school - equal to the actor's Glaube bonus level wherever a
 * matching Patron is found, or null if none grants that school at all.
 * Mirrors helpers/spells.mjs#getCombinedSchoolOverrideLevel's own
 * "highest across every source" convention.
 * @param {Actor} actor
 * @param {string} combinedSchool
 * @returns {number|null}
 */
export function getActivePatronCombinedSchoolLevel(actor, combinedSchool) {
  const levels = getActorPatrons(actor)
    .filter(({ deity }) => deity.combinedSchoolOverride === combinedSchool)
    .map(({ kind, index }) => getPatronBonusLevel(actor, kind, index));
  for (const item of actor?.items ?? []) {
    if (item.type !== 'class' || !item.system.isFaithClass) continue;
    if (getEffectiveClassPatron(actor, item)?.combinedSchoolOverride === combinedSchool) levels.push(getPatronBonusLevel(actor, 'patron'));
  }
  return levels.length ? Math.max(...levels) : null;
}
