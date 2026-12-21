// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

const { getReplacedTalentIds } = await import('../module/helpers/talentReplacement.mjs');

const talent = (id, name, system = {}, flags = {}) => ({
  id, name, type: 'talent', system: { replaces: '', replacesOnlyAll: false, thirdClass: { enabled: false, chosen: '' }, classSpecialist: { enabled: false, chosen: '' }, ...system },
  getFlag: (scope, key) => flags[key],
});
const actorOf = items => ({ items: Object.assign([...items], {}) });

test('a mythic talent replaces the named talents', () => {
  const actor = actorOf([talent('a', 'Beständig'), talent('b', 'Trollhaut'), talent('c', 'Zäh'), talent('m', 'Phönixhaut', { replaces: 'Beständig, Trollhaut' })]);
  assert.deepEqual([...getReplacedTalentIds(actor)].sort(), ['a', 'b']);
});

test('replacesOnlyAll needs every named talent', () => {
  const only = { replaces: 'Voller Leben, Zäh', replacesOnlyAll: true };
  assert.equal(getReplacedTalentIds(actorOf([talent('a', 'Zäh'), talent('m', 'Physisch', only)])).size, 0);
  assert.deepEqual([...getReplacedTalentIds(actorOf([talent('a', 'Zäh'), talent('b', 'Voller Leben'), talent('m', 'Physisch', only)]))].sort(), ['a', 'b']);
});

test('all copies of a replaced talent are replaced', () => {
  const actor = actorOf([talent('a', 'Meisterhafte Fähigkeiten'), talent('b', 'Meisterhafte Fähigkeiten'), talent('c', 'Meisterhafte Fähigkeiten'), talent('m', 'Meister des Seins', { replaces: 'Meisterhafte Fähigkeiten' })]);
  assert.equal(getReplacedTalentIds(actor).size, 3);
});

test('Drittklasse replaces the Klassenspezialist talents of the chosen class and their adopted abilities', () => {
  const spec = { classSpecialist: { enabled: true, chosen: 'Krieger: Schlachtruf' } };
  const actor = actorOf([
    talent('s1', 'Klassenspezialist', spec), talent('s2', 'Klassenspezialist', { classSpecialist: { enabled: true, chosen: 'Krieger: Hieb' } }),
    talent('s3', 'Klassenspezialist', { classSpecialist: { enabled: true, chosen: 'Barde: Lied' } }),
    talent('c1', 'Schlachtruf', {}, { classSpecialistOf: 's1' }), talent('c3', 'Lied', {}, { classSpecialistOf: 's3' }),
    talent('m', 'Mythisch: Drittklasse', { thirdClass: { enabled: true, chosen: 'Krieger' } }),
  ]);
  assert.deepEqual([...getReplacedTalentIds(actor)].sort(), ['c1', 's1', 's2']);
});
