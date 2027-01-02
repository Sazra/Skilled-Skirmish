import { SKSKActor } from './documents/actor.mjs';
import { SKSKItem } from './documents/item.mjs';
import { SKSKActorSheet } from './sheets/actor-sheet.mjs';
import { SKSKItemSheet } from './sheets/item-sheet.mjs';
import { preloadHandlebarsTemplates } from './helpers/templates.mjs';
import { SKSK } from './helpers/config.mjs';
import { registerSettings } from './helpers/settings.mjs';
import { rollWeaponSaveFromChat } from './helpers/weaponAttack.mjs';
import { devourEscapeFromChat } from './helpers/devour.mjs';
import { reviveDeadFromChat } from './helpers/deathAbilities.mjs';
import { fpTransferFromChat } from './helpers/fpTransfer.mjs';
import { rollSavingThrowFromChat, rollSpellEffectSaveFromChat, applySpellEffectFromChat, retriggerSpellFromChat, setSpellSustaining, spellLineFromChat, investRecastFromChat } from './helpers/spell-rolls.mjs';
import { resolvePendingSave } from './helpers/pendingSaves.mjs';
import { chooseGenericRollMode as chooseSaveMode } from './helpers/criticalRolls.mjs';
import { parseOngoingAttribute, endConcentrationOngoing, getActorsInPlay, registerCasterBoundHooks } from './helpers/ongoing.mjs';
import { treatFromChat, createItemsFromChat } from './helpers/spellTreatment.mjs';
import { cardActionFromChat, spellCheckFromChat } from './helpers/spellActions.mjs';
import { counterFromChat, soulContestFromChat } from './helpers/martialSpells.mjs';
import { teleportFromChat, registerAntimagicHooks } from './helpers/spaceSpells.mjs';
import {
  registerTimeHooks, timeKillFromChat, timeInitiativeFromChat, timeRestFromChat, timeShieldFromChat, momentStepFromChat,
  momentEndFromChat, hasteExplosionFromChat,
} from './helpers/timeSpells.mjs';
import { chainFromChat, registerLightHooks, removeConcentrationDetections } from './helpers/lightSpells.mjs';
import { lightJourneyFromChat, liftCurseFromChat } from './helpers/lightWindows.mjs';
import { deathSpellActions } from './helpers/deathSpells.mjs';
import { curseBreakFromChat, curseRedirectFromChat } from './helpers/curses.mjs';
import { enchantFromChat } from './helpers/weaponEnchant.mjs';
import { totemHealFromChat, registerNatureHooks } from './helpers/natureSpells.mjs';
import { placeSpellAreaFromChat, removeConcentrationAreas, registerSpellAreaHooks } from './helpers/spellArea.mjs';
import { cruelHandFromChat, burnShrinkFromChat, douseFlamesFromChat } from './helpers/fireSpells.mjs';
import { coolArmorFromChat } from './helpers/targetTraits.mjs';
import { stormFromChat } from './helpers/stormSpells.mjs';
import { cageFromChat, registerChaosHooks } from './helpers/chaosSpells.mjs';
import { demonFromChat, registerDemonHooks } from './helpers/demonSpells.mjs';
import { placeConstructFromChat, manaResonanceFromChat, registerEarthHooks } from './helpers/earthSpells.mjs';
import { registerTemperatureHooks } from './helpers/temperature.mjs';
import { endConcentrationLinks, sustainFromChat, registerSpellLinkHooks, transferFromChat } from './helpers/spellLinks.mjs';
import { endConcentrationSongs, registerSongHooks, applyToAudienceFromChat } from './helpers/songs.mjs';
import { bloodSpellActions, registerBloodHooks } from './helpers/bloodSpells.mjs';
import { registerConcentrationHooks, endConcentrationSustained } from './helpers/concentration.mjs';
import {
  conjureFromChat, createSimulacrumFromChat, repairSimulacrumFromChat, memoryAuraFromChat, finishNapFromChat, splashFromChat,
  registerSpellSpecialHooks,
} from './helpers/spellSpecials.mjs';

/** "1,2,1" (a chat button's data-extra-counts) -> [1, 2, 1]. */
function parseExtraCounts(text) {
  return String(text ?? '').split(',').filter(part => part !== '').map(Number);
}
import { resolveHitEvaluationFromChat, handleAbilityTriggerFromChat } from './helpers/attackRolls.mjs';
import { applyDamageFromChat, handleManualKillFromChat } from './helpers/damageApplication.mjs';
import { claimInspirationDie } from './helpers/inspiration.mjs';
import { handleRerollFromChat, registerLuckRerollSync } from './helpers/luck.mjs';
import { registerFateHooks } from './helpers/fateRolls.mjs';
import { registerDivinationHooks, removeConcentrationSensors, revealFromChat, answerFromChat, learnFromChat, locateFromChat, sensorFromChat } from './helpers/divinationSpells.mjs';
import { registerChannelHooks } from './helpers/channel.mjs';
import { registerGrantedItemHooks } from './helpers/grantedItems.mjs';
import { handleAttributeRerollFromChat } from './helpers/attributeReroll.mjs';
import { handleDamageRerollOnesFromChat } from './helpers/damageReroll.mjs';
import { rollTechniqueEffectSaveFromChat } from './helpers/technique-rolls.mjs';
import { computeSpeciesAura } from './helpers/attributes.mjs';
import { initializeAllAttributePoints, initializeAttributePoints, setAttributePointDeps } from './helpers/attributePoints.mjs';

