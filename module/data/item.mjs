import SKSKItemBase from "./item-base.mjs";
import { buildBarrierGrantSchema } from "../helpers/barrier.mjs";
import { computeTotalManaCapacity, resolveMaterialBonus, resolveMaterialDurability, isDurabilityEnabled } from "../helpers/materials.mjs";

export default class SKSKItem extends SKSKItemBase {

  static defineSchema() {
    const fields = foundry.data.fields;
    const requiredInteger = { required: true, nullable: false, integer: true };
    const schema = super.defineSchema();

    // min 0 (not 1) - see schema.charges below: a consumable item's own
    // quantity can drop to 0 once its last copy's charges are used up.
    schema.quantity = new fields.NumberField({ ...requiredInteger, initial: 1, min: 0 });
    schema.weight = new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 });
    // Price of one unit, in gold - read by the Item Piles integration (see
    // helpers/itemPiles.mjs) for merchants and trading.
    schema.price = new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 });
    // Whether this item can be equipped at all (a ring, wand, etc. -
    // as opposed to a mundane trade good). equipped/enchanted are only
    // meaningful (and only shown) once this is on.
    schema.equippable = new fields.BooleanField({ initial: false });
    schema.equipped = new fields.BooleanField({ initial: false });
    schema.enchanted = new fields.BooleanField({ initial: false });
    // Freeform GM-only notes (see data/class.mjs#gmNotes for the same pattern).
    schema.gmNotes = new fields.StringField({ required: true, blank: true });
    schema.consumable = new fields.BooleanField({ initial: false });

    // Ammunition for a Bow/Feuerwaffe (data/weapon.mjs#ammunitionItem): the quantity is the stock, "model" is the
    // ammunition-kind Weapon Model whose dice, bonus and damage type the shots have.
    schema.ammunition = new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      model: new fields.StringField({ required: true, blank: true, initial: "" }),
    });

    // Survival rules (helpers/survival.mjs): a food item feeds its Nahrungspunkte per unit of the quantity (eaten by
    // itself with autoConsume); a water container holds "max" portions per unit, "value" of the whole stack are filled.
    schema.food = new fields.SchemaField({
      np: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      autoConsume: new fields.BooleanField({ initial: true }),
    });
    schema.water = new fields.SchemaField({
      value: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
      max: new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 }),
    });

    // Whether this item tracks charges at all - value/max are only shown
    // once this is on. Both Consumable and Equippable items can have
    // charges, but they behave differently once depleted (charges.value
    // reaches 0) - see the updateItem hook in sksk.mjs: a Consumable
    // item's own quantity drops by 1 and its charges reset to max (a fresh
    // copy takes its place); an Equippable (non-Consumable) item's charges
    // instead just stay at 0 - it isn't used up, it just needs recharging
    // some other way.
    schema.charges = new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      value: new fields.NumberField({ ...requiredInteger, initial: 1, min: 0 }),
      max: new fields.NumberField({ ...requiredInteger, initial: 1, min: 0 }),
    });

    // AP cost to Use this item from the actor sheet's Actions tab - see
    // helpers/actions.mjs#useItem.
    schema.useApCost = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });
    // RP cost to Use this item outside the actor's own turn (see
    // helpers/actions.mjs#rollItemUsage) - 0 means "not set", which mirrors
    // useApCost above instead. RP is never spent on the actor's own turn,
    // and AP is never spent off it - alternate payment paths, not combined.
    schema.useRpCost = new fields.NumberField({ ...requiredInteger, initial: 0, min: 0 });

    // Whether Using this item includes a roll at all - optional (see
    // helpers/actions.mjs#rollItemUsage), independent of whether the item
    // is Usable in the first place (Consumable, or Equippable+Equipped+
    // Enchanted - see prepareDerivedData#isUsable below); diceNum/diceSize/
    // diceBonus (or flatFormula, once "flat" is on) are only meaningful
    // (and only shown on the sheet) once this is on. "flat" switches the
    // roll from the usual diceNum/diceSize/diceBonus dice term to a single
    // freeform formula field instead - e.g. a pure flat bonus, or any
    // other formula with no dice term of its own at all.
    schema.roll = new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      flat: new fields.BooleanField({ initial: false }),
      diceNum: new fields.NumberField({ ...requiredInteger, initial: 1, min: 1 }),
      diceSize: new fields.StringField({ initial: "d20" }),
      diceBonus: new fields.StringField({ initial: "+@abilities.str.mod+ceil(@lvl / 2)" }),
      flatFormula: new fields.StringField({ initial: "" })
    });

    schema.formula = new fields.StringField({ blank: true });

    // Barrier this item grants when it is Used (see helpers/barrier.mjs and
    // helpers/actions.mjs#rollItemUsage): rolled on the Roll-Card, which gets a
    // "Barriere gewähren" button for the chosen target. Blank formula = none.
    schema.barrierGrant = buildBarrierGrantSchema(fields);

    // A freeform description of this item's own enchantment - only shown
    // (its own tab, and on the Roll-Card) once system.enchanted is on. See
    // templates/item/parts/enchantment.hbs, same rich-text pattern as the
    // base description field (data/item-base.mjs#description).
    schema.enchantmentDescription = new fields.StringField({ required: true, blank: true });

    // Manakern's own flat FP grant (to the "manaCore" skill) whenever this
    // item is used - a designer-set value on the item itself, not a GM-
    // configured rate. See helpers/skillFp.mjs#grantFlatSkillFp.
    schema.manaCoreFpGrant = new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 });

    // Zero or more mana-cost discounts for a specific magic school (of any
    // spellType) - e.g. a ring granting a flat -5 discount on a school.
    // percent stacks additively with every other source (including the
    // caster's own Magic Control/Ritualism-based discount); flatFormula
    // supports "L" for the actor's level. Flat reductions apply before
    // percent ones, and the result normally can't drop below 1 -
    // allowBelowOne lets THIS entry's flat reduction push it as low as 0.
    // See helpers/spells.mjs#computeSpellManaCost.
    schema.manaCostReductions = new fields.ArrayField(new fields.SchemaField({
      spellType: new fields.StringField({
        required: true, blank: false, initial: "simple",
        choices: ["simple", "advanced", "combined", "systemless"]
      }),
      school: new fields.StringField({ required: true, blank: false, initial: "fire" }),
      percent: new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0, max: 100 }),
      flatFormula: new fields.StringField({ required: true, blank: true, initial: "0" }),
      allowBelowOne: new fields.BooleanField({ initial: false }),
    }));

    // Zero or more AP-cost discounts for a specific magic school (of any
    // spellType) - flat only (AP costs are small integers, a percentage
    // doesn't make sense here). Only ever applies to a spell that's
    // Mastered or otherwise has its prerequisites met/overridden - see
    // helpers/spells.mjs#computeSpellApCost, which also then applies the
    // caster's Chant Shortening skill on top (down to a floor of 2, unless
    // this reduction already got it lower).
    schema.apCostReductions = new fields.ArrayField(new fields.SchemaField({
      spellType: new fields.StringField({
        required: true, blank: false, initial: "simple",
        choices: ["simple", "advanced", "combined", "systemless"]
      }),
      school: new fields.StringField({ required: true, blank: false, initial: "fire" }),
      flatFormula: new fields.StringField({ required: true, blank: true, initial: "0" }),
    }));

    // Zero or more bonuses to a movement speed (CONFIG.SKSK.movementTypes),
    // or to all of them at once via "all" - e.g. Boots of Speed. See
    // helpers/movement.mjs#computeMovementSpeeds.
    schema.movementBonuses = new fields.ArrayField(new fields.SchemaField({
      movementType: new fields.StringField({
        required: true, blank: false, initial: "all",
        choices: ["all", "walking", "flying", "hovering", "swimming", "climbing", "digging"]
      }),
      bonus: new fields.NumberField({ required: true, nullable: false, initial: 0 }),
    }));

    // The material this item is made of (a name from the GM-configured
    // world setting - see helpers/materials.mjs), or blank for none.
    schema.material = new fields.StringField({ required: true, blank: true, initial: "" });
    // Only used when the selected material's own materialBonus/manaCapacity
    // is "?" (individually configurable per item) - see
    // helpers/materials.mjs#resolveMaterialBonus/resolveMaterialManaCapacity.
    schema.materialBonusOverride = new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 });
    schema.manaCapacityOverride = new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 });
    // Only used when the selected material's own durability is "?" - see
    // helpers/materials.mjs#resolveMaterialDurability.
    schema.durabilityOverride = new fields.NumberField({ required: true, nullable: false, initial: 0, min: 0 });

    // Haltbarkeit (Durability) - Consumable items are exempt entirely (never
    // shown, never decremented - see templates/item/parts/item-gear.hbs and
    // helpers/actions.mjs#rollItemUsage). Only the current value is real
    // schema data (like Mana/AP/RP, not auto-clamped down if the computed
    // max below ever shrinks); see prepareDerivedData's own maxDurability,
    // and documents/item.mjs#_preCreate for how a freshly created item
    // starts at full.
    schema.durability = new fields.SchemaField({
      value: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
    });
    // GM override of this item's effective durabilityMultiplier - Items
    // have no Model system of their own to source one from, so this is the
    // ONLY way an Item's multiplier is ever anything but 1. Same
    // enabled/value pattern as Weapon's attributeOverride/damageTypeOverride.
    schema.durabilityMultiplierOverride = new fields.SchemaField({
      enabled: new fields.BooleanField({ initial: false }),
      value: new fields.NumberField({ required: true, nullable: false, initial: 1, min: 0 }),
    });

    // Zero or more bonuses adjusting a specific skill's pending FP gain
    // ("gain" - see actor-base.mjs) whenever it's granted - positive/negative
    // flat amounts, a multiplicative percentage (multiple multiplicative
    // entries combine additively before applying), or an unconditional
    // "forceZero" override. See helpers/skillFp.mjs#applySkillFpGainBonus.
    schema.fpGainBonuses = new fields.ArrayField(new fields.SchemaField({
      skill: new fields.StringField({ required: true, blank: true, initial: "" }),
      bonusType: new fields.StringField({
        required: true, blank: false, initial: "positive",
        choices: ["positive", "negative", "multiplicative", "forceZero"]
      }),
      amount: new fields.NumberField({ required: true, nullable: false, initial: 0 }),
      allowZero: new fields.BooleanField({ initial: false }),
    }));

    return schema;
  }

  prepareDerivedData() {
    super.prepareDerivedData();
    // See helpers/materials.mjs - the material grants an automatic bonus to
    // this item's own roll (mirrors Weapon's materialAttackBonus), and its
    // mana capacity for every 0.1kg of this item's own weight.
    this.materialRollBonus = resolveMaterialBonus(this);
    const roll = this.roll;
    this.formula = roll.enabled
      ? `${roll.flat ? roll.flatFormula : `${roll.diceNum}${roll.diceSize}${roll.diceBonus}`} + ${this.materialRollBonus}`
      : '';
    this.totalManaCapacity = computeTotalManaCapacity(this);

    // A Usable item is one that either can be Consumed, or is Equippable,
    // Equipped, AND Enchanted - an equipped item with no enchantment has no
    // active-use effect of its own, only whatever passive Active Effects it
    // grants (see templates/item/parts/effects.hbs). AP cost, Charges, and
    // the optional roll above are all only meaningful (and only shown, both
    // on the sheet and on its own Roll-Card) for a Usable item - see
    // helpers/actions.mjs#rollItemUsage.
    this.isUsable = this.consumable || (this.equippable && this.equipped && this.enchanted);

    // Haltbarkeit (Durability) max - see weapon.mjs's identical comment.
    // No Model system exists for generic Items, so the multiplier is always
    // 1 unless the GM overrides it.
    if (isDurabilityEnabled()) {
      const durabilityMultiplier = this.durabilityMultiplierOverride.enabled ? this.durabilityMultiplierOverride.value : 1;
      this.maxDurability = Math.ceil(resolveMaterialDurability(this) * durabilityMultiplier);
    } else {
      this.maxDurability = 0;
    }
  }
}
