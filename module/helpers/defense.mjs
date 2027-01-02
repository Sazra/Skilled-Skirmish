import { getActorSkillLevel, isActorSkillUnlocked, getSkillStacks, getSkillLabel } from "./skills.mjs";
import { getShape } from "./shapeRules.mjs";
import { computeLehrenTargetBonus } from "./lehren.mjs";
import { computeDurabilityRatio } from "./materials.mjs";
import { getUnmetRequirements } from "./weaponProperties.mjs";
import { getElementalEarthArmorBonus, getElementalWaterResistanceBonus } from "./elementalChargeEffects.mjs";
import { getDodgeEffect } from "./dodge.mjs";
import { percentReductionFactor, sizeReductionFactor } from "./percentReduction.mjs";
import { getActorSizeCategory } from "./movement.mjs";
import { isPatronEnemy, getPatronElements } from "./patronEnemies.mjs";
import { computeHolyAuraResistance } from "./holyAura.mjs";

/**
 * The level-based component of a creature's "natural" material bonus -
 * present even fully unarmored, used as a floor under worn armor's own
 * bonus (see computeArmorClassComponents). Per the design spreadsheet:
 * level 1-24 scales as ceil(level/3); level 25 is a fixed 9; level 26+ is
 * a fixed 10.
 * @param {number} level
 * @return {number}
 */
function levelBasedMaterialBonus(level) {
  if (level >= 26) return 10;
  if (level === 25) return 9;
  return Math.ceil(Math.max(level, 0) / 3);
}

/**
 * An actor's "natural" material bonus - no longer directly user-editable
 * (see data/actor-base.mjs#prepareDerivedData, which overwrites
 * system.naturalMaterialBonus.value with this every time). The level-based
 * component above, plus a GM-configurable flat adjustment
 * (system.naturalMaterialBonus.adjustment, positive or negative) and a
 * flat, Active-Effect-driven bonus (system.naturalMaterialBonus.bonus).
 * @param {Actor} actor
 * @return {number}
 */
export function computeNaturalMaterialBonus(actor) {
  const level = actor.system.resources.level.value;
  const naturalMaterialBonus = actor.system.naturalMaterialBonus;
  const shape = getShape(actor);
  const formAdjustment = shape ? (shape.values.materialAdjustment ?? 0) - (actor._source?.system?.naturalMaterialBonus?.adjustment ?? 0) : 0;
  return Math.round(
    levelBasedMaterialBonus(level)
    + formAdjustment
    + (naturalMaterialBonus?.adjustment ?? 0)
    + (naturalMaterialBonus?.bonus ?? 0)
  );
}

/**
 * A single equipped Armor item's own "armor bonus" - its material's bonus,
 * plus its model's flat bonus, plus the model's Hardened Value, all summed
 * THEN scaled by the item's own Herstellungsqualität (Manufacturing
 * Quality, see data/armor.mjs#quality), rounded down, then further scaled
 * by how worn the armor currently is (helpers/materials.mjs#
 * computeDurabilityRatio), rounded UP - shared by light/heavy armor and
 * shields alike, and by Magic Resistance's own Antimagic bonus (half of
 * this same value - see computeMagicResistanceComponents below), so both
 * AC and MR inherit both the Quality and Durability scaling automatically.
 * @param {Item} armorItem
 * @return {number}
 */
export function computeArmorPieceBonus(armorItem) {
  const system = armorItem.system;
  // Hart (Hardened): the Model's hardened value, capped at half the Material
  // bonus.
  const hardened = Math.min(system.resolvedModel?.hardenedValue ?? 0, Math.floor((system.materialArmorBonus ?? 0) / 2));
  const rawBonus = (system.materialArmorBonus ?? 0)
    + (system.resolvedModel?.flatBonus ?? 0)
    + hardened;
  const qualityBonus = Math.floor(rawBonus * system.quality / 100);
  return Math.ceil(qualityBonus * computeDurabilityRatio(system));
}

/**
 * The armor class the equipped shields give (Schildmeister: it counts for the Magieresistenz against spells with a line or projectile).
 * @param {Actor} actor
 * @return {number}
 */
export function computeShieldArmorClass(actor) {
  return getEquippedArmorByType(actor, 'shield').reduce((sum, shield) => sum + computeArmorPieceBonus(shield), 0);
}