// The attribute point rules of abilities need the conditions and the unlock check (kept out of the
// helper's own imports to avoid an import cycle with the data models).
setAttributePointDeps({
  evaluateConditions, isAbilityAvailable,
  abilityTier: (actor, item, ability) => abilityLineTier(item, ability, actor.items, actor.system.bloodlineBoost?.tier),
});
import { getMainSpeciesItem, computeMovementSpeeds } from './helpers/movement.mjs';
import {
  computeMainSpeciesBaseDays, computeSubMultiplierProduct, computePermanentLifeManaTotal, recalculateDaysFromBaseline,
} from './helpers/longevity.mjs';
import {
  ensurePredefinedStatusEffects, registerConfigStatusEffects, getStatusEffectDefinitions, STATUS_MOVEMENT_REQUIREMENTS, MENTAL_STATUSES, isStatusImmune, handleCombatTurnStart, handleCombatTurnEnd,
  activateActiveManaCore, deactivateActiveManaCore, handleConcentrationEnded, rollBareWound,
} from './helpers/statusEffects.mjs';
import { clampSingleAttributeSelection } from './helpers/models.mjs';
import { registerCalendariaIntegration } from './helpers/calendarIntegration.mjs';
import { isEffectOfUnchosenOption, isAbilityAvailable } from './helpers/abilityChoice.mjs';
import { isEffectOfSuppressedStatus } from './helpers/specialAbilities.mjs';
import { endAuraSuppression } from './helpers/turnAura.mjs';
import { isEffectOfUnmetConditions, evaluateConditions } from './helpers/conditions.mjs';
import { registerHealAdvantageHooks } from './helpers/healAdvantage.mjs';
import { registerWeaponSwapHooks } from './helpers/weaponSwap.mjs';
import { registerLevelCapHook } from './helpers/rest.mjs';
import { applyCustomActiveEffectChange, addPhaseSelectToActiveEffectChanges } from './helpers/effects.mjs';
import { attachEffectKeyAutocomplete } from './helpers/effectKeyAutocomplete.mjs';
import { attachEffectValueAutocomplete } from './helpers/effectValueAutocomplete.mjs';
import { initGmRelay } from './helpers/gmRelay.mjs';
import { registerShapeHooks, startShapeshift, endShapeshift } from './helpers/shapeshift.mjs';
import { createMacroFromDrop, runRollMacro, rollItemMacro } from './helpers/macroRolls.mjs';
import { registerItemPilesIntegration } from './helpers/itemPiles.mjs';
import * as models from './data/_module.mjs';
import { EXTRA_DAMAGE_USE_EVENT } from './helpers/extraDamage.mjs';
import { parseVariantAttribute } from './helpers/spellVariants.mjs';
import { registerAbilityChargeHooks } from './helpers/abilityCharges.mjs';
import { registerCompanionHooks } from './helpers/companions.mjs';
import { handleSpellResourceAction } from './helpers/spellResourceActions.mjs';
import { registerManaBoostHooks } from './helpers/manaBoost.mjs';
import { registerTimedMarkerHooks } from './helpers/timedMarkers.mjs';
import { registerTokenSizeHooks } from './helpers/tokenSize.mjs';
import { registerSelfEffectHooks } from './helpers/selfEffect.mjs';
import { registerGuardHooks } from './helpers/guardAlly.mjs';
import { handleChargeReturnFromChat } from './helpers/chargeReturn.mjs';
import { handleStartConcealedFromChat } from './helpers/rogueAbilities.mjs';
import { registerResourceHooks } from './helpers/resourceDefinitions.mjs';
import { registerDeathTriggerHooks } from './helpers/resourceTriggers.mjs';
import { registerAbilitySpellHooks } from './helpers/abilitySpell.mjs';
import { getActorCreatureCategories } from './helpers/weaponProperties.mjs';
import { registerSoulPoisonHooks } from './helpers/soulPoison.mjs';
import { registerAbilityAttacks } from './helpers/abilityAttacks.mjs';
import { registerBeastAbilityHooks } from './helpers/beastAbilities.mjs';
import { registerSharedSightHooks, registerVisionFactor } from './helpers/sharedSight.mjs';
import { registerSelfEffectEndHook } from './helpers/selfEffectEnd.mjs';
import { registerHoldDamageHooks } from './helpers/holdDamage.mjs';
import { clampShareToCapacity, normalizeShare, isBloodlineEffectSuppressed, abilityLineTier } from './helpers/bloodlines.mjs';

Hooks.once('init', function () {
  game.sksk = {
    SKSKActor,
    SKSKItem,
    rollItemMacro,
    runRollMacro,
  };

  CONFIG.SKSK = SKSK;

  // "Bis Nutzung" (until used): an extra choice for an Active Effect's own
  // duration "Expiry". Unlike Foundry's built-in events it never fires on its
  // own - helpers/extraDamage.mjs#consumeUsedEffects removes such an effect
  // once an attack/spell roll has used it.
  CONFIG.ActiveEffect.expiryEvents[EXTRA_DAMAGE_USE_EVENT] = 'SKSK.Effect.ExpiryUsed';
  // Foundry only lets an effect with an expiry event expire once that event
  // fires AFTER its duration ran out. "Bis Nutzung" must also work together
  // with a duration - "until the duration runs out OR it is used" - so for
  // such an effect the duration alone ends it (any registry refresh counts as
  // the event; an effect without a duration never expires by time).
  const effectProto = CONFIG.ActiveEffect.documentClass.prototype;
  const baseIsExpiryEvent = effectProto.isExpiryEvent;
  effectProto.isExpiryEvent = function (event, context) {
    if (this.duration?.expiry === EXTRA_DAMAGE_USE_EVENT) return Number.isFinite(this.duration.value);
    return baseIsExpiryEvent.call(this, event, context);
  };

  // Effects of a Blutlinie only work from 20% share, and those of an active ability only while it is switched on.
  const isEffectOfInactiveBloodline = (effect) => {
    const item = effect.parent;
    if (item?.documentName !== 'Item' || item.type !== 'bloodline' || item.parent?.documentName !== 'Actor') return false;
    const index = effect.getFlag?.('sksk', 'abilityIndex');
    return isBloodlineEffectSuppressed(item, Number.isInteger(index) ? index : null, () => getActorCreatureCategories(item.parent));
  };

  // Effects that belong to an ability option nobody chose (helpers/
  // abilityChoice.mjs) are suppressed - they exist on the item but do nothing.
  let suppressedOwner = effectProto;
  let suppressedDescriptor = null;
  while (suppressedOwner && !suppressedDescriptor) {
    suppressedDescriptor = Object.getOwnPropertyDescriptor(suppressedOwner, 'isSuppressed');
    suppressedOwner = Object.getPrototypeOf(suppressedOwner);
  }
  if (suppressedDescriptor?.get) {
    Object.defineProperty(effectProto, 'isSuppressed', {
      configurable: true,
      get() { return isEffectOfSuppressedStatus(this) || isEffectOfUnchosenOption(this) || isEffectOfUnmetConditions(this) || isEffectOfInactiveBloodline(this) || suppressedDescriptor.get.call(this); },
    });
  }

  // Foundry's own "invisible" token behaviour (half-transparent filter for
  // the GM/owner, undetectable by sight) belongs to this system's own
  // Tarnung (Concealed) status instead of the dropped core "Invisible".
  CONFIG.specialStatusEffects.INVISIBLE = 'concealed';

  registerSettings();

  // Wire up the shared GM-delegation socket listener (helpers/gmRelay.mjs)
  // - every helper module's own registerGmRelayAction call has already
  // run by now (plain top-level module code, evaluated before this hook
  // ever fires).
  initGmRelay();

  // Optional Item Piles integration (loot piles, merchants, vaults, trading)
  // - see helpers/itemPiles.mjs. A no-op without that module installed.
  registerItemPilesIntegration();

  // "@attributes.dex.mod" (not "@abilities...") per data/actor-base.mjs#
  // getRollData; "@initiativeBonus" is that same method's flat Active-
  // Effect-only bonus (data/actor-base.mjs#initiativeBonus).
  CONFIG.Combat.initiative = {
    formula: '@initiativeD20 + @attributes.dex.mod + @initiativeBonus + @initiativeFirst',
    decimals: 2,
  };

  CONFIG.Actor.documentClass = SKSKActor;
  Object.assign(CONFIG.Actor.dataModels, {
    character: models.SKSKCharacter,
    npc: models.SKSKNPC,
  });

  CONFIG.Item.documentClass = SKSKItem;
  Object.assign(CONFIG.Item.dataModels, {
    item: models.SKSKItem,
    feature: models.SKSKFeature,
    talent: models.SKSKTalent,
    class: models.SKSKClass,
    species: models.SKSKSpecies,
    weapon: models.SKSKWeapon,
    armor: models.SKSKArmor,
    spell: models.SKSKSpell,
    technique: models.SKSKTechnique,
    soulPath: models.SKSKSoulPath,
    bloodline: models.SKSKBloodline,
  });

  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, 'sksk', SKSKActorSheet, {
    types: ['character', 'npc'],
    makeDefault: true,
    label: 'SKSK.SheetLabels.Actor',
  });
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Item, 'sksk', SKSKItemSheet, {
    types: ['item', 'feature', 'talent', 'class', 'species', 'weapon', 'armor', 'spell', 'technique', 'soulPath', 'bloodline'],
    makeDefault: true,
    label: 'SKSK.SheetLabels.Item',
  });

  return preloadHandlebarsTemplates();
});

