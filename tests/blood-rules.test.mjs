import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addictionAfter, addictionStage, autophagy, bloodBinding, draconicLockRounds, isBloodlessCreature, lifeblood,
  manaSiphon, marginSteps, soloProgenitor, spilledMana, tappedLife, toxicityAfter, woundSteps,
} from '../module/helpers/bloodRules.mjs';

test('creatures without blood', () => {
  assert.equal(isBloodlessCreature(new Set(['construct'])), true);
  assert.equal(isBloodlessCreature(new Set(['undead'])), false);
  assert.equal(isBloodlessCreature(new Set(['undead']), 1), true);
});

test('Ursprung of the only line', () => {
  assert.equal(soloProgenitor([{ generation: 1 }]), 1);
  assert.equal(soloProgenitor([{ generation: 2 }]), 0);
  assert.equal(soloProgenitor([{ generation: 1 }, { generation: 1 }]), 0);
});

test('steps of Wound value and of a missed save', () => {
  assert.deepEqual([0, 1, 10, 11].map(value => woundSteps(value)), [0, 1, 1, 2]);
  assert.equal(marginSteps(14, 10, 2), 2);
  assert.equal(marginSteps(14, 13, 2), 0);
  assert.equal(marginSteps(14, 20, 2), 0);
});

test('spilled blood', () => {
  assert.deepEqual(spilledMana(30, 50, 100), { value: 80, gained: 30, dc: null });
  assert.deepEqual(spilledMana(80, 50, 100), { value: 130, gained: 80, dc: 18 });
  assert.deepEqual(spilledMana(500, 50, 100), { value: 200, gained: 150, dc: 25 });
  assert.equal(spilledMana(10, 250, 100).value, 250);
});

test('tapping Life, Autophagie and Lebensblut', () => {
  assert.deepEqual(tappedLife(30, 20), { life: 19, gain: 38 });
  assert.deepEqual(tappedLife(5, 20, 'bp'), { life: 5, gain: 15 });
  assert.deepEqual(autophagy({ days: 3, conMod: 2, health: 4 }), { days: 3, mana: 3, bp: 0, heal: 18 });
  assert.deepEqual(autophagy({ days: 3, conMod: 2, health: 4, daysByBp: true, manaByBp: true }), { days: 0, mana: 0, bp: 15, heal: 18 });
  assert.equal(autophagy({ days: 3, conMod: -4 }).heal, 0);
  assert.equal(lifeblood(7), 10);
  assert.equal(lifeblood(7, true), 35);
});

test('Manavampirismus', () => {
  assert.deepEqual(manaSiphon(40, false, 100, 200), { mana: 40, max: 0, gained: 40, stability: 0 });
  assert.deepEqual(manaSiphon(40, true, 10, 200), { mana: 10, max: 5, gained: 15, stability: 0 });
  assert.deepEqual(manaSiphon(40, false, 0, 15), { mana: 0, max: 15, gained: 15, stability: 1 });
  assert.equal(addictionStage(19), '');
  assert.equal(addictionStage(45), 'medium');
  assert.equal(addictionAfter(30, 2, 4, 3), 18);
});

test('Blutbindung by generation', () => {
  assert.deepEqual(bloodBinding({ casterGeneration: 1, targetGeneration: 3 }), { allowed: true, days: null, manaFactor: 0.5 });
  assert.deepEqual(bloodBinding({ casterGeneration: 4, mediumGeneration: 1, targetGeneration: 3 }), { allowed: true, days: null, manaFactor: 1 });
  assert.deepEqual(bloodBinding({ casterGeneration: 2, targetGeneration: 4 }), { allowed: true, days: 365, manaFactor: 0.5 });
  assert.deepEqual(bloodBinding({ casterGeneration: 4, targetGeneration: 2 }), { allowed: true, days: 1, manaFactor: 1 });
  assert.deepEqual(bloodBinding({ casterGeneration: 3, targetGeneration: 3 }), { allowed: true, days: 30, manaFactor: 1 });
  assert.equal(bloodBinding({ casterGeneration: 3, targetGeneration: 1 }).allowed, false);
});

test('Bluttoxizität and the draconic lock', () => {
  assert.equal(toxicityAfter(3, 13), 1);
  assert.equal(toxicityAfter(3, 13, 3), 0);
  assert.equal(draconicLockRounds(4), 1);
  assert.equal(draconicLockRounds(25), 2);
});
