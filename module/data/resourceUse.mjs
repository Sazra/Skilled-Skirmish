/**
 * Custom resources (Heilkraft, Seelenenergie, Glaube, ...) in the abilities of a Class/Species/Talent
 * of the type "once". Shared by the Class/Species ability entries and the Talent's own ability
 * (prefixed "ability", see data/abilityOnce.mjs).
 *
 * resourceUse - the ability turns a resource into an effect, or Mana into the resource
 * (helpers/abilityRolls.mjs#useResourceAbility):
 * - kind: "none"; "heal" (a "Heal" button with Life), "damage" (a damage button of one damage type),
 *   "barrier" (a button granting Barrier) - for all three the user chooses how many points to spend
 *   and the effect is points x rate (or one of the fixed-price cures); "manaToResource" (the user
 *   chooses an amount of Mana and gets Mana x rate points); "resourceToMana" (spent points give
 *   points x rate Mana back to the user); "manaToLife" (no resource: Mana x rate Life as a heal
 *   button); "healHitDice" (a heal button that rolls points x rate hit dice - Regeneration dice -
 *   of whoever is healed); "cure" (only the fixed-price cures below); "restoreRegen" (points x rate
 *   Regeneration charges - Trefferwürfel - back); "healNegativeLife" (a heal button for points x rate
 *   Negative Life); "freeSpell" (the user casts a spell they know without paying Mana: the points spent
 *   are the spell's level, the spell's own AP cost stays - helpers/abilityRolls.mjs#useFreeSpellAbility).
 * - resource: the abbreviation (or name) of the custom resource.
 * - rate: a formula (decimals allowed, "L" = the level): the effect per point spent, or for
 *   "manaToResource" the points gained per Mana. Blank = 1. With dice ("1d4", "1d(4+2*min(floor(L/6),4))")
 *   every point rolls them: the points x dice, rolled when used.
 * - damageType: for "damage": a damage type; blank = an element of the user's Patron; "known" = the elements of
 *   the simple magic schools the user has at least on level 1 (Kampfalchemist: Elementare Bombe).
 * - bonus: for "damage": a formula added once to the damage ("@school" = the user's level in the chosen element's
 *   magic school, "@lvl", "@attributes.wil.mod", "@skills.<skill>").
 * - saveDc: for "damage": a formula; with it the chat card names a saving throw DC (half the damage on a success)
 *   of the attribute saveAttribute. Nothing is rolled for the targets.
 * - "gain" (no dialog): the ability gives its user `rate` points of the resource (a formula, "@skills.alchemy * 2"),
 *   paid by the ability's own cost - Essenz erschaffen (IE).
 * - "fullHeal" (no resource, no dialog): the user's Life is set to its maximum (the Negative Life stays as it is) and the
 *   status effects that are not permanent (Wunden and effects from items stay) end - Zweiter Wind (Krieger).
 * - "infuseWeapon" (no resource): a dagger or sword gets an elemental infusion until the next rest
 *   (helpers/bladeInfusion.mjs) - Klingentänzer Infusion.
 * - "damageRoll" (no resource, no dialog; Leerenmaid Mutation, Leerenplünderer Flügelschlag): the ability rolls
 *   damage without any attack roll or saving throw - `count` separate rolls of the dice formula `rate` ("1d4 + @attributes.wil.mod",
 *   "@leere d6"), each with its own Apply Damage button; damageType as for "damage" (a type, blank = an element of the Patron,
 *   "known" = the elements of the user's simple magic schools: the user picks one). Paid by the ability's own cost.
 * - "dodge" (no resource, no dialog; Leerenplünderer Ausweichen): a Dodge - the chat card names how many attacks get
 *   Disadvantage (formula `rate`: "@leere + @skills.reflexes + 1") and the user gets the Reflexe usage Fertigkeitspunkte
 *   like with the Dodge action. Also at the start of the user's own turn a short reminder with the free count for the round
 *   (helpers/voidAbilities.mjs).
 * - "breakEffect" (no resource, Magiebrecher Magie brechen): the user picks one of the effects on itself and it ends.
 * - "controlSpell" (no resource, Magiebrecher): Zauberkontrolle as a reaction (3 RP, 25 % of the Mana of the contested spell) or with
 *   AP (50 %); `rate` is the factor of the Mana (0.5 = half). With system.spellControlHealDivisor (Absorbieren) the user heals Mana / divisor.
 * - "consumeAll" (Mystiker Duale Verzehrung): the user picks a resource of the list in `cures` (one line each, "Yin=mana:5",
 *   "Yang=life:3") and uses up all of it for that much Mana or Life per point.
 * - "healFromUndead" (Nekromant Negative Lebensbindung): the user chooses an amount of Life that it absorbs from the controlled Untote.
 * - "commandUndead" (Nekromant Kommandiere die Untoten): a Willenskraft roll of the user for the contest against an Untoten.
 * - "attributeRoll" (Ranger Magie ausweichen): the ability rolls d20 + the modifier of the attribute saveAttribute (+ the actor's
 *   own roll bonus for it); the chat card shows the total and the note (what the roll is compared with).
 * - "bonusDie" (Ritter Überlegenheit): the ability rolls the dice formula `rate` ("1d(6 + 2 * min(floor((@lvl - 12) / 6), 2))")
 *   and the user adds the result to an own roll (the note says which). Paid by the ability's own cost and charges.
 * - "heroism" (Talent Heroisch): the user spends points of the resource `resource` on one of a list of options
 *   (helpers/talentAbilities.mjs); "rally" (Talent Inspirierender Anführer): the targeted creatures (at most the formula `rate`)
 *   get an Inspiration die and Barrier of the formula `bonus`.
 * - "nextSpell" (Talent Ley-Leser: Leylinie anzapfen): the user picks one option - a marker for the NEXT spell (one line per option in
 *   `cures`, "Label=Name of a spell item of the world"; that spell's variants of the scope "next" change the next spell cast, like an
 *   infusion) or, if the formula `rate` is set, regaining Mana ("@manaRegen * 5": @manaRegen = the passive Mana regeneration per time
 *   segment). Paid by the ability's own cost and charges.
 * - "legendaryResistance" (Talent Legendär): the user asks for the level of the creature that caused the saving throw; the failed
 *   save counts as passed and costs 1 point of the resource `resource` ("LR"), or nothing if that level is at least 12 below the
 *   user's own. Paid by the ability's own cost and charges.
 * - "regenerate" (Talent Trollhaut): the user rolls as many of their own Regeneration dice as the formula `rate` says
 *   ("@attributes.con.mod") - one Regeneration charge each, the heal like a Regeneration action; paid by the ability's own cost and charges.
 * - "sacrificeMana" (Arkane Quelle): all of the user's current Mana is given up; they get back 1 Meditation die per "rate" Mana
 *   (a formula, default 10) up to their maximum.
 * - "meditationDice" (Hochelfen Einfache Quelle): the user rolls "rate" Meditation dice (a formula, "@skills.sourceBound") for
 *   Mana, like a Meditation but without using up Meditation charges; paid by the ability's own cost and charges.
 * - "fateBattle" (Held Schlacht des Schicksals): a fight against the targeted creature; a critical hit between the two counts "rate" times
 *   (default 2), after everything else; using it again ends the fight (helpers/fateBattle.mjs).
 * - "giveLuck" (Seher Weber der Schicksale): one of the user's luck charges goes to the targeted creature, which can hold one
 *   (helpers/fateRolls.mjs).
 * - "createBloodline" (Talent Starke Gene): the user picks two attributes (not Aussehen) and a new Blutlinie item is created in the world
 *   (by the GM's client if a player uses it) whose attribute bonuses at 100% are the user's modifiers of those attributes. Works once per
 *   copy of the talent (the GM may repeat it).
 * - "dispel" (no resource; Inquisitor Bannbrecher): the user picks an effect on itself or on the targeted creature within
 *   `rate` metres and it ends.
 * - "scaledArea" (no resource; Materia Transmutatio): the user enters a number n; Mana price `rate`, radius `count` and saving throw
 *   DC `saveDc` of `saveAttribute` are formulas with "@n", `bonus` names what n counts (helpers/alchemyAbilities.mjs).
 * - "bind" (Das große Werk): a ritual for all current Mana that puts a permanent effect with the changes of `cures` on the user
 *   (free Aurastabilität needed); using it again takes it off.
 * - "fullRestore" (Stein der Weisen): Life, Negative Life and Mana back to their maximum; `cures` may name only some of
 *   them ("mana", Innere Quelle).
 * - "selfStatus": the user gets the status effects of `cures` (comma separated); `note` is a chat line.
 * - "shiftAttribute" (Metamorphosis): the user changes the targeted creature (or itself): only its looks (one charge), or
 *   one of the attributes of `cures` by 1 up or down for `count` charges, permanently and within the normal maximum. On
 *   another creature the user must first make a roll of saveAttribute against saveDc ("@target.attributes.con.mod").
 * - "revive" (Totenquelle): the targeted dead creature gets its full Life back, for a while or for good; for good locks
 *   the ability for `count` days.
 * - "spellStorage" (Gashaks Vorbereitung): spells are stored in runes, released without Mana and AP, and reloaded after a
 *   rest for their Mana; `rate` is the number of runes (Geerbte Macht, Meister der Blutlinien and Starkes Blut count).
 * - "removeStatus" (Freiheit): the user and up to `count` targeted creatures lose the statuses of `cures` (comma
 *   separated) and are immune against them for `rate` rounds; "id:n" only keeps that status from acting for n rounds.
 * - "turnAura" (Aura des Wahnsinns): an aura with a saving throw at the start of other creatures' turns, set up in the
 *   field turnAura (data/abilityResources.mjs); using the ability suppresses, resumes or widens it.
 * - "bite" (Vampirbiss): a Martial Arts attack whose damage is only the formula `rate` of type `damageType`; a hit gains
 *   the attacker as many points of `resource` (blank = none). A bitten vampire loses those points first. Lines add
 *   Wounds to it (system.bite.*).
 * - "drainWounds" (Reißende Fänge): every Wound this creature has torn with its bite deals its damage at once; the
 *   creature gains that damage times the factor `rate` in points of `resource`.
 * - "saveEffect" (Schrei der Banshee, Fesselndes Blut): see the field saveEffect (data/abilityResources.mjs).
 * - "resourceBoost" (Blutnacht): pay up to `rate` points of `resource`; the next damage spell deals that much more.
 * - "absorbEnergy" (Nekrotische Ernährung): the user enters an amount; amount x `rate` points of `resource`; a warning
 *   once more than `count` points were gained this way within a day.
 * - "drinkBlood" (Vampirische Natur): the user drinks from the targeted creature and enters how many 200 ml; each
 *   gives (sum of its str, dex, con, per, aur, app values) x `rate` points of `resource`, rounded up - 1 if it has no
 *   modifier in any of them.
 * - "doubleSkill" (Tagläufer): the skill `cures` counts twice for `rate` rounds; if that reaches its maximum of 10 and
 *   `count` names an immunity skill, the user has that too.
 * - "gainRestore" (Avatar der Leere): take 1 point of the resource, then restore Life or Mana (the user picks) by
 *   `rate`, a formula worked out after the point was taken (helpers/voidAvatar.mjs).
 * - "combo" (Mutation des Avatars): uses the abilities named in `rate` (one per line) that the owner has and has not
 *   used this round, without their own costs, and locks them for the round (helpers/voidAvatar.mjs).
 * - "groupRally" (Ruf der Herde): the user picks allies within `rate` metres (itself included); they lose the statuses of
 *   `cures` and get `bonus` Barrier for `count` rounds, after which the Barrier goes and the statuses return
 *   (helpers/groupRally.mjs).
 * - "areaStatus" (Melodie des Friedens): every creature within `rate` metres, the user included, gets the statuses of
 *   `cures` for `count` rounds (helpers/areaStatus.mjs).
 * - "primeAttack" (Adlerauge): the next attack of the kinds `cures` ("ranged, spell") has the traits of `bonus`
 *   ("autoHit, maximize") and `rate` further damage (helpers/primedAttack.mjs).
 * - "plagueMana", "plagueDrain" (Seuchenmacht): see helpers/pestilence.mjs.
 * - "markStatus" (Crunch): see helpers/holdDamage.mjs.
 * - "huntCall", "drag", "markTarget" (mark key in `resource`), "shareSight" (reach in `rate` metres): see
 *   helpers/beastAbilities.mjs.
 * - "steal" (Raub): takes from the targeted creature for `count` rounds `rate` points of an attribute, up to `rate`
 *   levels of a skill, or `bonus` Life or Mana; `cures` may limit the choice (helpers/steal.mjs).
 * - "forgeBloodline" (Hexenmeister): opens the window that merges Blutlinien into a new one (apps/bloodline-forge.mjs).
 * - "swapPlaces" (no resource; Marionettenspieler): the user's token and the targeted one swap their places.
 * - "markSubordinates" (no resource; Meisterstück, Horde): the targeted creatures get an effect with the changes of `cures`
 *   as long as the user keeps them marked (using it on a marked one takes the mark off).
 * - "cultivate" (Kultivierung der Gesetze): opens the window that meditates for points of the resource (`rate` per hour)
 *   and spends them on attributes, skill points, maximum Mana and Life (apps/cultivation.mjs).
 * - "chooseSpell" (no resource; Dominiere das Schlachtfeld): the user picks one of the spells of `cures` (one UUID per
 *   line) and it is cast for the ability's own cost.
 * - "drawTalisman" (Talismankrieger): the user picks a talisman of the list `cures`
 *   ("Name | spell UUID, spell or summon | skill=level | curse", helpers/talismans.mjs) and draws it for one item `rate`.
 * - "zone" (Verzerrter Raum, Zeitbruch): puts up the area of the field zone (data/abilityResources.mjs); used again it ends.
 * - "chargeLoss" (Goldene Feder): one charge of the ability named in `cures` is lost until the owner has given `count`
 *   Regeneration charges for it to grow back (helpers/deathAbilities.mjs).
 * - offerConcealment: for "targetStatus": the user may state to be outside the target's perception and then counts as
 *   concealed towards that target only (Schemen, helpers/rogueAbilities.mjs#isConcealedFrom).
 * - enemyDouble / noEnemyGain: for "damage": the damage counts twice against Patronsfeinde / does not count for the
 *   resource gain from damaging them (Bischof Inquisition).
 * - count: for "damageRoll": how many separate rolls (a formula, "@leere"); blank = 1.
 * - note: an optional line for the chat card; every {formula} in it is replaced by the evaluated formula ("Reichweite:
 *   {10 + 4 * @leere} m"). Kinds "gain", "damageRoll", "dodge".
 * - boostTarget: for "gain" together with `bonus` (a dice formula, "(1 + min(floor(@lvl / 6), 4))d(4 + 2 * min(floor(@lvl / 6), 4))"):
 *   the ability also puts a "Bis Nutzung" effect with that extra damage on its user for the next attack of the target kind
 *   (one of the Mana-Verstärkung targets, helpers/manaBoost.mjs) - Leerenschläger verstärkter Angriff.
 * - cures: for "heal", extra effects with a fixed price, one per line as "Name=Cost"
 *   ("Einfache Krankheit=5"); they only post a note in the chat.
 *
 * resourceCost - the resource is a price of the ability, paid on top of its AP/RP/Mana cost:
 * - resource: the abbreviation (or name); blank = no such price.
 * - amount: a formula for the points ("1", "L / 2").
 */

