// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.foundry = { utils: {}, data: { fields: {} }, applications: { api: {}, ux: {} } };
globalThis.CONFIG = {
  SKSK: {
    attributes: { str: 'Str' },
    skills: { misc: { faith: { label: 'Faith', maxLevel: 10, attributes: ['str'] } } },
  },
};
const deities = [
  { id: 'sun', name: 'Sun', skills: ['sword'], elements: ['fire'], combinedSchoolOverride: '', combatRatings: [{ target: 'attr:str', tier: 'advantage' }] },
  { id: 'moon', name: 'Moon', skills: ['bow'], elements: ['water'], combinedSchoolOverride: 'holy', canBePactPartner: true, pactCombatRatings: [{ target: 'attr:str', tier: 'weak' }] },
  { id: 'pit', name: 'Pit', skills: [], elements: [], canBePatron: false, canBePactPartner: true },
];
const settings = { deities, skillPointsLevel10: 1, skillPointsLevel5: 1 };
globalThis.game = { i18n: { localize: key => key }, settings: { get: (namespace, key) => settings[key] ?? null } };

const religion = await import('../module/helpers/religion.mjs');
const { computeCombatStrength } = await import('../module/helpers/combatStrength.mjs');

const makeActor = (religionData, extra = {}) => ({
  type: 'character',
  items: [],
  system: {
    attributes: { str: { mod: 0 } },
    skills: { faith: { points: 0, toggle: false } },
    skillLevelBonus: { faith: 4 },
    religion: religionData,
    ...extra,
  },
  getRollData: () => ({}),
});

test('only the main Patron slot exists without slots', () => {
  const actor = makeActor({ patronId: 'sun', pactPartnerIds: ['moon'], extraPatronIds: ['moon'] });
  assert.deepEqual(religion.getActorDeitySlots(actor).map(slot => slot.kind), ['patron']);
  assert.equal(religion.getActorPatrons(actor).length, 1);
});

test('slots from patronSlots add pact partners and additional Patrons', () => {
  const actor = makeActor(
    { patronId: 'sun', pactPartnerIds: ['moon'], extraPatronIds: ['moon', 'sun'], extraPactPartnerIds: [] },
    { patronSlots: { pactPartner: 1, extraPatron: 1, extraPactPartner: 2 } },
  );
  const kinds = religion.getActorDeitySlots(actor).map(slot => slot.kind);
  assert.deepEqual(kinds, ['patron', 'pactPartner', 'extraPatron', 'extraPactPartner', 'extraPactPartner']);
  assert.deepEqual(religion.getActorPatrons(actor).map(p => `${p.kind}:${p.deity.id}`), ['patron:sun', 'extraPatron:moon']);
});

test('which deity may serve in which role', () => {
  assert.equal(religion.canDeityServeAs(deities[0], 'patron'), true);
  assert.equal(religion.canDeityServeAs(deities[0], 'pactPartner'), false);
  assert.equal(religion.canDeityServeAs(deities[2], 'extraPatron'), false);
  assert.equal(religion.canDeityServeAs(deities[2], 'extraPactPartner'), true);
});

test('every Zusatzpatron has its own Gunst level; the Patron bonus keys scale it', () => {
  const withPoints = (points, patronBonus) => makeActor(
    { patronId: 'sun', extraPatronIds: ['moon'], extraFaith: [{ points, gain: 0 }] },
    { patronSlots: { extraPatron: 1 }, ...(patronBonus ? { patronBonus } : {}) },
  );
  // Main Patron: the Glaube skill (level 4 from skillLevelBonus). Zusatzpatron: 3 points = level 2 (1 point per level step).
  let actor = withPoints(3);
  assert.equal(religion.getPatronGunstLevel(actor, 'patron'), 4);
  assert.equal(religion.getPatronGunstLevel(actor, 'extraPatron', 0), 2);
  assert.equal(religion.computePatronRollBonus(actor, 'sword'), 4);
  assert.equal(religion.computePatronRollBonus(actor, 'bow'), 2);
  assert.equal(religion.computePatronRollBonus(actor, 'axe'), 0);
  // A Zusatzpatron without points has no Gunst: no bonus, unless a flat bonus key (Niedere Gunst) gives one.
  assert.equal(religion.computePatronRollBonus(withPoints(0), 'bow'), 0);
  actor = withPoints(0, { mainMultiplier: 1, mainFlat: 0, extraMultiplier: 1, extraFlat: 1 });
  assert.equal(religion.computePatronRollBonus(actor, 'bow'), 1);
  actor = withPoints(3, { mainMultiplier: 1, mainFlat: 0, extraMultiplier: 0.5, extraFlat: 0 });
  assert.equal(religion.computePatronRollBonus(actor, 'bow'), 1);
  assert.equal(religion.computePatronDamageBonus(actor, { damageType: 'water' }), 1);
  assert.equal(religion.computePatronDamageBonus(actor, { skillKey: 'sword', damageType: 'fire' }), 4);
  assert.equal(religion.getActivePatronCombinedSchoolLevel(actor, 'holy'), 1);
  assert.equal(religion.getActivePatronCombinedSchoolLevel(actor, 'other'), null);
});

test('pending Gunst gain of Zusatzpatrone integrates with the levels before and after', () => {
  const actor = makeActor(
    { patronId: '', extraPatronIds: ['moon', 'sun'], extraFaith: [{ points: 0, gain: 6 }, { points: 1, gain: 0 }] },
    { patronSlots: { extraPatron: 2 } },
  );
  const { entries, list } = religion.computeExtraFaithIntegration(actor);
  assert.deepEqual(entries, [{ index: 0, beforeLevel: 0, afterLevel: 3 }]);
  assert.deepEqual(list, [{ points: 6, gain: 0 }, { points: 1, gain: 0 }]);
});

test('a pact partner gives no Patron bonus', () => {
  const actor = makeActor({ patronId: '', pactPartnerIds: ['moon'] }, { patronSlots: { pactPartner: 1 } });
  assert.equal(religion.computePatronRollBonus(actor, 'bow'), 0);
});

test('combat strength reads the ratings of the chosen deities by role, once per role', () => {
  const actor = makeActor(
    { patronId: 'sun', pactPartnerIds: ['moon', 'moon'], extraPatronIds: ['sun'] },
    { patronSlots: { pactPartner: 2, extraPatron: 1 } },
  );
  const result = computeCombatStrength(actor);
  const str = result.entries.find(entry => entry.target === 'attr:str');
  // Sun (as Patron, listed twice) once: advantage; Moon (as Paktpartner, twice) once: weak.
  assert.deepEqual(str.marks.map(mark => `${mark.source}:${mark.tier}`), ['Sun:advantage', 'Moon:weak']);
});