/**
 * The AC bonus an actor has from SPELLS: the Armor Class bonuses of Active
 * Effects that came from a Spell item (an effect a spell applied to it) and
 * the Elementarist's Erde-Ladungen (charged by casting). An attack with a
 * Magiestörend (Antimagic) weapon ignores exactly this part of the AC - see
 * helpers/attackRolls.mjs#evaluateHitAgainstDefender.
 * @param {Actor} actor
 * @return {number}
 */
export function computeSpellArmorClassBonus(actor) {
  let total = getElementalEarthArmorBonus(actor);
  const heavy = getEquippedArmorByType(actor, 'heavyArmor').length > 0;
  for (const effect of actor.appliedEffects) {
    let origin = null;
    try { origin = effect.origin ? fromUuidSync(effect.origin) : null; } catch (error) { origin = null; }
    if (origin?.type !== 'spell') continue;
    for (const change of effect.changes ?? []) {
      if (change.type !== 'add') continue;
      if (change.key === 'system.customArmorClassBonus' || (change.key === 'system.lightArmorClassBonus' && !heavy)) total += Number(change.value) || 0;
    }
  }
  return total;
}

/**
 * An actor's equipped Armor items of one particular armorType
 * ("lightArmor"/"heavyArmor"/"shield"/"cloth").
 * @param {Actor} actor
 * @param {string} armorType
 * @return {Item[]}
 */
function getEquippedArmorByType(actor, armorType) {
  return actor.items.filter(i => i.type === 'armor' && i.system.equipped && i.system.armorType === armorType);
}

/**
 * Every armor-category skill (CONFIG.SKSK.skills.armors) currently
 * "active" on an actor via equipped gear - the worn body armor's own type
 * (lightArmor/heavyArmor, mutually exclusive with each other AND with
 * Cloth - see the sksk.mjs updateItem hook and computeArmorClassComponents
 * above), plus "shield" if at least one Shield is equipped. Cloth itself
 * never contributes a key here (it has no armor skill of its own - see
 * helpers/config.mjs#SKSK.armorTypes), even while worn. Used to grant the
 * "hitTaken" FP trigger (see helpers/skillFp.mjs) to every skill actually
 * protecting the wearer right now, not just one.
 * @param {Actor} actor
 * @return {string[]}
 */
export function getEquippedArmorSkillKeys(actor) {
  const keys = [];
  if (getEquippedArmorByType(actor, 'lightArmor').length) keys.push('lightArmor');
  else if (getEquippedArmorByType(actor, 'heavyArmor').length) keys.push('heavyArmor');
  if (getEquippedArmorByType(actor, 'shield').length) keys.push('shield');
  return keys;
}

/**
 * Every equipped Armor item on the given actor that loses 1 Haltbarkeit
 * (Durability) whenever they're hit - the one worn body armor piece
 * (Light/Heavy/Cloth, mutually exclusive - same wornArmor floor logic as
 * computeArmorClassComponents above) plus every equipped Shield (Shields
 * stack, unlike body armor). See helpers/damageApplication.mjs#
 * applyDamageFromChat.
 * @param {Actor} actor
 * @return {Item[]}
 */
export function getWornArmor(actor) {
  return getEquippedArmorByType(actor, 'lightArmor')[0]
    ?? getEquippedArmorByType(actor, 'heavyArmor')[0]
    ?? getEquippedArmorByType(actor, 'cloth')[0]
    ?? null;
}

export function getDurabilityAffectedArmor(actor) {
  const wornArmor = getWornArmor(actor);
  const shields = getEquippedArmorByType(actor, 'shield');
  return wornArmor ? [wornArmor, ...shields] : shields;
}

/** The floors below which a curse (groundArmorClassReduction / magicResistanceReduction) lowers nothing. */
const GROUND_ARMOR_CLASS_FLOOR = 5;
const MAGIC_RESISTANCE_FLOOR = 10;

/**
 * How much of a reduction really counts: it stops at the floor, and a value that is already at or below the
 * floor is not lowered at all.
 * @param {number} value
 * @param {number} reduction
 * @param {number} floor
 * @return {number}
 */
function reductionAboveFloor(value, reduction, floor) {
  const wanted = Number(reduction) || 0;
  if (wanted <= 0) return 0;
  return Math.max(0, Math.min(wanted, value - floor));
}

