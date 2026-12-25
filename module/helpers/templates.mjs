/**
 * Define a set of template paths to pre-load
 * Pre-loaded templates are compiled and cached for fast access when rendering
 * @return {Promise}
 */
export const preloadHandlebarsTemplates = async function () {
  return foundry.applications.handlebars.loadTemplates([
    // Actor partials.
    'systems/sksk/templates/actor/parts/actor-items.hbs',
    'systems/sksk/templates/actor/parts/actor-spells.hbs',
    'systems/sksk/templates/actor/parts/actor-effects.hbs',
    // Nested inside the General tab's own sub-tabs (see parts/general.hbs) -
    // no longer top-level PARTS of their own, so they need to be preloaded
    // explicitly to be usable as {{> "..."}} partials at all.
    'systems/sksk/templates/actor/parts/general-overview.hbs',
    'systems/sksk/templates/actor/parts/character.hbs',
    // Item partials
    'systems/sksk/templates/item/parts/item-effects.hbs',
    'systems/sksk/templates/item/parts/material-section.hbs',
    'systems/sksk/templates/item/parts/material-override-section.hbs',
    'systems/sksk/templates/item/parts/ability-once.hbs',
    'systems/sksk/templates/item/parts/ability-choice.hbs',
    'systems/sksk/templates/item/parts/ability-once-talent.hbs',
    'systems/sksk/templates/item/parts/ability-shape.hbs',
    'systems/sksk/templates/item/parts/trigger-actions-talent.hbs',
    'systems/sksk/templates/item/parts/mitigation.hbs',
    'systems/sksk/templates/item/parts/ability-conditions.hbs',
    'systems/sksk/templates/item/parts/combined-school-overrides.hbs',
    'systems/sksk/templates/item/parts/ability-attribute-points.hbs',
    'systems/sksk/templates/item/parts/ability-resources.hbs',
    'systems/sksk/templates/item/parts/combat-ratings.hbs',
    'systems/sksk/templates/item/parts/languages.hbs',
  ]);
};