import { MANA_BOOST_TARGETS } from "./manaBoost.mjs";
import { SHAPE_ATTRIBUTE_GROUPS, SHAPE_ATTRIBUTE_MODES, SHAPE_SKILL_MODES, SHAPE_LIFE_MODES, SHAPE_DEFAULTS } from "../helpers/shapeRules.mjs";

export const RESOURCE_USE_KINDS = Object.freeze(["none", "huntCall", "drag", "markTarget", "shareSight", "markStatus", "plagueMana", "plagueDrain", "heal", "damage", "barrier", "manaToResource", "resourceToMana", "manaToLife", "healHitDice", "cure", "restoreRegen", "healNegativeLife", "freeSpell", "absorbLife", "gain", "fullHeal", "damageRoll", "dodge", "infuseWeapon", "breakEffect", "controlSpell", "consumeAll", "healFromUndead", "commandUndead", "attributeRoll", "bonusDie", "heroism", "rally", "nextSpell", "legendaryResistance", "regenerate", "createBloodline", "sacrificeMana", "meditationDice", "fateBattle", "giveLuck", "dispel", "sale", "targetStatus", "scaledArea", "bind", "fullRestore", "gainRestore", "combo", "forgeBloodline", "swapPlaces", "markSubordinates", "cultivate", "chooseSpell", "drawTalisman", "selfStatus", "shiftAttribute", "revive", "spellStorage", "removeStatus", "turnAura", "bite", "drainWounds", "saveEffect", "resourceBoost", "absorbEnergy", "drinkBlood", "doubleSkill", "shapeshift", "groupRally", "areaStatus", "primeAttack", "steal", "diveAttack", "toggleAbility", "zone", "chargeLoss", "distanceStrike", "escapeMark", "markPoison"]);

