import test from 'node:test';
import assert from 'node:assert/strict';
import { completeFormData } from '../module/helpers/formArrays.mjs';

test('fields the form does not show keep their stored value', () => {
  const stored = { name: 'x', abilities: [{ name: 'A', chargesUsed: 2, use: { note: 'n', rate: '1' }, tiers: ['a', 'b'] }, { name: 'B' }] };
  const result = completeFormData(stored, { abilities: { 0: { name: 'A2', use: { rate: '3' }, tiers: { 1: 'c' } } } });
  assert.deepEqual(result, { abilities: [{ name: 'A2', chargesUsed: 2, use: { note: 'n', rate: '3' }, tiers: ['a', 'c'] }, { name: 'B' }] });
});

test('checkbox lists replace the stored array, other fields pass unchanged', () => {
  assert.deepEqual(completeFormData({ categories: ['a', 'b'], share: 10 }, { categories: ['c'], share: 20 }), { categories: ['c'], share: 20 });
  assert.deepEqual(completeFormData({ picks: {} }, { picks: { either: { selected: 'dex' } } }), { picks: { either: { selected: 'dex' } } });
});
