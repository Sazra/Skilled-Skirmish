/**
 * Custom resources tied to a single Class/Species ability (not to the whole item):
 *
 * - grantedResources: ids of resource definitions (world setting "resourceDefinitions") the actor
 *   gets while this ability counts - an option only once chosen, a Class ability once its level is
 *   reached (helpers/abilityChoice.mjs#isAbilityAvailable). So a school's resource depends on the
 *   chosen school (helpers/resourceDefinitions.mjs#getGrantedDefinitionIds).
 * - resourceTriggers: rows that change a resource when something happens to the owner
 *   (helpers/resourceTriggers.mjs):
 *   - event: "attackRoll" (the owner's attack has been evaluated against a target - @amount = the attack roll that
 *     counted, a hit or a miss), "kill" (the owner kills a creature - @amount = its level), "damageTaken" (the owner
 *     takes damage - @amount = the damage), "weaponDamageDealt" (the owner damages with a weapon or
 *     Martial Arts), "damageDealt" (any damage) - for the last two @amount = the damage dealt.
 *   - event "spellCast": the owner casts a spell - @amount = the level of the spell (at least 1); the row's schools
 *     filter names the schools of the spell (Mystiker: light -> Yang, dark -> Yin; Nekromant: death, heal = @amount, no resource).
 *   - event "deathNearby": another creature within `radius` metres dies (whoever caused it) - @amount = the sum of
 *     its attribute modifiers (at least 0). "assassinationKill": the owner kills with an Attentat (a hit from
 *     Concealment) - @amount = 1.
 *   - effect: "gain" (the resource rises by the amount), "spend" (it falls by the amount, at most
 *     what the owner has) or "status" (the owner gets the status effect `status`; no resource).
 *   - note: an optional line for the chat card of a "status" row; every {formula} in it is evaluated.
 *   - resource: the abbreviation (or name) of the resource; blank only together with a heal (the owner heals by it).
 *   - amount: a formula (default "@amount").
 *   - heal: optional formula for Life the owner regains, "@amount" = the points really gained/spent
 *     ("@skills.health * @amount").
 *   - targetStatus: optional status id - the row only fires if the creature that was hit (or that hit the owner)
 *     has stacks of it (Blutmal).
 *   - schools: optional, comma separated magic school keys ("blood, witchery") - the row only fires if the damage
 *     comes from a spell of one of them. The word "bloodline" stands for the schools the owner's Blutlinien-Talente
 *     give skill levels in.
 *   - attackKinds: optional, comma separated kinds of attack ("martialArts, infusion", also meleeWeapon, rangedWeapon,
 *     spell) - the row only fires for damage (or the attack roll) of such an attack; "infusion" = a weapon with the Infusion property
 *     (Explosive Hiebe).
 *   - targetPatronEnemy: the row only fires for damage dealt to an enemy of the owner's Patrons (helpers/patronEnemies.mjs,
 *     Glaube of Bischof/Heiliger/Inquisitor); of several such rows for one resource only the highest amount counts.
 *   - refundMana: for "gain" on the event "attackRoll" of a spell: the points first pay back the Mana the spell cost
 *     (the Kinetiker's KE pay for his Kampfkunst spell); the resource only gets what is left.
 * - woundBurst: a hit with a weapon or Martial Arts on a wounded creature makes every wounded creature
 *   within the radius suffer the damage of its Wounds, and the owner heals the damage dealt (Blutvortex).
 *   enabled; radius in metres; requires = the name of a self effect ability (Blutrage) that must be
 *   running, blank = none. helpers/woundBurst.mjs.
 * - attackStatus: a hit gives the target stacks of a status (Schwere Hand: Benommenheit). kind: "any" (weapons
 *   and Martial Arts), "martialArts", "weapon" or "spellDamage" (damage of a spell, of damageType if set - applied
 *   with the damage, also half damage on a miss; Erschütterungen); status: the status id ("dazed", "restrained"); chance: a
 *   formula, a d20 roll at most that gives the stacks (blank = always); stacks; ifHasStacks: stacks given
 *   without a roll if the target already has the status; ifHasAutoHit: such an attack always hits; weaponType: only attacks
 *   with that weapon skill; critOnly: only a critical hit; onTechniques: names of Techniques (comma separated) whose use
 *   also gives the stacks (Schlag auf den Kopf). helpers/attackStatus.mjs.
 * - inspirationUse: the ability spends Inspiration charges (the "Inspirationswürfel" of the Bard), helpers/
 *   abilityRolls.mjs#useInspirationAbility. enabled; kind: "pay" (only pays the charges, the ability does what
 *   its spell/text says), "roll" (rolls the die and shows it), "rp" (gains RP: amount), "mana" (asks how many
 *   dice, gains the rolled total + the regeneration bonus per die as Mana), "bonus" (rolls the die once and
 *   adds it to the next roll(s) named in targets: weaponDamage, spellDamage, spellAttack - until used - or
 *   armorClass for a round; several targets = the user chooses), "extraDamage" (extra damage until used: amount
 *   is a dice formula, "@insp" = the die size, targets one of the Mana-Verstärkung targets), "barrier" (a barrier
 *   of amount for the apply button), "spell" (casts the spell named in spell without Mana); charges: how many
 *   dice one use costs (for "mana" the most dice).
 * - attackBonus: while the ability's conditions hold for the attack (also attack checks like "target has status
 *   X"), a weapon/Martial Arts attack of that kind gets a Trefferbonus (hit formula) and Zusatzschaden (damage
 *   dice formula, "[patron]" = an element of the Patron). helpers/attackBonus.mjs (Zeichen des Fanatikers).
 * - statusGain: whenever an attack of this creature gives a target stacks of one of the listed statuses (ids,
 *   comma separated, blank = any), the creature gains Mana or Life (kind: mana, life or choice = it picks), amount
 *   a formula, at least 1 (Fluchvampirismus). helpers/attackStatus.mjs#applyStatusGains.
 * - barrierGrant: the ability gives its owner Barrier (helpers/livingBarrier.mjs, Krieger der Natur Lebende Rüstung): enabled; amount
 *   a formula ("@lvl"); onRest: the lowest Pause ("erholung", "anpassung", "genesung") after which the Barrier is granted (not
 *   stackable, blank = never); turnRefill: at the start of the owner's turn the Barrier is granted again if it fell to 0 by damage
 *   since - each time costs one charge of the ability (chargesFormula / chargeRecovery of the ability).
 * - freeOvercharge: the owner may take 1 point of the resource when casting a spell to Überladen it for free (no extra Mana,
 *   AP or duration; helpers/spell-rolls.mjs#chooseSpellCastOptions, Leerenmaid): enabled; resource the abbreviation; levels a
 *   formula for how many Überladungsstufen that gives ("min(1 + floor(@lvl / 6), 5)"). Together with a paid Überladung the total
 *   is limited to the owner's maximum Überladung + 1.
 * - sneakSave: a hit from Concealment lets the target roll a saving throw (attribute, dc formula); on a failure
 *   the damage is dealt again (Todesstich). helpers/attackStatus.mjs.
 * - lifeSave: damage that would take the owner's Life to 0 lets it roll a saving throw first (attribute, dc formula + dcStep for
 *   every use since the last rest); on a success the Life cannot fall to 0 until the owner's next turn (Unsterbliche Wut).
 *   helpers/lifeSave.mjs.
 */