Handlebars.registerHelper('toLowerCase', function (str) {
  return str.toLowerCase();
});

Handlebars.registerHelper('eq', function (a, b) {
  return a === b;
});

Handlebars.registerHelper('gt', function (a, b) {
  return a > b;
});

Handlebars.registerHelper('firstLetter', function (str) {
  return (str ?? '').charAt(0).toUpperCase();
});

Handlebars.registerHelper('includes', function (array, value) {
  return (array ?? []).includes(value);
});

Handlebars.registerHelper('concat', function (...args) {
  args.pop(); // Drop the trailing Handlebars options object.
  return args.join('');
});

Handlebars.registerHelper('inc', function (value) {
  return Number(value) + 1;
});

Hooks.once('ready', async function () {
  // Seed the world's predefined status effects (Exhaustion/Dazed/the four
  // Poison severities - see helpers/statusEffects.mjs) if missing, and
  // register every status effect (predefined + GM-added custom ones) as a
  // normal Foundry status so it shows up on the Token HUD. Must await the
  // seeding write before reading the setting back for registration.
  await ensurePredefinedStatusEffects();
  registerConfigStatusEffects();

  // Optional Calendaria (github.com/Sayshal/calendaria) integration - see
  // helpers/calendarIntegration.mjs. Safe to call even when Calendaria
  // isn't installed; the hook it listens for then simply never fires.
  registerCalendariaIntegration();

  // Charge recovery over world time and the clean-up of the hidden spell copies
  // "once" abilities use - see helpers/abilityCharges.mjs/abilitySpell.mjs.
  registerAbilityChargeHooks();
  registerChaosHooks();
  registerDemonHooks();
  registerManaBoostHooks();
  registerTimedMarkerHooks();
  registerTokenSizeHooks();
  registerSelfEffectHooks();
  registerGuardHooks();
  registerResourceHooks();
  registerDeathTriggerHooks();
  registerAbilitySpellHooks();

  // The level-up attribute points of Characters that existed before them (helpers/attributePoints.mjs).
  initializeAllAttributePoints();
  Hooks.on('createActor', (actor, options, userId) => {
    if (game.user.id === userId) initializeAttributePoints(actor);
  });

  // Drag-to-hotbar macros (a sheet roll, or an owned Item) - see
  // helpers/macroRolls.mjs.
  Hooks.on('hotbarDrop', createMacroFromDrop);
  registerLuckRerollSync();
  registerFateHooks();
  registerDivinationHooks();
  registerChannelHooks();
  registerGrantedItemHooks();
  registerSoulPoisonHooks();
  registerAbilityAttacks();
  registerBeastAbilityHooks();
  registerSharedSightHooks();
  registerVisionFactor();
  registerSelfEffectEndHook();
  registerHoldDamageHooks();
  registerSpellAreaHooks();
  registerAntimagicHooks();
  registerTimeHooks();
  registerNatureHooks();
  registerLightHooks();
  registerEarthHooks();
  registerTemperatureHooks();
  registerSpellLinkHooks();
  registerSongHooks();
  registerBloodHooks();
  registerConcentrationHooks();
  registerSpellSpecialHooks();
  registerCasterBoundHooks();

  // Aktiver Manakern (see helpers/statusEffects.mjs#activateActiveManaCore/
  // deactivateActiveManaCore/handleConcentrationEnded) - hooked on the
  // ActiveEffect lifecycle itself, rather than only the specific call sites
  // this system's own UI uses (setStatusStacks), so it works identically
  // whether a status was toggled from this system's own UI or Foundry's
  // native Token HUD (Actor#toggleStatusEffect) - both ultimately create/
  // delete the same kind of ActiveEffect. Only the client that actually
  // made the change acts, so other connected clients don't also race to
  // make the same follow-up update.
  // Foundry's own Fliegen/Schweben/Eingraben statuses can only be set while
  // the actor has the matching movement speed (helpers/movement.mjs).
  Hooks.on('preCreateActiveEffect', (effect, data, options, userId) => {
    if (!(effect.parent instanceof Actor)) return;
    // Mental statuses cannot be put on a mentally immune actor (Gedankenlose Raserei).
    if (effect.parent.system.mentalImmunity && MENTAL_STATUSES.some(statusId => effect.statuses.has(statusId))) {
      if (game.user.id === userId) {
        ui.notifications.info(game.i18n.format('SKSK.StatusEffect.MentalImmune', { name: effect.parent.name }));
      }
      return false;
    }
    // Immunity against single statuses (system.statusImmunity.<status>).
    const immuneTo = [...effect.statuses].find(statusId => isStatusImmune(effect.parent, statusId));
    if (immuneTo) {
      if (game.user.id === userId) {
        ui.notifications.info(game.i18n.format('SKSK.StatusEffect.StatusImmune', {
          name: effect.parent.name, status: getStatusEffectDefinitions().find(def => def.id === immuneTo)?.name ?? immuneTo,
        }));
      }
      return false;
    }
    for (const [statusId, movementType] of Object.entries(STATUS_MOVEMENT_REQUIREMENTS)) {
      if (!effect.statuses.has(statusId)) continue;
      if ((computeMovementSpeeds(effect.parent)[movementType] ?? 0) > 0) continue;
      if (game.user.id === userId) {
        ui.notifications.warn(game.i18n.format('SKSK.StatusEffect.NeedsMovementSpeed', {
          actor: effect.parent.name,
          type: game.i18n.localize(CONFIG.SKSK.movementTypes[movementType]),
        }));
      }
      return false;
    }
  });
  Hooks.on('createActiveEffect', (effect, options, userId) => {
    if (game.user.id !== userId) return;
    if (!(effect.parent instanceof Actor) || !effect.statuses.has('activeManaCore')) return;
    activateActiveManaCore(effect.parent, effect);
  });
  // A Wound the Token HUD toggled on has no damage yet (helpers/statusEffects.mjs).
  Hooks.on('createActiveEffect', (effect, options, userId) => {
    if (game.user.id !== userId || !(effect.parent instanceof Actor)) return;
    rollBareWound(effect);
  });
  Hooks.on('deleteActiveEffect', (effect, options, userId) => {
    if (game.user.id !== userId) return;
    if (!(effect.parent instanceof Actor)) return;
    if (effect.statuses.has('concentration')) {
      handleConcentrationEnded(effect.parent);
      endAuraSuppression(effect.parent);
    }
    if (effect.statuses.has('activeManaCore')) deactivateActiveManaCore(effect.parent);
  });
  // Lost Concentration also ends the after-effects a spell holds on others (and its areas).
  Hooks.on('deleteActiveEffect', effect => {
    if (game.user.id !== game.users.activeGM?.id) return;
    if (!(effect.parent instanceof Actor) || !effect.statuses.has('concentration')) return;
    endConcentrationOngoing(effect.parent, getActorsInPlay());
    // After the links: ending an upkeep would take them back a second time.
    endConcentrationLinks(effect.parent).then(() => endConcentrationSustained(effect.parent));
    endConcentrationSongs(effect.parent);
    removeConcentrationAreas(effect.parent.uuid);
    removeConcentrationDetections(effect.parent);
    removeConcentrationSensors(effect.parent);
  });

  // Makes an Active Effect change's "Custom" type actually do something -
  // see helpers/effects.mjs#applyCustomActiveEffectChange. Foundry itself
  // never applies a Custom change on its own; it only fires this hook.
  Hooks.on('applyActiveEffect', applyCustomActiveEffectChange);

  // The same key and "@" value suggestions for a Status Effect's own key
  // changes (Settings > Status Effects) - no owning actor there, so no
  // custom resources among the "@" ones.
  Hooks.on('renderSKSKStatusEffectsConfig', (app, element) => {
    attachEffectKeyAutocomplete(element);
    attachEffectValueAutocomplete(element);
  });

  // Adds a visible Phase (Initial/Final) dropdown to every Change row in
  // the stock Active Effect Config sheet - see helpers/effects.mjs#
  // addPhaseSelectToActiveEffectChanges for why that matters. Also widens
  // the sheet once (a flag on the app instance - this hook re-fires on
  // every render, including a partial one like "Add Change", and the
  // width must not keep compounding on those) to fit the new column
  // alongside the existing ones without the row overflowing/scrolling.
  Hooks.on('renderActiveEffectConfig', (app, element) => {
    addPhaseSelectToActiveEffectChanges(element);
    attachEffectKeyAutocomplete(element);
    // "@" in a Value suggests the roll-data variables its formula may use -
    // the effect's own owner (Actor, or Item on an Actor) supplies the custom
    // resources among them.
    attachEffectValueAutocomplete(element, app.document?.parent ?? null);
    if (!app._sksk_widenedForPhase) {
      app._sksk_widenedForPhase = true;
      app.setPosition({ width: app.position.width + 100 });
    }
  });

  // Delegated (not per-message-render) so it keeps working for every chat
  // card regardless of how/when each one gets rendered.
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="rollSavingThrow"]');
    if (!button) return;
    event.preventDefault();
    // Shift+click excludes Spezial-Boni from this save's attribute
    // modifier - see helpers/spell-rolls.mjs#rollSavingThrowFromChat.
    // data-contest-total (only present for a "Wettstreit" saving throw)
    // carries the caster's own roll, fixed at cast time - see
    // renderSavingThrowButton/rollContestCasterRoll.
    rollSavingThrowFromChat(
      button.dataset.itemUuid, Number(button.dataset.saveIndex), Number(button.dataset.overcharge) || 0, event.shiftKey,
      button.dataset.contestTotal !== undefined ? Number(button.dataset.contestTotal) : null,
      Number(button.dataset.dcBonus) || 0, parseVariantAttribute(button.dataset.variants),
      button.closest('[data-message-id]')?.dataset.messageId
    );
  });

  // The saving throw of a weapon attack ability (Herzschuss) - see helpers/weaponAttack.mjs.
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="rollWeaponSave"]');
    if (!button) return;
    event.preventDefault();
    rollWeaponSaveFromChat(button);
  });

  // Turn-start and rest cards: break out of a creature (Hunger der Leere), revive (Phönix), move Fertigkeitspunkte.
  const cardActions = { devourEscape: devourEscapeFromChat, reviveDead: reviveDeadFromChat, fpTransfer: fpTransferFromChat };
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="devourEscape"], [data-action="reviveDead"], [data-action="fpTransfer"]');
    if (!button) return;
    event.preventDefault();
    cardActions[button.dataset.action](button);
  });

  // Angriffswurf (attack roll) chat cards' "Evaluate" button - see
  // helpers/attackRolls.mjs#resolveHitEvaluationFromChat. Shift+click force-
  // hits with no defender resolved, instead of the usual block/warning.
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="resolveHitEvaluation"]');
    if (!button) return;
    event.preventDefault();
    resolveHitEvaluationFromChat(button, event.shiftKey);
  });

  // A triggered ability's button on an attack card (Zielsicher, Schlaghagel) -
  // see helpers/attackRolls.mjs#handleAbilityTriggerFromChat.
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="abilityTrigger"]');
    if (!button) return;
    event.preventDefault();
    handleAbilityTriggerFromChat(button);
  });

  // A spell's resource action button (Leben anzapfen: BP) - see helpers/spellResourceActions.mjs.
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="spellResourceAction"]');
    if (!button) return;
    event.preventDefault();
    handleSpellResourceAction(button);
  });

  // Begin a combat concealed (helpers/rogueAbilities.mjs, Gefühl für die Schatten).
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="startConcealed"]');
    if (!button) return;
    event.preventDefault();
    handleStartConcealedFromChat(button);
  });

  // A charge back for a spell (helpers/chargeReturn.mjs).
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="returnAbilityCharge"]');
    if (!button) return;
    event.preventDefault();
    handleChargeReturnFromChat(button);
  });

  // Any damage roll's "Apply Damage" button - see
  // helpers/damageApplication.mjs#applyDamageFromChat.
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="applyDamage"]');
    if (!button) return;
    event.preventDefault();
    applyDamageFromChat(button);
  });

  // The Theater-of-Mind-only manual Kill confirmation button "Apply
  // Damage" falls back to when it resolves no defender at all - see
  // helpers/damageApplication.mjs#handleManualKillFromChat.
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="confirmManualKill"]');
    if (!button) return;
    event.preventDefault();
    handleManualKillFromChat(button);
  });

  // An untargeted Inspiration grant's own chat "claim" button - see
  // helpers/inspiration.mjs#claimInspirationDie.
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="claimInspiration"]');
    if (!button) return;
    event.preventDefault();
    claimInspirationDie(button);
  });

  // Glück's own Reroll icon, next to a D20 roll's own name - see
  // helpers/luck.mjs#handleRerollFromChat.
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="rerollLuck"]');
    if (!button) return;
    event.preventDefault();
    handleRerollFromChat(button);
  });

  // The free, per-attribute-switch Reroll icon next to Glück's own one -
  // see helpers/attributeReroll.mjs#handleAttributeRerollFromChat.
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="rerollAttribute"]');
    if (!button) return;
    event.preventDefault();
    handleAttributeRerollFromChat(button);
  });

  // Elementexperte's own Reroll-Ones icon on a single damage roll - see
  // helpers/damageReroll.mjs#handleDamageRerollOnesFromChat.
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="rerollDamageOnes"]');
    if (!button) return;
    event.preventDefault();
    handleDamageRerollOnesFromChat(button);
  });

  // An "effect" Technique's own saving-throw-gated apply button - see
  // helpers/technique-rolls.mjs#rollTechniqueEffectSaveFromChat.
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="rollTechniqueEffectSave"]');
    if (!button) return;
    event.preventDefault();
    rollTechniqueEffectSaveFromChat(button.dataset.itemUuid);
  });

  // A Spell's own status/Foundry-effect saving-throw-gated apply button
  // (merged per savingThrowIndex) - see helpers/spell-rolls.mjs#
  // rollSpellEffectSaveFromChat.
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="rollSpellEffectSave"]');
    if (!button) return;
    event.preventDefault();
    rollSpellEffectSaveFromChat(
      button.dataset.itemUuid, Number(button.dataset.saveIndex), Number(button.dataset.overcharge) || 0, event.shiftKey,
      button.dataset.contestTotal !== undefined ? Number(button.dataset.contestTotal) : null,
      Number(button.dataset.dcBonus) || 0,
      Number(button.dataset.extraTier) || 0, parseExtraCounts(button.dataset.extraCounts),
      button.dataset.element || null, parseVariantAttribute(button.dataset.variants),
      button.closest('[data-message-id]')?.dataset.messageId,
      {
        damage: parseOngoingAttribute(button.dataset.damage), ongoing: parseOngoingAttribute(button.dataset.ongoing),
        techniqueItemUuid: button.dataset.techniqueItemUuid || null,
        cauter: { cast: button.dataset.cast ?? '', rolled: Number(button.dataset.fireDamage) || 0, overcharge: Number(button.dataset.boost) || 0 },
      }
    );
  });

  // A Spell's own "Effekt anwenden" button for its attack/unconditional
  // status/Foundry effect entries - see helpers/spell-rolls.mjs#
  // applySpellEffectFromChat.
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="applySpellEffect"]');
    if (!button) return;
    event.preventDefault();
    applySpellEffectFromChat(button.dataset.itemUuid, button.dataset.group, Number(button.dataset.extraTier) || 0, parseExtraCounts(button.dataset.extraCounts), button.dataset.element || null, parseVariantAttribute(button.dataset.variants), parseOngoingAttribute(button.dataset.ongoing),
      { cast: button.dataset.cast ?? '', rolled: Number(button.dataset.fireDamage) || 0, overcharge: Number(button.dataset.boost) || 0 });
  });

  // Saving throws rolled from the turn-start card (helpers/pendingSaves.mjs).
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="rollPendingSave"]');
    if (!button) return;
    event.preventDefault();
    resolvePendingSave(button.dataset.actorUuid, button.dataset.pending, suggested => chooseSaveMode(suggested, { allowFail: true }));
  });

  // What a spell does besides damage and statuses, and what it creates (helpers/spellTreatment.mjs).
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="spellTreatment"], [data-action="spellCreateItems"]');
    if (!button) return;
    event.preventDefault();
    (button.dataset.action === 'spellTreatment' ? treatFromChat : createItemsFromChat)(button);
  });

  // "For X AP again" and the template of a spell's area (helpers/spellArea.mjs).
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="retriggerSpell"]');
    if (!button) return;
    event.preventDefault();
    retriggerSpellFromChat(button.dataset.itemUuid, parseOngoingAttribute(button.dataset.params), parseVariantAttribute(button.dataset.variants));
  });
  // The buttons of the special spell rules (helpers/spellSpecials.mjs, spellLinks.mjs).
  const spellActions = {
    conjureWeapon: conjureFromChat, simulacrumCreate: createSimulacrumFromChat, simulacrumRepair: repairSimulacrumFromChat,
    memoryAura: memoryAuraFromChat, finishNap: finishNapFromChat, spellSplash: splashFromChat,
    spellSustain: button => sustainFromChat(button, setSpellSustaining),
    applyToAudience: applyToAudienceFromChat,
    spellCardAction: cardActionFromChat, spellCheck: spellCheckFromChat, spellTransfer: transferFromChat, enchantWeapon: enchantFromChat,
    spellLine: button => spellLineFromChat(button, parseOngoingAttribute(button.dataset.params), parseVariantAttribute(button.dataset.variants)),
    martialCounter: counterFromChat, soulContest: soulContestFromChat, spaceTeleport: teleportFromChat,
    timeKill: timeKillFromChat, timeInitiative: timeInitiativeFromChat, timeRest: timeRestFromChat, timeShield: timeShieldFromChat,
    momentStep: momentStepFromChat, momentEnd: momentEndFromChat, hasteExplosion: hasteExplosionFromChat,
  };
  Object.assign(spellActions, deathSpellActions, { curseBreak: curseBreakFromChat, curseRedirect: curseRedirectFromChat });
  Object.assign(spellActions, { lightChain: chainFromChat, lightJourney: lightJourneyFromChat, lightLift: liftCurseFromChat });
  Object.assign(spellActions, { cruelHand: cruelHandFromChat, burnShrink: burnShrinkFromChat, douseFlames: douseFlamesFromChat });
  Object.assign(spellActions, {
    placeConstruct: placeConstructFromChat, manaResonance: manaResonanceFromChat,
    investRecast: button => investRecastFromChat(button, parseOngoingAttribute(button.dataset.params), parseVariantAttribute(button.dataset.variants)),
    totemHeal: totemHealFromChat,
  });
  Object.assign(spellActions, bloodSpellActions);
  Object.assign(spellActions, { coolArmor: coolArmorFromChat, storm: stormFromChat, chaosCage: cageFromChat, demon: demonFromChat });
  Object.assign(spellActions, { divineReveal: revealFromChat, divineAnswer: answerFromChat, divineLearn: learnFromChat, divineLocate: locateFromChat, divineSensor: sensorFromChat });
  document.addEventListener('click', (event) => {
    const button = event.target.closest(Object.keys(spellActions).map(action => `[data-action="${action}"]`).join(', '));
    if (!button) return;
    event.preventDefault();
    spellActions[button.dataset.action](button);
  });
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="placeSpellArea"]');
    if (!button) return;
    event.preventDefault();
    placeSpellAreaFromChat(button);
  });

  // A weapon's attributeOverride enforces the same single-attribute rule
  // as its Weapon Model (see helpers/models.mjs#clampSingleAttributeSelection)
  // unless Refined or Masterful is active - a Weapon Model is a plain world
  // setting whose own config app clamps it directly (models-config.mjs),
  // but a weapon Item is a real embedded Document, so this clamps the
  // incoming change itself before it commits. Runs only on the initiating
  // client (preUpdate hooks aren't broadcast), so no game.user.id guard is
  // needed here unlike the post-update hooks below.
  Hooks.on('preUpdateItem', (item, changes, options, userId) => {
    if (item.type !== 'weapon') return;
    const incoming = foundry.utils.getProperty(changes, 'system.attributeOverride.attributes');
    if (!incoming) return;

    const properties = item.system.effectiveProperties?.map(p => p.property) ?? [];
    const previousAttributes = Object.entries(item.system.attributeOverride?.attributes ?? {})
      .filter(([, checked]) => checked).map(([key]) => key);
    const submittedAttributes = Object.entries({ ...item.system.attributeOverride?.attributes, ...incoming })
      .filter(([, checked]) => checked).map(([key]) => key);

    const clamped = clampSingleAttributeSelection(submittedAttributes, properties, previousAttributes);
    if (clamped.length === submittedAttributes.length && clamped.every(key => submittedAttributes.includes(key))) return;

    const clampedMap = Object.fromEntries(
      ['str', 'dex', 'con', 'per', 'wil', 'aur', 'cha', 'app'].map(key => [key, clamped.includes(key)])
    );
    foundry.utils.setProperty(changes, 'system.attributeOverride.attributes', clampedMap);
  });

  // The Blutlinien of one actor share 100% capacity: a share that would push the sum over 100 is cut down to what is
  // left (on creating a copy on an actor as well as on every update), and a notification says so. Runs on the
  // initiating client only (preUpdate/preCreate are not broadcast).
  const warnBloodlineCapacity = () => ui.notifications.warn(game.i18n.localize('SKSK.Bloodline.CapacityCut'));
  Hooks.on('preUpdateItem', (item, changes) => {
    if (item.type !== 'bloodline' || !item.parent) return;
    const incoming = foundry.utils.getProperty(changes, 'system.share');
    if (incoming === undefined) return;
    const allowed = clampShareToCapacity(incoming, item.parent.items, item.id);
    if (allowed !== normalizeShare(incoming)) warnBloodlineCapacity();
    foundry.utils.setProperty(changes, 'system.share', allowed);
  });
  Hooks.on('preCreateItem', (item) => {
    if (item.type !== 'bloodline' || !item.parent) return;
    const wanted = normalizeShare(item.system?.share);
    const allowed = clampShareToCapacity(wanted, item.parent.items, null);
    if (allowed !== wanted) {
      warnBloodlineCapacity();
      item.updateSource({ 'system.share': allowed });
    }
  });

  // A Species item's own default Lebens-Absorption skillBonuses grant (see
  // data/species.mjs#skillBonuses) is swapped for Todes-Absorption the
  // moment "undead" is newly added to its creatureCategories - however that
  // happens (sheet checkbox, drag-drop, API) - Elemental/Construct (or any
  // other category) trigger no such swap, and nothing happens if the
  // Lebens-Absorption entry was already removed by the time this fires.
  // Runs in preUpdate so the swap lands in the very same write, no second
  // update needed; preUpdate hooks aren't broadcast, so no game.user.id
  // guard is needed here unlike the post-update hooks below.
  Hooks.on('preUpdateItem', (item, changes, options, userId) => {
    if (item.type !== 'species') return;
    const incomingCategories = foundry.utils.getProperty(changes, 'system.creatureCategories');
    if (!incomingCategories) return;
    const wasUndead = (item.system.creatureCategories ?? []).includes('undead');
    if (wasUndead || !incomingCategories.includes('undead')) return;

    const incomingSkillBonuses = foundry.utils.getProperty(changes, 'system.skillBonuses');
    const skillBonuses = foundry.utils.deepClone(incomingSkillBonuses ?? item.system.skillBonuses ?? []);
    let swapped = false;
    for (const entry of skillBonuses) {
      if (entry.skill !== 'lifeAbsorption') continue;
      entry.skill = 'deathAbsorption';
      swapped = true;
    }
    if (swapped) foundry.utils.setProperty(changes, 'system.skillBonuses', skillBonuses);
  });

  // Aura is otherwise a normal user-editable attribute, but the moment a
  // Species item is added (main or sub - however it got there: sheet
  // button, drag-drop, compendium import), it's overwritten with the sum
  // of every Species item's own Aura value. Only the client that actually
  // created the item performs the write-back, so every other connected
  // client doesn't also race to make the same update.
  Hooks.on('createItem', (item, options, userId) => {
    if (item.type !== 'species' || !(item.parent instanceof Actor)) return;
    if (game.user.id !== userId) return;
    item.parent.update({ 'system.attributes.aur.rawValue': computeSpeciesAura(item.parent) });
  });

  // Size Category (system.sizeCategory - see helpers/movement.mjs#
  // getActorSizeCategory) is otherwise a normal user-editable field (edited
  // on the General tab's Charakter/Daten sub-section, see templates/actor/
  // parts/character.hbs), but the moment a new main Species item is added,
  // it's overwritten to match that species' own sizeCategory - same
  // write-back pattern as Aura above, just triggered by item creation
  // instead of every Species item's own value (only the main one counts).
  Hooks.on('createItem', (item, options, userId) => {
    if (item.type !== 'species' || !(item.parent instanceof Actor)) return;
    if (game.user.id !== userId) return;
    if (getMainSpeciesItem(item.parent)?.id !== item.id) return;
    item.parent.update({ 'system.sizeCategory': item.system.sizeCategory });
  });

  // ...and likewise whenever the current main Species item's own
  // sizeCategory (or speciesType, in case a sub-species item is promoted to
  // main) is edited afterward.
  Hooks.on('updateItem', (item, changes, options, userId) => {
    if (item.type !== 'species' || !(item.parent instanceof Actor)) return;
    if (game.user.id !== userId) return;
    const changedSize = foundry.utils.getProperty(changes, 'system.sizeCategory') !== undefined;
    const changedType = foundry.utils.getProperty(changes, 'system.speciesType') !== undefined;
    if (!changedSize && !changedType) return;
    if (getMainSpeciesItem(item.parent)?.id !== item.id) return;
    item.parent.update({ 'system.sizeCategory': item.system.sizeCategory });
  });

  // Abilities that take their elements from the choice of another ability (Elementarmagier: Elementare Affinität) get their
  // managed effect when the choices change or the item arrives on an actor (helpers/abilityElements.mjs).
  Hooks.on('updateItem', async (item, changes, options, userId) => {
    if ((item.type !== 'class' && item.type !== 'species') || !(item.parent instanceof Actor) || game.user.id !== userId) return;
    if (foundry.utils.getProperty(changes, 'system.abilities') === undefined) return;
    const { syncAbilityElementEffects } = await import('./helpers/abilityElements.mjs');
    await syncAbilityElementEffects(item);
  });
  Hooks.on('createItem', async (item, options, userId) => {
    if ((item.type !== 'class' && item.type !== 'species') || !(item.parent instanceof Actor) || game.user.id !== userId) return;
    if (!(item.system.abilities ?? []).some(entry => entry.elementsFrom >= 0)) return;
    const { syncAbilityElementEffects } = await import('./helpers/abilityElements.mjs');
    await syncAbilityElementEffects(item);
  });

  registerCompanionHooks();
  registerShapeHooks();
  // For macros and other modules: game.sksk.shapeshift(actor, npc, {attributes, skills, life, ...}).
  game.sksk = { ...game.sksk, shapeshift: startShapeshift, endShapeshift };
  registerHealAdvantageHooks();
  registerWeaponSwapHooks();
  registerLevelCapHook();

  // Lebenszeit (Longevity - see data/actor-base.mjs#longevity, helpers/
  // longevity.mjs) otherwise grows automatically from permanent max
  // Life/Mana increases, but has no baseline to grow from until a Character
  // actually has a main Species - the moment they gain one, mainBaselineDays
  // is (re)seeded fresh from it (helpers/longevity.mjs#
  // computeMainSpeciesBaseDays - deliberately NOT the accumulated-by-growth
  // value, which is discarded here). The first time this ever happens for
  // a Character, percent starts at 100 (system.longevity.initialized flips
  // true, baselineTotal is seeded too); every subsequent time (replacing an
  // existing main Species), percent is instead PRESERVED and days
  // re-derived from it against the new baseline - same "preserve percent,
  // re-derive days" rule as every other Species-related change below.
  Hooks.on('createItem', (item, options, userId) => {
    if (item.type !== 'species' || item.system.speciesType !== 'main' || !(item.parent instanceof Actor)) return;
    if (game.user.id !== userId) return;
    const actor = item.parent;
    if (actor.type !== 'character') return;
    if (getMainSpeciesItem(actor)?.id !== item.id) return;
    const mainBaselineDays = computeMainSpeciesBaseDays(actor);
    if (!actor.system.longevity.initialized) {
      actor.update({
        'system.longevity.initialized': true,
        'system.longevity.mainBaselineDays': mainBaselineDays,
        'system.longevity.percent': 100,
        'system.longevity.days': Math.round(mainBaselineDays * computeSubMultiplierProduct(actor)),
        'system.longevity.baselineTotal': computePermanentLifeManaTotal(actor),
      });
    } else {
      const percent = actor.system.longevity.percent;
      actor.update({
        'system.longevity.mainBaselineDays': mainBaselineDays,
        'system.longevity.days': Math.round(mainBaselineDays * computeSubMultiplierProduct(actor) * percent / 100),
      });
    }
  });

  // ...and likewise whenever the current main Species item's own
  // baseLongevity is edited directly (rather than the whole item being
  // replaced) - same "preserve percent, re-derive days against a freshly
  // reset mainBaselineDays" rule as above.
  Hooks.on('updateItem', (item, changes, options, userId) => {
    if (item.type !== 'species' || item.system.speciesType !== 'main' || !(item.parent instanceof Actor)) return;
    if (game.user.id !== userId) return;
    if (foundry.utils.getProperty(changes, 'system.baseLongevity') === undefined) return;
    const actor = item.parent;
    if (actor.type !== 'character' || !actor.system.longevity.initialized) return;
    if (getMainSpeciesItem(actor)?.id !== item.id) return;
    const mainBaselineDays = computeMainSpeciesBaseDays(actor);
    const percent = actor.system.longevity.percent;
    actor.update({
      'system.longevity.mainBaselineDays': mainBaselineDays,
      'system.longevity.days': Math.round(mainBaselineDays * computeSubMultiplierProduct(actor) * percent / 100),
    });
  });

  // A Sub-Species' own baseLongevityMultiplier (gained, changed, or lost
  // entirely) never touches mainBaselineDays or percent - only days moves,
  // re-derived from the preserved percent against the freshly recomputed
  // multiplier product (helpers/longevity.mjs#recalculateDaysFromBaseline).
  function isSubSpeciesOnActor(item) {
    return item.type === 'species' && item.system.speciesType === 'sub' && item.parent instanceof Actor
      && item.parent.type === 'character' && item.parent.system.longevity.initialized;
  }
  Hooks.on('createItem', (item, options, userId) => {
    if (!isSubSpeciesOnActor(item) || game.user.id !== userId) return;
    recalculateDaysFromBaseline(item.parent);
  });
  Hooks.on('updateItem', (item, changes, options, userId) => {
    if (!isSubSpeciesOnActor(item) || game.user.id !== userId) return;
    if (foundry.utils.getProperty(changes, 'system.baseLongevityMultiplier') === undefined) return;
    recalculateDaysFromBaseline(item.parent);
  });
  Hooks.on('deleteItem', (item, options, userId) => {
    if (!isSubSpeciesOnActor(item) || game.user.id !== userId) return;
    recalculateDaysFromBaseline(item.parent);
  });

  // Only one Light/Heavy/Cloth Armor can ever be equipped at once (Shields
  // are unaffected - see helpers/defense.mjs#computeArmorClass, which only
  // ever looks at a single worn body-armor piece) - equipping one
  // auto-unequips every other Light/Heavy/Cloth armor on the same actor.
  Hooks.on('updateItem', (item, changes, options, userId) => {
    if (item.type !== 'armor' || !(item.parent instanceof Actor)) return;
    if (game.user.id !== userId) return;
    if (foundry.utils.getProperty(changes, 'system.equipped') !== true) return;
    if (!['lightArmor', 'heavyArmor', 'cloth'].includes(item.system.armorType)) return;
    const others = item.parent.items.filter(i =>
      i.id !== item.id && i.type === 'armor' && i.system.equipped
      && ['lightArmor', 'heavyArmor', 'cloth'].includes(i.system.armorType)
    );
    for (const other of others) other.update({ 'system.equipped': false });
  });

  // A Consumable Item's charges reaching 0 consumes one unit of its own
  // quantity, then resets its charges back to max - a fresh copy takes its
  // place, same as swapping in the next potion from a stack. An Equippable
  // (non-Consumable) item's charges instead just stay at 0 once
  // depleted - it isn't used up, it just needs recharging some other way.
  // See data/item.mjs#charges.
  Hooks.on('updateItem', (item, changes, options, userId) => {
    if (item.type !== 'item' || !item.system.consumable || !item.system.charges.enabled) return;
    if (game.user.id !== userId) return;
    if (foundry.utils.getProperty(changes, 'system.charges.value') !== 0) return;
    const newQuantity = Math.max(0, item.system.quantity - 1);
    item.update({
      'system.quantity': newQuantity,
      'system.charges.value': newQuantity > 0 ? item.system.charges.max : 0,
    });
  });

  // Dazed's AP drain, every active Poison severity's damage/check cycle,
  // Frostbite's damage tick, Wound's summed damage, custom status effects'
  // own turn-start Life/Mana ticks, and Restrained's automatic escape check
  // (see helpers/statusEffects.mjs#handleCombatTurnStart/handleCombatTurnEnd)
  // trigger at the start of the incoming combatant's own turn (or, for
  // Restrained's "end" timing, the end of the OUTGOING one's). Only the GM's
  // client acts, since this modifies arbitrary actors regardless of who owns
  // them. Uses "combatTurnChange" (fires on every client, after the Combat's
  // database update, for every turn advancement) rather than "combatTurn" -
  // the latter is never fired when a round rolls over (Combat#nextRound only
  // calls Hooks.callAll("combatRound", ...)), which silently skipped every
  // turn-start effect for whoever's turn began a new round.
  // Abilities that are used by themselves when a combat begins (Ritter Erregt Aufmerksamkeit): the active GM's client posts them.
  Hooks.on('combatStart', async combat => {
    if (!game.user.isGM || game.users.activeGM?.id !== game.user.id) return;
    const { useCombatStartAbilities } = await import('./helpers/abilityRolls.mjs');
    const { postConcealmentOffer } = await import('./helpers/rogueAbilities.mjs');
    for (const combatant of combat.combatants) {
      if (!combatant.actor || combatant.isDefeated) continue;
      await useCombatStartAbilities(combatant.actor);
      await postConcealmentOffer(combatant.actor);
    }
  });

  Hooks.on('combatTurnChange', (combat, prior, current) => {
    if (!game.user.isGM) return;
    // The order changed around the creature whose turn it is (Verändere den Zeitpunkt): no new turn.
    if (prior.combatantId === current.combatantId && prior.round === current.round) return;
    const outgoingActor = combat.combatants.get(prior.combatantId)?.actor;
    if (outgoingActor) handleCombatTurnEnd(outgoingActor);

    const incomingActor = combat.combatants.get(current.combatantId)?.actor;
    if (incomingActor) handleCombatTurnStart(incomingActor, current.round);
  });
});
