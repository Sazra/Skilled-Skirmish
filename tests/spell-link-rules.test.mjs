import test from 'node:test';
import assert from 'node:assert/strict';
import {
  conjureAttributes, extraTargets, halvedStealth, lineCount, mirrorThreshold, needsSpellLink, noteBreakOnLink, oneUseEach, parseConjure,
} from '../module/helpers/spellLinkRules.mjs';

test('mirror duplicates take over from 4/6/8/11 with 4/3/2/1 left', () => {
  assert.deepEqual([5, 4, 3, 2, 1].map(mirrorThreshold), [2, 4, 6, 8, 11]);
  assert.equal(mirrorThreshold(0), Infinity);
  assert.equal(mirrorThreshold(7), 2);
});

test('extra targets are paid beyond the included ones, at least the minimum', () => {
  assert.equal(extraTargets({ extraMana: 45 }, 3), 2);
  assert.equal(extraTargets({ extraMana: 45 }, 0), 0);
  assert.equal(extraTargets({ extraMana: 70, extraAp: 4, min: 2 }, 1), 1);
  assert.equal(extraTargets({ extraMana: 30, included: 3 }, 5), 2);
  assert.equal(extraTargets({ extraMana: 30, included: 3 }, 2), 0);
  assert.equal(extraTargets({}, 9), 0);
});

test('line counts follow the Überladung', () => {
  const counts = '1,2,4,8,16,24';
  assert.deepEqual([0, 1, 3, 5, 9].map(oc => lineCount(counts, oc)), [1, 2, 8, 24, 24]);
  assert.equal(lineCount('', 3), 0);
});

test('conjured weapons are read from the spell text', () => {
  const options = parseConjure('Einhand | 2d8 | mental | finesse, light:1, throwable:12\nZweihand|3d12|mental|specialized, throwable:24; Paar | 2d8 | mental | light | 2');
  assert.equal(options.length, 3);
  assert.deepEqual(options[0].properties.map(entry => entry.property), ['refined', 'light', 'throwable']);
  assert.equal(options[0].properties[2].value, 12);
  assert.equal(options[2].count, 2);
  assert.deepEqual(conjureAttributes(options[0], 'sword'), ['str', 'dex']);
  assert.deepEqual(conjureAttributes(options[1], 'dagger'), ['dex']);
  assert.deepEqual(conjureAttributes(options[1], 'axe'), ['str']);
  assert.deepEqual(parseConjure('nur ein Text'), []);
});

test('spells that hold something need a link', () => {
  assert.equal(needsSpellLink({ castingMethods: { concentration: true } }), true);
  assert.equal(needsSpellLink({ upkeep: 40 }), true);
  assert.equal(needsSpellLink({ rules: { endsOnDamage: true } }), true);
  assert.equal(needsSpellLink({ castingMethods: {}, upkeep: 0, rules: {} }), false);
});

test('a concealment ends after the set number of actions', () => {
  const link = { breaksOnAttack: true, breaksOnSpell: true, breaksOnAp: 3, breakCount: 5 };
  assert.deepEqual(noteBreakOnLink(link, 'attack'), { counts: true, left: 4 });
  assert.deepEqual(noteBreakOnLink(link, 'action', 2), { counts: false, left: 5 });
  assert.deepEqual(noteBreakOnLink(link, 'action', 3), { counts: true, left: 4 });
  assert.deepEqual(noteBreakOnLink({ breaksOnAttack: true }, 'spell'), { counts: false, left: 1 });
});

test('stealth bonuses are halved, penalties stay', () => {
  assert.equal(halvedStealth('5'), 2);
  assert.equal(halvedStealth(-2), -2);
});

test('stacked one-use effects are used up one at a time', () => {
  const spott = { name: 'Verspottet', flags: { sksk: { useOne: true } } };
  const other = { name: 'Bonus', flags: {} };
  assert.deepEqual(oneUseEach([spott, { ...spott }, other, { ...other }]).map(effect => effect.name), ['Verspottet', 'Bonus', 'Bonus']);
});
