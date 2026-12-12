// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.foundry = { utils: {}, data: { fields: {} }, applications: { api: {}, ux: {} } };
globalThis.CONFIG = {
  SKSK: {
    attributes: { str: 'Str' },
    skills: {
      production: {
        alchemy: { label: 'A', maxLevel: 5 }, crafting: { label: 'C', maxLevel: 5 },
        cooking: { label: 'K', maxLevel: 5 }, enchanting: { label: 'E', maxLevel: 5 },
      },
      weapons: { sword: { label: 'S', maxLevel: 10 } },
    },
  },
};
globalThis.game = { i18n: { localize: key => key }, settings: { get: (namespace, key) => ({ skillPointsLevel5: 1, skillPointsLevel10: 1 })[key] ?? null } };

const { resolveBonusSkill } = await import('../module/helpers/skills.mjs');

// skillLevelBonus adds straight to the final level; no items give skill bonuses.
const actor = levels => ({ type: 'character', items: [], system: { skills: {}, skillLevelBonus: levels }, getRollData: () => ({}) });

test('a fixed skill is read as it is', () => {
  assert.deepEqual(resolveBonusSkill({ skill: 'sword', skillGroup: '' }, actor({ sword: 4 })), { skill: 'sword', level: 4 });
});

test('a skill group gives the n-th highest skill of its category', () => {
  const a = actor({ alchemy: 2, crafting: 4, enchanting: 3 });
  assert.deepEqual(resolveBonusSkill({ skill: 'x', skillGroup: 'production', skillRank: 1 }, a), { skill: 'crafting', level: 4, order: 1 });
  assert.equal(resolveBonusSkill({ skill: 'x', skillGroup: 'production', skillRank: 2 }, a).skill, 'enchanting');
  assert.equal(resolveBonusSkill({ skill: 'x', skillGroup: 'production', skillRank: 4 }, a).level, 0);
  assert.deepEqual(resolveBonusSkill({ skill: 'x', skillGroup: 'production', skillRank: 5 }, a), { skill: null, level: 0 });
});
