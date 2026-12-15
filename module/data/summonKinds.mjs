/**
 * The kinds of summoned or controlled creatures: a spell that creates them (data/spell.mjs#summonKind) and every row of
 * the Beschwörung list (apps/summoning-dialog.mjs) carries one. Abilities act on a kind - the Nekromant controls a
 * multiple of Untote (system.summonCapacityMultiplier), the Beschwörer pays only part of the upkeep for Elementare
 * (system.summonUpkeepFactor).
 */
export const SUMMON_KINDS = Object.freeze(["elemental", "undead", "demon", "beast", "construct", "other"]);

/** The localization keys of the kinds. */
export const SUMMON_KIND_LABELS = Object.freeze({
  elemental: "SKSK.SummonKind.elemental",
  undead: "SKSK.SummonKind.undead",
  demon: "SKSK.SummonKind.demon",
  beast: "SKSK.SummonKind.beast",
  construct: "SKSK.SummonKind.construct",
  other: "SKSK.SummonKind.other",
});
