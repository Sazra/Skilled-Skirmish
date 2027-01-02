import { getSkillLabel } from '../helpers/skills.mjs';
import { copyEffectKeyToClipboard } from '../helpers/effectKeyReference.mjs';
import { getStatusEffectDefinitions } from '../helpers/statusEffects.mjs';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * Builds one category's rows from a CONFIG.SKSK vocab object, keyed the same
 * way the corresponding actor-schema SchemaField is keyed.
 * @param {Object<string,string>} vocab   E.g. CONFIG.SKSK.attributes.
 * @param {string} keyPrefix              E.g. "system.weaponAttackBonus.".
 * @return {Array<{label: string, key: string}>}
 */
function vocabRows(vocab, keyPrefix) {
  return Object.entries(vocab).map(([key, labelKey]) => ({
    label: game.i18n.localize(labelKey),
    key: `${keyPrefix}${key}`,
  }));
}

/**
 * GM-only settings menu app: a read-only, searchable catalog of every real
 * `system.*` path a Foundry ActiveEffect's own "Attribute Key" field can
 * legitimately target on an SKSK actor - built live from the same
 * CONFIG.SKSK vocab objects the schema fields themselves iterate (see
 * data/actor-base.mjs), so it can never drift out of sync with the schema.
 * No backing world setting of its own - purely derived/read-only, same
 * "no settings key" shape as apps/settings-export-import.mjs.
 */
