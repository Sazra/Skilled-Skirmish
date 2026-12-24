// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  abilityTier, hasEffect, scaledFraction, sumScaledBonus, computeBloodlineBonus, computeBloodlineSkillTotals,
  countActiveBloodlines, usedCapacity, maxShareFor, clampShareToCapacity, vampireRank, actorVampireRank,
  meetsMinimumPurity, normalizeShare, currentAbilityTexts, findExclusiveConflicts,
  bloodlineAbilityValues, isBloodlineEffectSuppressed, computeBloodlineMovementBonus, bloodlineMovementCategoryMatches, applyBloodlineMovementRules,
} from '../module/helpers/bloodlines.mjs';

const line = (id, share, extra = {}) => ({ id, type: 'bloodline', name: id, system: { share, attributeBonuses: [], skillBonuses: [], ...extra } });

test('ability tiers: nothing below 20%, then 20/40/60/80 steps, 5 only at exactly 100', () => {
  assert.deepEqual([0, 19, 20, 39, 40, 59, 60, 79, 80, 99, 100].map(share => abilityTier(share)), [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5]);
  assert.equal(hasEffect(19), false);
  assert.equal(hasEffect(20), true);
});

test('shares are clamped to whole percent between 0 and 100', () => {
  assert.equal(normalizeShare(-5), 0);
  assert.equal(normalizeShare(140), 100);
  assert.equal(normalizeShare('37.6'), 38);
  assert.equal(normalizeShare('abc'), 0);
});

test('a bonus counts proportionally from 5% on', () => {
  assert.equal(scaledFraction(2, 4), 0);
  assert.equal(scaledFraction(2, 5), 0.1);
  assert.equal(scaledFraction(2, 40), 0.8);
});

test('fractions are summed over all lines and rounded up once a line has 20%', () => {
  assert.equal(sumScaledBonus([{ share: 20, bonus: 1 }]), 1);
  assert.equal(sumScaledBonus([{ share: 40, bonus: 1 }, { share: 15, bonus: 1 }]), 1);
  assert.equal(sumScaledBonus([{ share: 20, bonus: 5 }, { share: 20, bonus: 5 }, { share: 20, bonus: 5 }]), 3);
  assert.equal(sumScaledBonus([{ share: 100, bonus: 3 }]), 3);
});

test('below 20% the fractions are only cut off, never rounded up', () => {
  assert.equal(sumScaledBonus([{ share: 15, bonus: 1 }]), 0);
  assert.equal(sumScaledBonus([{ share: 15, bonus: 5 }, { share: 15, bonus: 5 }]), 1);
  assert.equal(sumScaledBonus([{ share: 4, bonus: 5 }]), 0);
});

test('negative bonuses round away from zero as well', () => {
  assert.equal(sumScaledBonus([{ share: 30, bonus: -2 }]), -1);
  assert.equal(sumScaledBonus([{ share: 100, bonus: -2 }]), -2);
});

test('computeBloodlineBonus sums one target over the Blutlinien items only', () => {
  const items = [
    line('a', 50, { attributeBonuses: [{ attribute: 'str', bonus: 1 }, { attribute: 'dex', bonus: 1 }] }),
    line('b', 30, { attributeBonuses: [{ attribute: 'str', bonus: 2 }] }),
    { id: 'x', type: 'talent', name: 'x', system: { share: 100, attributeBonuses: [{ attribute: 'str', bonus: 9 }] } },
  ];
  assert.equal(computeBloodlineBonus(items, 'attributeBonuses', 'attribute', 'str'), 2); // 0.5 + 0.6 = 1.1 -> 2
  assert.equal(computeBloodlineBonus(items, 'attributeBonuses', 'attribute', 'dex'), 1);
  assert.equal(computeBloodlineBonus(items, 'attributeBonuses', 'attribute', 'con'), 0);
});

test('computeBloodlineSkillTotals lists every skill with a bonus', () => {
  const items = [line('a', 100, { skillBonuses: [{ skill: 'fire', bonus: 1 }, { skill: 'fireResistance', bonus: 1 }] }), line('b', 10, { skillBonuses: [{ skill: 'water', bonus: 1 }] })];
  assert.deepEqual(computeBloodlineSkillTotals(items), { fire: 1, fireResistance: 1 });
});

