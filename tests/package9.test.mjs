import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBoundChanges, auraStabilityNeeded } from '../module/helpers/alchemyRules.mjs';

test('bound ritual changes are read line by line', () => {
  assert.deepEqual(parseBoundChanges('system.auraStability.bonus=-1\n\nnot a change\nsystem.saveBonusVsMagic = 2'), [
    { key: 'system.auraStability.bonus', value: '-1' },
    { key: 'system.saveBonusVsMagic', value: '2' },
  ]);
});

test('free Aura stability is needed only for what the changes take off', () => {
  assert.equal(auraStabilityNeeded(parseBoundChanges('system.auraStability.bonus=-1')), 1);
  assert.equal(auraStabilityNeeded(parseBoundChanges('system.auraStability.bonus=2')), 0);
  assert.equal(auraStabilityNeeded([]), 0);
});
