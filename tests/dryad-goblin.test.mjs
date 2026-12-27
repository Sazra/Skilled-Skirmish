import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inCone, tokenPoints } from '../module/helpers/coneRules.mjs';
import { abilityApplies, bloodlineLifeFactors, ownerHasSpecies } from '../module/helpers/bloodlines.mjs';

test('a cone opens from the attacker towards the target', () => {
  const apex = { x: 0, y: 0 };
  const toward = { x: 100, y: 0 };
  assert.equal(inCone(apex, toward, 1000, { x: 500, y: 0 }), true);
  assert.equal(inCone(apex, toward, 1000, { x: 500, y: 240 }), true);
  assert.equal(inCone(apex, toward, 1000, { x: 500, y: 260 }), false);
  assert.equal(inCone(apex, toward, 1000, { x: -100, y: 0 }), false);
  assert.equal(inCone(apex, toward, 1000, { x: 1001, y: 0 }), false);
});

test('a big token is hit in any of its squares', () => {
  assert.deepEqual(tokenPoints({ x: 0, y: 0, width: 1, height: 1 }, 100), [{ x: 50, y: 50 }]);
  assert.equal(tokenPoints({ x: 0, y: 0, width: 2, height: 2 }, 100).length, 4);
  assert.deepEqual(tokenPoints({ x: 0, y: 0, width: 0.5, height: 0.5 }, 100), [{ x: 25, y: 25 }]);
});

const species = name => ({ type: 'species', name, system: {} });
const line = lifeFactors => ({ type: 'bloodline', name: 'x', system: { share: 20, lifeFactors } });

test('abilities for or not for a species', () => {
  const dryad = [species('Dryaden (Fey)')];
  const human = [species('Menschen')];
  assert.equal(ownerHasSpecies(dryad, 'Dryaden'), true);
  assert.equal(abilityApplies({ species: 'Dryaden' }, { system: {} }, dryad), true);
  assert.equal(abilityApplies({ species: 'Dryaden' }, { system: {} }, human), false);
  assert.equal(abilityApplies({ notSpecies: 'Dryaden' }, { system: {} }, dryad), false);
  assert.equal(abilityApplies({ notSpecies: 'Dryaden' }, { system: {} }, human), true);
});

test('life factors by class and blood grade, only from 20 percent', () => {
  const rules = [{ source: 'health', factor: 2, classes: 'Hexer/Hexe, Hexenmeister', minGrade: 0 }, { source: 'con', factor: 2, classes: '', minGrade: 1 }];
  const hexer = { type: 'class', name: 'Hexer/Hexe', system: {} };
  assert.deepEqual(bloodlineLifeFactors([line(rules)], 0), { con: 1, health: 1 });
  assert.deepEqual(bloodlineLifeFactors([line(rules), hexer], 1), { con: 2, health: 2 });
  assert.deepEqual(bloodlineLifeFactors([line(rules)], 1), { con: 2, health: 1 });
  const weak = line(rules);
  weak.system.share = 19;
  assert.deepEqual(bloodlineLifeFactors([weak, hexer], 3), { con: 1, health: 1 });
});
