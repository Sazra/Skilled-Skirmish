import SKSKItemBase from "./item-base.mjs";
import { buildCombatRatingsField } from "./combatRatings.mjs";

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
      type: new fields.StringField({ required: true, blank: false, initial: "passive", choices: ["passive", "active", "once"] }),
      apCost: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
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
