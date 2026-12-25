/**
 * A sheet submits only the fields it shows. For an array of objects ("system.abilities.0.name") Foundry would replace the
 * whole array with just those fields, resetting everything else to its default (spent charges, the settings of another
 * kind of ability, ...). This lays the submitted form data over the stored data.
 */

const isPlainObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const isIndexObject = value => isPlainObject(value) && Object.keys(value).length > 0 && Object.keys(value).every(key => /^\d+$/.test(key));

/** An entry of an array: the stored one with the submitted fields on top, nested objects and arrays the same way. */
function completeEntry(stored, submitted) {
  if (Array.isArray(stored) && isIndexObject(submitted)) return completeArray(stored, submitted);
  if (!isPlainObject(stored) || !isPlainObject(submitted)) return submitted;
  const result = { ...stored };
  for (const [key, value] of Object.entries(submitted)) result[key] = completeEntry(stored[key], value);
  return result;
}

function completeArray(stored, submitted) {
  const result = stored.slice();
  for (const [key, value] of Object.entries(submitted)) result[Number(key)] = completeEntry(stored[Number(key)], value);
  return result;
}

/**
 * @param {*} stored      The stored source value (document.toObject().system).
 * @param {*} submitted   The expanded form data for it: entries of an array come as an object with index keys.
 * @return {*}   The submitted data, every stored array completed with the fields the form does not show. A real
 *   submitted array (a list of checkboxes) replaces the stored one.
 */
export function completeFormData(stored, submitted) {
  if (Array.isArray(stored) && isIndexObject(submitted)) return completeArray(stored, submitted);
  if (!isPlainObject(stored) || !isPlainObject(submitted)) return submitted;
  return Object.fromEntries(Object.entries(submitted).map(([key, value]) => [key, completeFormData(stored[key], value)]));
}