/**
 * The shared building blocks behind computeArmorClass and
 * getArmorClassBreakdown (the tooltip shown over the AC label on the actor
 * sheet) - the single source of truth for both. AC-Boni, in order:
 * - Grund-AC: system.baseArmorClass (a plain user/Active-Effect-editable
 *   field) plus the Constitution modifier.
 * - A skill bonus from equipped Light/Heavy Armor, 1 per skill level up to
 *   and including level 5 (Light) / level 6 (Heavy) - only one of the
 *   three (Light/Heavy/Cloth) can ever be equipped at once (see the
 *   updateItem hook in sksk.mjs). Cloth has no armor skill of its own
 *   (see helpers/config.mjs#SKSK.armorTypes), so it never contributes here.
 * - The worn Light/Heavy/Cloth armor's own bonus (computeArmorPieceBonus,
 *   Light/Heavy taking priority over Cloth if somehow more than one is
 *   equipped at once), or the actor's natural material bonus if that's
 *   higher (a creature is never worse off than its own innate toughness,
 *   armored or not) - this is also exactly how Cloth ends up granting an
 *   AC bonus only when its own Material beats the wearer's natural one,
 *   same floor logic as real armor, without needing a separate branch.
 * - Every equipped Shield's own bonus (computeArmorPieceBonus), summed -
 *   NOT floored by the natural material bonus (only worn body armor is).
 * - system.customArmorClassBonus, a plain user/Active-Effect-editable
 *   flat bonus.
 * @param {Actor} actor
 * @return {{rows: Array<{label: string, perLevel: null, value: number}>, total: number}}
 */
function computeArmorClassComponents(actor) {
  const system = actor.system;
  const rows = [];

  // Runenaura (Kriegsmagier): the Willenskraft modifier instead of Konstitution.
  const fromWillpower = (Number(system.armorClassFromWillpower) || 0) > 0;
  // Gestaltwandel: the form's natural armour instead of the own one (bonuses of the actor's effects stay).
  const shape = getShape(actor);
  const formArmor = shape ? (shape.values.baseArmorClass ?? 10) - (actor._source?.system?.baseArmorClass ?? 10) : 0;
  const groundArmorClass = (system.baseArmorClass ?? 0) + formArmor + (system.attributes?.[fromWillpower ? 'wil' : 'con']?.mod ?? 0);
  rows.push({ label: game.i18n.localize(fromWillpower ? 'SKSK.Breakdown.GroundArmorClassWillpower' : 'SKSK.Breakdown.GroundArmorClass'), perLevel: null, value: groundArmorClass });
  const groundReduction = reductionAboveFloor(groundArmorClass, system.groundArmorClassReduction, GROUND_ARMOR_CLASS_FLOOR);
  if (groundReduction) rows.push({ label: game.i18n.localize('SKSK.Curse.GroundArmorClassReduction'), perLevel: null, value: -groundReduction });

  const lightArmor = getEquippedArmorByType(actor, 'lightArmor')[0] ?? null;
  const heavyArmor = getEquippedArmorByType(actor, 'heavyArmor')[0] ?? null;
  const clothArmor = getEquippedArmorByType(actor, 'cloth')[0] ?? null;
  const wornArmor = lightArmor ?? heavyArmor ?? clothArmor;

  let armorSkillBonus = 0;
  // Unmet Schwer/Fordernd/Zehrend: the worn armor gives no skill bonus (its Material bonus stays).
  if (lightArmor && !getUnmetRequirements(actor, lightArmor.system).length) armorSkillBonus = Math.min(getActorSkillLevel(actor, 'lightArmor'), 5);
  else if (heavyArmor && !lightArmor && !getUnmetRequirements(actor, heavyArmor.system).length) armorSkillBonus = Math.min(getActorSkillLevel(actor, 'heavyArmor'), 6);
  // Cloth has no armor skill of its own - never adds to armorSkillBonus,
  // even when it's the piece actually worn (wornArmor above).
  // Heilige Rüstung: what the skill of the worn armor gives counts twice.
  if (actor.system.armorSkillDouble > 0) armorSkillBonus *= 2;
  rows.push({ label: game.i18n.localize('SKSK.Breakdown.ArmorSkillBonus'), perLevel: null, value: armorSkillBonus });

  const wornArmorBonus = wornArmor ? computeArmorPieceBonus(wornArmor) : 0;
  // Springender Ton (system.armorAcMalus): the armor's share gets smaller, the ground value and shields stay.
  const armorBonus = Math.max(0, Math.max(wornArmorBonus, computeNaturalMaterialBonus(actor)) - (actor.system.armorAcMalus ?? 0));
  rows.push({ label: game.i18n.localize('SKSK.Breakdown.ArmorBonus'), perLevel: null, value: armorBonus });

  const shieldBonus = getEquippedArmorByType(actor, 'shield')
    .reduce((sum, shield) => sum + computeArmorPieceBonus(shield), 0);
  rows.push({ label: game.i18n.localize('SKSK.Breakdown.ShieldBonus'), perLevel: null, value: shieldBonus });

  // Gelernt im Ausweichen: the Dexterity modifier counts for the AC - not in heavy armor, doubled in cloth, tripled without clothes.
  if ((system.dexArmorClass ?? 0) > 0 && !heavyArmor) {
    const factor = lightArmor ? 1 : clothArmor ? 2 : 3;
    rows.push({ label: game.i18n.localize('SKSK.Breakdown.DexterityArmorClass'), perLevel: null, value: (system.attributes?.dex?.mod ?? 0) * factor });
  }
  // While the Ausweichen action covers attacks (helpers/dodge.mjs) the talent adds its bonus.
  if ((system.dodgeArmorClassBonus ?? 0) !== 0 && getDodgeEffect(actor)?.getFlag('sksk', 'dodge')?.acBonus !== false && getDodgeEffect(actor)) {
    rows.push({ label: game.i18n.localize('SKSK.Breakdown.DodgeArmorClass'), perLevel: null, value: system.dodgeArmorClassBonus });
  }
  rows.push({ label: game.i18n.localize('SKSK.GM.CustomArmorClassBonus'), perLevel: null, value: system.customArmorClassBonus ?? 0 });
  // Schattenform: not in heavy armor.
  if ((system.lightArmorClassBonus ?? 0) !== 0 && !heavyArmor) {
    rows.push({ label: game.i18n.localize('SKSK.Breakdown.LightArmorClass'), perLevel: null, value: system.lightArmorClassBonus });
  }
  // Geerbte Ausdauer (Hexer): lost in heavy armor, replaced by the Runenaura.
  if ((system.inheritedArmorClassBonus ?? 0) !== 0 && !heavyArmor && !fromWillpower) {
    rows.push({ label: game.i18n.localize('SKSK.Breakdown.InheritedArmorClass'), perLevel: null, value: system.inheritedArmorClassBonus });
  }
  rows.push({ label: game.i18n.localize('SKSK.Breakdown.LehrenBonus'), perLevel: null, value: computeLehrenTargetBonus(actor, 'armorClass') });
  // The Elementarist ability's own Erde-Ladungen bonus - see
  // helpers/elementalChargeEffects.mjs.
  rows.push({ label: game.i18n.localize('SKSK.Breakdown.ElementalChargeBonus'), perLevel: null, value: getElementalEarthArmorBonus(actor) });

  // The pieces a Technique may leave out of the AC (helpers/techniqueRules.mjs#adjustDefense).
  const parts = { ground: groundArmorClass - groundReduction, armor: armorSkillBonus + armorBonus, shield: shieldBonus, heavy: !!heavyArmor };
  return { rows, total: Math.round(rows.reduce((sum, row) => sum + row.value, 0)), parts };
}

