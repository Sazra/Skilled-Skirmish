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
      immunity: { fireImmunity: { label: 'FireImmunity', maxLevel: 1 } },
      misc: { faith: { label: 'Faith', maxLevel: 10 }, tactic: { label: 'Tactic', maxLevel: 10 } },
    },
  },
};
const settings = {
  skillPointsLevel10: 200, skillPointsLevel5: 400,
  deities: [{ id: 'krieg', name: 'Krieg', elements: ['blunt'], skills: ['unlimitedStrength'], combatRatings: [], pactCombatRatings: [] }],
};
globalThis.game = { i18n: { localize: key => key }, settings: { get: (namespace, key) => settings[key] ?? null } };

const { computeCombatStrength } = await import('../module/helpers/combatStrength.mjs');

const item = (type, name, system) => ({ type, name, system, effects: [] });
const makeActor = items => ({
  type: 'character',
  items,
  system: {
    attributes: { str: { mod: 3 }, dex: { mod: 2 }, app: { mod: 5 } },
    skills: { sword: { points: 0 }, axe: { points: 0 }, alchemy: { points: 0 }, fireImmunity: { toggle: true } },
    skillLevelBonus: {},
  },
  getRollData: () => ({}),
});

test('an actor without items counts attributes and skill levels at the neutral rate', () => {
  const result = computeCombatStrength(makeActor([]));
  // Str 3 + Dex 2 + the unlocked Fire Immunity (level 1); App is excluded by default, Alchemy (production) too.
  assert.equal(result.total, 6);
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

test('an unlocked Immunity counts as level 1 and takes its rating', () => {
  const actor = makeActor([item('class', 'Fighter', { classType: 'first', combatRatings: [{ target: 'skill:fireImmunity', tier: 'strong' }] })]);
  const row = computeCombatStrength(actor).entries.find(entry => entry.target === 'skill:fireImmunity');
  assert.equal(row.value, 1);
  assert.equal(row.tier, 'strong');
  assert.equal(row.points, 4);
});

test('a Patron gives Vorteil on its weapons; its attributes only to a Glaubensklasse', () => {
  const withPatron = items => ({ ...makeActor(items), system: { ...makeActor(items).system, religion: { patronId: 'krieg' } } });
  const plain = computeCombatStrength(withPatron([]));
  assert.equal(plain.entries.find(entry => entry.target === 'skill:sword').tier, 'advantage');
  assert.equal(plain.entries.find(entry => entry.target === 'attr:str').tier, 'neutral');
  const faith = computeCombatStrength(withPatron([item('class', 'Priester', { classType: 'first', isFaithClass: true, combatRatings: [] })]));
  assert.equal(faith.entries.find(entry => entry.target === 'attr:str').tier, 'advantage');
});

test('of an excluded category, listed skills always count and others once an item rates them', () => {
  const trained = items => {
    const actor = makeActor(items);
    return { ...actor, system: { ...actor.system, skillLevelBonus: { faith: 2, tactic: 3, alchemy: 1 } } };
  };
  const row = (result, target) => result.entries.find(entry => entry.target === target);
  const plain = computeCombatStrength(trained([]));
  // Faith is one of the skills that always count; Tactic and Alchemy are not rated by anything.
  assert.equal(row(plain, 'skill:faith').points, 2);
  assert.equal(row(plain, 'skill:tactic'), undefined);
  const warrior = computeCombatStrength(trained([item('class', 'Fighter', {
    classType: 'first', combatRatings: [{ target: 'skill:tactic', tier: 'advantage' }, { target: 'skill:alchemy', tier: 'advantage' }],
  })]));
  assert.equal(row(warrior, 'skill:tactic').points, 6);
  // Production skills stay out: only the Sonstige category counts when rated.
  assert.equal(row(warrior, 'skill:alchemy'), undefined);
});
