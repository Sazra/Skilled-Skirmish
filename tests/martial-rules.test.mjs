import test from 'node:test';
import assert from 'node:assert/strict';
import { dodgeSaveDc, choiceMana, blockableDamage, parseOnHitSaves, poisonRises, reachForSize } from '../module/helpers/martialRules.mjs';
import { adjustDefense } from '../module/helpers/techniqueRules.mjs';

test('the dodge save: 10 plus what the roll is above the defense, at least 10', () => {
  assert.equal(dodgeSaveDc(22, 15), 17);
  assert.equal(dodgeSaveDc(12, 15), 10);
});

test('several picked effects: the first is included', () => {
  assert.equal(choiceMana(40, 1), 0);
  assert.equal(choiceMana(40, 3), 80);
  assert.equal(choiceMana(0, 3), 0);
});

test('blocking damage with Mana: only as much as can be paid', () => {
  assert.equal(blockableDamage(100, 30, x => x), 30);
  assert.equal(blockableDamage(10, 30, x => x), 10);
  assert.equal(blockableDamage(10, 30, x => Math.ceil(x / 2)), 20);
  assert.equal(blockableDamage(0, 30, x => Math.max(1, x)), 0);
});

test('the saves a hit asks for', () => {
  assert.deepEqual(parseOnHitSaves('blind:con:15:1; poisonRise:con:15; broken'), [
    { status: 'blind', attribute: 'con', dc: 15, rounds: 1 },
    { status: 'poisonRise', attribute: 'con', dc: 15, rounds: 0 },
  ]);
  assert.deepEqual(parseOnHitSaves(''), []);
});

test('every poison moves one step up, the strongest first', () => {
  const chain = ['mild', 'medium', 'severe', 'deadly'];
  const stacks = { mild: 2, severe: 1, deadly: 1 };
  assert.deepEqual(poisonRises(chain, id => stacks[id] ?? 0), [
    { from: 'severe', to: 'deadly', stacks: 1 },
    { from: 'mild', to: 'medium', stacks: 2 },
  ]);
});

test('reach by size', () => {
  const text = 'tiny:2; small:6; medium:10';
  assert.equal(reachForSize(text, 'small'), 6);
  assert.equal(reachForSize(text, 'huge'), 0);
});

test('the AC a spell attack counts against', () => {
  assert.equal(adjustDefense({ stat: 24, ground: 13, spellBonus: 3 }, { ac: 'baseMagic' }, false), 16);
  assert.equal(adjustDefense({ stat: 12, ground: 13, spellBonus: 3 }, { ac: 'baseMagic' }, false), 12);
  assert.equal(adjustDefense({ stat: 20, ground: 13, big: true }, { acIgnoreBig: 5 }, false), 15);
  assert.equal(adjustDefense({ stat: 20, ground: 13, big: false }, { acIgnoreBig: 5 }, false), 20);
});
