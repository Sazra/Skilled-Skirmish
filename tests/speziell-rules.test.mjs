import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeCuts, chargeMaximum, recoveryCounts } from '../module/helpers/chargeRules.mjs';
import { tableIndex } from '../module/helpers/zoneRules.mjs';
import { surplusPoints } from '../module/helpers/fpTransferRules.mjs';
import { parseFpGain, parseSpellPrice, findSpellPrice } from '../module/helpers/variantRules.mjs';

test('charges: cuts lower the maximum until they end', () => {
  const cuts = [{ until: 0 }, { until: 100 }, { until: 50 }];
  assert.equal(activeCuts(cuts, 60).length, 2);
  assert.equal(chargeMaximum({ base: 3, cuts: activeCuts(cuts, 60).length }), 1);
  assert.equal(chargeMaximum({ base: 1, cuts: cuts.length }), 0);
});

test('charges: a fixed maximum ignores the factors', () => {
  assert.equal(chargeMaximum({ base: 1, factor: 3, extra: 2, fixed: true }), 1);
});

test('charges: recovery rules count only for their blood grade', () => {
  assert.equal(recoveryCounts({ minGrade: 2, maxGrade: 2 }, 2), true);
  assert.equal(recoveryCounts({ minGrade: 2, maxGrade: 2 }, 3), false);
  assert.equal(recoveryCounts({ minGrade: 3 }, 2), false);
  assert.equal(recoveryCounts({}, 0), true);
});

test('zone table: every entry can be drawn', () => {
  assert.equal(tableIndex(0, 4), 0);
  assert.equal(tableIndex(0.999, 4), 3);
  assert.equal(tableIndex(0.5, 4), 2);
});

test('skill points: only the surplus above the level can move', () => {
  const levelOf = points => Math.min(5, Math.floor(points / 10));
  assert.equal(surplusPoints(37, levelOf), 7);
  assert.equal(surplusPoints(30, levelOf), 0);
  assert.equal(surplusPoints(9, levelOf), 9);
  assert.equal(surplusPoints(80, levelOf), 30);
});

test('variants: FP gains and spell prices', () => {
  assert.deepEqual(parseFpGain('precision, faith=100').map(entry => [entry.skill, entry.amount, entry.bonusType]),
    [['precision', 100, 'multiplicative'], ['faith', 100, 'multiplicative']]);
  assert.deepEqual(parseFpGain(''), []);
  const prices = parseSpellPrice('Senden, Nachricht=1');
  assert.deepEqual(findSpellPrice(prices, 'senden'), { ap: 1 });
  assert.equal(findSpellPrice(prices, 'Feuerball'), null);
  assert.deepEqual(parseSpellPrice('Senden'), []);
});