export class SKSKEffectKeyReference extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    id: 'sksk-effect-key-reference',
    classes: ['sksk', 'effect-key-reference'],
    window: {
      title: 'SKSK.Settings.EffectKeyReference.Name',
      icon: 'fas fa-key',
    },
    position: { width: 560, height: 680 },
    actions: {
      copyEffectKey: SKSKEffectKeyReference.#copyEffectKey,
    },
  };

  /** @override */
  static PARTS = {
    form: {
      template: 'systems/sksk/templates/settings/effect-key-reference.hbs',
      scrollable: [''],
    },
  };

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    context.categories = SKSKEffectKeyReference.buildCategories();
    return context;
  }

  /**
   * Every category (title localization key + {label, key} rows) of the
   * catalog - also the source of the Active Effect sheet's key autocomplete
   * (helpers/effectKeyAutocomplete.mjs).
   * @return {Array<{title: string, hint?: string, rows: Array<{label: string, key: string}>}>}
   */
  static buildCategories() {
    const skillRows = Object.values(CONFIG.SKSK.skills)
      .flatMap(category => Object.keys(category))
      .map(key => ({ label: game.i18n.localize(getSkillLabel(key)), key: `system.skills.${key}.gain` }));
    const skillRollBonusRows = Object.values(CONFIG.SKSK.skills)
      .flatMap(category => Object.keys(category))
      .map(key => ({ label: game.i18n.localize(getSkillLabel(key)), key: `system.skillRollBonus.${key}` }));
    const skillLevelRows = Object.values(CONFIG.SKSK.skills)
      .flatMap(category => Object.keys(category))
      .map(key => ({ label: game.i18n.localize(getSkillLabel(key)), key: `system.skillLevelBonus.${key}` }));
    const skillLevelPermanentRows = Object.values(CONFIG.SKSK.skills)
      .flatMap(category => Object.keys(category))
      .map(key => ({ label: game.i18n.localize(getSkillLabel(key)), key: `system.skillLevelPermanent.${key}` }));
    const skillTrainingMaxRows = Object.values(CONFIG.SKSK.skills)
      .flatMap(category => Object.entries(category))
      .filter(([, def]) => def.maxLevel === 5 || def.maxLevel === 10)
      .map(([key]) => ({ label: game.i18n.localize(getSkillLabel(key)), key: `system.skillTrainingMax.${key}` }));
    const skillTrainingRaiseRows = skillTrainingMaxRows
      .map(row => ({ label: row.label, key: row.key.replace('skillTrainingMax', 'skillTrainingRaise') }));
    const skillTrainingUnlimitedRows = skillTrainingMaxRows
      .map(row => ({ label: row.label, key: row.key.replace('skillTrainingMax', 'skillTrainingUnlimited') }));
    const skillLevelMinRows = Object.values(CONFIG.SKSK.skills)
      .flatMap(category => Object.keys(category))
      .map(key => ({ label: game.i18n.localize(getSkillLabel(key)), key: `system.skillLevelMin.${key}` }));
    const skillRollApCostRows = Object.values(CONFIG.SKSK.skills)
      .flatMap(category => Object.keys(category))
      .map(key => ({ label: game.i18n.localize(getSkillLabel(key)), key: `system.skillRollApCostModifier.${key}` }));
    const skillRollRpCostRows = Object.values(CONFIG.SKSK.skills)
      .flatMap(category => Object.keys(category))
      .map(key => ({ label: game.i18n.localize(getSkillLabel(key)), key: `system.skillRollRpCostModifier.${key}` }));

    // Actor-wide Active-Effect counterparts of the bonus lists on Species/
    // Class/Talent items (and Items/Armor/Weapons for cost reductions and
    // movement) - see data/actor-base.mjs.
    const chargeRows = Object.entries(CONFIG.SKSK.chargeResources).flatMap(([key, labelKey]) => {
      const label = game.i18n.localize(labelKey);
      return [
        { label: `${label} (Flat)`, key: `system.chargeBonusFlat.${key}` },
        { label: `${label} (%)`, key: `system.chargeBonusPercent.${key}` },
      ];
    });
    const chargeRestoreRows = Object.entries(CONFIG.SKSK.chargeResources).flatMap(([key, labelKey]) => {
      const label = game.i18n.localize(labelKey);
      return ['erholung', 'anpassung', 'genesung', 'perHour'].map(tier => ({
        label: `${label} - ${game.i18n.localize(`SKSK.EffectKeyReference.ChargeRestore.${tier}`)}`,
        key: `system.chargeRestoreBonus.${key}.${tier}`,
      }));
    });
    const schoolVocab = {
      ...CONFIG.SKSK.simpleMagicSchools, ...CONFIG.SKSK.advancedMagicSchools,
      ...CONFIG.SKSK.combinedMagicSchools, ...CONFIG.SKSK.systemlessMagicCategories,
    };
    const schoolCostRows = Object.entries(schoolVocab).flatMap(([key, labelKey]) => {
      const label = game.i18n.localize(labelKey);
      return [
        { label: `${label} - Mana (%)`, key: `system.manaCostReductionPercentBySchool.${key}` },
        { label: `${label} - Mana (Flat)`, key: `system.manaCostReductionFlatBySchool.${key}` },
        { label: `${label} - Mana pro Zauberstufe (Flat, Abzug)`, key: `system.manaCostReductionPerSpellLevelBySchool.${key}` },
        { label: `${label} - AP (Flat)`, key: `system.apCostReductionBySchool.${key}` },
        { label: `${label} - Mana pro Zauber (Flat)`, key: `system.manaGainOnCastBySchool.${key}` },
        { label: `${label} - Mana pro Zauberstufe über 1`, key: `system.manaGainOnCastPerSpellLevelBySchool.${key}` },
        { label: `${label} - Leben pro Zauberstufe (beim Wirken)`, key: `system.lifeGainOnCastPerSpellLevelBySchool.${key}` },
        { label: `${label} - Mana pro volle Zauberstufe (beim Wirken)`, key: `system.manaGainOnCastPerFullSpellLevelBySchool.${key}` },
        { label: `${label} - AP-Faktor (Multiplizieren)`, key: `system.apCostMultiplierBySchool.${key}` },
        { label: `${label} - Wirkungsdauer-Faktor (Multiplizieren)`, key: `system.spellDurationMultiplierBySchool.${key}` },
      ];
    });
    const movementRows = [
      ...Object.entries(CONFIG.SKSK.movementTypes).map(([key, labelKey]) => ({
        label: game.i18n.localize(labelKey), key: `system.movementBonus.${key}`,
      })),
      { label: game.i18n.localize('SKSK.EffectKeyReference.Category.MovementBonusAll'), key: 'system.movementBonusAll' },
      { label: 'Fluggeschwindigkeit mindestens so schnell wie das Laufen (Schalter, Zahl über 0 = an)', key: 'system.flightFromWalking' },
      ...Object.entries(CONFIG.SKSK.movementTypes).map(([key, labelKey]) => ({
        label: `${game.i18n.localize(labelKey)} (% der Basisgeschwindigkeit)`, key: `system.movementPercentBonus.${key}`,
      })),
    ];
    const attributeMaxRows = Object.entries(CONFIG.SKSK.attributes).flatMap(([key, labelKey]) => {
      const label = game.i18n.localize(labelKey);
      return [
        { label: `${label} (Max +/-)`, key: `system.attributeMaxBonus.${key}` },
        { label: `${label} (Max ×)`, key: `system.attributeMaxMultiplier.${key}` },
      ];
    });

    return [
      {
        title: 'SKSK.EffectKeyReference.Category.Attributes',
        hint: 'SKSK.EffectKeyReference.Category.AttributesHint',
        rows: [
          ...Object.entries(CONFIG.SKSK.attributes).flatMap(([key, labelKey]) => {
            const label = game.i18n.localize(labelKey);
            return [
              { label: `${label} (Base)`, key: `system.attributeBonuses.${key}.base` },
              { label: `${label} (Special)`, key: `system.attributeBonuses.${key}.special` },
              { label: `${label} (Modifier)`, key: `system.attributeBonuses.${key}.modifier` },
            ];
          }),
          { label: 'Attribute Points earned by level (flat)', key: 'system.attributePointsBonus' },
        ],
      },
      {
        title: 'SKSK.EffectKeyReference.Category.Resources',
        rows: [
          { label: game.i18n.localize('SKSK.Resource.Life'), key: 'system.life.bonus' },
          { label: game.i18n.localize('SKSK.Resource.Mana'), key: 'system.mana.bonus' },
          { label: game.i18n.localize('SKSK.Resource.AP'), key: 'system.actionPoints.bonus' },
          { label: game.i18n.localize('SKSK.Resource.RP'), key: 'system.reactionPoints.bonus' },
          { label: game.i18n.localize('SKSK.Resource.AC'), key: 'system.customArmorClassBonus' },
          { label: game.i18n.localize('SKSK.Resource.MR'), key: 'system.customMagicResistanceBonus' },
          { label: 'Schaden aller Nahkampfwaffenangriffe (nicht geworfen, nicht Fernkampf, nicht Kampfkunst)', key: 'system.meleeWeaponDamageBonus' },
        ],
      },
      {
        title: 'SKSK.EffectKeyReference.Category.Misc',
        rows: [
          { label: 'Natural Material Bonus', key: 'system.naturalMaterialBonus.bonus' },
          { label: 'Rettungswürfe gegen Zauber (flat)', key: 'system.saveBonusVsMagic' },
          { label: 'Alle Rettungswürfe (flat)', key: 'system.saveBonusAll' },
          { label: 'Passive Wahrnehmung (flat)', key: 'system.passivePerceptionBonus' },
          { label: 'Aurastabilität: Bonus (negativ = verringert, temporär oder dauerhaft)', key: 'system.auraStability.bonus' },
          { label: 'Aurastabilität: darf blockiert werden (Schalter, Runenaura)', key: 'system.auraStability.canBlock' },
          { label: 'Runen-Widget (Schalter, Intarsal)', key: 'system.runesEnabled' },
          { label: 'Zauberbuch-Widget (Schalter, Kampfmagier)', key: 'system.spellbookEnabled' },
          { label: 'Zauberbuch: Fertigkeitspunkte je Zauberstufe in der Schule des gewirkten Zaubers (Zauberer, Lehrbuch)', key: 'system.spellbookFpPerSpellLevel' },
          { label: 'Momentum-Feld (Schalter, Kinetiker)', key: 'system.momentumEnabled' },
          { label: 'Mana Cost Reduction (%)', key: 'system.manaCostReductionPercent' },
          { label: 'Mana Cost Reduction (flat)', key: 'system.manaCostReductionFlat' },
          { label: 'Manakosten dürfen unter 1 fallen (Schalter)', key: 'system.manaCostAllowBelowOne' },
          { label: 'Rituale: Magiekontrolle-Rabatt zusätzlich (Schalter)', key: 'system.ritualsUseMagicControl' },
          { label: 'AP-Kosten-Reduktion: alle Zauber (flat)', key: 'system.apCostReductionFlat' },
          { label: 'AP-Kosten-Faktor: alle Zauber (Multiplizieren, aufgerundet)', key: 'system.apCostMultiplierAll' },
          { label: 'Wirkungsdauer-Faktor: alle Zauber (Multiplizieren)', key: 'system.spellDurationMultiplierAll' },
          { label: 'Critical Hit Threshold', key: 'system.criticalHitThreshold' },
          { label: 'Critical Failure Threshold', key: 'system.criticalFailureThreshold' },
          { label: 'Generic Critical Roll Mode', key: 'system.genericCriticalRollMode' },
          { label: 'Assassination Bonus Dice', key: 'system.assassinationBonusDice' },
          { label: 'Overcharge Max Bonus', key: 'system.overchargeMaxBonus' },
          { label: 'Überladungen pro Zauber ohne Zusatz-AP (Größere Überladung)', key: 'system.overchargeFreeApCount' },
          { label: 'Kritischer Treffer bei Zaubern: Schwelle um diesen Wert gesenkt (1 = 19 zählt auch)', key: 'system.spellCriticalThresholdReduction' },
          { label: 'Kritischer Treffer bei Waffen/Kampfkunst: Schwelle um diesen Wert gesenkt', key: 'system.weaponCriticalThresholdReduction' },
          { label: 'Kritischer Waffentreffer: so viele Schadenswürfel mehr (je Würfelgröße)', key: 'system.critExtraDiceWeapon' },
          { label: 'Kritischer Zaubertreffer: zusätzlicher Schaden (Würfelformel, z.B. 1d10)', key: 'system.critExtraFormulaSpell' },
          { label: 'Überladung: Mana-Mehrkosten (% pro Überladung)', key: 'system.overchargeManaPercentBonus' },
          { label: 'Überladung: Mana-Mehrkosten (flat pro Überladung)', key: 'system.overchargeManaFlatBonus' },
          { label: 'Überladung: AP-Mehrkosten (pro Überladung)', key: 'system.overchargeApCostBonus' },
          { label: 'Zusatzschaden an Barrieren (%)', key: 'system.barrierDamageBonus' },
          ...vocabRows(CONFIG.SKSK.damageTypes, 'system.barrierDamageBonusByType.').map(row => ({ ...row, label: `Zusatzschaden an Barrieren (%): ${row.label}` })),
          { label: 'Spruchlose Magie ohne Mana-Aufschlag: alle Schulen (Zahl über 0 = an; Meister der Magie)', key: 'system.chantlessFreeAll' },
          ...vocabRows(schoolVocab, 'system.chantlessFreeSchools.').map(row => ({ ...row, label: `Spruchlose Magie ohne Mana-Aufschlag: ${row.label}` })),
          ...CONFIG.SKSK.predefinedStatusEffects.map(status => ({ label: `Zauber-Status ohne Rettungswurf (Zahl über 0 = an; Heiße Flammen): ${game.i18n.localize(status.nameKey)}`, key: `system.statusNoSave.${status.id}` })),
          { label: 'Bewegungsgeschwindigkeit verringert um % (nach allen Boni)', key: 'system.movementReductionPercent' },
          { label: 'Barriere am Zugbeginn (nicht stapelnd, bis zum nächsten Zug)', key: 'system.barrierTurnStart' },
          ...Object.entries(CONFIG.SKSK.attributes).map(([key, labelKey]) => ({ label: `Lied: Modifikator ${game.i18n.localize(labelKey)} (Typ "upgrade" = nur das stärkste Lied zählt)`, key: `system.songModifier.${key}` })),
          { label: 'Heilung mit Würfeln: zusätzliche Würfel gleicher Größe (Lied der Linderung)', key: 'system.healExtraDice' },
          { label: 'Zauber mit vokaler Wirkweise: AP-Ersparnis, mindestens 1 AP (Lied der dreifachen Zeit)', key: 'system.vocalSpellApCut' },
          { label: 'Technik-Abklingzeit in Runden kürzer (Treibende Melodie)', key: 'system.songCooldownReduction' },
          { label: 'Manaregeneration zu Zugbeginn: x-fache eigene passive Regeneration (Entspannende Melodie)', key: 'system.songManaRegen' },
          { label: 'Rüstungsklasse der Rüstung verringert (Springender Ton)', key: 'system.armorAcMalus' },
          { label: 'Manaregeneration zu Zugbeginn (außerhalb des Kampfes alle 10 Minuten)', key: 'system.manaRegenTurnStart' },
          { label: 'Soul Path Breakthrough Bonus', key: 'system.soulPathBreakthroughBonus' },
          { label: 'Manaregeneration außerhalb des Kampfes: alle 10 Minuten (ersetzt die Zugbeginn-Menge dort)', key: 'system.manaRegenOutOfCombat.min10' },
          { label: 'Manaregeneration außerhalb des Kampfes: alle 30 Minuten (Basis-Intervall, ersetzt die Zugbeginn-Menge dort)', key: 'system.manaRegenOutOfCombat.min30' },
          { label: 'Manaregeneration außerhalb des Kampfes: alle 60 Minuten (ersetzt die Zugbeginn-Menge dort)', key: 'system.manaRegenOutOfCombat.min60' },
          { label: 'Lebensregeneration zu Zugbeginn (außerhalb des Kampfes alle 10 Minuten)', key: 'system.lifeRegenTurnStart' },
          { label: 'Lebensregeneration außerhalb des Kampfes: alle 10 Minuten (ersetzt die Zugbeginn-Menge dort)', key: 'system.lifeRegenOutOfCombat.min10' },
          { label: 'Lebensregeneration außerhalb des Kampfes: alle 30 Minuten (Basis-Intervall, ersetzt die Zugbeginn-Menge dort)', key: 'system.lifeRegenOutOfCombat.min30' },
          { label: 'Lebensregeneration außerhalb des Kampfes: alle 60 Minuten (ersetzt die Zugbeginn-Menge dort)', key: 'system.lifeRegenOutOfCombat.min60' },
          { label: 'Manakosten pro Runde (zu Beginn des eigenen Zuges im Kampf; was das Mana nicht deckt, geht vom Leben ab)', key: 'system.manaCostPerRound' },
          { label: 'Lebenskosten pro Runde (zu Beginn des eigenen Zuges im Kampf, wie Schaden: bei 0 Leben vom negativen Leben)', key: 'system.lifeCostPerRound' },
          { label: 'Summon Slots Bonus', key: 'system.summonSlotsBonus' },
          { label: 'Summon Slots Minimum (mindestens so viele Slots)', key: 'system.summonSlotsMinimum' },
          { label: 'Beschwörung: Menge der Elementare (Faktor, 2 = doppelt so viele)', key: 'system.summonCapacityMultiplier.elemental' },
          { label: 'Beschwörung: Menge der Untoten (Faktor, 2 = doppelt so viele)', key: 'system.summonCapacityMultiplier.undead' },
          { label: 'Beschwörung: Menge der Dämonen (Faktor)', key: 'system.summonCapacityMultiplier.demon' },
          { label: 'Beschwörung: Menge der Bestien (Faktor)', key: 'system.summonCapacityMultiplier.beast' },
          { label: 'Beschwörung: Menge der Konstrukte (Faktor)', key: 'system.summonCapacityMultiplier.construct' },
          { label: 'Beschwörung: Menge sonstiger Kreaturen (Faktor)', key: 'system.summonCapacityMultiplier.other' },
          { label: 'Beschwörung: Unterhalt für Elementare (Faktor, 0.5 = halb)', key: 'system.summonUpkeepFactor.elemental' },
          { label: 'Beschwörung: Unterhalt für Untote (Faktor)', key: 'system.summonUpkeepFactor.undead' },
          { label: 'Beschwörung: Unterhalt für Dämonen (Faktor)', key: 'system.summonUpkeepFactor.demon' },
          { label: 'Beschwörung: Unterhalt für Bestien (Faktor)', key: 'system.summonUpkeepFactor.beast' },
          { label: 'Beschwörung: Unterhalt für Konstrukte (Faktor)', key: 'system.summonUpkeepFactor.construct' },
          { label: 'Beschwörung: Unterhalt sonstiger Kreaturen (Faktor)', key: 'system.summonUpkeepFactor.other' },
          { label: 'Waffenangriff mit Shift: Ressource für Schaden (Name der Ressource, Text)', key: 'system.attackResources.damageResource' },
          { label: 'Waffenangriff mit Shift: Schaden pro Punkt dieser Ressource', key: 'system.attackResources.damagePerPoint' },
          { label: 'Waffenangriff mit Shift: Ressource für den Angriffswurf (Name der Ressource, Text)', key: 'system.attackResources.hitResource' },
          { label: 'Waffenangriff mit Shift: Bonus auf den Angriffswurf pro Punkt dieser Ressource', key: 'system.attackResources.hitPerPoint' },
          { label: 'Waffenangriff mit Shift: beide Ressourcen zugleich erlaubt (Bonus doppelt, kein kritischer Fehlschlag; Zahl über 0 = an)', key: 'system.attackResources.dual' },
          { label: 'Waffenangriff mit Shift: Erschöpfungsstufen nach Nutzung beider Ressourcen', key: 'system.attackResources.dualExhaustion' },
          { label: 'Waffenangriff mit Shift: Mana pro verbrauchtem Punkt der Schaden-Ressource', key: 'system.attackResources.manaPerDamagePoint' },
          { label: 'Waffenangriff mit Shift: Leben pro verbrauchtem Punkt der Angriffswurf-Ressource', key: 'system.attackResources.lifePerHitPoint' },
          { label: 'Mana verbrennen: pro Waffentreffer Charakterlevel / diese Zahl (aufgerundet) Mana des Ziels, so viel Ätherschaden zusätzlich (0 = aus)', key: 'system.manaBurnLevelDivisor' },
          { label: 'Zauber kontrollieren: Heilung = Mana des umkämpften Zaubers / diese Zahl, aufgerundet (0 = aus)', key: 'system.spellControlHealDivisor' },
          { label: 'Größenkategorie: Stufen höher/niedriger (Wachsen höchstens bis Gigantisch)', key: 'system.sizeCategoryStep' },
          { label: 'Größenkategorie: mindestens diese (z.B. huge, gigantic; Modus Überschreiben) - Token wächst mit', key: 'system.sizeCategoryMin' },
          { label: 'Waffen- und unbewaffnete Angriffe treffen alle in einem Kegel dieser Länge (Meter)', key: 'system.weaponConeLength' },
          { label: 'Maximales Leben: Anteil durch Konstitution zählt so oft zusätzlich (1 = doppelt)', key: 'system.extraLifeFactor.con' },
          { label: 'Maximales Leben: Anteil durch Gesundheit zählt so oft zusätzlich (1 = doppelt)', key: 'system.extraLifeFactor.health' },
          { label: 'Totem Slots Bonus', key: 'system.totemSlotsBonus' },
          { label: 'Patrone: Paktpartner-Plätze (Paktgebundener)', key: 'system.patronSlots.pactPartner' },
          { label: 'Patrone: Zusatzpatron-Plätze', key: 'system.patronSlots.extraPatron' },
          { label: 'Patrone: Zusatzpaktpartner-Plätze', key: 'system.patronSlots.extraPactPartner' },
          { label: 'Patron-Bonus: Multiplikator auf die Glaubensstufe des Patrons (Standard 1)', key: 'system.patronBonus.mainMultiplier' },
          { label: 'Patron-Bonus: fester Zuschlag für den Patron', key: 'system.patronBonus.mainFlat' },
          { label: 'Patron-Bonus: Multiplikator auf die Glaubensstufe für Zusatzpatrone (Standard 1)', key: 'system.patronBonus.extraMultiplier' },
          { label: 'Patron-Bonus: fester Zuschlag für Zusatzpatrone', key: 'system.patronBonus.extraFlat' },
          { label: 'Genereller Wurfbonus (alle Würfe)', key: 'system.allRollsBonus' },
          { label: 'Initiative-Bonus', key: 'system.initiativeBonus' },
          { label: 'Nachladen: AP-Ersparnis (Nachladen(X)-Waffen, mindestens 0 AP)', key: 'system.reloadApReduction' },
          { label: 'Tödliche Angriffe (Schalter)', key: 'system.damageRerollTwiceWeapon' },
          { label: 'Tödliche Magie (Schalter)', key: 'system.damageRerollTwiceSpell' },
          { label: 'Trefferbonus: alle Waffen (inkl. Kampfkunst)', key: 'system.weaponAttackBonusAll' },
          { label: 'Trefferbonus: Fernkampfwaffen (Bogen, Feuerwaffen oder Angriff über Nahkampfdistanz)', key: 'system.weaponAttackBonusRanged' },
          { label: 'Schadensbonus: alle Waffen (inkl. Kampfkunst)', key: 'system.damageBonusAll' },
          { label: 'Wunden pro Waffentreffer (zusätzlich)', key: 'system.weaponWounds' },
          { label: 'Leichte Wunde pro Waffentreffer: fester Wundenwert (0 = keine)', key: 'system.lightWoundDamage' },
          { label: 'Leichte Wunde pro unbewaffnetem Treffer: fester Wundenwert (0 = keine)', key: 'system.unarmedLightWoundDamage' },
          { label: 'Unbewaffnete Angriffe: nach so vielen Metern Anlauf (Abfrage) ein Würfel mehr, Ziel kann umfallen', key: 'system.unarmedCharge' },
          { label: 'Fechter: doppelter Geschicklichkeits-Trefferbonus mit zwei Einhandwaffen (1 = ohne Schwer/Fordernd/Zehrend, 2 oder mehr = auch mit)', key: 'system.dexHitDoubling' },
          { label: 'Trefferbonus: alle Zauber', key: 'system.spellAttackBonusAll' },
          { label: 'Schadensbonus: alle Zauber', key: 'system.spellDamageBonusAll' },
          { label: 'Verbesserte Magieresistenz (Schalter)', key: 'system.improvedMagicResistance' },
          { label: 'Konzentration nicht möglich (Schalter)', key: 'system.concentrationBlocked' },
          { label: 'Angriffe auf dieses Ziel haben keinen Vorteil (Zahl über 0 = an)', key: 'system.attackedNoAdvantage' },
          { label: 'Immun gegen mentale Statuseffekte: Bezaubert, Angst (Schalter)', key: 'system.mentalImmunity' },
          { label: 'Immun gegen Soforttod (Schalter; Lebensmagie wirkt trotzdem)', key: 'system.instantDeathImmunity' },
          { label: 'Schutz gegen den Tod: statt auf 0 Leben bleibt 1 Leben, dann endet der Effekt (Zahl über 0 = an)', key: 'system.deathWard' },
          { label: 'Zyklus umkehren: Schaden heilt, Heilung schadet, Zauber füllen Mana auf; keine Wunden und Status aus Treffern (Zahl über 0 = an)', key: 'system.invertedCycle' },
          { label: 'Zauber sind nicht erkennbar (Hinweis auf der Zauberkarte; Zahl über 0 = an)', key: 'system.spellsUnrecognizable' },
          { label: 'Mindestleben: Schaden kann das Leben nicht darunter senken (Zahl; der Effekt von Unsterbliche Wut setzt 1 bis zum nächsten Zug)', key: 'system.lifeFloor' },
          { label: 'Stärke mindestens (Zahl; Unvorstellbare Fruchtbarkeit)', key: 'system.attributeMinimum.str' },

          { label: 'Geschicklichkeit mindestens (Zahl)', key: 'system.attributeMinimum.dex' },

          { label: 'Konstitution mindestens (Zahl)', key: 'system.attributeMinimum.con' },

          { label: 'Schaden gegen Konstrukte und Objekte: Faktor (Zahl ab 2; Festungsbrecher)', key: 'system.siegeBreaker.factor' },

          { label: 'Schaden gegen Konstrukte und Objekte: Faktor mit unbewaffnetem Angriff oder Zauber der genannten Schule (Zahl)', key: 'system.siegeBreaker.boostedFactor' },

          { label: 'Magieschule, die den höheren Faktor gegen Konstrukte und Objekte nutzt (Text, z. B. earth; Modus Überschreiben)', key: 'system.siegeBreaker.school' },

          { label: 'Selbsteffekte mit "Unbegrenzt mit Schlüssel" haben keine Dauer (Zahl über 0 = an; Andauernde Wut)', key: 'system.selfEffectEndless' },
          { label: 'Waffe ziehen/wegstecken im Kampf kostet keine AP/RP (Zahl über 0 = an; Inventarmeister)', key: 'system.weaponSwapFree' },
          { label: 'Zwei Waffen im selben Zug für einen Schritt ziehen oder wegstecken (Zahl über 0 = an; Zweiwaffenkämpfer)', key: 'system.weaponSwapPair' },
          { label: 'Gegenstände (Tränke) benutzen kostet keine AP/RP (Zahl über 0 = an; Inventarmeister)', key: 'system.itemUseFree' },
          { label: 'Nahkampfwaffe in beiden Händen: Faktor auf den Attributsbonus des Schadens (Zahl ab 2; Zweihandstil)', key: 'system.weaponDamageAttributeFactor' },
          { label: 'Zweite Waffe (zwei Einhandwaffen): Angriff kostet höchstens so viele AP (Zweiwaffenstil)', key: 'system.secondWeaponApCostMax' },
          { label: 'Fernkampfwaffen reichen so weit wie die Sichtweite (Zahl über 0 = an; Anzeige, Meister der Schießkunst)', key: 'system.rangedWeaponRangeSight' },
          { label: 'Steht in der Kampfreihenfolge immer ganz oben (Zahl über 0 = an; Unfaire Mittel)', key: 'system.initiativeFirst' },
          { label: 'Angegriffene Kreaturen lösen keine Reaktionen aus: kein Parieren, Konter, Schaden blocken, Entwaffnend, Umleitung (Zahl über 0 = an)', key: 'system.noReactionsTriggered' },
          { label: 'Kein Schaden durch zurückgeworfenen Schaden (Vergeltung, Stachlig, Reflektierend; Zahl über 0 = an)', key: 'system.retaliationImmune' },
          { label: 'Kann nicht entwaffnet werden (Zahl über 0 = an; Körperkontrolle der Amazonen)', key: 'system.disarmImmunity' },
          { label: 'Selbstheilung zu Zugbeginn: Zuschlag auf die Heilung je Zug (1 = doppelt; Blutbestie)', key: 'system.turnRegenHealBonus' },
          { label: 'Selbstheilung zu Zugbeginn: Zuschlag auf die Kosten (1 = doppelt)', key: 'system.turnRegenCostBonus' },
          { label: 'Keine Magie wirkbar (Zahl über 0 = an; Blutbestie)', key: 'system.spellcastingBlocked' },
          { label: 'Wirkweise Vokal gesperrt (Zahl über 0 = an; Stille)', key: 'system.castingMethodBlocked.vocal' },
          { label: 'Wirkweise Runenzeichen gesperrt', key: 'system.castingMethodBlocked.runes' },
          { label: 'Wirkweise Bewegung gesperrt', key: 'system.castingMethodBlocked.movement' },
          { label: 'Wirkweise Opfer gesperrt', key: 'system.castingMethodBlocked.sacrifice' },
          { label: 'Wirkweise Medium gesperrt', key: 'system.castingMethodBlocked.medium' },
          { label: 'Wirkweise Ritual gesperrt (Gedankenstachel)', key: 'system.castingMethodBlocked.ritual' },
          { label: 'Wirkweise Konzentration gesperrt (Gedankenstachel)', key: 'system.castingMethodBlocked.concentration' },
          ...Object.entries(CONFIG.SKSK.attributes).map(([key, labelKey]) => ({
            label: `Natürlicher Modifikator zählt zusätzlich (1 = doppelt): ${game.i18n.localize(labelKey)}`, key: `system.naturalModifierBonus.${key}`,
          })),
          { label: 'Silberschwäche wird zur Silberresistenz mit der Stufe dieser Fertigkeit (Überschreiben mit Schlüssel, z. B. lightResistance)', key: 'system.silverResistanceSkill' },
          { label: 'Biss: leichte Wunde mit Charakterlevel / diese Zahl (aufgerundet)', key: 'system.bite.lightWoundDivisor' },
          { label: 'Biss: Wunden je Treffer', key: 'system.bite.wounds' },
          { label: 'Biss: AP-Ersparnis', key: 'system.bite.apReduction' },
          { label: 'Biss: Gewinn aus gerissenen Wunden je Zug des Ziels (Zahl über 0 = an)', key: 'system.bite.tickGain' },
          ...['silver', 'light', 'fire'].map(type => ({
            label: `Schwäche ignorieren: ${type === 'silver' ? 'Silber' : game.i18n.localize(CONFIG.SKSK.damageTypes[type] ?? type)} (Zahl über 0 = an)`,
            key: `system.weaknessIgnored.${type}`,
          })),
          ...Object.entries({ meditation: 'Meditation', regeneration: 'Regeneration', inspiration: 'Inspiration', adrenalin: 'Adrenalin', luck: 'Glück' }).map(([key, label]) => ({
            label: `Ladungen ${label}: Faktor auf das Maximum (Multiplizieren; z.B. 2 = doppelt)`, key: `system.chargeMultiplier.${key}`,
          })),
          { label: 'Heldenpunkte: Faktor auf das Maximum (Multiplizieren; Schicksal eines Helden)', key: 'system.heroPointMaxMultiplier' },
          { label: 'Heldenpunkte bei kritischem Erfolg oder Treffer (Zahl; Schicksal eines Helden)', key: 'system.heroPointOnCritical' },
          { label: 'Inspirationsladungen je ausgegebenem Heldenpunkt (Zahl; Schicksal eines Helden)', key: 'system.inspirationPerHeroPoint' },
          { label: 'Ein Inspirationswürfel inspiriert alle anvisierten, sonst alle Verbündeten in so vielen Metern (Heldenhafte Aura)', key: 'system.inspirationAllyRange' },
          { label: 'Inspirationswürfel geben zusätzlich Barriere wie Inspirierender Anführer (Zahl über 0 = an; Held)', key: 'system.inspirationBarrier' },
          { label: 'Omen: so viele W20 werden bei Anpassungs-/Genesungspause gemerkt (Meister der Wahrsagung)', key: 'system.omenDice' },
          { label: 'Neuwurf durch Glück mit Vorteil (Zahl über 0 = an; Unnatürliches Schicksal)', key: 'system.luckRerollAdvantage' },
          { label: 'Schlechterer Neuwurf durch Glück darf einmal gratis wiederholt werden (Zahl über 0 = an)', key: 'system.luckRerollRepeat' },
          { label: 'Verbündete/selbst bei 0 Leben für 1 Glücksladung auf 1 halten (Zahl über 0 = an; Glück gehabt!)', key: 'system.fateSave' },
          { label: 'Jeder Verbündete darf so oft am Tag einen kritischen Fehlschlag mit Nachteil wiederholen (Glück gehabt!)', key: 'system.allyFumbleReroll' },
          { label: 'Für 1 Glücksladung einen W20 vom Wurf einer anderen Kreatur abziehen (Zahl über 0 = an; Dumm gelaufen!)', key: 'system.luckSabotage' },
          { label: 'Wahre Sicht in Metern = Wahrnehmungsmodifikator x Beobachtung, nur eigene Augen (Zahl über 0 = an; Anzeige)', key: 'system.trueSightFromObservation' },
          ...Object.entries(CONFIG.SKSK.creatureCategories).map(([key, labelKey]) => ({
            label: `Verfolgte Art: ${game.i18n.localize(labelKey)} (Zahl über 0 = an; Erlegen)`, key: `system.trackedCategories.${key}`,
          })),
          ...getStatusEffectDefinitions().map(status => ({
            label: `Immun gegen den Status ${status.name} (1 = immun)`, key: `system.statusImmunity.${status.id}`,
          })),
          { label: 'Keine Nachteil-Empfehlung bei 0 Leben (Schalter)', key: 'system.zeroLifeDisadvantageIgnored' },
          { label: 'Waffenangriffe sind magisch (Schalter, für Effekte; Zaubereffekte bekommen ihn automatisch)', key: 'system.magicalAttacks' },
          { label: 'Effekte kritischer Treffer gegen diese Kreatur wirken nicht (Schalter)', key: 'system.critEffectImmunity' },
          { label: 'Schwächen zählen nicht (Schalter)', key: 'system.ignoreWeaknesses' },
          { label: 'Zähigkeit zählt so oft für das maximale Leben (Standard 1, Monarch der Wildnis 2; Überschreiben)', key: 'system.tenacityEffectFactor' },
          { label: 'Totem: feste Manakosten pro Runde (0 = Eingabe im Totemfenster)', key: 'system.totemManaCostPerRound' },
          { label: 'Totem: Attributsbonus, solange aktiv (Attribut pro Totem im Totemfenster)', key: 'system.totemAttributeBonus' },
          { label: 'Klettergeschwindigkeit mindestens so schnell wie das Laufen (Schalter, Zahl über 0 = an)', key: 'system.climbFromWalking' },
          { label: 'Konzentrationswürfe: Bonus', key: 'system.concentrationBonus' },
          { label: 'Regenerationswürfel: Mindestwert = Konstitutionsmodifikator (mind. 2) (Schalter, Zahl über 0 = an)', key: 'system.regenerationDieMinFromCon' },
          { label: 'Ressource statt Mana für Zauber (Abkürzungen kommagetrennt, z.B. BP; Überschreiben)', key: 'system.manaAlternativeSpells' },
          { label: 'Ressource statt Mana für Techniken (Abkürzungen kommagetrennt; Überschreiben)', key: 'system.manaAlternativeTechniques' },
          { label: 'Ressource statt Mana für Fähigkeiten (Abkürzungen kommagetrennt; Überschreiben)', key: 'system.manaAlternativeAbilities' },
          { label: 'Ressource statt Mana für Zauber der Patronsmagie (Abkürzungen kommagetrennt, z.B. Glaube; Überschreiben)', key: 'system.manaAlternativePatronSpells' },
          { label: 'Glaube: Maximum je Charakterlevel (Upgraden; die Definition liest @faithPerLevel)', key: 'system.faithPerLevel' },
          { label: 'Glaube je Stunde Gebet (Bischof)', key: 'system.prayerFaithPerHour' },
          { label: 'Mana-Verstärkung alternativ mit Ressource zahlen ("Zerschmettern:Glaube:2:4" = Fähigkeit:Ressource:Punkte je Würfelschritt:Minimum; Überschreiben)', key: 'system.boostAlternativePayment' },
          { label: 'Immunität gegen die Elemente der eigenen Patrone (Zahl über 0 = an)', key: 'system.patronElementImmunity' },
          { label: 'Zusätzliche AC und MR gegen Angriffe von Patronsfeinden (Formel möglich)', key: 'system.acMrBonusVsPatronEnemy' },
          { label: 'Allgemeinresistenz (Stufen) gegen Schaden von Patronsfeinden', key: 'system.resistanceVsPatronEnemy' },
          { label: 'Schadensfaktor gegen Patronsfeinde (Multiplizieren)', key: 'system.patronEnemyDamageMultiplier' },
          { label: 'Patronselement auf eine Schwäche wird zu Ätherschaden (Zahl über 0 = an)', key: 'system.patronWeaknessToAether' },
          { label: 'Aura der Heiligkeit: Radius in Metern (Upgraden)', key: 'system.holyAuraRadius' },
          { label: 'Aura der Heiligkeit: Würfel für Segnung (Verbündete) und Ruin (Feinde), Augenzahl (Upgraden)', key: 'system.holyAuraDie' },
          { label: 'Aura der Heiligkeit: Allgemeinresistenz (Stufen) der Verbündeten gegen Patronsfeinde', key: 'system.holyAuraResistance' },
          { label: 'Gottes Hammer: Angriff mit Shift kann diese Ressource einsetzen (Überschreiben, z.B. Glaube)', key: 'system.faithStrikeResource' },
          { label: 'Ressourcen mit Halbwertszeit zerfallen in Pausen nicht schneller (Vampir, Zahl über 0 = an)', key: 'system.noPauseDecayAcceleration' },
          { label: 'Survival: Nahrungsbedarf-Faktor (Multiplizieren, 0,5 = halb; Überlebender)', key: 'system.survivalNpMultiplier' },
          { label: 'Survival: Faktor für den Preis einer langen Pause in BP (Multiplizieren, 0,5 = halb; Mischblut Pflanze)', key: 'system.survivalTollMultiplier' },
          { label: 'Survival: benötigt keine Nahrung (Zahl über 0 = an; Gutbeeren, Photosynthese)', key: 'system.survivalNoFood' },
          { label: 'Survival: benötigt keine Flüssigkeit (Zahl über 0 = an)', key: 'system.survivalNoWater' },
          { label: 'Survival: zusätzliche Tage ohne Wasser (Überlebender +3)', key: 'system.survivalWaterDays' },
          { label: 'Meditation: zusätzliches Mana pro genutztem Meditationswürfel', key: 'system.meditationManaBonus' },
          { label: 'Legendärer Schutz: Treffer mit der Ressource LS abwehren (Zahl über 0 = an)', key: 'system.legendaryProtection' },
          { label: 'Würfe mit Stärke: mindestens der Attributswert (Angriffe: die Hälfte; Zahl über 0 = an)', key: 'system.attributeRollFloor.str' },
          { label: 'Würfe mit Geschicklichkeit: mindestens der Attributswert (Angriffe: die Hälfte; Zahl über 0 = an)', key: 'system.attributeRollFloor.dex' },
          { label: 'Würfe mit Konstitution: mindestens der Attributswert (Angriffe: die Hälfte; Zahl über 0 = an)', key: 'system.attributeRollFloor.con' },
          { label: 'Würfe mit Wahrnehmung: mindestens der Attributswert (Angriffe: die Hälfte; Zahl über 0 = an)', key: 'system.attributeRollFloor.per' },
          { label: 'Würfe mit Willenskraft: mindestens der Attributswert (Angriffe: die Hälfte; Zahl über 0 = an)', key: 'system.attributeRollFloor.wil' },
          { label: 'Würfe mit Aura: mindestens der Attributswert (Angriffe: die Hälfte; Zahl über 0 = an)', key: 'system.attributeRollFloor.aur' },
          { label: 'Würfe mit Charisma: mindestens der Attributswert (Angriffe: die Hälfte; Zahl über 0 = an)', key: 'system.attributeRollFloor.cha' },
          { label: 'Würfe mit Auftreten: mindestens der Attributswert (Angriffe: die Hälfte; Zahl über 0 = an)', key: 'system.attributeRollFloor.app' },
          { label: 'Beobachtung: Vorteil-Empfehlung auf Rettungswürfe gegen Zauber', key: 'system.spellSkillSaveAdvantage.observation' },
          { label: 'Schild-AC zählt zur Magieresistenz gegen Zauber mit Linie oder Projektil (Zahl über 0 = an; nicht bei Leben 0)', key: 'system.shieldArmorClassVsLineSpells' },
          { label: 'Ritualmagier: jeden Zauber als Ritual wirken können (Zahl über 0 = an)', key: 'system.ritualCasting' },
          { label: 'Ritualist: Faktor auf den Rabatt für Rituale (Überschreiben, z.B. 2)', key: 'system.ritualismMultiplier' },
          { label: 'Rituale: Überladung wirkt stärker (+100% Schaden, +3 SG, +50% Reichweite je Stufe; Zahl über 0 = an)', key: 'system.ritualOverchargeBoost' },
          { label: 'Mächtige Rituale: Rituale wirken mit höchster Überladung ohne Mehrkosten (Zahl über 0 = an)', key: 'system.ritualMaxOvercharge' },
          { label: 'Ursprüngliche Magie: Zauber bis 5 Stufen über der eigenen als Ritual, so viele AP länger (mit Ritualmagier nicht länger)', key: 'system.primalRitualApCost' },
          { label: 'Magiebann: bestandener Rettungswurf gegen einen Zauber = kein Schaden daraus (Zahl über 0 = an)', key: 'system.spellSaveNegates' },
          { label: 'Zauber kontrollieren: Faktor auf die Heilung (Standard 1; Multiplizieren)', key: 'system.spellControlHealMultiplier' },
          { label: 'Waffenreichweite: zusätzliche Meter (Verlängerter Angriff)', key: 'system.weaponReachBonus' },
          { label: 'Bewegung: Faktor auf alle Bewegungsarten, aufgerundet (Multiplizieren: 2 = doppelt, 0.25 = geviertelt)', key: 'system.movementFactor' },
          { label: 'Bewegung: Meter auf vorhandene Bewegungsarten (Zeitmagie; negativ lässt mindestens 2 m)', key: 'system.movementBonusOwn' },
          { label: 'Verlangsamung: so viele maximale AP weniger', key: 'system.actionPointLoss' },
          { label: 'Verlangsamung: nicht unter so viele AP', key: 'system.actionPointLossFloor' },
          { label: 'Immun gegen alle Effekte der Zeitmagie (Zahl über 0 = an)', key: 'system.timeImmunity' },
          { label: 'Unendliche Lebensdauer: keine Alterung, kein Tod durch Alter (Zahl über 0 = an)', key: 'system.timeless' },
          { label: 'Schaden am Zugbeginn zählt so oft (Über-Beschleunigung: 2)', key: 'system.turnDamageMultiplier' },
          { label: 'Fluggeschwindigkeit mindestens (Upgraden; Fliegen)', key: 'system.flightSpeedMin' },
          { label: 'Bewegung: Faktor auf eine Bewegungsart (Multiplizieren; walking, flying, hovering, swimming, climbing, digging)', key: 'system.movementTypeFactor.walking' },
          { label: 'Weder fliegen noch schweben (Upgraden 1; Schwere)', key: 'system.flightBlocked' },
          { label: 'Fernkampfwaffen- und Linien-/Projektilzauber-Angriffe werden umgeleitet (Upgraden 1; Umleitung)', key: 'system.spellRedirect' },
          { label: 'AC nur gegen Fernkampfwaffen (Windschild)', key: 'system.armorClassVsRanged' },
          { label: 'AC nur gegen Nahkampfangriffe mit Waffen', key: 'system.armorClassVsMelee' },
          { label: 'Empfehlung gegen dieses Ziel: Fernkampfwaffenangriffe auf es (-1 = Nachteil)', key: 'system.attackedAdvantageRangedWeapons' },
          { label: 'Empfehlung: eigene Fernkampfangriffe, auch Zauber mit Linie/Projektil (-1 = Nachteil)', key: 'system.rangedAttackAdvantage' },
          { label: 'Empfehlung gegen dieses Ziel: Fernkampfangriffe, auch Zauber mit Linie/Projektil (-1 = Nachteil)', key: 'system.attackedAdvantageRanged' },
          { label: 'Empfehlung: eigene Fernkampfwaffenangriffe (-1 = Nachteil)', key: 'system.rangedWeaponAttackAdvantage' },
          { label: 'Empfehlung gegen dieses Ziel: gezielte Zauber ohne Projektil/Linie (-1 = Nachteil)', key: 'system.attackedAdvantageTargetedSpells' },
          { label: 'Fernkampf nicht möglich (1 = Waffen, 2 = auch Zauber mit Linie/Projektil)', key: 'system.rangedAttacksBlocked' },
          { label: 'Magische Erfahrung: kritische Fehlschläge gegen/mit Zaubern zählen nicht (Zahl über 0 = an)', key: 'system.spellCritFailureIgnored' },
          { label: 'Runenaura: Magieresistenz aus Willenskraft statt Aura (Zahl über 0 = an)', key: 'system.magicResistanceFromWillpower' },
          { label: 'Runenaura: Grund-AC mit Willenskraft statt Konstitution, ersetzt Geerbte Ausdauer (Zahl über 0 = an)', key: 'system.armorClassFromWillpower' },
          { label: 'Zauberbuch: so viel Mana weniger beim Einschreiben (mindestens 1)', key: 'system.spellbookWriteManaReduction' },
          { label: 'Geerbte Ausdauer: Bonus auf die Grund-AC (nicht in schwerer Rüstung)', key: 'system.inheritedArmorClassBonus' },
          { label: 'Heilige Rüstung: AC aus der Rüstungsfertigkeit zählt doppelt (Zahl über 0 = an)', key: 'system.armorSkillDouble' },
          { label: 'Initiative mit Vorteil würfeln (Zahl über 0 = an)', key: 'system.initiativeAdvantage' },
          { label: 'Tarnung endet nicht bei einem verfehlten Fernkampfangriff (Zahl über 0 = an)', key: 'system.concealmentKeptOnRangedMiss' },
          { label: 'Andauernde Tarnung: getarnt bleiben, wenn ein Angriff aus der Tarnung tötet (Zahl über 0 = an)', key: 'system.concealmentKeptOnKill' },
          { label: 'Gefühl für die Schatten: Knopf "Getarnt beginnen" zu Kampfbeginn (Zahl über 0 = an)', key: 'system.combatStartConcealment' },
          { label: 'Komplizierte Fallen: SG zum Wahrnehmen und Entschärfen auf der Karte "Falle stellen" (Zahl über 0 = an)', key: 'system.trapDcFromSkills' },
          ...['lockPicked', 'pickpocket', 'trapSet', 'trapDisarmed'].flatMap(variant => {
            const name = { lockPicked: 'Schloss knacken', pickpocket: 'Taschendiebstahl', trapSet: 'Falle stellen', trapDisarmed: 'Falle entschärfen' }[variant];
            return [
              { label: `${name}: Bonus auf den Wurf`, key: `system.skillVariantBonus.${variant}` },
              { label: `${name}: Empfehlung (1 = Vorteil, -1 = Nachteil)`, key: `system.skillVariantAdvantage.${variant}` },
              { label: `${name}: kritischer Fehlschlag zählt nicht (Zahl über 0 = an)`, key: `system.skillVariantFumbleIgnored.${variant}` },
            ];
          }),
          { label: 'Unbewaffnete Angriffe: Schadenswürfel um so viele Stufen höher (d4 -> d6 ..., höchstens d12)', key: 'system.unarmedDieSteps' },
          { label: 'Unbewaffnete Angriffe: mindestens diese Schadenswürfel (z.B. 1d8, Modus Überschreiben)', key: 'system.unarmedBaseDie' },
          { label: 'Unbewaffnete Angriffe: Schadensart (z.B. sharp, Modus Überschreiben)', key: 'system.unarmedDamageType' },
          { label: 'Unbewaffneter Schaden gegen Festgehaltene: Prozent mehr (automatische Trefferauswertung)', key: 'system.unarmedDamagePercentVsRestrained' },
          { label: 'Techniken: Abklingzeit um so viele Runden kürzer (mindestens 1, solange sie eine hat)', key: 'system.techniqueCooldownReduction' },
          { label: 'Techniken: Meisterschaft (1 pro Fähigkeit; ab 2 wird eine Abklingzeit über 1 zu 1 Runde, eine von 1 zu 0 - einmal pro Runde)', key: 'system.techniqueMastery' },
          { label: 'Alle Waffenfertigkeiten zählen mindestens auf dieser Stufe (nur solange die natürliche Stufe niedriger ist)', key: 'system.weaponSkillLevelMin' },
          { label: 'Lebenswürfel aller Klassen: so viele Stufen höher (d4 -> d6 ..., höchstens d12)', key: 'system.lifeDieStep' },
          { label: 'Regenerationswürfel: heilt so viel Leben mehr pro Würfel', key: 'system.regenerationHealBonus' },
          { label: 'Regenerationswürfel: so viele mehr pro Charakterlevel', key: 'system.regenerationChargesPerLevel' },
          { label: 'Regenerationswürfel: so viele mehr pro Stufe der Fertigkeit Gesundheit', key: 'system.regenerationChargesPerHealth' },
          { label: 'Meditationswürfel: Basis ist Level x Auramodifikator statt Level (Zahl über 0 = an)', key: 'system.meditationChargesFromAura' },
          { label: 'Regenerationswürfel: Basis ist Level x Konstitutionsmodifikator statt Level (Zahl über 0 = an)', key: 'system.regenerationChargesFromCon' },
          { label: 'Regenerationswürfel heilen immer ihr Maximum (Zahl über 0 = an)', key: 'system.regenerationMaximized' },
          { label: 'Kritischer Treffer: Faktor auf den Schaden aller Angriffe, auch Brutal- und Krit-Zusatzwürfel (Überschreiben, z.B. 2)', key: 'system.critDamageMultiplier' },
          { label: 'Meditation: Faktor auf das hergestellte Mana (Überschreiben, z.B. 2)', key: 'system.meditationManaMultiplier' },
          { label: 'Meditation: zusätzliches Mana pro Meditationswürfel (nach dem Faktor)', key: 'system.meditationManaExtra' },
          { label: 'Würfe mit Attributsmindestwert: auch Angriffe nutzen den vollen Attributswert (Zahl über 0 = an)', key: 'system.attributeRollFloorFullAttacks' },
          { label: 'Lebenswürfel aller Klassen: so viele Würfel mehr pro Level', key: 'system.extraLifeDicePerLevel' },
          { label: 'Leben: so viel pro Charakterlevel (wie die Formel "L * n" eines Talents)', key: 'system.lifePerLevelBonus' },
          { label: 'Mana: so viel mehr maximales Mana (wie die Mana-Formel eines Talents)', key: 'system.manaBonusFlat' },
          { label: 'Zweihandwaffe: so viele Schadenswürfel mehr (erster Würfelterm)', key: 'system.twoHandedExtraDie' },
          { label: 'Zweihandwaffe, kritischer Treffer: so viele Zusatzwürfel mehr je Würfelgröße', key: 'system.twoHandedCritExtraDice' },
          { label: 'Angriffsbonus mit einer Waffe in jeder Hand (Formel möglich, Phase Final bei @skills)', key: 'system.secondWeaponAttackBonus' },
          { label: 'Blutlinien-Fähigkeiten mit Aufladungen: so viele Nutzungen mehr', key: 'system.bloodlineExtraCharges' },
          { label: 'Zauber zum halben Preis, wenn mit Ressource gezahlt (z.B. BP:blood,witchery; Überschreiben)', key: 'system.manaAlternativeHalfPrice' },
          { label: 'Avatar der Leere: Maximum und Lebensverlust der Leere nach Avatar-Regel (Zahl über 0 = an)', key: 'system.voidAvatar' },
          { label: 'Wahre Sicht in Metern (Anzeige)', key: 'system.trueSightRange' },
          { label: 'Zauber dieser Schule: Effekte mit Dauer halten mindestens so viele Runden (andere Schulen entsprechend)', key: 'system.spellMinDurationRounds.bardic' },
          { label: 'Vorteil auf Waffenangriffe, wenn ein Verbündeter so viele Meter nah ist', key: 'system.allyNearAttackAdvantage' },
          { label: 'Leihmacht zählt mit dem ganzen Charakterlevel (Zahl über 0 = an)', key: 'system.leihmachtByLevel' },
          { label: 'Willenskraft-Modifikator auf Stärke, Geschicklichkeit und Konstitution, solange das Mana mindestens so hoch wie Willenskraft ist (Zahl über 0 = an)', key: 'system.magicBody' },
          { label: 'Angreifer in der Aura brauchen einen Willenskraftwurf: DC als Formel (Überschreiben)', key: 'system.attackWard' },
          { label: 'Angreifer-Willenskraftwurf: Name des Selbsteffekts, der dafür laufen muss (Überschreiben)', key: 'system.attackWardAura' },
          { label: 'Angreifer-Willenskraftwurf: Reichweite in Metern als Formel (Überschreiben)', key: 'system.attackWardRange' },
          { label: 'Kann durch Magie nicht festgehalten oder versteinert werden (Überschreiben: true)', key: 'system.magicHoldImmunity' },
          { label: 'Muss nicht atmen: Giftwolken vergiften nicht (Überschreiben: true)', key: 'system.noBreathing' },
          { label: 'Tragkraft in Prozent erhöht (Stärke des Bullen)', key: 'system.carryWeightPercent' },
          { label: 'Erhaltene Heilung um so viele Prozent verringert', key: 'system.healingReceivedReduction' },
          { label: 'Jede Heilung um so viele Punkte verringert (Fluch der Heilungsreduzierung)', key: 'system.healingReductionFlat' },
          { label: 'Heilung wird zu Schaden (Fluch des Verfalls; Zahl über 0 = an)', key: 'system.healingHarms' },
          { label: 'Jeder Managewinn wird halbiert (Fluch der Manabremse; Zahl über 0 = an)', key: 'system.manaGainHalved' },
          { label: 'Alles, was Mana kostet, um so viele Prozent teurer (Fluch der Manaverschwendung)', key: 'system.manaCostIncreasePercent' },
          { label: 'Nichts, was Mana kostet, kann benutzt werden (Fluch der Sperre; Zahl über 0 = an)', key: 'system.manaBlocked' },
          { label: 'Schmerzunempfindlich: immun gegen Schmerz, Qual und Pein (Zahl über 0 = an)', key: 'system.painImmunity' },
          { label: 'Hat kein Blut: Blutmagie wirkt nicht (Zahl über 0 = an)', key: 'system.bloodless' },
          { label: 'Kein Managewinn möglich (Manafrost; Zahl über 0 = an)', key: 'system.manaGainBlocked' },
          { label: 'So viel Prozent des anderen zugefügten Schadens wird geheilt (Beißende Wut)', key: 'system.lifeStealPercent' },
          { label: 'Jeder Waffen- und Kampfkunsttreffer fügt so viele Wunden zu', key: 'system.weaponHitWounds' },
          { label: 'Waffen- und Kampfkunsttreffer: so viel Schaden je angefangene 10 Punkte Wundwert des Ziels', key: 'system.woundTenDamage' },
          { label: 'Wunden verursachen so viele Prozent mehr Schaden (Blutfluch)', key: 'system.woundDamagePercent' },
          { label: 'Rettungswürfe gegen Wunden um so viel erschwert (Blutfluch)', key: 'system.woundSaveDc' },
          { label: 'So viele Prozent mehr Schaden durch Blutmagie (Blutfluch)', key: 'system.bloodMagicVulnerability' },
          { label: 'Keine Blutlinienzauber und keine drakonische Magie (Zahl über 0 = an)', key: 'system.draconicLock' },
          { label: 'Körperliche Attribute zählen halb (Linienfluch; Zahl über 0 = an)', key: 'system.physicalHalved' },
          { label: 'Maximales Leben und Mana halbiert (Linienfluch; Zahl über 0 = an)', key: 'system.maxPoolsHalved' },
          { label: 'Faktor auf jeden Gewinn an Fertigkeitspunkten (Addieren 1 = doppelt)', key: 'system.skillFpGainMultiplier' },
          { label: 'Charisma-Modifikator zählt doppelt in Charismawürfen (Zahl über 0 = an; andere Attribute entsprechend)', key: 'system.attributeModDoubled.cha' },
          { label: 'Zauber über der eigenen Schulstufe: so viel Prozent weniger Mana', key: 'system.aboveLevelSpellManaPercent' },
          { label: 'Zusatzpatron: Mindeststufe der Gunst', key: 'system.extraPatronGunstMin' },
          { label: 'Zusatzpatron: Priester-Effekte (mehr FP, weniger Mana) gelten halbiert auch für seine Fertigkeiten (Zahl über 0 = an)', key: 'system.extraPatronClassEffects' },
          { label: 'Heilzauber: Würfel zeigen ihren Maximalwert (Zahl über 0 = an)', key: 'system.healingMaximized' },
          { label: 'Fernkampfwaffen: Prozent mehr Reichweite', key: 'system.rangedWeaponRangePercent' },
          { label: 'Fernkampfwaffen: Faktor auf den Schaden eines kritischen Treffers (Überschreiben, z.B. 2)', key: 'system.weaponCritDamageMultiplier' },
          { label: 'Zusatzschaden: jeder Fernkampfwaffenangriff (Formel)', key: 'system.extraDamage.rangedWeapons' },
          { label: 'Zusatzschaden: jeder Nahkampfangriff, mit Waffe oder waffenlos (Formel)', key: 'system.extraDamage.meleeWeapons' },
          ...Object.keys(CONFIG.SKSK.skills.weapons).flatMap(key => {
            const skill = game.i18n.localize(getSkillLabel(key));
            return [
              { label: `Zusatzschaden: Waffenangriffe mit ${skill} (Formel)`, key: `system.extraDamage.weaponSkills.${key}` },
              { label: `${skill}: Faktor auf den Schaden eines kritischen Treffers (Überschreiben, z.B. 3)`, key: `system.critDamageMultiplierWeapon.${key}` },
              { label: `${skill}: kritischer Faktor gilt nur für physischen Schaden (Zahl über 0 = an)`, key: `system.critDamagePhysicalOnlyWeapon.${key}` },
              { label: `${skill}: Nahkampfreichweite mal Faktor (Überschreiben, z.B. 5; Schaden über die ursprüngliche Reichweite hinaus halbiert)`, key: `system.weaponReachMultiplier.${key}` },
              { label: `${skill}: feste Nahkampfreichweite in m (Überschreiben; Schaden über die ursprüngliche Reichweite hinaus halbiert)`, key: `system.weaponReachFixed.${key}` },
            ];
          }),
          { label: 'Konzentration: Wer von dieser Kreatur Schaden nimmt, hat Nachteil auf den Konzentrationswurf (Zahl über 0 = an)', key: 'system.concentrationDisadvantageOnHit' },
          { label: 'Rettungswürfe gegen Zauber: Erinnerung auf Vorteil, wenn der Zaubernde in Waffenreichweite ist (Zahl über 0 = an)', key: 'system.spellSaveAdvantageNearCaster' },
          { label: 'Zauber: Faktor auf die erste Reichweite von Schadens-/Heilzaubern (nicht Selbst/Berührung; Überschreiben, z.B. 2)', key: 'system.spellRangeMultiplier' },
          { label: 'Zauber ignorieren so viel Magieresistenz der Ziele', key: 'system.spellMagicResistanceIgnore' },
          { label: 'Zauber ohne Angriffswurf, deren Schaden ein Rettungswurf bestimmt: Malus auf den Wurf des Ziels', key: 'system.spellDamageSaveMalus' },
          { label: 'Wilde Magie: Zauber bis zur Magiekontrolle-Stufe ohne Mehrkosten trotz zu niedriger Schulstufe (Zahl über 0 = an)', key: 'system.wildMagicFreeByMagicControl' },
          { label: 'Fluch der Wildmagie: nach jedem Zauber wird aus der Tabelle „Wildmagie“ gezogen (Zahl über 0 = an)', key: 'system.wildMagicOnCast' },
          { label: 'Anorganisches Material (Stein, Kristall, Metall): doppelter Schaden durch Zerspringen (Zahl über 0 = an)', key: 'system.inorganic' },
          { label: 'Zauber der Stufe 1 kosten höchstens so viele AP (außer Eldritsch-Strahl, Raum, Zeit; 0 = aus)', key: 'system.levelOneSpellApCost' },
          { label: 'Meditationswürfel, die eine Pause zurückgibt: Faktor (Überschreiben, z.B. 2)', key: 'system.meditationRestoreMultiplier' },
          { label: 'Waffen-Schadensreduzierung durch Rüstung: flach (Bonus/Malus)', key: 'system.weaponDamageReductionFlat' },
          { label: 'Magie-Schadensreduzierung (Zauber, magische Waffen): flach (Bonus/Malus)', key: 'system.magicDamageReductionFlat' },
          { label: 'Magie-Schadensreduzierung: Prozent (Bonus/Malus)', key: 'system.magicDamageReductionPercent' },
          { label: 'Waffen-Schadensreduzierung durch Rüstung: Prozent (Bonus/Malus auf die gesamte Reduzierung)', key: 'system.weaponDamageReductionPercent' },
          { label: 'Waffen-Schadensreduzierung: Prozent auf den Anteil der Leichten Rüstung (+100 = verdoppelt)', key: 'system.weaponDamageReductionPercentByArmor.lightArmor' },
          { label: 'Waffen-Schadensreduzierung: Prozent auf den Anteil der Schweren Rüstung (+100 = verdoppelt)', key: 'system.weaponDamageReductionPercentByArmor.heavyArmor' },
          { label: 'Waffen-Schadensreduzierung: Prozent auf den Anteil des Schildes (+100 = verdoppelt)', key: 'system.weaponDamageReductionPercentByArmor.shield' },
          { label: 'Regenerationswürfel: zusätzliche Würfel je Wurf (Formel, z.B. 1d6; Gut ausgeruht)', key: 'system.regenerationExtraDice' },
          { label: 'Nach Heilung: Vorteil auf alle Nicht-Angriffswürfe für so viele Runden (Gut ausgeruht)', key: 'system.healAdvantageRounds' },
          { label: 'Mana-Verstärkungen und Ressourcen-Angriffe dürfen mit Meditationswürfeln bezahlt werden (Schalter, Energiekultivierung)', key: 'system.meditationPayment' },
          { label: 'Seelenstärke-FP für Meditationswürfel im Kampf (Schalter)', key: 'system.soulforceMeditationCombatFpEnabled' },
          { label: 'Gefährten: hat Gefährten (zeigt das Gefährtenfenster; Überschreiben true)', key: 'system.companionsEnabled' },
          { label: 'Gefährten: zusätzliches maximales Leben jedes Gefährten (Formel wird für den Besitzer berechnet)', key: 'system.companionLifeBonus' },
          { label: 'Gefährten: zusätzlicher physischer Schaden (stumpf/schneidend/durchbohrend) jedes Gefährten', key: 'system.companionDamageBonus' },
          { label: 'Gefährten: Vorteil auf Angriffe, solange ein Gefährte innerhalb von 10 m ist', key: 'system.companionNearAdvantage' },
          { label: 'Rudelführer: Nachteil auf Angriffe gegen dieses Wesen und seine Gefährten innerhalb von 10 m voneinander', key: 'system.packLeaderDisadvantage' },
          { label: 'Fähigkeiten gesperrt: Klassenfähigkeiten (Schalter)', key: 'system.abilityLock.class' },
          { label: 'Fähigkeiten gesperrt: Speziesfähigkeiten (Schalter)', key: 'system.abilityLock.species' },
          { label: 'Fähigkeiten gesperrt: Talente, auch Blutlinien (Schalter)', key: 'system.abilityLock.talent' },
          { label: 'Fähigkeiten gesperrt: nur Blutlinien (Schalter)', key: 'system.abilityLock.bloodline' },
          { label: 'Tarnung bricht nicht solange nicht getroffen (Schalter)', key: 'system.concealmentBreaksOnlyOnHit' },
          { label: 'Tarnung bricht nicht bei Angriff (Schalter)', key: 'system.concealmentNeverBreaksOnAttack' },
          { label: 'AP-Kosten-Modifikator: alle Fertigkeits-/Attributswürfe', key: 'system.skillRollApCostModifierAll' },
          { label: 'RP-Kosten-Modifikator: alle Fertigkeits-/Attributswürfe', key: 'system.skillRollRpCostModifierAll' },
        ],
      },
      {
        title: 'SKSK.EffectKeyReference.Category.MagicSchoolAttack',
        rows: [
          ...vocabRows(CONFIG.SKSK.simpleMagicSchools, 'system.magicSchoolAttackBonus.'),
          ...vocabRows(CONFIG.SKSK.advancedMagicSchools, 'system.magicSchoolAttackBonus.'),
          ...vocabRows(CONFIG.SKSK.combinedMagicSchools, 'system.combinedMagicSchoolAttackBonus.'),
        ],
      },
      {
        // CONFIG.SKSK.skills.weapons is keyed by skill DEFINITION objects
        // ({label, maxLevel, ...}), unlike the other vocab objects below
        // (keyed by a plain localization-key string) - vocabRows can't
        // handle this shape, so this one reuses getSkillLabel directly
        // (same as skillRows/skillRollBonusRows further down).
        title: 'SKSK.EffectKeyReference.Category.WeaponAttack',
        rows: Object.keys(CONFIG.SKSK.skills.weapons).map(key => ({
          label: game.i18n.localize(getSkillLabel(key)), key: `system.weaponAttackBonus.${key}`,
        })),
      },
      {
        title: 'SKSK.EffectKeyReference.Category.MagicSchoolDamage',
        rows: [
          ...vocabRows(CONFIG.SKSK.simpleMagicSchools, 'system.magicSchoolDamageBonus.'),
          ...vocabRows(CONFIG.SKSK.advancedMagicSchools, 'system.magicSchoolDamageBonus.'),
          ...vocabRows(CONFIG.SKSK.combinedMagicSchools, 'system.combinedMagicSchoolDamageBonus.'),
        ],
      },
      {
        title: 'SKSK.EffectKeyReference.Category.WeaponDamage',
        rows: Object.keys(CONFIG.SKSK.skills.weapons).map(key => ({
          label: game.i18n.localize(getSkillLabel(key)), key: `system.weaponDamageBonus.${key}`,
        })),
      },
      {
        title: 'SKSK.EffectKeyReference.Category.DamageBonus',
        rows: vocabRows(CONFIG.SKSK.damageTypes, 'system.damageBonus.'),
      },
      {
        title: 'Pestilenzdoktor: zusätzliche Schadenswürfel (je Schadensart)',
        hint: 'So viele Würfel mehr für den ersten Würfelterm des Schadens (Waffe, Kampfkunst, Zauber) dieser Schadensart.',
        rows: vocabRows(CONFIG.SKSK.damageTypes, 'system.extraDamageDice.'),
      },
      {
        title: 'Pestilenzdoktor: Resistenzstufen ignorieren (je Schadensart)',
        hint: 'Die Resistenz des Ziels gegen diese Schadensart sinkt für diese Kreatur um so viele Stufen.',
        rows: vocabRows(CONFIG.SKSK.damageTypes, 'system.resistancePenetration.'),
      },
      {
        title: 'Pestilenzdoktor: Immunität zählt nur als Resistenz (je Schadensart)',
        hint: 'Eine Immunität des Ziels gilt für diese Kreatur nur als Resistenz dieser Stufe (z. B. 5), ohne weiteres Ignorieren.',
        rows: vocabRows(CONFIG.SKSK.damageTypes, 'system.immunityAsResistance.'),
      },
      {
        title: 'Untoter: Resistenzstufen nur gegen nicht-magische Angriffe (je Schadensart)',
        hint: 'Zusätzliche Resistenzstufen gegen Waffen- und Kampfkunstangriffe dieser Schadensart, solange kein magischer Effekt am Angreifer hängt (Zauber sind immer magisch).',
        rows: vocabRows(CONFIG.SKSK.damageTypes, 'system.nonMagicalResistance.'),
      },
      {
        title: 'Untoter: Immunität nur gegen nicht-magische Angriffe (je Schadensart, Schalter)',
        hint: 'Waffen- und Kampfkunstangriffe dieser Schadensart richten keinen Schaden an, solange kein magischer Effekt am Angreifer hängt.',
        rows: vocabRows(CONFIG.SKSK.damageTypes, 'system.nonMagicalImmunity.'),
      },
      {
        title: 'Schaden dieser Art heilt stattdessen (je Schadensart)',
        hint: 'Über 0: Schaden dieser Art heilt die Kreatur um den Betrag (Geißel der Plage: Krankheit).',
        rows: vocabRows(CONFIG.SKSK.damageTypes, 'system.damageHealed.'),
      },
      {
        title: 'Mana-Ersparnis für Zauber mit Schaden dieser Art (%)',
        hint: 'Zauber, die Schaden dieser Schadensart verursachen, kosten so viel Prozent weniger Mana (Pestilenzdoktor: Gift/Säure 50).',
        rows: vocabRows(CONFIG.SKSK.damageTypes, 'system.manaCostReductionPercentByDamageType.'),
      },
      {
        title: 'Elementare Affinität: Mana-Ersparnis je Element (%)',
        hint: 'Zauber, die Schaden dieses Elements verursachen ODER zur Magieschule gleichen Namens gehören, kosten so viel Prozent weniger Mana (der beste Treffer zählt). manaAffinityExempt (1): Zauber dieses Elements sind von manaAffinityOtherPercent ausgenommen, den Prozent MEHR Mana, die alle anderen Zauber kosten.',
        rows: [
          { label: 'Affinität: Mehrkosten für alle anderen Zauber (%)', key: 'system.manaAffinityOtherPercent' },
          ...vocabRows(CONFIG.SKSK.damageTypes, 'system.manaAffinityPercent.'),
          ...vocabRows(CONFIG.SKSK.damageTypes, 'system.manaAffinityExempt.'),
        ],
      },
      {
        title: 'Priester und Ritter (Stimme des Glaubens, Meister der Techniken)',
        hint: 'patronSkillFpPercent: Prozent mehr FP in den Fertigkeiten des Patrons (100 = doppelt). patronSchoolManaReduction: Mana weniger für Zauber einer Magieschule des Patrons (min. 1, "@lvl" möglich). techniqueCooldownFactor: Faktor auf die Abklingzeit der Techniken (0.5 = halbiert, aufgerundet).',
        rows: [
          { label: 'Patron-Fertigkeiten: FP-Gewinn (%)', key: 'system.patronSkillFpPercent' },
          { label: 'Patron-Magieschulen: Mana weniger (Flat)', key: 'system.patronSchoolManaReduction' },
          { label: 'Techniken: Abklingzeit-Faktor', key: 'system.techniqueCooldownFactor' },
        ],
      },
      {
        title: 'Prozentualer Schaden (Elementarstärkung)',
        hint: 'Erhöht jeden Schadenseintrag dieser Schadensart (Waffe, Kampfkunst, Zauber) um diesen Prozentsatz, abgerundet. 50 = +50 %.',
        rows: vocabRows(CONFIG.SKSK.damageTypes, 'system.damagePercent.'),
      },
      {
        title: 'Rettungswurf-DC der eigenen Zauber',
        hint: 'Erhöht den DC der Rettungswürfe, die Zauber dieses Zaubernden verursachen. Zählt der bessere Wert aus Magieschule und bestem Schadenselement des Zaubers.',
        rows: [
          ...vocabRows(CONFIG.SKSK.simpleMagicSchools, 'system.saveDcBonus.schools.'),
          ...vocabRows(CONFIG.SKSK.advancedMagicSchools, 'system.saveDcBonus.schools.'),
          ...vocabRows(CONFIG.SKSK.combinedMagicSchools, 'system.saveDcBonus.schools.'),
          ...Object.entries(CONFIG.SKSK.damageTypes).map(([key, labelKey]) => ({
            label: game.i18n.localize(labelKey), key: `system.saveDcBonus.elements.${key}`,
          })),
        ],
      },
      {
        title: 'Flüche (senken Verteidigungswerte)',
        rows: [
          { label: 'Grund-AC senken (nicht unter 5), pro Stapel', key: 'system.groundArmorClassReduction' },
          { label: 'AC: Geschicklichkeitsmodifikator zählt (Schalter; nicht in schwerer Rüstung, x2 in Kleidung, x3 ohne Kleidung)', key: 'system.dexArmorClass' },
          { label: 'AC-Bonus, solange die Ausweichen-Aktion noch Angriffe abdeckt', key: 'system.dodgeArmorClassBonus' },
          { label: 'Geschicklichkeitswurf-Bonus, solange der Effekt "Flexibilität des Wassers" läuft', key: 'system.waterFlexibilityBonus' },
          { label: 'Magieresistenz senken (nicht unter 10), pro Stapel', key: 'system.magicResistanceReduction' },
          { label: 'Zauberschaden halbiert (Wert über 0 = aktiv)', key: 'system.spellDamageHalved' },
          { label: 'Rettungswurf bei Treffer eines Kampfkunstangriffs ("status:attribut:sg:runden", z.B. blind:con:15:1 oder poisonRise:con:15)', key: 'system.onHitSave.martialArts' },
          { label: 'Rettungswurf bei Treffer einer Infusionswaffe (gleiche Schreibweise)', key: 'system.onHitSave.infusionWeapons' },
          { label: 'AC-Bonus, nicht in schwerer Rüstung (Schattenform)', key: 'system.lightArmorClassBonus' },
          { label: 'Ausweichen mit Geschicklichkeitswurf für so viele RP (Flexibilität)', key: 'system.dodgeSaveRp' },
          { label: 'Nur selbst heilbar (Zahl über 0 = an; Dualfokus)', key: 'system.selfHealOnly' },
          { label: 'Zusatzschaden für Kampfkunstangriffe und Angriffe von Kampfkunstzaubern', key: 'system.extraDamage.unarmedAndSpellStrikes' },
        ],
      },
      {
        // Zusatzschaden - formula/number values, see helpers/extraDamage.mjs.
        title: 'SKSK.EffectKeyReference.Category.ExtraDamage',
        hint: 'SKSK.EffectKeyReference.Category.ExtraDamageHint',
        rows: [
          { label: game.i18n.localize('SKSK.EffectKeyReference.Category.ExtraDamageMartialArts'), key: 'system.extraDamage.martialArts' },
          { label: game.i18n.localize('SKSK.EffectKeyReference.Category.ExtraDamageWeaponsAll'), key: 'system.extraDamage.weaponsAll' },
          { label: game.i18n.localize('SKSK.EffectKeyReference.Category.ExtraDamageWeapons'), key: 'system.extraDamage.weapons' },
          { label: game.i18n.localize('SKSK.EffectKeyReference.Category.ExtraDamageInfusionWeapons'), key: 'system.extraDamage.infusionWeapons' },
          { label: game.i18n.localize('SKSK.EffectKeyReference.Category.ExtraDamageSpells'), key: 'system.extraDamage.spells' },
          ...[
            ...Object.entries(CONFIG.SKSK.simpleMagicSchools), ...Object.entries(CONFIG.SKSK.advancedMagicSchools),
            ...Object.entries(CONFIG.SKSK.combinedMagicSchools),
          ].map(([key, labelKey]) => ({
            label: game.i18n.format('SKSK.EffectKeyReference.Category.ExtraDamageSchool', { school: game.i18n.localize(labelKey) }),
            key: `system.extraDamage.schools.${key}`,
          })),
          ...Object.entries(CONFIG.SKSK.damageTypes).map(([key, labelKey]) => ({
            label: game.i18n.format('SKSK.EffectKeyReference.Category.ExtraDamageElement', { element: game.i18n.localize(labelKey) }),
            key: `system.extraDamage.elements.${key}`,
          })),
        ],
      },
      {
        title: 'Schaden zurückwerfen (Vergeltung)',
        hint: 'Der Angreifer erleidet Schaden, wenn er den Träger trifft. Wert: eine Schadensformel wie bei Zusatzschaden, z. B. "(@bloodlineValues.feuerschuppen)d8[fire]" (ohne Schadensart: Stich). Der Schaden läuft durch die Widerstände des Angreifers und löst nichts weiter aus. Änderungsart "Überschreiben".',
        rows: [
          { label: 'Vergeltung: Nahkampfangriff (Waffe oder Kampfkunst) hat getroffen (Formel)', key: 'system.retaliation.melee' },
          { label: 'Vergeltung: jeder Treffer, der Schaden verursacht (Formel)', key: 'system.retaliation.any' },
          { label: 'Vergeltung: Nahkampfangreifer würfelt Rettungswurf ("Attribut DC Status Runden", z. B. "con 15 poisonMild 10")', key: 'system.retaliation.save' },
          { label: 'Vergeltung: Treffer mit Wunden wirft den Schaden doppelt zurück (Zahl über 0 = an)', key: 'system.retaliation.woundRepeat' },
        ],
      },
      {
        title: 'Blutlinien der Bestien und Werbestien',
        rows: [
          { label: 'Perfektes Gedächtnis: Vorteil auf Rettungswürfe gegen Zauber, gegen die schon einmal gewürfelt wurde (Zahl über 0 = an)', key: 'system.spellMemory' },
          { label: 'Wachsame Herde: kein Attentat, solange ein weiterer Träger in diesem Umkreis ist (Meter)', key: 'system.assassinationWard' },
          { label: 'Kritische Treffer addieren die Stufe von Brutal so oft zusätzlich (1 = Brutal verdoppelt)', key: 'system.brutalityDiceFactor' },
          { label: 'Sichtweiten der Token vervielfachen (Überschreiben, 2 = doppelt)', key: 'system.visionFactor' },
          { label: 'Gunstwürfe: diese Attributsmodifikatoren zählen doppelt (z. B. "cha"; andere Fertigkeiten entsprechend)', key: 'system.skillModDoubled.faith' },
          { label: 'Prozent mehr FP aus körperlichem Training', key: 'system.trainingFpPercent.physical' },
          { label: 'Prozent mehr FP aus geistigem Training', key: 'system.trainingFpPercent.mental' },
          { label: 'Prozent mehr FP aus gemischtem Training', key: 'system.trainingFpPercent.mixed' },
          { label: 'Träger der Pestilenz: unheilbar, ohne Schaden, steckt mit Gift-/Säureschaden an (Zahl über 0 = an)', key: 'system.pestilenceCarrier' },
          { label: 'Seuchenmacht (Ressource SM) je verursachter Symptomstufe', key: 'system.pestilenceGain' },
          { label: 'Immun gegen Pestilenz (Zahl über 0 = an)', key: 'system.statusImmunity.pestilence' },
        ],
      },
      {
        title: 'SKSK.EffectKeyReference.Category.AttributeRoll',
        rows: vocabRows(CONFIG.SKSK.attributes, 'system.attributeRollBonus.'),
      },
      {
        title: 'Empfehlung Rettungswurf gegen Zauber (je Attribut)',
        hint: 'Wie die Empfehlung für Attributswürfe, aber nur für Rettungswürfe, die ein Zauber auslöst (keine Fähigkeiten). 1 = Vorteil, -1 = Nachteil.',
        rows: vocabRows(CONFIG.SKSK.attributes, 'system.spellSaveAdvantage.'),
      },
      {
        title: 'Empfehlung Rettungswurf gegen Zauber (je Schadensart)',
        hint: 'Für Rettungswürfe gegen Zauber, die diese Schadensart verursachen (Dunkler Strahl). 1 = Vorteil, -1 = Nachteil.',
        rows: vocabRows(CONFIG.SKSK.damageTypes, 'system.spellDamageSaveAdvantage.'),
      },
      {
        title: 'Empfehlung Rettungswurf gegen Statuseffekte (je Status)',
        hint: 'Für Rettungswürfe gegen diesen Status (auch gegen Zauber, die ihn verursachen). Automatische Würfe nutzen ihn direkt, in Würfeldialogen ist er eine Empfehlung. 1 = Vorteil, -1 = Nachteil.',
        rows: getStatusEffectDefinitions().map(status => ({ label: status.name, key: `system.statusSaveAdvantage.${status.id}` })),
      },
      {
        title: 'SKSK.EffectKeyReference.Category.AttributeReroll',
        rows: vocabRows(CONFIG.SKSK.attributes, 'system.attributeRerollEnabled.'),
      },
      {
        title: 'SKSK.EffectKeyReference.Category.DamageRerollOnes',
        rows: vocabRows(CONFIG.SKSK.damageTypes, 'system.damageRerollOnesElements.'),
      },
      {
        title: 'SKSK.EffectKeyReference.Category.DamageReduction',
        hint: 'SKSK.EffectKeyReference.Category.DamageReductionHint',
        rows: [
          { label: 'Schadensreduktion: alle Schadensarten', key: 'system.damageReductionAll' },
          { label: 'Zusätzliche Reduktion auf Schaden, den der Actor schon durch Fertigkeiten/Fähigkeiten verringert', key: 'system.damageReductionReducedBonus' },
          { label: 'Schadensreduktion: physisch (stumpf, schneidend, stechend)', key: 'system.damageReductionPhysical' },
          { label: 'Schadensreduktion: magisch (alle außer physisch und Äther)', key: 'system.damageReductionMagical' },
          ...vocabRows(CONFIG.SKSK.damageTypes, 'system.damageReduction.'),
          { label: 'Schadensreduzierung in %: physisch (stumpf, schneidend, stechend)', key: 'system.damageReductionPercentPhysical' },
          { label: 'Schadensreduzierung in % je Größenkategorie, die der Träger größer ist als der Angreifer (nur physisch, multiplikativ)', key: 'system.sizeDamageReductionPercent' },
          { label: 'Schadensreduzierung in %: magisch (alle außer physisch und Äther)', key: 'system.damageReductionPercentMagical' },
          ...vocabRows(CONFIG.SKSK.damageTypes, 'system.damageReductionPercent.'),
        ],
      },
      {
        title: 'SKSK.EffectKeyReference.Category.HitBonusAgainst',
        hint: 'SKSK.EffectKeyReference.Category.HitBonusAgainstHint',
        rows: [
          { label: 'Markiert: Trefferbonus für alle Angriffe gegen dieses Ziel', key: 'system.hitBonusAgainstAll' },
          ...vocabRows(CONFIG.SKSK.damageTypes, 'system.hitBonusAgainst.'),
        ],
      },
      {
        title: 'SKSK.EffectKeyReference.Category.RollAdvantage',
        hint: 'SKSK.EffectKeyReference.Category.RollAdvantageHint',
        rows: [
          { label: 'Empfehlung: alle Würfe', key: 'system.allRollsAdvantage' },
          { label: 'Empfehlung: alle Würfe außer Angriffen', key: 'system.nonAttackRollsAdvantage' },
          { label: 'Empfehlung: alle Angriffe', key: 'system.attackAdvantageAll' },
          { label: 'Empfehlung: Rettungswürfe gegen mentale Effekte (mentaler Schaden, Bezaubert, Verängstigt)', key: 'system.mentalSaveAdvantage' },
          { label: 'Empfehlung: Rettungswürfe gegen sofortigen Tod', key: 'system.deathSaveAdvantage' },
          { label: 'Empfehlung: alle Waffenangriffe (inkl. Kampfkunst)', key: 'system.weaponAttackAdvantageAll' },
          { label: 'Empfehlung: alle Zauberangriffe', key: 'system.spellAttackAdvantageAll' },
          { label: 'Empfehlung gegen dieses Ziel: alle Angriffe auf es (-1 = Nachteil)', key: 'system.attackedAdvantageAll' },
          ...Object.entries(CONFIG.SKSK.attributes).map(([key, labelKey]) => ({
            label: `Empfehlung Attributswurf: ${game.i18n.localize(labelKey)}`, key: `system.attributeRollAdvantage.${key}`,
          })),
          ...Object.keys(CONFIG.SKSK.skills.weapons).map(key => ({
            label: `Empfehlung Angriff: ${game.i18n.localize(getSkillLabel(key))}`, key: `system.weaponAttackAdvantage.${key}`,
          })),
          ...Object.values(CONFIG.SKSK.skills).flatMap(category => Object.keys(category)).map(key => ({
            label: `Empfehlung Fertigkeitswurf: ${game.i18n.localize(getSkillLabel(key))}`, key: `system.skillRollAdvantage.${key}`,
          })),
        ],
      },
      {
        title: 'SKSK.EffectKeyReference.Category.SkillRoll',
        rows: skillRollBonusRows,
      },
      {
        title: 'SKSK.EffectKeyReference.Category.SkillLevel',
        hint: 'SKSK.EffectKeyReference.Category.SkillLevelHint',
        rows: skillLevelRows,
      },
      {
        title: 'SKSK.EffectKeyReference.Category.SkillLevelPermanent',
        hint: 'SKSK.EffectKeyReference.Category.SkillLevelPermanentHint',
        rows: skillLevelPermanentRows,
      },
      {
        title: 'SKSK.EffectKeyReference.Category.SkillTrainingMax',
        hint: 'SKSK.EffectKeyReference.Category.SkillTrainingMaxHint',
        rows: skillTrainingMaxRows,
      },
      {
        title: 'SKSK.EffectKeyReference.Category.SkillTrainingRaise',
        hint: 'SKSK.EffectKeyReference.Category.SkillTrainingRaiseHint',
        rows: skillTrainingRaiseRows,
      },
      {
        title: 'SKSK.EffectKeyReference.Category.SkillTrainingUnlimited',
        hint: 'SKSK.EffectKeyReference.Category.SkillTrainingUnlimitedHint',
        rows: skillTrainingUnlimitedRows,
      },
      {
        title: 'SKSK.EffectKeyReference.Category.SkillLevelMin',
        hint: 'SKSK.EffectKeyReference.Category.SkillLevelMinHint',
        rows: skillLevelMinRows,
      },
      {
        title: 'SKSK.EffectKeyReference.Category.ChargeBonus',
        hint: 'SKSK.EffectKeyReference.Category.ChargeBonusHint',
        rows: chargeRows,
      },
      {
        title: 'SKSK.EffectKeyReference.Category.ChargeRestore',
        hint: 'SKSK.EffectKeyReference.Category.ChargeRestoreHint',
        rows: chargeRestoreRows,
      },
      {
        title: 'SKSK.EffectKeyReference.Category.SchoolCost',
        hint: 'SKSK.EffectKeyReference.Category.SchoolCostHint',
        rows: schoolCostRows,
      },
      {
        title: 'SKSK.EffectKeyReference.Category.MovementBonus',
        hint: 'SKSK.EffectKeyReference.Category.MovementBonusHint',
        rows: movementRows,
      },
      {
        title: 'SKSK.EffectKeyReference.Category.AttributeMax',
        hint: 'SKSK.EffectKeyReference.Category.AttributeMaxHint',
        rows: attributeMaxRows,
      },
      {
        title: 'SKSK.EffectKeyReference.Category.ElementalChargeApCost',
        hint: 'SKSK.EffectKeyReference.Category.ElementalChargeApCostHint',
        rows: vocabRows(CONFIG.SKSK.simpleMagicSchools, 'system.elementalChargeApCost.'),
      },
      {
        title: 'SKSK.EffectKeyReference.Category.ElementalSpecialization',
        hint: 'SKSK.EffectKeyReference.Category.ElementalSpecializationHint',
        rows: vocabRows(CONFIG.SKSK.simpleMagicSchools, 'system.elementalSpecialization.'),
      },
      {
        title: 'SKSK.EffectKeyReference.Category.SkillRollApCost',
        rows: skillRollApCostRows,
      },
      {
        title: 'SKSK.EffectKeyReference.Category.SkillRollRpCost',
        rows: skillRollRpCostRows,
      },
      {
        title: 'SKSK.EffectKeyReference.Category.AttributeRollApCost',
        rows: vocabRows(CONFIG.SKSK.attributes, 'system.attributeRollApCostModifier.'),
      },
      {
        title: 'SKSK.EffectKeyReference.Category.AttributeRollRpCost',
        rows: vocabRows(CONFIG.SKSK.attributes, 'system.attributeRollRpCostModifier.'),
      },
      {
        title: 'SKSK.EffectKeyReference.Category.SkillGain',
        rows: skillRows,
      },
    ];
  }

  /** @private */
  static async #copyEffectKey(event, target) {
    await copyEffectKeyToClipboard(target.dataset.effectKey);
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    // Plain substring filter over every row's "label key" search blob - no
    // existing search-box precedent in this codebase, so this is the first
    // one; kept as simple as possible (show/hide li, no re-render).
    this.element.querySelector('.effect-key-search')?.addEventListener('input', event => {
      const term = event.target.value.trim().toLowerCase();
      for (const row of this.element.querySelectorAll('.effect-key-list .item')) {
        row.style.display = row.dataset.search.toLowerCase().includes(term) ? '' : 'none';
      }
    });
  }
}