export const RESOURCE_TRIGGER_EVENTS = Object.freeze(["kill", "damageTaken", "weaponDamageDealt", "damageDealt", "attackRoll", "spellCast", "deathNearby", "assassinationKill"]);
export const RESOURCE_TRIGGER_EFFECTS = Object.freeze(["gain", "spend", "status"]);
export const ATTACK_STATUS_KINDS = Object.freeze(["any", "martialArts", "weapon", "spell"]);
export const STATUS_GAIN_KINDS = Object.freeze(["choice", "mana", "life"]);
export const INSPIRATION_USE_KINDS = Object.freeze(["pay", "roll", "rp", "mana", "bonus", "extraDamage", "barrier", "spell", "allies"]);

/**
 * @param {object} fields   foundry.data.fields
 * @return {Object<string, foundry.data.fields.DataField>}
 */
export function buildAbilityResourceFields(fields) {
  return {
    grantedResources: new fields.ArrayField(new fields.StringField({ required: true, blank: false })),
    resourceTriggers: new fields.ArrayField(new fields.SchemaField({
      event: new fields.StringField({ required: true, blank: false, initial: "kill", choices: RESOURCE_TRIGGER_EVENTS }),
      effect: new fields.StringField({ required: true, blank: false, initial: "gain", choices: RESOURCE_TRIGGER_EFFECTS }),
      resource: new fields.StringField({ required: true, blank: true, initial: "" }),
      amount: new fields.StringField({ required: true, blank: true, initial: "@amount" }),
      heal: new fields.StringField({ required: true, blank: true, initial: "" }),
      targetStatus: new fields.StringField({ required: true, blank: true, initial: "" }),
      schools: new fields.StringField({ required: true, blank: true, initial: "" }),
      attackKinds: new fields.StringField({ required: true, blank: true, initial: "" }),
      refundMana: new fields.BooleanField({ initial: false }),
      targetPatronEnemy: new fields.BooleanField({ initial: false }),
      status: new fields.StringField({ required: true, blank: true, initial: "" }),
      // For "deathNearby": how far away (m) the death may be; 0 = anywhere.
      radius: new fields.NumberField({ required: true, nullable: false, min: 0, initial: 0 }),
      note: new fields.StringField({ required: true, blank: true, initial: "" }),
    })),
    // The spells (names, one per line) whose use lets the owner take back a charge of this ability, with a button in the
    // chat once the spell had its effect (Inquisitor Bannbrecher: Zauberkontrolle, Hebe Fluch auf).
    chargeOnSpells: new fields.StringField({ required: true, blank: true, initial: "" }),
    // The ability replaces the abilities of the name "ability" (Tempelritter: Überlegenheit), which then are not listed. An
    // owner of one of those gets chargeFactor times the charges and the dice formula "rate" (kind "bonusDie") instead.
    supersedes: new fields.SchemaField({
      ability: new fields.StringField({ required: true, blank: true, initial: "" }),
      chargeFactor: new fields.NumberField({ required: true, nullable: false, min: 0, initial: 1 }),
      rate: new fields.StringField({ required: true, blank: true, initial: "" }),
    }),
    // An ability the owner can get from two Classes (Rasende Wut: Barbar and Ulfsark): only the first one is listed and
    // used. "@copies" in its charge formula and self effect values says how often the owner has it.
    mergeCopies: new fields.BooleanField({ required: true, initial: false }),
    // While the ability counts, the sheet shows the class under this name (Bischof -> Kardinal).
    classTitle: new fields.StringField({ required: true, blank: true, initial: "" }),
    // Kind "turnAura" (helpers/turnAura.mjs): creatures starting their turn within `radius` m roll `attribute` against
    // `dc` (a formula of the owner) or get `status`. `boosts` ("3=12, 5=30": from that Blutlinien charge factor on, that
    // radius) widen it for boostApCost AP; from freeSuppressFactor on, suppressing needs no Concentration (0 = never).
    turnAura: new fields.SchemaField({
      radius: new fields.NumberField({ required: true, nullable: false, min: 0, initial: 6 }),
      attribute: new fields.StringField({ required: true, blank: false, initial: "wil" }),
      dc: new fields.StringField({ required: true, blank: true, initial: "" }),
      status: new fields.StringField({ required: true, blank: true, initial: "madnessShort" }),
      boosts: new fields.StringField({ required: true, blank: true, initial: "" }),
      boostApCost: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 1 }),
      freeSuppressFactor: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
    }),
    // Tyrannische Aura (helpers/rollAura.mjs): while the ability is on, every other creature within the radius gets this
    // on all its d20 rolls, by its level compared with the owner's. 0 radius = none.
    rollAura: new fields.SchemaField({
      radius: new fields.NumberField({ required: true, nullable: false, min: 0, initial: 0 }),
      lower: new fields.NumberField({ required: true, nullable: false, integer: true, initial: -5 }),
      equal: new fields.NumberField({ required: true, nullable: false, integer: true, initial: -2 }),
      higher: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0 }),
    }),
    // Majestätische Aura (helpers/inspirationAura.mjs): while the ability is on, an ally starting its turn within the
    // radius without an Inspiration die gets one for one of the owner's Inspiration charges. 0 radius = none.
    inspirationAura: new fields.SchemaField({
      radius: new fields.NumberField({ required: true, nullable: false, min: 0, initial: 0 }),
    }),
    // Seelenraubendes Gift (helpers/soulPoison.mjs): a creature that survives this owner's poison loses one
    // Fertigkeitspunkt of the skill per round it lasted (the rest as maximum Life damage); the owner gains them.
    poisonHarvest: new fields.SchemaField({
      skill: new fields.StringField({ required: true, blank: true, initial: "" }),
    }),
    woundBurst: new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      radius: new fields.NumberField({ required: true, nullable: false, min: 0, initial: 10 }),
      requires: new fields.StringField({ required: true, blank: true, initial: "" }),
    }),
    attackStatus: new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      kind: new fields.StringField({ required: true, blank: false, initial: "any", choices: [...ATTACK_STATUS_KINDS, "spellDamage"] }),
      // Kind "spellDamage": only when a spell deals damage of this type (Erschütterungen: "earth"); blank = any.
      damageType: new fields.StringField({ required: true, blank: true, initial: "" }),
      status: new fields.StringField({ required: true, blank: true, initial: "dazed" }),
      chance: new fields.StringField({ required: true, blank: true, initial: "" }),
      stacks: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 1 }),
      ifHasStacks: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      ifHasAutoHit: new fields.BooleanField({ initial: false }),
      // Only attacks with this weapon skill ("bluntWeapon"); blank = every one.
      weaponType: new fields.StringField({ required: true, blank: true, initial: "" }),
      // Only a critical hit gives the stacks (Schlag auf den Kopf).
      critOnly: new fields.BooleanField({ initial: false }),
      // Technique names (comma separated): a hit that used one of these Techniques gives the stacks too, critical or not.
      onTechniques: new fields.StringField({ required: true, blank: true, initial: "" }),
      // With a DC the hit gives no status at once: the target rolls saveAttribute against saveDc (a formula) and gets the
      // status on a failure, for saveRounds rounds (0 = until cured). Linie der Giftzähne.
      saveAttribute: new fields.StringField({ required: true, blank: true, initial: "con" }),
      saveDc: new fields.StringField({ required: true, blank: true, initial: "" }),
      saveRounds: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
    }),
    // An unarmed attack the ability gives its owner (Giftbiss): formula = its dice (blank = those of the own unarmed
    // attack), damage = further damage with its own type ("1d4[poison]"), and a saving throw on a hit. saveStatus may name
    // one status per level: "poisonMild, poisonMedium@12, poisonSevere@24".
    naturalAttack: new fields.SchemaField({
      name: new fields.StringField({ required: true, blank: true, initial: "" }),
      formula: new fields.StringField({ required: true, blank: true, initial: "" }),
      damage: new fields.StringField({ required: true, blank: true, initial: "" }),
      damageType: new fields.StringField({ required: true, blank: true, initial: "piercing" }),
      apCost: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 3 }),
      saveStatus: new fields.StringField({ required: true, blank: true, initial: "" }),
      saveAttribute: new fields.StringField({ required: true, blank: true, initial: "con" }),
      saveDc: new fields.StringField({ required: true, blank: true, initial: "" }),
    }),
    // Adds to the granted attack of that name (Lähmendes Gift): a hit gives hitStatus; a creature poisoned by its saving
    // throw also gets tickStatus every time that poison deals damage.
    attackRider: new fields.SchemaField({
      attack: new fields.StringField({ required: true, blank: true, initial: "" }),
      hitStatus: new fields.StringField({ required: true, blank: true, initial: "" }),
      tickStatus: new fields.StringField({ required: true, blank: true, initial: "" }),
    }),
    // Blutrausch: every weapon or unarmed attack in a Combat adds 1 to the hit bonus of the next ones, up to max; lost after
    // keep rounds without an attack. Both are formulas.
    attackStack: new fields.SchemaField({
      max: new fields.StringField({ required: true, blank: true, initial: "" }),
      keep: new fields.StringField({ required: true, blank: true, initial: "" }),
    }),
    // Crunch: a creature the owner holds (status, given in the owner's turn or assigned with the kind "markStatus") takes
    // damage (a formula of the owner, "@ac") at the start of its own turns.
    holdDamage: new fields.SchemaField({
      status: new fields.StringField({ required: true, blank: true, initial: "" }),
      damage: new fields.StringField({ required: true, blank: true, initial: "" }),
      damageType: new fields.StringField({ required: true, blank: true, initial: "blunt" }),
    }),
    // Silberzunge: Advantage on rolls of that skill against creatures marked with that key (kind "markTarget").
    markAdvantage: new fields.SchemaField({
      mark: new fields.StringField({ required: true, blank: true, initial: "" }),
      skill: new fields.StringField({ required: true, blank: true, initial: "" }),
    }),
    // Hasenglück: after a failed saving throw (no critical failure) the owner is asked whether to spend a use and pass.
    saveRescue: new fields.BooleanField({ initial: false }),
    statusGain: new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      statuses: new fields.StringField({ required: true, blank: true, initial: "" }),
      kind: new fields.StringField({ required: true, blank: false, initial: "choice", choices: STATUS_GAIN_KINDS }),
      amount: new fields.StringField({ required: true, blank: true, initial: "1" }),
    }),
    attackBonus: new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      kind: new fields.StringField({ required: true, blank: false, initial: "any", choices: ATTACK_STATUS_KINDS }),
      hit: new fields.StringField({ required: true, blank: true, initial: "" }),
      damage: new fields.StringField({ required: true, blank: true, initial: "" }),
    }),
    sneakSave: new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      attribute: new fields.StringField({ required: true, blank: false, initial: "con" }),
      dc: new fields.StringField({ required: true, blank: true, initial: "" }),
    }),
    lifeSave: new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      attribute: new fields.StringField({ required: true, blank: false, initial: "con" }),
      dc: new fields.StringField({ required: true, blank: true, initial: "" }),
      // "use": instead of a saving throw the owner is asked whether to use the ability (Dem Tod trotzen).
      mode: new fields.StringField({ required: true, blank: true, initial: "", choices: ["", "use"] }),
      dcStep: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
    }),
    barrierGrant: new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      amount: new fields.StringField({ required: true, blank: true, initial: "@lvl" }),
      onRest: new fields.StringField({ required: true, blank: true, initial: "", choices: ["", "erholung", "anpassung", "genesung"] }),
      turnRefill: new fields.BooleanField({ initial: false }),
    }),
    freeOvercharge: new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      resource: new fields.StringField({ required: true, blank: true, initial: "" }),
      levels: new fields.StringField({ required: true, blank: true, initial: "1" }),
      // Blank: the owner takes 1 point for all the levels. Set: the price per level in points of the resource, spent
      // ("@spellMana" = the base Mana cost of the spell; Blutnacht).
      cost: new fields.StringField({ required: true, blank: true, initial: "" }),
    }),
    // At the start of the owner's turn: heals `heal` and pays `cost` points of the resource, nothing without enough
    // points or after damage of a type in blockedTypes ("light, silvered") since the last turn (Vampirische Natur).
    turnRegeneration: new fields.SchemaField({
      heal: new fields.StringField({ required: true, blank: true, initial: "" }),
      resource: new fields.StringField({ required: true, blank: true, initial: "" }),
      cost: new fields.StringField({ required: true, blank: true, initial: "" }),
      blockedTypes: new fields.StringField({ required: true, blank: true, initial: "" }),
    }),
    // Kind "saveEffect" (helpers/bloodAbilities.mjs): every targeted creature rolls `attribute` against `dc`; on a
    // failure the damage and the status (with stacks, for `rounds`), on a success half the damage (successHalf) and
    // successStacks. ritualCost / ritualHours: the same as a ritual outside combat ("@target.level").
    saveEffect: new fields.SchemaField({
      // A cone of that many metres towards the first target catches further creatures; attribute2: the creature may roll
      // that attribute instead; devour: a failure swallows it (helpers/devour.mjs).
      cone: new fields.NumberField({ required: true, nullable: false, min: 0, initial: 0 }),
      attribute2: new fields.StringField({ required: true, blank: true, initial: "" }),
      devour: new fields.BooleanField({ initial: false }),
      dc: new fields.StringField({ required: true, blank: true, initial: "" }),
      attribute: new fields.StringField({ required: true, blank: false, initial: "wil" }),
      damage: new fields.StringField({ required: true, blank: true, initial: "" }),
      damageType: new fields.StringField({ required: true, blank: true, initial: "" }),
      status: new fields.StringField({ required: true, blank: true, initial: "" }),
      stacks: new fields.StringField({ required: true, blank: true, initial: "1" }),
      successStacks: new fields.StringField({ required: true, blank: true, initial: "" }),
      successHalf: new fields.BooleanField({ initial: false }),
      rounds: new fields.StringField({ required: true, blank: true, initial: "" }),
      ritualCost: new fields.StringField({ required: true, blank: true, initial: "" }),
      ritualResource: new fields.StringField({ required: true, blank: true, initial: "" }),
      ritualHours: new fields.StringField({ required: true, blank: true, initial: "" }),
    }),
    // Kind "zone" (helpers/zones.mjs; Verzerrter Raum, Zeitbruch): an area of `radius` m around the owner for `rounds`
    // rounds. At the start of a turn inside it: `setAp` (dice) replaces the Action Points; `diceSchool`/`diceType`/`dice`:
    // spells of that school and damage type roll that many more damage dice; `table`: at the start of the owner's turn
    // one entry is drawn for the whole round (a save of `saveAttribute` against `dc` or get `status`, or passive Mana
    // regeneration).
    zone: new fields.SchemaField({
      radius: new fields.NumberField({ required: true, nullable: false, min: 0, initial: 10 }),
      rounds: new fields.StringField({ required: true, blank: true, initial: "10" }),
      setAp: new fields.StringField({ required: true, blank: true, initial: "" }),
      diceSchool: new fields.StringField({ required: true, blank: true, initial: "" }),
      diceType: new fields.StringField({ required: true, blank: true, initial: "" }),
      dice: new fields.StringField({ required: true, blank: true, initial: "" }),
      table: new fields.ArrayField(new fields.SchemaField({
        text: new fields.StringField({ required: true, blank: true, initial: "" }),
        saveAttribute: new fields.StringField({ required: true, blank: true, initial: "" }),
        dc: new fields.StringField({ required: true, blank: true, initial: "" }),
        status: new fields.StringField({ required: true, blank: true, initial: "" }),
        manaRegen: new fields.BooleanField({ initial: false }),
      })),
    }),
    // What happens when the owner dies (helpers/deathAbilities.mjs). "nextTurn" (Phönix): revived at its next turn for a
    // charge; without one left it is revived too and the maximum is one lower for `cutDays` days. "perfect" (Perfekte
    // Wiedergeburt): at once, completely restored, for a charge (charge factors of the blood do not count).
    onDeath: new fields.SchemaField({
      mode: new fields.StringField({ required: true, blank: true, initial: "", choices: ["", "nextTurn", "perfect"] }),
      cutDays: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 6 }),
    }),
    inspirationUse: new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      kind: new fields.StringField({ required: true, blank: false, initial: "pay", choices: INSPIRATION_USE_KINDS }),
      charges: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 1 }),
      amount: new fields.StringField({ required: true, blank: true, initial: "" }),
      targets: new fields.StringField({ required: true, blank: true, initial: "" }),
      spell: new fields.StringField({ required: true, blank: true, initial: "" }),
    }),
    // Items (uuid per line, world items) the owner gets once the ability counts, if it has none of that name yet -
    // Held: the talent Heroisch (helpers/grantedItems.mjs).
    grantItems: new fields.StringField({ required: true, blank: true, initial: "" }),
    // What the ability changes about the owner's Blutlinien (Hexe/-r, Hexenmeister; the best value of all abilities
    // counts, helpers/hexenmeisterRules.mjs#combineBloodlineBoosts): tier = tiers on top for every line with an effect,
    // chargeFactor = times the charges of the Blutlinie abilities, extraScale = times the extra uses of
    // system.bloodlineExtraCharges (Starkes Blut), chargeResource + chargeCost = a use may be paid with that many
    // points instead of a charge, resourceFactor = a factor formulas of Blutlinie resources may use
    // ("@bloodlineResourceFactor", Seelensammler).
    bloodlineBoost: new fields.SchemaField({
      tier: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      chargeFactor: new fields.NumberField({ required: true, nullable: false, integer: true, min: 1, initial: 1 }),
      extraScale: new fields.NumberField({ required: true, nullable: false, integer: true, min: 1, initial: 1 }),
      chargeResource: new fields.StringField({ required: true, blank: true, initial: "" }),
      chargeCost: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 0 }),
      resourceFactor: new fields.NumberField({ required: true, nullable: false, integer: true, min: 1, initial: 1 }),
    }),
    // Spells (one per line, "Name" or "Name=rounds" for a shortened duration) the owner may cast for apCost AP
    // instead of their casting time - Seher, Lesen des Gewebes (helpers/fateRules.mjs#findQuickCast).
    quickCast: new fields.SchemaField({
      spells: new fields.StringField({ required: true, blank: true, initial: "" }),
      apCost: new fields.NumberField({ required: true, nullable: false, integer: true, min: 0, initial: 3 }),
    }),
  };
}

