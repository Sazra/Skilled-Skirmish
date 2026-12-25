import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getShape, shapesAttribute, shapeAttributeValue, shapeLife, parseFormList, parseAttributeBonus, getMartialArtsAttacks,
} from '../module/helpers/shapeRules.mjs';

const actorWith = (shape, extra = {}) => ({
  effects: shape ? [{ id: 'e1', flags: { sksk: { shape } } }] : [],
  system: { martialArtsAttacks: [{ name: 'Faust' }] },
  ...extra,
});

test('the running shape is the first enabled shape effect', () => {
  assert.equal(getShape(actorWith(null)), null);
  assert.equal(getShape(actorWith({ name: 'Wolf' })).effectId, 'e1');
  assert.equal(getShape({ effects: [{ id: 'x', disabled: true, flags: { sksk: { shape: {} } } }] }), null);
});

test('attribute groups', () => {
  const physical = { options: { attributes: 'physical' } };
  assert.ok(shapesAttribute(physical, 'con'));
  assert.ok(shapesAttribute(physical, 'app'));
  assert.ok(!shapesAttribute(physical, 'wil'));
  assert.ok(shapesAttribute({ options: { attributes: 'mental' } }, 'cha'));
  assert.ok(!shapesAttribute({ options: { attributes: 'none' } }, 'str'));
  assert.ok(!shapesAttribute(null, 'str'));
});

test('a taken over attribute: replaced or added, bonus and penalties on top', () => {
  assert.equal(shapeAttributeValue({ form: 14, own: 12, mode: 'replace' }), 14);
  assert.equal(shapeAttributeValue({ form: 14, own: 12, mode: 'add' }), 26);
  assert.equal(shapeAttributeValue({ form: 14, own: 12, mode: 'replace', bonus: 2, penalty: -3 }), 13);
  assert.equal(shapeAttributeValue({ form: 14, own: 12, mode: 'replace', penalty: 4 }), 14);
  assert.equal(shapeAttributeValue({ form: 4, own: 1, mode: 'replace', penalty: -9 }), 0);
});

test('the Life of a form grows with level, Constitution, Health and Tenacity', () => {
  assert.equal(shapeLife({ base: 50, level: 5, conMod: 3, health: 0, tenacity: 0 }), 65);
  assert.equal(shapeLife({ base: 50, level: 5, conMod: 3, health: 2, tenacity: 1, flat: 4 }), 94);
  assert.equal(shapeLife({ base: 0, level: 1, conMod: -5, health: 0, tenacity: 0 }), 1);
});

test('form list and attribute bonus texts', () => {
  assert.deepEqual(parseFormList(' Wolf, Ratte ;Hai\n'), ['Wolf', 'Ratte', 'Hai']);
  assert.deepEqual(parseFormList(''), []);
  assert.deepEqual(parseAttributeBonus('con: 2, STR: @lvl, x: 1, dex'), { con: '2', str: '@lvl' });
});

test('martial arts attacks come from the form while shaped', () => {
  assert.equal(getMartialArtsAttacks(actorWith(null))[0].name, 'Faust');
  assert.equal(getMartialArtsAttacks(actorWith({ values: { attacks: [{ name: 'Biss' }] } }))[0].name, 'Biss');
});