/**
 * The Grund-AC, the AC from worn armor and the AC from shields of an actor.
 * @param {Actor} actor
 * @return {{ground: number, armor: number, shield: number}}
 */
export function getArmorClassParts(actor) {
  return computeArmorClassComponents(actor).parts;
}

/**
 * The shared building blocks behind computeMagicResistance and
 * getMagicResistanceBreakdown (the tooltip shown over the MR label on the
 * actor sheet) - the single source of truth for both. The Aura attribute
 * value, plus (for every equipped Armor/Shield with the Antimagic
 * property) half that piece's own armor bonus (rounded down), plus
 * system.customMagicResistanceBonus, a plain user/Active-Effect-editable
 * flat bonus.
 * @param {Actor} actor
 * @return {{rows: Array<{label: string, perLevel: null, value: number}>, total: number}}
 */
function computeMagicResistanceComponents(actor) {
  const system = actor.system;
  const rows = [];

  // Runenaura (Kriegsmagier): Willenskraft instead of Aura.
  const attribute = (Number(system.magicResistanceFromWillpower) || 0) > 0 ? 'wil' : 'aur';
  rows.push({ label: game.i18n.localize(`SKSK.Attribute.${attribute === 'wil' ? 'Wil' : 'Aur'}.long`), perLevel: null, value: system.attributes?.[attribute]?.value ?? 0 });

  const antimagicItems = actor.items.filter(i => i.type === 'armor' && i.system.equipped
    && (i.system.effectiveProperties ?? []).some(p => p.property === 'antimagic'));
  for (const item of antimagicItems) {
    rows.push({
      label: game.i18n.format('SKSK.Breakdown.AntimagicBonus', { name: item.name }),
      perLevel: null, value: Math.floor(computeArmorPieceBonus(item) / 2),
    });
  }

  rows.push({ label: game.i18n.localize('SKSK.GM.CustomMagicResistanceBonus'), perLevel: null, value: system.customMagicResistanceBonus ?? 0 });
  rows.push({ label: game.i18n.localize('SKSK.Breakdown.LehrenBonus'), perLevel: null, value: computeLehrenTargetBonus(actor, 'magicResistance') });
  // The Elementarist ability's own Wasser-Ladungen bonus - see
  // helpers/elementalChargeEffects.mjs.
  rows.push({ label: game.i18n.localize('SKSK.Breakdown.ElementalChargeBonus'), perLevel: null, value: getElementalWaterResistanceBonus(actor) });

  // Fluch der schwachen Aura: lowers the Magic Resistance, but not below 10.
  const subtotal = Math.round(rows.reduce((sum, row) => sum + row.value, 0));
  const reduction = reductionAboveFloor(subtotal, system.magicResistanceReduction, MAGIC_RESISTANCE_FLOOR);
  if (reduction) rows.push({ label: game.i18n.localize('SKSK.Curse.MagicResistanceReduction'), perLevel: null, value: -reduction });

  return { rows, total: Math.round(rows.reduce((sum, row) => sum + row.value, 0)) };
}

