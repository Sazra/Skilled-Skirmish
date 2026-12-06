// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveRating, computeRatingPoints, DEFAULT_COMBAT_RATES } from '../module/helpers/combatRatings.mjs';

const tier = marks => resolveRating(marks).tier;

test('no marks and neutral marks are neutral', () => {
  assert.deepEqual(resolveRating([]), { tier: 'neutral', stacks: 0, reduced: 0 });
  assert.equal(tier(['neutral', 'neutral']), 'neutral');
});

test('a higher grade overrides the lower ones', () => {
  assert.equal(tier(['neutral', 'weak']), 'weak');
  assert.equal(tier(['weak', 'advantage']), 'advantage');
  assert.equal(tier(['advantage', 'strong']), 'strong');
  assert.equal(tier(['strong', 'extreme']), 'extreme');
});

test('the same grade twice stays that grade, except for the promotions', () => {
  assert.equal(tier(['advantage', 'advantage']), 'advantage');
  assert.equal(tier(['weak', 'weak']), 'weak');
  assert.equal(tier(['advantage', 'advantage', 'advantage']), 'strong');
  assert.equal(tier(['strong', 'strong']), 'extreme');
  assert.equal(tier(['strong', 'advantage', 'advantage', 'advantage']), 'extreme');
  assert.equal(tier(['extreme', 'extreme']), 'extreme');
});

test('a Vorteil cancels one Nachteil and is used up', () => {
  assert.deepEqual(resolveRating(['advantage', 'disadvantage']), { tier: 'neutral', stacks: 0, reduced: 0 });
  assert.deepEqual(resolveRating(['advantage', 'advantage', 'disadvantage']), { tier: 'advantage', stacks: 0, reduced: 0 });
  assert.deepEqual(resolveRating(['advantage', 'disadvantage', 'disadvantage']), { tier: 'neutral', stacks: 1, reduced: 0 });
});

test('a Schwacher Vorteil only halves one Nachteil', () => {
  assert.deepEqual(resolveRating(['weak', 'disadvantage']), { tier: 'neutral', stacks: 1, reduced: 1 });
  assert.deepEqual(resolveRating(['weak', 'disadvantage', 'disadvantage']), { tier: 'neutral', stacks: 2, reduced: 1 });
  assert.deepEqual(resolveRating(['weak', 'weak', 'disadvantage']), { tier: 'weak', stacks: 1, reduced: 1 });
});

test('Starker/Extremer Vorteil removes every Nachteil', () => {
  assert.deepEqual(resolveRating(['strong', 'disadvantage', 'disadvantage']), { tier: 'strong', stacks: 0, reduced: 0 });
  assert.deepEqual(resolveRating(['extreme', 'disadvantage']), { tier: 'extreme', stacks: 0, reduced: 0 });
});

test('the order of the marks does not matter', () => {
  const marks = ['disadvantage', 'weak', 'advantage', 'advantage', 'strong', 'disadvantage'];
  const reference = resolveRating(marks);
  for (let i = 0; i < 20; i++) {
    const shuffled = [...marks].sort(() => Math.random() - 0.5);
    assert.deepEqual(resolveRating(shuffled), reference);
  }
});

test('points: rate per level, flat penalty per Nachteil stack', () => {
  const rates = DEFAULT_COMBAT_RATES;
  // Sword as Vorteil: 2 points at level 1, 20 at level 10.
  assert.equal(computeRatingPoints(resolveRating(['advantage']), 1, rates), 2);
  assert.equal(computeRatingPoints(resolveRating(['advantage']), 10, rates), 20);
  assert.equal(computeRatingPoints(resolveRating([]), 5, rates), 5);
  assert.equal(computeRatingPoints(resolveRating(['weak']), 4, rates), 6);
  assert.equal(computeRatingPoints(resolveRating(['extreme']), 3, rates), 18);
  // A Nachteil: flat -2 on top of the neutral points, independent of the level.
  assert.equal(computeRatingPoints(resolveRating(['disadvantage']), 10, rates), 10 - 2);
  assert.equal(computeRatingPoints(resolveRating(['disadvantage']), 0, rates), -2);
  // Two stacks, one halved by a Schwacher Vorteil: -2 + -1.
  assert.equal(computeRatingPoints(resolveRating(['disadvantage', 'disadvantage', 'weak']), 0, rates), -3);
  // A negative attribute modifier counts as 0.
  assert.equal(computeRatingPoints(resolveRating(['advantage']), -2, rates), 0);
});