/**
 * @param {object} fields   foundry.data.fields
 * @return {foundry.data.fields.SchemaField}
 */
export function buildResourceUseField(fields) {
  return new fields.SchemaField({
    kind: new fields.StringField({ required: true, blank: false, initial: "none", choices: RESOURCE_USE_KINDS }),
    resource: new fields.StringField({ required: true, blank: true, initial: "" }),
    rate: new fields.StringField({ required: true, blank: true, initial: "1" }),
    damageType: new fields.StringField({ required: true, blank: true, initial: "" }),
    cures: new fields.StringField({ required: true, blank: true, initial: "" }),
    bonus: new fields.StringField({ required: true, blank: true, initial: "" }),
    count: new fields.StringField({ required: true, blank: true, initial: "" }),
    note: new fields.StringField({ required: true, blank: true, initial: "" }),
    boostTarget: new fields.StringField({ required: true, blank: true, initial: "", choices: ["", ...Object.keys(MANA_BOOST_TARGETS)] }),
    saveDc: new fields.StringField({ required: true, blank: true, initial: "" }),
    saveAttribute: new fields.StringField({ required: true, blank: true, initial: "" }),
    enemyDouble: new fields.BooleanField({ initial: false }),
    noEnemyGain: new fields.BooleanField({ initial: false }),
    offerConcealment: new fields.BooleanField({ initial: false }),
    shape: buildShapeField(fields),
  });
}