/**
 * An actor's Armor Class - no longer directly user-editable (see
 * data/actor-base.mjs#prepareDerivedData, which overwrites
 * system.armorClass with this every time). See computeArmorClassComponents.
 * @param {Actor} actor
 * @return {number}
 */
export function computeArmorClass(actor) {
  return computeArmorClassComponents(actor).total;
}

/**
 * An actor's Magic Resistance - no longer directly user-editable (see
 * data/actor-base.mjs#prepareDerivedData, which overwrites
 * system.magicResistance with this every time). See
 * computeMagicResistanceComponents.
 * @param {Actor} actor
 * @return {number}
 */
export function computeMagicResistance(actor) {
  return computeMagicResistanceComponents(actor).total;
}

/**
 * The itemized breakdown shown in the tooltip over the AC label on the
 * actor sheet - see helpers/tooltips.mjs#renderBreakdownHtml.
 * @param {Actor} actor
 * @return {{rows: Array, total: number}}
 */
export function getArmorClassBreakdown(actor) {
  return computeArmorClassComponents(actor);
}

/**
 * The itemized breakdown shown in the tooltip over the MR label on the
 * actor sheet - see helpers/tooltips.mjs#renderBreakdownHtml.
 * @param {Actor} actor
 * @return {{rows: Array, total: number}}
 */
export function getMagicResistanceBreakdown(actor) {
  return computeMagicResistanceComponents(actor);
}

/**
 * The flat damage reduction against WEAPON and Kampfkunst attacks (not spells) that the worn armor skills give. Light armor
 * (skill level 6+) and heavy armor (skill level 6+) give (level - 5), the shield skill gives its level; the Lehren of that skill
 * with the target "weaponDamageReduction" add to it. Each part counts only while that armor type is worn (and its requirements are
 * met) and can be raised or lowered in percent per armor type (system.weaponDamageReductionPercentByArmor, Meister der Rüstung
 * +100). The sum can then get a percent (weaponDamageReductionPercent) and a flat (weaponDamageReductionFlat) bonus/malus.
 * Lehren of other skills with that target count in full.
 * @param {Actor} actor
 * @return {{rows: Array<{label: string, perLevel: null, value: number}>, total: number}}
 */
