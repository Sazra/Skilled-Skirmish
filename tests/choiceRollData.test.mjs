import test from 'node:test';
import assert from 'node:assert/strict';
import { choiceSlug, getChoiceRollData } from '../module/helpers/selfEffect.mjs';

test('choiceSlug drops accents and special characters', () => {
  assert.equal(choiceSlug('Dämonischer Rang'), 'damonischerrang');
  assert.equal(choiceSlug('Heimatebene'), 'heimatebene');
});

test('getChoiceRollData numbers the chosen option among its siblings', () => {
  const abilities = [
    { name: 'Dämonischer Rang', optionOf: -1 },
    { name: 'Niederer Dämon', optionOf: 0, chosen: false },
    { name: 'Mittlerer Dämon', optionOf: 0, chosen: true },
    { name: 'Höherer Dämon', optionOf: 0, chosen: false },
    { name: 'Heimatebene', optionOf: -1 },
    { name: 'Librum', optionOf: 4, chosen: false },
  ];
  const actor = { items: [{ type: 'class', name: 'Dämon', system: { abilities } }, { type: 'weapon', system: {} }] };
  assert.deepEqual(getChoiceRollData(actor), { damonischerrang: 2, heimatebene: 0 });
});
