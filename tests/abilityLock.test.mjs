// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { abilityLockCategories, findAbilityLock } from '../module/helpers/abilityLock.mjs';

const item = (type, talentType) => ({ type, system: { talentType } });
const actor = lock => ({ system: { abilityLock: { class: false, species: false, talent: false, bloodline: false, ...lock } } });

test('the categories of an item', () => {
  assert.deepEqual(abilityLockCategories(item('class')), ['class']);
  assert.deepEqual(abilityLockCategories(item('species')), ['species']);
  assert.deepEqual(abilityLockCategories(item('talent', 'level6')), ['talent']);
  assert.deepEqual(abilityLockCategories(item('talent', 'bloodline')), ['talent', 'bloodline']);
  assert.deepEqual(abilityLockCategories(item('spell')), []);
});

test('no lock set: nothing is locked', () => {
  assert.equal(findAbilityLock(actor({}), item('talent', 'bloodline')), null);
  assert.equal(findAbilityLock(null, item('class')), null);
});

test('a bloodline lock only covers Blutlinien-Talente', () => {
  const locked = actor({ bloodline: true });
  assert.equal(findAbilityLock(locked, item('talent', 'bloodline')), 'bloodline');
  assert.equal(findAbilityLock(locked, item('talent', 'level6')), null);
  assert.equal(findAbilityLock(locked, item('class')), null);
});

test('a talent lock covers every talent, a class lock only classes', () => {
  assert.equal(findAbilityLock(actor({ talent: true }), item('talent', 'level6')), 'talent');
  assert.equal(findAbilityLock(actor({ talent: true }), item('talent', 'bloodline')), 'talent');
  assert.equal(findAbilityLock(actor({ class: true }), item('class')), 'class');
  assert.equal(findAbilityLock(actor({ class: true }), item('species')), null);
  assert.equal(findAbilityLock(actor({ species: true }), item('species')), 'species');
});