export function computeWeaponDamageReductionComponents(actor) {
  const system = actor?.system;
  const rows = [];
  if (!system) return { rows, total: 0 };
  const lightArmor = getEquippedArmorByType(actor, 'lightArmor')[0] ?? null;
  const heavyArmor = getEquippedArmorByType(actor, 'heavyArmor')[0] ?? null;
  const shield = getEquippedArmorByType(actor, 'shield').find(item => !getUnmetRequirements(actor, item.system).length) ?? null;
  const active = {
    lightArmor: !!lightArmor && !getUnmetRequirements(actor, lightArmor.system).length,
    heavyArmor: !!heavyArmor && !lightArmor && !getUnmetRequirements(actor, heavyArmor.system).length,
    shield: !!shield,
  };
  let sum = 0;
  let armorLehren = 0;
  for (const key of ['lightArmor', 'heavyArmor', 'shield']) {
    const lehre = computeLehrenTargetBonus(actor, 'weaponDamageReduction', { ownerSkill: key });
    armorLehren += lehre;
    if (!active[key]) continue;
    const level = getActorSkillLevel(actor, key);
    const base = (key === 'shield' ? level : Math.max(0, level - 5)) + lehre;
    const percent = Number(system.weaponDamageReductionPercentByArmor?.[key]) || 0;
    const value = Math.max(0, Math.floor(base * Math.max(0, 1 + percent / 100)));
    sum += value;
    if (value) rows.push({ label: game.i18n.localize(getSkillLabel(key)), perLevel: null, value });
  }
  const otherLehren = computeLehrenTargetBonus(actor, 'weaponDamageReduction') - armorLehren;
  if (otherLehren) {
    sum += otherLehren;
    rows.push({ label: game.i18n.localize('SKSK.Breakdown.LehrenBonus'), perLevel: null, value: otherLehren });
  }
  const percent = Number(system.weaponDamageReductionPercent) || 0;
  const flat = Number(system.weaponDamageReductionFlat) || 0;
  const total = Math.max(0, Math.floor(sum * Math.max(0, 1 + percent / 100)) + flat);
  if (percent) rows.push({ label: game.i18n.localize('SKSK.Breakdown.WeaponReductionPercent'), perLevel: null, value: percent });
  if (flat) rows.push({ label: game.i18n.localize('SKSK.Breakdown.WeaponReductionFlat'), perLevel: null, value: flat });
  return { rows, total };
}

/** @param {Actor} actor  @return {number} */
export function computeWeaponDamageReduction(actor) {
  return computeWeaponDamageReductionComponents(actor).total;
}

/**
 * The flat damage reduction against MAGICAL damage (spells and magical weapons): the Lehren with the target
 * "magicDamageReduction", then a percent (system.magicDamageReductionPercent) and a flat (system.magicDamageReductionFlat)
 * bonus/malus. Like the weapon reduction it is counted once per attack (see applyElementalDefense).
 * @param {Actor} actor
 * @return {{rows: Array<{label: string, perLevel: null, value: number}>, total: number}}
 */
export function computeMagicDamageReductionComponents(actor) {
  const system = actor?.system;
  const rows = [];
  if (!system) return { rows, total: 0 };
  const lehren = computeLehrenTargetBonus(actor, 'magicDamageReduction');
  if (lehren) rows.push({ label: game.i18n.localize('SKSK.Breakdown.LehrenBonus'), perLevel: null, value: lehren });
  const percent = Number(system.magicDamageReductionPercent) || 0;
  const flat = Number(system.magicDamageReductionFlat) || 0;
  if (percent) rows.push({ label: game.i18n.localize('SKSK.Breakdown.WeaponReductionPercent'), perLevel: null, value: percent });
  if (flat) rows.push({ label: game.i18n.localize('SKSK.Breakdown.WeaponReductionFlat'), perLevel: null, value: flat });
  return { rows, total: Math.max(0, Math.floor(lehren * Math.max(0, 1 + percent / 100)) + flat) };
}

/** @param {Actor} actor  @return {number} */
export function computeMagicDamageReduction(actor) {
  return computeMagicDamageReductionComponents(actor).total;
}

/** The damage types counted as physical for the flat damage reduction. */
const PHYSICAL_DAMAGE_TYPES = ['blunt', 'sharp', 'piercing'];

/**
 * The flat damage reduction an actor has against one damage type (Active
 * Effect targets system.damageReductionAll/Physical/Magical and
 * system.damageReduction.<type>, added up). Aether is true damage - never reduced.
 * @param {Actor} actor
 * @param {string} damageType
 * @return {number}   0 or more.
 */
export function computeFlatDamageReduction(actor, damageType) {
  if (damageType === 'aether') return 0;
  const system = actor?.system;
  if (!system) return 0;
  const group = PHYSICAL_DAMAGE_TYPES.includes(damageType) ? system.damageReductionPhysical : system.damageReductionMagical;
  const total = (system.damageReductionAll ?? 0) + (group ?? 0) + (system.damageReduction?.[damageType] ?? 0);
  return Math.max(0, total);
}

/**
 * The Trefferbonus attackers get against a marked defender (Active Effect
 * targets system.hitBonusAgainstAll and system.hitBonusAgainst.<type> on the
 * defender): the "all" value plus the best value among the damage types the
 * attack deals. Also names the defender's "Bis Nutzung" effects that carry
 * such a key - an attack that gets the bonus uses them up.
 * @param {Actor|null} defender
 * @param {string[]} damageTypes   The damage types the attack deals.
 * @return {{bonus: number, effectIds: string[]}}
 */
