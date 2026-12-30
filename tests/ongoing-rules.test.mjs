import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outcomeShare, entriesForSave, planElapsed, shareOf, areaShape, metresPerUnit } from '../module/helpers/ongoingRules.mjs';

test('a passed save halves, avoids or keeps the damage', () => {
  assert.equal(outcomeShare('none', true), 0);
  assert.equal(outcomeShare('half', true), 0.5);
  assert.equal(outcomeShare('full', true), 1);
  assert.equal(outcomeShare('only', true), 1);
  assert.equal(outcomeShare('only', false), 0);
  assert.equal(outcomeShare('half', false), 1);
  assert.equal(outcomeShare('only', null), 0);
});

test('the entries of a save are filtered and halved, rounded up', () => {
  const entries = [{ damageType: 'fire', amount: 7, onSave: 'half' }, { damageType: 'death', amount: 10 }, { damageType: 'mental', amount: 4, onSave: 'only' }];
  assert.deepEqual(entriesForSave(entries, true), [{ damageType: 'fire', amount: 4 }, { damageType: 'mental', amount: 4 }]);
  assert.deepEqual(entriesForSave(entries, false), [{ damageType: 'fire', amount: 7 }, { damageType: 'death', amount: 10 }]);
});

test('elapsed time ticks once per round up to the rounds left', () => {
  assert.deepEqual(planElapsed({ seconds: 20, remaining: 10 }), { ticks: 3, remaining: 7, pending: 2, expired: false });
  assert.deepEqual(planElapsed({ seconds: 3600, remaining: 7 }), { ticks: 7, remaining: 0, pending: 0, expired: true });
  assert.equal(planElapsed({ seconds: 600 }).ticks, 100);
});

test('a curse ticks once a minute outside of combat', () => {
  assert.deepEqual(planElapsed({ seconds: 90, outsideMinutes: 1 }), { ticks: 1, remaining: null, pending: 30, expired: false });
  assert.deepEqual(planElapsed({ seconds: 30, pending: 30, outsideMinutes: 1 }), { ticks: 1, remaining: null, pending: 0, expired: false });
  // Ten rounds are one minute: the effect runs out.
  assert.deepEqual(planElapsed({ seconds: 3600, outsideMinutes: 1, remaining: 10 }), { ticks: 1, remaining: 0, pending: 0, expired: true });
});

test('shares of the arriving damage', () => {
  assert.equal(shareOf(7, 50), 4);
  assert.equal(shareOf(0, 50), 0);
  assert.equal(shareOf(9, 100), 9);
});

test('template shapes from a range', () => {
  assert.equal(metresPerUnit('km'), 1000);
  assert.equal(metresPerUnit('m'), 1);
  assert.deepEqual(areaShape('radius', 6, 50), { type: 'circle', x: 0, y: 0, radius: 300 });
  assert.equal(areaShape('cuboid', 8, 50).width, 100);
  assert.equal(areaShape('line', 10, 50).width, 50);
  assert.equal(areaShape('line', 10, 50, 3).width, 150);
  assert.equal(areaShape('touch', 3, 50), null);
});