test('@bloodlines counts the lines with at least 20%', () => {
  assert.equal(countActiveBloodlines([line('a', 19), line('b', 20), line('c', 80), { type: 'talent', system: { share: 90 } }]), 2);
});

test('capacity: the others fill it, one line gets what is left', () => {
  const items = [line('a', 60), line('b', 25), line('c', 0)];
  assert.equal(usedCapacity(items), 85);
  assert.equal(usedCapacity(items, 'a'), 25);
  assert.equal(maxShareFor(items, 'c'), 15);
  assert.equal(maxShareFor(items, 'a'), 75);
  assert.equal(clampShareToCapacity(50, items, 'c'), 15);
  assert.equal(clampShareToCapacity(10, items, 'c'), 10);
});

test('vampire rank follows the share of the vampire line', () => {
  assert.deepEqual([0, 19, 20, 24, 25, 49, 50, 74, 75, 99, 100].map(vampireRank),
    [null, null, 'general', 'general', 'baron', 'baron', 'count', 'count', 'ruler', 'ruler', 'pure']);
});

test('the actor rank uses its strongest vampire line', () => {
  const items = [line('a', 30, { vampireLine: true }), line('b', 55, { vampireLine: true }), line('c', 10)];
  assert.deepEqual(actorVampireRank(items), { rank: 'count', share: 55 });
  assert.deepEqual(actorVampireRank([line('c', 90)]), { rank: null, share: 0 });
});

test('minimum purity is only checked, species without a minimum always pass', () => {
  assert.equal(meetsMinimumPurity(25, 24), false);
  assert.equal(meetsMinimumPurity(25, 25), true);
  assert.equal(meetsMinimumPurity(0, 0), true);
  assert.equal(meetsMinimumPurity(100, 100), true);
});

test('the ability text follows the tier of the share, nothing below 20%', () => {
  const abilities = [{ name: 'Feuerschuppen', description: 'Flammen.', tiers: ['2d8', '4d8', '6d8', '8d8', '10d8'] }];
  assert.deepEqual(currentAbilityTexts({ system: { share: 19, abilities } }), []);
  assert.equal(currentAbilityTexts({ system: { share: 20, abilities } })[0].tierText, '2d8');
  assert.equal(currentAbilityTexts({ system: { share: 79, abilities } })[0].tierText, '6d8');
  assert.equal(currentAbilityTexts({ system: { share: 99, abilities } })[0].tierText, '8d8');
  assert.equal(currentAbilityTexts({ system: { share: 100, abilities } })[0].tierText, '10d8');
});

test('lines of the same exclusive group conflict only when both have a share', () => {
  const a = line('Dunkle Dracos', 30, { exclusiveGroup: 'draconic' });
  const b = line('Dämonische Klinge', 40, { exclusiveGroup: 'demonic' });
  const c = line('Feurige Dracos', 20, { exclusiveGroup: 'draconic' });
  const d = line('Heilige Dracos', 0, { exclusiveGroup: 'draconic' });
  assert.deepEqual(findExclusiveConflicts([a, b, c, d]), [['Dunkle Dracos', 'Feurige Dracos']]);
  assert.deepEqual(findExclusiveConflicts([a, b]), []);
});

test('a line also conflicts with the groups it lists as incompatible', () => {
  const dragon = line('Feurige Dracos', 30, { exclusiveGroup: 'drakonisch' });
  const demon = line('Dämonische Klinge', 40, { exclusiveGroup: 'dämonisch', incompatibleGroups: 'untot, drakonisch' });
  const free = line('Ewiger Fels', 20);
  assert.deepEqual(findExclusiveConflicts([dragon, demon, free]), [['Feurige Dracos', 'Dämonische Klinge']]);
  assert.deepEqual(findExclusiveConflicts([demon, dragon]), [['Dämonische Klinge', 'Feurige Dracos']]);
});

