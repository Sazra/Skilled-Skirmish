// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.foundry = { utils: {}, data: { fields: {} }, applications: { api: {}, ux: {} } };
globalThis.CONFIG = {
  SKSK: {
    attributes: { str: 'Str' },
    skills: {
      fighter: { reflexes: { label: 'R', maxLevel: 5 } },
      weapons: { sword: { label: 'S', maxLevel: 5 }, axe: { label: 'A', maxLevel: 5 } },
      misc: { inspiration: { label: 'I', maxLevel: 1 } },
      special: { luck: { label: 'L', maxLevel: 5 } },
    },
  },
};
globalThis.game = { i18n: { localize: key => key }, settings: { get: (namespace, key) => ({ skillPointsLevel5: 1, skillPointsLevel10: 1 })[key] ?? null } };

const { getActorSkillLevel, isActorSkillUnlocked } = await import('../module/helpers/skills.mjs');

const actor = (points, min = {}, bonus = {}, weaponMin = 0) => ({
  type: 'character', items: [],
  system: { skills: { reflexes: { points }, luck: { points }, inspiration: { toggle: false }, sword: { points }, axe: { points } }, skillLevelBonus: bonus, skillLevelMin: min, weaponSkillLevelMin: weaponMin },
  getRollData: () => ({}),
});

test('skillLevelMin raises a skill that is below it', () => {
  assert.equal(getActorSkillLevel(actor(0), 'reflexes'), 0);
  assert.equal(getActorSkillLevel(actor(0, { reflexes: 1 }), 'reflexes'), 1);
  assert.equal(getActorSkillLevel(actor(0, { luck: 5 }), 'luck'), 5);
});

test('skillLevelMin never lowers a higher level and is capped at the maximum', () => {
  assert.equal(getActorSkillLevel(actor(0, { reflexes: 1 }, { reflexes: 3 }), 'reflexes'), 3);
  assert.equal(getActorSkillLevel(actor(0, { reflexes: 9 }), 'reflexes'), 5);
});

test('skillLevelMin unlocks a binary skill', () => {
  assert.equal(isActorSkillUnlocked(actor(0), 'inspiration'), false);
  assert.equal(isActorSkillUnlocked(actor(0, { inspiration: 1 }), 'inspiration'), true);
});

test('weaponSkillLevelMin raises every weapon skill but no other skill, and never lowers one', () => {
  assert.equal(getActorSkillLevel(actor(0, {}, {}, 1), 'sword'), 1);
  assert.equal(getActorSkillLevel(actor(0, {}, {}, 1), 'axe'), 1);
  assert.equal(getActorSkillLevel(actor(0, {}, {}, 1), 'reflexes'), 0);
  assert.equal(getActorSkillLevel(actor(0, {}, { sword: 3 }, 1), 'sword'), 3);
});
