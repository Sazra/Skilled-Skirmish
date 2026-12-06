// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.foundry = { utils: {}, data: { fields: {} }, applications: { api: {}, ux: {} } };
globalThis.CONFIG = {
  SKSK: {
    attributes: { str: 'Str', dex: 'Dex', app: 'App' },
    skills: {
      weapons: { sword: { label: 'Sword', maxLevel: 10, attributes: ['str'] }, axe: { label: 'Axe', maxLevel: 10, attributes: ['str'] } },
      production: { alchemy: { label: 'Alchemy', maxLevel: 5, attributes: ['dex'] } },
    },
  },
};
const settings = { skillPointsLevel10: 200, skillPointsLevel5: 400 };
globalThis.game = { i18n: { localize: key => key }, settings: { get: (namespace, key) => settings[key] ?? null } };

const { computeCombatStrength } = await import('../module/helpers/combatStrength.mjs');

const item = (type, name, system) => ({ type, name, system, effects: [] });
const makeActor = items => ({
  type: 'character',
  items,
  system: {
    attributes: { str: { mod: 3 }, dex: { mod: 2 }, app: { mod: 5 } },
    skills: { sword: { points: 0 }, axe: { points: 0 }, alchemy: { points: 0 } },
    skillLevelBonus: {},
  },
  getRollData: () => ({}),
});

test('an actor without items counts attributes and skill levels at the neutral rate', () => {
  const result = computeCombatStrength(makeActor([]));
  // Str 3 + Dex 2; App is excluded by default, Alchemy (production) too.
  assert.equal(result.total, 5);
});

test('ratings of class, species and talent combine; excluded targets do not count', () => {
  const actor = makeActor([
    item('class', 'Fighter', { classType: 'first', combatRatings: [{ target: 'attr:str', tier: 'advantage' }, { target: 'attr:dex', tier: 'disadvantage' }], skillBonuses: [{ skill: 'sword', bonus: 4 }] }),
    item('species', 'Orc', { combatRatings: [{ target: 'attr:str', tier: 'advantage' }, { target: 'attr:app', tier: 'extreme' }] }),
    item('talent', 'Brute', { combatRatings: [{ target: 'attr:str', tier: 'advantage' }, { target: 'attr:dex', tier: 'weak' }] }),
  ]);
  const result = computeCombatStrength(actor);
  const row = target => result.entries.find(entry => entry.target === target);
  // Str: 3x Vorteil -> Starker Vorteil: 3 * 4.
  assert.equal(row('attr:str').tier, 'strong');
  assert.equal(row('attr:str').points, 12);
  // Dex: Nachteil halved by the Schwacher Vorteil: 2 * 1 - 1.
  assert.equal(row('attr:dex').points, 1);
  // App is excluded, so its Extremer Vorteil does not count.
  assert.equal(row('attr:app'), undefined);
});
