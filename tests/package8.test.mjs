import test from 'node:test';
import assert from 'node:assert/strict';
import { computeTrapDcs, computeSaleDc, SKILL_VARIANT_KEYS } from '../module/helpers/rogueRules.mjs';

test('complicated traps: perception DC with both skills, disarm DC with traps twice', () => {
  assert.deepEqual(computeTrapDcs({ dexMod: 4, traps: 10, stealth: 7 }), { perception: 31, disarm: 34 });
});

test('selling above value: one DC point per started 5 percent', () => {
  assert.equal(computeSaleDc(0, 5), 10);
  assert.equal(computeSaleDc(1, 5), 11);
  assert.equal(computeSaleDc(5, 5), 11);
  assert.equal(computeSaleDc(12, 5), 13);
  assert.equal(computeSaleDc(-20, 5), 10);
});

test('skill variants with effect keys never include the plain skill check', () => {
  assert.equal(SKILL_VARIANT_KEYS.includes('skillCheck'), false);
});
