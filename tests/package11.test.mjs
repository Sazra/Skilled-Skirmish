import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMinimumDuration, cultivationAttributeCost, cultivationSkillCost, reducedHealing, parseTalismanList, isTalismanCurse,
  parseGrantLine, MAGIC_HOLD_STATUSES,
} from '../module/helpers/package11Rules.mjs';

test('minimum duration raises short effects only', () => {
  assert.deepEqual(applyMinimumDuration({ value: 1, units: 'rounds' }, 5), { value: 5, units: 'rounds' });
  assert.deepEqual(applyMinimumDuration({ value: 12, units: 'seconds', expiry: 'turnStart' }, 5), { value: 5, units: 'rounds', expiry: 'turnStart' });
  assert.deepEqual(applyMinimumDuration({ value: 1, units: 'minutes' }, 5), { value: 1, units: 'minutes' });
  assert.deepEqual(applyMinimumDuration({ value: 8, units: 'hours' }, 5), { value: 8, units: 'hours' });
  assert.deepEqual(applyMinimumDuration({ value: 1, units: 'rounds' }, 0), { value: 1, units: 'rounds' });
  // No duration stays no duration.
  assert.deepEqual(applyMinimumDuration({ value: null, units: 'seconds' }, 5), { value: null, units: 'seconds' });
  assert.equal(applyMinimumDuration(undefined, 5), undefined);
});

test('cultivation prices', () => {
  // 17 -> 18: modifier 4, 2^4 x 20.
  assert.equal(cultivationAttributeCost(18), 320);
  assert.equal(cultivationAttributeCost(10), 20);
  assert.equal(cultivationAttributeCost(9), 10);
  assert.equal(cultivationAttributeCost(2), 2);
  assert.equal(cultivationSkillCost(7), 35);
  assert.equal(cultivationSkillCost(-3), 0);
});

test('healing reduction rounds the reduced part up', () => {
  assert.equal(reducedHealing(10, 20), 8);
  assert.equal(reducedHealing(11, 20), 8);
  assert.equal(reducedHealing(1, 20), 0);
  assert.equal(reducedHealing(10, 0), 10);
  assert.equal(reducedHealing(0, 20), 0);
});

test('talisman list lines', () => {
  const list = parseTalismanList('Rottalisman | Item.a | fire=1\nZaubertalisman | spell\nGoldtalisman | Item.b+Item.c | light=1\nSchwarztalisman | Item.d | dark=1 | curse\n\nkaputt');
  assert.deepEqual(list.map(entry => entry.kind), ['element', 'spell', 'element', 'element']);
  assert.deepEqual(list[0], { name: 'Rottalisman', kind: 'element', uuid: 'Item.a', skill: 'fire', level: 1, curse: false });
  assert.equal(list[1].uuid, '');
  assert.equal(list[2].uuid, 'Item.b+Item.c');
  assert.equal(list[3].curse, true);
});

test('talisman curses are curses of Dark or Death magic', () => {
  assert.equal(isTalismanCurse({ name: 'Fluch der Sperre', magicSchool: 'death' }), true);
  assert.equal(isTalismanCurse({ name: 'Hexfluch', magicSchool: 'dark' }), true);
  assert.equal(isTalismanCurse({ name: 'Blutfluch', magicSchool: 'blood' }), false);
  assert.equal(isTalismanCurse({ name: 'Dunkler Speer', magicSchool: 'dark' }), false);
});

test('grant lines carry values for the handed out item', () => {
  assert.deepEqual(parseGrantLine('Item.abc | system.elementChoice.chosen=mental'), { uuid: 'Item.abc', overrides: { 'system.elementChoice.chosen': 'mental' } });
  assert.deepEqual(parseGrantLine('Item.abc'), { uuid: 'Item.abc', overrides: {} });
});

test('dazed is no magical hold', () => {
  assert.deepEqual([...MAGIC_HOLD_STATUSES], ['restrained', 'petrified']);
});
