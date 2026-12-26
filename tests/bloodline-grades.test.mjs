// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bloodGrade, isLearnableAtLevel, allocateChoice, lineRankBonuses, computeBloodlineSkillTotals,
} from '../module/helpers/bloodlines.mjs';

const owner = (extraCharges = 0, chargeFactor = 1) => ({ system: { bloodlineExtraCharges: extraCharges, bloodlineBoost: { chargeFactor } } });
const line = (share, rankBonuses, picks = {}, actor = owner()) => ({
  type: 'bloodline', name: 'line', actor, system: { share, skillBonuses: [], attributeBonuses: [], rankBonuses, picks },
});
const entry = (extra) => ({ rank: '', type: 'skill', keys: 'learnable', bonus: 5, targets: 1, choice: 'search', each: true, variant: '', ...extra });

test('blood grade: none, Starkes Blut, Geerbte Macht, Meister', () => {
  assert.equal(bloodGrade(0, null), 0);
  assert.equal(bloodGrade(1, { chargeFactor: 1 }), 1);
  assert.equal(bloodGrade(1, { chargeFactor: 3 }), 2);
  assert.equal(bloodGrade(0, { chargeFactor: 5 }), 3);
});

test('an "each" entry gives every picked skill the whole bonus, once, up to targets', () => {
  const picks = { search: { p1: 'bow', p2: 'bow', p3: 'fire', p4: 'axe' } };
  assert.deepEqual(allocateChoice(entry({ targets: 3 }), picks), [{ key: 'bow', points: 5 }, { key: 'fire', points: 5 }]);
  assert.deepEqual(allocateChoice(entry({ targets: 1 }), picks), [{ key: 'bow', points: 5 }]);
  assert.deepEqual(allocateChoice(entry({ keys: 'sword,fire', targets: 3 }), picks), [{ key: 'fire', points: 5 }]);
});

test('minGrade and maxGrade switch the entries of a line', () => {
  const entries = [entry({ targets: 1, maxGrade: 1 }), entry({ targets: 3, minGrade: 2 })];
  const picks = { search: { p1: 'bow', p2: 'fire', p3: 'axe' } };
  const keys = actor => lineRankBonuses(line(100, entries, picks, actor), []).map(row => row.key);
  assert.deepEqual(keys(owner()), ['bow']);
  assert.deepEqual(keys(owner(1, 3)), ['bow', 'fire', 'axe']);
});

test('the skill totals include the picked skills, scaled by the share', () => {
  const picks = { search: { p1: 'bow' } };
  assert.deepEqual(computeBloodlineSkillTotals([line(100, [entry()], picks)]), { bow: 5 });
  assert.deepEqual(computeBloodlineSkillTotals([line(40, [entry()], picks)]), { bow: 2 });
});

test('Fertigkeitspunkte entries count in full from 20% and not below', () => {
  const fp = [entry({ type: 'fpPercent', keys: 'known', bonus: 100, choice: 'destiny' })];
  const picks = { destiny: { p1: 'bow' } };
  assert.deepEqual(lineRankBonuses(line(25, fp, picks), []).map(row => [row.type, row.key, row.bonus]), [['fpPercent', 'bow', 100]]);
  assert.deepEqual(lineRankBonuses(line(19, fp, picks), []), []);
  assert.deepEqual(computeBloodlineSkillTotals([line(100, fp, picks)]), {});
});

test('learnable skills by level (table "Alternative Formen für Stats")', () => {
  assert.equal(isLearnableAtLevel('healer', 10, 3), false);
  assert.equal(isLearnableAtLevel('alchemy', 5, 3), false);
  assert.equal(isLearnableAtLevel('bow', 10, 3), true);
  assert.equal(isLearnableAtLevel('healer', 10, 4), true);
  assert.equal(isLearnableAtLevel('luck', 5, 5), false);
  assert.equal(isLearnableAtLevel('luck', 5, 6), true);
  assert.equal(isLearnableAtLevel('divination', 10, 9), true);
  assert.equal(isLearnableAtLevel('space', 10, 11), false);
  assert.equal(isLearnableAtLevel('space', 10, 12), true);
  assert.equal(isLearnableAtLevel('etherBound', 10, 30), false);
});