test('keyed abilities give the value of their current tier, nothing below 20%', () => {
  const abilities = [{ key: 'felsschuppen', tierValues: [7, 10, 13, 16, 20] }, { key: '', tierValues: [1, 1, 1, 1, 1] }];
  const at = share => bloodlineAbilityValues([line('a', share, { abilities })]);
  assert.deepEqual(at(10), {});
  assert.deepEqual(at(20), { felsschuppen: 7 });
  assert.deepEqual(at(79), { felsschuppen: 13 });
  assert.deepEqual(at(100), { felsschuppen: 20 });
});

test('an effect of a line is suppressed below 20% and while its active ability is off', () => {
  const abilities = [{ type: 'passive', active: false }, { type: 'active', active: false }, { type: 'active', active: true }];
  const item = share => ({ system: { share, abilities } });
  assert.equal(isBloodlineEffectSuppressed(item(19), 0), true);
  assert.equal(isBloodlineEffectSuppressed(item(20), 0), false);
  assert.equal(isBloodlineEffectSuppressed(item(50), 1), true);
  assert.equal(isBloodlineEffectSuppressed(item(50), 2), false);
  assert.equal(isBloodlineEffectSuppressed(item(50), null), false);
});

test('a fixed movement bonus scales with the share', () => {
  const items = [line('a', 50, { movementBonuses: [{ movementType: 'swimming', bonus: 10 }] }), line('b', 30, { movementBonuses: [{ movementType: 'swimming', bonus: 20 }, { movementType: 'digging', bonus: 20 }] })];
  assert.equal(computeBloodlineMovementBonus(items, 'swimming'), 11); // 5 + 6
  assert.equal(computeBloodlineMovementBonus(items, 'digging'), 6);
  assert.equal(computeBloodlineMovementBonus(items, 'flying'), 0);
});

test('movement rules: equal to the walking speed, factors, per size, set last', () => {
  const speeds = { walking: 10, flying: 0, hovering: 0, swimming: 12, digging: 0 };
  applyBloodlineMovementRules(speeds, [
    { movementType: 'walking', mode: 'set', bonus: 0 },
    { movementType: 'flying', mode: 'atLeast', source: 'walking', factor: 1.5 },
    { movementType: 'swimming', mode: 'atLeast', source: 'self', factor: 2 },
    { movementType: 'hovering', mode: 'add', source: 'fixed', bonus: 20, perSize: 20 },
  ], 2);
  assert.deepEqual(speeds, { walking: 0, flying: 15, hovering: 60, swimming: 24, digging: 0 });
});

test('movement category filter', () => {
  const drake = new Set(['drake']);
  const draken = new Set(['drake', 'humanoid']);
  const entry = { category: 'drake', notCategory: 'humanoid' };
  assert.equal(bloodlineMovementCategoryMatches(entry, drake), true);
  assert.equal(bloodlineMovementCategoryMatches(entry, draken), false);
  assert.equal(bloodlineMovementCategoryMatches(entry, new Set()), false);
  assert.equal(bloodlineMovementCategoryMatches({}, new Set()), true);
});

test('movement rules: a speed taken from another speed type, set in order', () => {
  const speeds = { walking: 5, digging: 2, flying: 0 };
  applyBloodlineMovementRules(speeds, [
    { movementType: 'digging', mode: 'set', source: 'fixed', bonus: 20, perSize: 40 },
    { movementType: 'walking', mode: 'set', source: 'other', sourceType: 'digging', factor: 1 },
  ], 1);
  assert.equal(speeds.digging, 60);
  assert.equal(speeds.walking, 60);
});

test('bloodline ability with a creature category only counts for matching creatures', () => {
  const item = { system: { share: 50, abilities: [{ type: 'passive', category: 'drake', notCategory: 'humanoid' }] } };
  assert.equal(isBloodlineEffectSuppressed(item, 0, () => new Set(['drake'])), false);
  assert.equal(isBloodlineEffectSuppressed(item, 0, () => new Set(['drake', 'humanoid'])), true);
  assert.equal(isBloodlineEffectSuppressed(item, 0, () => new Set(['humanoid'])), true);
});
