import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abilityLineTier, bloodlineAbilityValues, isBloodlineEffectSuppressed, pooledShare } from '../module/helpers/bloodlines.mjs';
import { rollAuraValue } from '../module/helpers/rollAuraRules.mjs';
import { drainPoints, poisonRounds } from '../module/helpers/soulPoisonRules.mjs';
import { distanceStrikeValues } from '../module/helpers/distanceStrikeRules.mjs';

const fate = () => ({ name: 'Schicksal', pooled: true, key: 'fate', tierValues: [20, 40, 60, 80, 100] });
const line = share => ({ type: 'bloodline', system: { share, abilities: [fate()] } });

test('pooled ability: the shares of its lines add up and it counts once', () => {
  const [a, b] = [line(20), line(25)];
  const actor = { items: [a, b] };
  a.actor = actor;
  b.actor = actor;
  assert.equal(pooledShare(actor.items, 'Schicksal'), 45);
  assert.equal(abilityLineTier(a, a.system.abilities[0], actor.items), 2);
  assert.deepEqual(bloodlineAbilityValues(actor.items), { fate: 40 });
  assert.equal(isBloodlineEffectSuppressed(b, 0), false);
  assert.equal(isBloodlineEffectSuppressed(a, 0), true);
});

test('pooled ability: two lines below 20% still reach it together', () => {
  const [a, b] = [line(10), line(12)];
  const actor = { items: [a, b] };
  a.actor = actor;
  b.actor = actor;
  assert.deepEqual(bloodlineAbilityValues(actor.items), { fate: 20 });
  assert.equal(isBloodlineEffectSuppressed(b, 0), false);
});

test('penalty aura by level', () => {
  const aura = { lower: -5, equal: -2, higher: 0 };
  assert.equal(rollAuraValue(10, 9, aura), -5);
  assert.equal(rollAuraValue(10, 10, aura), -2);
  assert.equal(rollAuraValue(10, 11, aura), 0);
});

test('soul poison: rounds and drain, what is missing goes to the maximum Life', () => {
  assert.equal(poisonRounds(100, 100), 1);
  assert.equal(poisonRounds(100, 160), 10);
  assert.deepEqual(drainPoints(5, { points: 10, gain: 2 }), { points: 7, gain: 0, missing: 0 });
  assert.deepEqual(drainPoints(5, { points: 2, gain: 0 }), { points: 0, gain: 0, missing: 3 });
  assert.deepEqual(drainPoints(4, undefined), { points: 0, gain: 0, missing: 4 });
});

test('Hammerarm: 2d10 at 10 m, 2d10 more for every 2 m closer', () => {
  const use = { count: '10', rate: '2', bonus: '2d10' };
  assert.equal(distanceStrikeValues(10, use).dice, '2d10');
  assert.equal(distanceStrikeValues(9, use).dice, '2d10');
  assert.equal(distanceStrikeValues(8, use).dice, '4d10');
  assert.equal(distanceStrikeValues(0, use).dice, '12d10');
  assert.equal(distanceStrikeValues(10.5, use).inReach, false);
});
