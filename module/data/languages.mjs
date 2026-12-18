/**
 * Languages an Item (Spezies, Klasse, Talent) grants: `languages` = ids of the world's languages (setting "languages", see
 * apps/languages-config.mjs) that are always granted, `languageChoice` = a number of languages the owner chooses freely from
 * the world list (`chosen` is written on the actor's copy, see helpers/languages.mjs).
 * @param {object} fields   foundry.data.fields
 * @return {{languages: foundry.data.fields.ArrayField, languageChoice: foundry.data.fields.SchemaField}}
 */
export function buildLanguageFields(fields) {
  return {
    languages: new fields.ArrayField(new fields.StringField({ required: true, blank: false })),
    languageChoice: new fields.SchemaField({
      count: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
      chosen: new fields.ArrayField(new fields.StringField({ required: true, blank: false })),
    }),
  };
}