/**
 * The settings of kind "shapeshift" (helpers/shapeshift.mjs): take the form of an NPC.
 * - forms: the NPCs to choose from, names or uuids, separated by commas; blank = the GM picks any NPC.
 * - attributes: which are taken over ("physical": str, dex, con, per, app; "mental": wil, aur, cha); attributeMode
 *   "replace" or "add" (own value on top); attributeBonus: "con: 2" (formulas), added to the taken values.
 * - skills: "own" or "form". life: "own" (unchanged), "barrier" (the form's Life as Barrier, the shape ends with it) or
 *   "form" (the form's Life pool, the shape ends at 0 and the own Life returns).
 * - rounds: a formula, blank = until ended. canEnd / endApCost: ending it by oneself. keepGear: equipment stays in use.
 * - exhaustionOnZero: levels of Erschöpfung if the form's Life falls to 0.
 * @param {object} fields   foundry.data.fields
 * @return {foundry.data.fields.SchemaField}
 */
function buildShapeField(fields) {
  return new fields.SchemaField({
    forms: new fields.StringField({ required: true, blank: true, initial: "" }),
    attributes: new fields.StringField({ required: true, blank: false, initial: "physical", choices: Object.keys(SHAPE_ATTRIBUTE_GROUPS) }),
    attributeMode: new fields.StringField({ required: true, blank: false, initial: "replace", choices: SHAPE_ATTRIBUTE_MODES }),
    attributeBonus: new fields.StringField({ required: true, blank: true, initial: "" }),
    skills: new fields.StringField({ required: true, blank: false, initial: "own", choices: SHAPE_SKILL_MODES }),
    life: new fields.StringField({ required: true, blank: false, initial: "own", choices: SHAPE_LIFE_MODES }),
    rounds: new fields.StringField({ required: true, blank: true, initial: "" }),
    canEnd: new fields.BooleanField({ initial: SHAPE_DEFAULTS.canEnd }),
    endApCost: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
    keepGear: new fields.BooleanField({ initial: false }),
    exhaustionOnZero: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
  });
}

/**
 * @param {object} fields   foundry.data.fields
 * @return {foundry.data.fields.SchemaField}
 */
export function buildResourceCostField(fields) {
  return new fields.SchemaField({
    resource: new fields.StringField({ required: true, blank: true, initial: "" }),
    amount: new fields.StringField({ required: true, blank: true, initial: "1" }),
  });
}

/** The blank values of the fields (a Class's spelled-out default entries need them). */
export const RESOURCE_USE_DEFAULTS = Object.freeze({ kind: "none", resource: "", rate: "1", damageType: "", cures: "", bonus: "", count: "", note: "", boostTarget: "", saveDc: "", saveAttribute: "", enemyDouble: false, noEnemyGain: false, offerConcealment: false, shape: SHAPE_DEFAULTS });
export const RESOURCE_COST_DEFAULTS = Object.freeze({ resource: "", amount: "1" });
