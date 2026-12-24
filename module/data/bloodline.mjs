import SKSKItemBase from "./item-base.mjs";
import { buildCombatRatingsField } from "./combatRatings.mjs";
import { buildOnceAbilityFields } from "./abilityOnce.mjs";
import { buildAbilityResourceFields } from "./abilityResources.mjs";

/**
 * A Blutlinie. An actor owns several of them and splits its 100% Blutlinienkapazität between them: each owned copy
 * has its own "share" (whole percent). The bonuses below are the values at 100%; how a share scales them, how its
 * ability tier follows from it and what counts from which share is in helpers/bloodlines.mjs.
 */
export default class SKSKBloodline extends SKSKItemBase {

  static defineSchema() {
    const fields = foundry.data.fields;
    const requiredInteger = { required: true, nullable: false, integer: true };
    const schema = super.defineSchema();

    // The share of the owner's capacity this line takes (0-100). Written on the actor's copy; the Item in the
    // world stays at 0. The sum over one actor's lines may not exceed 100 (enforced in sksk.mjs's preUpdateItem /
    // preCreateItem hooks).
    schema.share = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0, max: 100 });

    // Freeform, player-visible: which species/lineages this line belongs to ("Dracos, Drake") and how it is passed on
    // (dominant/recessive, mixing, disappears after N generations). Text only - nothing reads it.
    schema.origin = new fields.StringField({ required: true, blank: true });
    schema.inheritance = new fields.StringField({ required: true, blank: true });

    // Lines of the same non-empty group cannot be combined (drakonisch/dämonisch); the actor sheet warns about it.
    schema.exclusiveGroup = new fields.StringField({ required: true, blank: true });
    // Other groups this line cannot be combined with, comma-separated (a demon line: exclusiveGroup "dämonisch",
    // incompatibleGroups "drakonisch").
    schema.incompatibleGroups = new fields.StringField({ required: true, blank: true });

    // A vampire line: its share is the vampire's Blutreinheit (rank, minimum purity of the species).
    schema.vampireLine = new fields.BooleanField({ initial: false });

    // Freeform GM-only notes.
    schema.gmNotes = new fields.StringField({ required: true, blank: true });

    // Attribute/skill bonuses AT 100% - scaled by the share (helpers/bloodlines.mjs). Same lists as a Talent.
    schema.attributeBonuses = new fields.ArrayField(new fields.SchemaField({
      attribute: new fields.StringField({ required: true, blank: false, initial: "str" }),
      bonus: new fields.NumberField({ ...requiredInteger, initial: 1 })
    }));
    schema.skillBonuses = new fields.ArrayField(new fields.SchemaField({
      skill: new fields.StringField({ required: true, blank: false, initial: "axe" }),
      bonus: new fields.NumberField({ ...requiredInteger, initial: 1 })
    }));

    // Movement speeds the line gives (helpers/movement.mjs). A FIXED value ("20m Schwimmgeschwindigkeit", "add") scales with the
    // share like the other bonuses; every other kind (a speed equal to the walking speed, "set", "atLeast") counts in full from
    // 20% share. source: "fixed" = bonus (+ perSize for every size category above Mittel), "walking" = walking speed * factor,
    // "self" = the speed itself * factor. mode: "add" to the speed, "atLeast" (at least that value), "set" (exactly that value).
    // category/notCategory: only for creatures with / without that creature category (Drachen/Dracos = "drake" but not "humanoid").
    schema.movementBonuses = new fields.ArrayField(new fields.SchemaField({
      movementType: new fields.StringField({
        required: true, blank: false, initial: "swimming",
        choices: ["all", "walking", "flying", "hovering", "swimming", "climbing", "digging"]
      }),
      bonus: new fields.NumberField({ required: true, nullable: false, initial: 0 }),
      perSize: new fields.NumberField({ required: true, nullable: false, initial: 0 }),
      source: new fields.StringField({ required: true, blank: false, initial: "fixed", choices: ["fixed", "walking", "self", "other"] }),
      // For source "other": the speed type whose current value counts (walking = digging speed).
      sourceType: new fields.StringField({ required: true, blank: true, initial: "" }),
      factor: new fields.NumberField({ required: true, nullable: false, initial: 1 }),
      mode: new fields.StringField({ required: true, blank: false, initial: "add", choices: ["add", "atLeast", "set"] }),
      category: new fields.StringField({ required: true, blank: true, initial: "" }),
      notCategory: new fields.StringField({ required: true, blank: true, initial: "" }),
    }));

    // Access to a combined magic school (Sturmmagie ...) up to a level, from 20% share - same fields as the Class/Species/Talent
    // entries (helpers/spells.mjs#getCombinedSchoolOverrideLevel).
    schema.combinedSchoolOverrides = new fields.ArrayField(new fields.SchemaField({
      combinedSchool: new fields.StringField({ required: true, blank: false, initial: "stormancy" }),
      baseFormula: new fields.StringField({ required: true, blank: true, initial: "0" }),
      attributeBonuses: new fields.ArrayField(new fields.SchemaField({
        attribute: new fields.StringField({ required: true, blank: false, initial: "wil" }),
        useModifier: new fields.BooleanField({ initial: true }),
        formula: new fields.StringField({ required: true, blank: true, initial: "@value" }),
      })),
      skillBonuses: new fields.ArrayField(new fields.SchemaField({
        skill: new fields.StringField({ required: true, blank: false, initial: "magicControl" }),
        formula: new fields.StringField({ required: true, blank: true, initial: "@value" }),
        skillGroup: new fields.StringField({ required: true, blank: true, initial: "" }),
        skillRank: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 1, min: 1 }),
      })),
    }));

    // Kampfstärke ratings - they only count from 20% share (see helpers/combatStrength.mjs). Rate only what the
    // abilities of the line use, not every bonus.
    schema.combatRatings = buildCombatRatingsField(fields);

    // The Linienfähigkeiten. "description" is the text for every tier, "tiers" the five tier texts
    // (20-39 / 40-59 / 60-79 / 80-99 / 100 percent), shown according to the tier the share reaches. The cost fields
    // describe an active ability; formulas may use @tier (1-5) and @share.
    schema.abilities = new fields.ArrayField(new fields.SchemaField({
      name: new fields.StringField({ required: true, blank: true }),
      description: new fields.StringField({ required: true, blank: true }),
      tiers: new fields.ArrayField(new fields.StringField({ required: true, blank: true }), {
        initial: ["", "", "", "", ""]
      }),
      // A short id and one number per tier: the number of the current tier is "@bloodlineValues.<key>" in the
      // formulas of the ability's Active Effects (Grund-AC +7/+10/+13/+16/+20 -> key "felsschuppen", values 7,10,13,16,20).
      key: new fields.StringField({ required: true, blank: true }),
      tierValues: new fields.ArrayField(new fields.NumberField({ required: true, nullable: false, initial: 0 }), {
        initial: [0, 0, 0, 0, 0]
      }),
      // "active" abilities are switched on/off like the abilities of Classes/Species (Actions window); their Active
      // Effects (on this item, flag sksk.abilityIndex) only work while the ability is on and the share is 20% or more.
      type: new fields.StringField({ required: true, blank: false, initial: "passive", choices: ["passive", "active", "once"] }),
      // Charges (a formula, "@bloodlineValues.<key>" for the value of the current tier) and how they come back.
      ...buildOnceAbilityFields(fields, requiredInteger),
      // Resources, resource triggers and "replaces the ability X" (supersedes), like the abilities of Classes/Species.
      ...buildAbilityResourceFields(fields),
      apCost: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      // A formula for the AP cost instead of the fixed number ("@bloodlineValues.<key>" = the value of the current tier); blank = apCost.
      apCostFormula: new fields.StringField({ required: true, blank: true, initial: "" }),
      // The ability (and its effects) only counts for creatures of this creature category / not of this one (Drachen/Dracos).
      category: new fields.StringField({ required: true, blank: true, initial: "" }),
      notCategory: new fields.StringField({ required: true, blank: true, initial: "" }),
      rpCost: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      manaCost: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      durationRounds: new fields.NumberField({ ...requiredInteger, initial: 1, min: 0 }),
      cooldownRounds: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      active: new fields.BooleanField({ initial: false }),
      roundsRemaining: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
    }));

    return schema;
  }
}