export function computeHitBonusAgainst(defender, damageTypes) {
  const system = defender?.system;
  if (!system) return { bonus: 0, effectIds: [] };
  const types = [...new Set((damageTypes ?? []).filter(Boolean))];
  const perType = types.length ? Math.max(...types.map(type => system.hitBonusAgainst?.[type] ?? 0)) : 0;
  const keys = new Set(['system.hitBonusAgainstAll', ...types.map(type => `system.hitBonusAgainst.${type}`)]);
  const effectIds = defender.effects
    .filter(effect => effect.active && effect.duration?.expiry === 'used' && (effect.changes ?? []).some(change => keys.has(change.key)))
    .map(effect => effect.id);
  return { bonus: (system.hitBonusAgainstAll ?? 0) + perType, effectIds };
}

/**
 * How a given amount of one element's damage is modified by the
 * defender's Resistance/Weakness/Immunity/Absorption skills for that same
 * element (CONFIG.SKSK.damageTypes key + "Resistance"/"Weakness"/
 * "Immunity"/"Absorption") - mirrors (and shares helpers with) the Skills
 * tab's own Resistance-row display logic (see sheets/actor-sheet.mjs#
 * _prepareSkills), so the sheet and real damage math never disagree:
 * - Absorption (binary): the entire amount is converted into healing
 *   outright - highest priority, blocks both Immunity and Weakness/
 *   Resistance from mattering at all.
 * - Otherwise Immunity (binary): the damage is prevented entirely (0) -
 *   also blocks Weakness/Resistance.
 * - Otherwise Resistance (level 0-10, -10%/level capped at -99% at level
 *   10) and Weakness (stackable, +100%/stack) net together on the same
 *   amount: floor(amount * (1 + weaknessStacks - resistancePercent/100)),
 *   floored at 0.
 *
 * "life"-type damage (Lebensmagie's own healing spells) is additionally
 * gated by the actor's own lifeAbsorptionOverride (data/actor-base.mjs, GM
 * tab): "force" heals outright regardless of the lifeAbsorption skill;
 * "deny" ignores it entirely (falls through to Immunity/Resistance as
 * usual); "default" (the normal case) just defers to whether lifeAbsorption
 * is actually unlocked - typically via a Species' own skillBonuses grant
 * (see data/species.mjs#skillBonuses, helpers/skills.mjs#
 * isActorSkillUnlocked), same as every other Absorption skill.
 * @param {Actor} actor
 * @param {string} damageType   A CONFIG.SKSK.damageTypes key.
 * @param {number} amount       Positive raw damage before defenses.
 * @param {object} [options]
 *   reductionBudget: {remaining: number} - the flat reduction of armor/magic that is still left for this attack (weapon or magical
 *   damage, see computeWeaponDamageReduction); it is taken off the damage BEFORE Resistance/Weakness and used up, so it counts once
 *   per attack even when it has several damage entries (the first entry takes it first).
 * @return {{amount: number, healing: boolean, outcome: "normal"|"resisted"|"weakened"|"immune"|"absorbed"}}
 *   outcome categorizes which of the four branches above (or netFraction's
 *   own effect on Resistance/Weakness) actually applied - purely for
 *   helpers/damageApplication.mjs's own NPC-facing chat wording (see
 *   applyResolvedDamageEntries), which reports one of these qualitatively
 *   instead of the real amount so players can't reverse-engineer an NPC's
 *   exact Resistance/Weakness/Life total from it.
 */
