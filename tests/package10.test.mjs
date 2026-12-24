import test from 'node:test';
import assert from 'node:assert/strict';
import { abilityTier, bloodlineAbilityValues } from '../module/helpers/bloodlines.mjs';
import {
  combineBloodlineBoosts, isHalfPriceAlternative, forgeShare, forgeCandidates, fixBloodlineValues, buildForgedLine, forgeStar,
} from '../module/helpers/hexenmeisterRules.mjs';

const line = (name, share, skills = [], extra = {}) => ({ name, system: { share, skillBonuses: skills.map(skill => ({ skill, bonus: 8 })), abilities: [], ...extra }, effects: [] });

test('a raised tier only counts for lines with an effect and stops at 5', () => {
  assert.equal(abilityTier(10, 1), 0);
  assert.equal(abilityTier(20, 1), 2);
  assert.equal(abilityTier(80, 1), 5);
  assert.equal(abilityTier(100, 1), 5);
  const items = [{ type: 'bloodline', system: { share: 40, abilities: [{ key: 'x', tierValues: [1, 2, 3, 4, 5] }] } }];
  assert.equal(bloodlineAbilityValues(items).x, 2);
  assert.equal(bloodlineAbilityValues(items, 1).x, 3);
});

test('the best bloodline boost counts', () => {
  const boost = combineBloodlineBoosts([{ chargeFactor: 3, extraScale: 2 }, { tier: 1, chargeFactor: 5, extraScale: 5 }, { chargeResource: 'BP', chargeCost: 20 }]);
  assert.deepEqual(boost, { tier: 1, chargeFactor: 5, extraScale: 5, chargeResource: 'BP', chargeCost: 20, resourceFactor: 1 });
});

test('half price only for the named resource and schools', () => {
  assert.equal(isHalfPriceAlternative('BP:blood,witchery', ['BP', 'Blutpool'], 'witchery'), true);
  assert.equal(isHalfPriceAlternative('BP:blood,witchery', ['BP'], 'fire'), false);
  assert.equal(isHalfPriceAlternative('BP:blood,witchery', ['KE'], 'blood'), false);
  assert.equal(isHalfPriceAlternative('', ['BP'], 'blood'), false);
});

test('merging lines sums the purity and offers their skills and the level 10 ones', () => {
  const lines = [line('A', 50, ['fire', 'ice']), line('B', 45, ['fire'])];
  assert.equal(forgeShare(lines), 95);
  const candidates = forgeCandidates(lines, { blood: 10, axe: 9, fire: 10 });
  assert.deepEqual(candidates.map(entry => entry.skill).sort(), ['blood', 'fire', 'ice']);
  assert.deepEqual(candidates.find(entry => entry.skill === 'fire'), { skill: 'fire', lines: ['A', 'B'], maxed: true });
  assert.deepEqual(forgeCandidates([], { blood: 10 }), []);
});

test('the forged line takes skills, share and switched-off effects', () => {
  const source = line('A', 60, ['fire'], { abilities: [{ key: 'k', name: 'Fähigkeit', description: 'Text', tiers: ['', '', '', '', ''], tierValues: [1, 2, 3, 4, 5] }], vampireLine: true });
  source.effects = [{ _id: 'x', name: 'E', flags: { sksk: { abilityIndex: 2 } }, system: { changes: [{ key: 'system.baseArmorClass', value: '@bloodlineValues.k' }] } }];
  const data = buildForgedLine({ lines: [source], skills: ['fire'], name: '???', abilityName: '???', tierBonus: 1 });
  assert.equal(data.system.share, 60);
  assert.equal(data.system.vampireLine, true);
  assert.deepEqual(data.system.skillBonuses, [{ skill: 'fire', bonus: 8 }]);
  assert.equal(data.effects[0].disabled, true);
  assert.equal(data.effects[0].flags.sksk.abilityIndex, 0);
  assert.equal(data.effects[0].system.changes[0].value, '4');
  assert.match(data.system.abilities[0].description, /Fähigkeit: Text/);
  assert.equal(fixBloodlineValues('@bloodlineValues.other', source.system.abilities, 3), '@bloodlineValues.other');
});

test('the star has one long spike per chosen line', () => {
  const size = { cx: 0, cy: 0, outer: 10, inner: 4, short: 6 };
  for (const count of [0, 1, 2, 3, 5, 8]) {
    const { points, tips } = forgeStar(count, size);
    assert.equal(tips.length, count);
    assert.equal(points.length, Math.max(count < 3 ? 4 : count, 1) * 2);
  }
});
