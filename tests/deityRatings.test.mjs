// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveDeityTargets } from '../module/helpers/deityRatings.mjs';

const weaponSkills = ['axe', 'sword', 'bow', 'martialArts'];
const derive = options => deriveDeityTargets({ weaponSkills, hasRoleClass: false, kind: 'patron', role: 'patron', ...options }).sort();

const aurel = { elements: ['light'], skills: ['light', 'inspiration', 'lightResistance', 'unlimitedWillpower', 'unlimitedStrength'] };
const krieg = { elements: ['blunt', 'sharp', 'piercing'], skills: ['sword', 'tactic', 'unlimitedStrength'] };

test('without a dependent class a Patron gives only Gunst and the school of its element', () => {
  assert.deepEqual(derive({ deity: aurel }), ['skill:faith', 'skill:light']);
});

test('a physical element favors every weapon skill instead of a school', () => {
  assert.deepEqual(derive({ deity: krieg }), ['skill:axe', 'skill:bow', 'skill:faith', 'skill:martialArts', 'skill:sword']);
});

test('with a Glaubensklasse the Patron skills and attributes count, Unbegrenzte skills become attributes', () => {
  assert.deepEqual(derive({ deity: aurel, hasRoleClass: true }),
    ['attr:str', 'attr:wil', 'skill:faith', 'skill:inspiration', 'skill:light', 'skill:lightResistance']);
});

test('Gunst belongs only to the main Patron, not to an additional Patron or a Paktpartner', () => {
  assert.deepEqual(derive({ deity: aurel, kind: 'extraPatron' }), ['skill:light']);
  assert.deepEqual(derive({ deity: aurel, kind: 'pactPartner', role: 'pactPartner' }), ['skill:light']);
});

test('a Paktpartner gives its pact skills only to a Paktgebundener, mental maps to Trickkunst, cold to Wassermagie', () => {
  const partner = { elements: ['mental', 'cold', 'poison'], skills: ['fire'], pactSkills: [{ skill: 'dagger', bonus: 1 }, { skill: 'light', bonus: 0 }] };
  assert.deepEqual(derive({ deity: partner, kind: 'pactPartner', role: 'pactPartner' }), ['skill:trickery', 'skill:water']);
  assert.deepEqual(derive({ deity: partner, kind: 'pactPartner', role: 'pactPartner', hasRoleClass: true }), ['skill:dagger', 'skill:trickery', 'skill:water']);
});