/** The blank values of those fields, for a Class's spelled-out default ability entries. */
export const ABILITY_RESOURCE_DEFAULTS = Object.freeze({ grantedResources: Object.freeze([]), resourceTriggers: Object.freeze([]), turnAura: Object.freeze({ radius: 6, attribute: "wil", dc: "", status: "madnessShort", boosts: "", boostApCost: 1, freeSuppressFactor: 0 }), woundBurst: Object.freeze({ enabled: false, radius: 10, requires: "" }), attackStatus: Object.freeze({ enabled: false, kind: "any", status: "dazed", chance: "", stacks: 1, ifHasStacks: 0, ifHasAutoHit: false, weaponType: "", critOnly: false, onTechniques: "", saveAttribute: "con", saveDc: "", saveRounds: 0 }), attackBonus: Object.freeze({ enabled: false, kind: "any", hit: "", damage: "" }), statusGain: Object.freeze({ enabled: false, statuses: "", kind: "choice", amount: "1" }), sneakSave: Object.freeze({ enabled: false, attribute: "con", dc: "" }), lifeSave: Object.freeze({ enabled: false, attribute: "con", dc: "", mode: "", dcStep: 0 }), rollAura: Object.freeze({ radius: 0, lower: -5, equal: -2, higher: 0 }), naturalAttack: Object.freeze({ name: "", formula: "", damage: "", damageType: "piercing", apCost: 3, saveStatus: "", saveAttribute: "con", saveDc: "" }), attackRider: Object.freeze({ attack: "", hitStatus: "", tickStatus: "" }), attackStack: Object.freeze({ max: "", keep: "" }), holdDamage: Object.freeze({ status: "", damage: "", damageType: "blunt" }), markAdvantage: Object.freeze({ mark: "", skill: "" }), saveRescue: false, inspirationAura: Object.freeze({ radius: 0 }), poisonHarvest: Object.freeze({ skill: "" }), barrierGrant: Object.freeze({ enabled: false, amount: "@lvl", onRest: "", turnRefill: false }), freeOvercharge: Object.freeze({ enabled: false, resource: "", levels: "1", cost: "" }), turnRegeneration: Object.freeze({ heal: "", resource: "", cost: "", blockedTypes: "" }), zone: Object.freeze({ radius: 10, rounds: "10", setAp: "", diceSchool: "", diceType: "", dice: "", table: Object.freeze([]) }), onDeath: Object.freeze({ mode: "", cutDays: 6 }), saveEffect: Object.freeze({ cone: 0, attribute2: "", devour: false, dc: "", attribute: "wil", damage: "", damageType: "", status: "", stacks: "1", successStacks: "", successHalf: false, rounds: "", ritualCost: "", ritualResource: "", ritualHours: "" }), inspirationUse: Object.freeze({ enabled: false, kind: "pay", charges: 1, amount: "", targets: "", spell: "" }), grantItems: "", quickCast: Object.freeze({ spells: "", apCost: 3 }), chargeOnSpells: "", mergeCopies: false, classTitle: "", supersedes: Object.freeze({ ability: "", chargeFactor: 1, rate: "" }), bloodlineBoost: Object.freeze({ tier: 0, chargeFactor: 1, extraScale: 1, chargeResource: "", chargeCost: 0, resourceFactor: 1 }) });

/** A new row of an ability's resource triggers. */
export const NEW_RESOURCE_TRIGGER = Object.freeze({ event: "kill", effect: "gain", resource: "", amount: "@amount", heal: "", targetStatus: "", schools: "", attackKinds: "", refundMana: false, targetPatronEnemy: false, status: "", radius: 0, note: "" });