export function applyElementalDefense(actor, damageType, amount, attacker = null, { nonMagical = false, reductionBudget = null, weaknessPerStack = 1, unresisted = false, ignoreImmunity = false, resistTypes = null } = {}) {
  if (amount <= 0) return { amount: 0, healing: false, outcome: 'normal' };
  // Damage of this type heals the actor instead (Pestilenzdoktor Geißel der Plage: Krankheitsschaden).
  if ((Number(actor.system.damageHealed?.[damageType]) || 0) > 0) return { amount, healing: true, outcome: 'absorbed' };
  // The attacker's way around Resistance and Immunity (Pestilenzdoktor Verkünder der Plage): its
  // resistancePenetration lowers the target's Resistance level, its immunityAsResistance turns an Immunity into a
  // Resistance of that level (and then ignores nothing further).
  const penetration = Math.max(0, Math.floor(Number(attacker?.system?.resistancePenetration?.[damageType]) || 0));
  const immunityLevel = Math.max(0, Math.floor(Number(attacker?.system?.immunityAsResistance?.[damageType]) || 0));
  let immunityDowngraded = false;

  const lifeOverride = damageType === 'life' ? actor.system.lifeAbsorptionOverride : 'default';
  if (lifeOverride === 'force') return { amount, healing: true, outcome: 'absorbed' };
  if (lifeOverride !== 'deny' && isActorSkillUnlocked(actor, `${damageType}Absorption`)) return { amount, healing: true, outcome: 'absorbed' };
  // Untoter (Körperlos): Immunity against NON-magical attacks only. Tempelritter (Schild des Glaubens): immune to the
  // elements of the own Patrons.
  const immune = !ignoreImmunity && (isActorSkillUnlocked(actor, `${damageType}Immunity`) || (nonMagical && !!actor.system.nonMagicalImmunity?.[damageType])
    || ((actor.system.patronElementImmunity ?? 0) > 0 && getPatronElements(actor).includes(damageType)));
  if (immune) {
    if (!immunityLevel) return { amount: 0, healing: false, outcome: 'immune' };
    immunityDowngraded = true;
  }

  // The flat reduction of armor / magic comes off first, before Resistance and Weakness (aether is true damage).
  let working = amount;
  let reducedByBudget = 0;
  if (reductionBudget && damageType !== 'aether' && reductionBudget.remaining > 0) {
    reducedByBudget = Math.min(reductionBudget.remaining, working);
    reductionBudget.remaining -= reducedByBudget;
    working -= reducedByBudget;
  }

  // Allgemeinresistenz against Patronsfeinde (Tempelritter), not against aether.
  const enemyResistance = damageType === 'aether' ? 0
    : ((actor.system.resistanceVsPatronEnemy ?? 0) > 0 && isPatronEnemy(actor, attacker) ? actor.system.resistanceVsPatronEnemy : 0)
      + computeHolyAuraResistance(actor, attacker);
  const resistanceLevel = immunityDowngraded
    ? immunityLevel
    // Dämonischer Feuerball: the weakest of the Resistances against its elements counts for each of them.
    : Math.max(0, Math.min(...(resistTypes?.length ? resistTypes : [damageType]).map(type => getActorSkillLevel(actor, `${type}Resistance`)
      + (nonMagical ? (Number(actor.system.nonMagicalResistance?.[type]) || 0) : 0))) + enemyResistance - penetration);
  // "Ignoriert Resistenzen" (Longinuus): immunities and weaknesses still count.
  const resistancePercent = unresisted ? 0 : Math.min(99, resistanceLevel * 10);
  const weaknessStacks = actor.system.ignoreWeaknesses || (actor.system.weaknessIgnored?.[damageType] ?? 0) > 0 ? 0 : getSkillStacks(actor, `${damageType}Weakness`);
  // Heilig: every instance of the Weakness counts several times.
  const netFraction = 1 + weaknessStacks * Math.max(1, weaknessPerStack) - resistancePercent / 100;
  let outcome = netFraction < 1 ? 'resisted' : netFraction > 1 ? 'weakened' : 'normal';
  const flatReduction = computeFlatDamageReduction(actor, damageType);
  let percentFactor = percentReductionFactor(actor.system, damageType);
  // Reduction by size against smaller attackers (Wyrm-Dracos: Überwältigende Gestalt).
  if (attacker && attacker !== actor && (actor.system.sizeDamageReductionPercent ?? 0) > 0) {
    const order = Object.keys(CONFIG.SKSK.sizeCategories);
    percentFactor *= sizeReductionFactor(actor.system.sizeDamageReductionPercent, order.indexOf(getActorSizeCategory(actor)), order.indexOf(getActorSizeCategory(attacker)), damageType);
  }
  // Schutz des Avatars: more off what the actor already reduces by a skill or ability (not armor alone, not aether).
  const ownReduction = damageType !== 'aether' && (resistancePercent > 0 || flatReduction > 0 || percentFactor < 1);
  const extraReduction = ownReduction ? Math.max(0, Number(actor.system.damageReductionReducedBonus) || 0) : 0;
  const reduced = Math.max(0, Math.floor(working * netFraction * percentFactor) - flatReduction - extraReduction);
  if ((flatReduction > 0 || reducedByBudget > 0 || percentFactor < 1 || extraReduction > 0) && outcome === 'normal' && reduced < amount) outcome = 'resisted';
  return { amount: reduced, healing: false, outcome };
}
