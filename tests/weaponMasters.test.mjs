// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

const { attackStatusApplies } = await import('../module/helpers/attackStatusRules.mjs');
const { getWeaponReach } = await import('../module/helpers/weaponReach.mjs');

test('attackStatus: crit only gives the stacks on a critical hit or with a listed Technique', () => {
  const rule = { kind: 'weapon', weaponType: 'bluntWeapon', critOnly: true, onTechniques: 'Zermatschen' };
  assert.equal(attackStatusApplies(rule, 'meleeWeapon', { weaponType: 'bluntWeapon', critical: true }), true);
  assert.equal(attackStatusApplies(rule, 'meleeWeapon', { weaponType: 'bluntWeapon', critical: false }), false);
  assert.equal(attackStatusApplies(rule, 'meleeWeapon', { weaponType: 'bluntWeapon', critical: false, technique: 'Zermatschen' }), true);
  assert.equal(attackStatusApplies(rule, 'meleeWeapon', { weaponType: 'sword', critical: true }), false);
  assert.equal(attackStatusApplies(rule, 'martialArts', { weaponType: 'bluntWeapon', critical: true }), false);
});

test('attackStatus: without a restriction every matching attack counts', () => {
  assert.equal(attackStatusApplies({ kind: 'any', weaponType: '', critOnly: false, onTechniques: '' }, 'rangedWeapon', {}), true);
});

const weapon = (type, props = []) => ({ weaponType: type, effectiveProperties: props.map(([property, value]) => ({ property, value })) });
const actorWith = (skill, mult, fixed) => ({ system: { weaponReachMultiplier: { [skill]: mult }, weaponReachFixed: { [skill]: fixed } } });

test('weapon reach: own reach, Strahl multiplier and fixed reach', () => {
  assert.deepEqual(getWeaponReach(actorWith('sword', 1, 0), weapon('sword')), { base: 2, extended: 2 });
  assert.deepEqual(getWeaponReach(actorWith('sword', 5, 0), weapon('sword')), { base: 2, extended: 10 });
  assert.deepEqual(getWeaponReach(actorWith('polearms', 1, 20), weapon('polearms', [['long']])), { base: 4, extended: 20 });
  assert.deepEqual(getWeaponReach(actorWith('axe', 5, 0), weapon('axe', [['reach', 3]])), { base: 3, extended: 15 });
  assert.equal(getWeaponReach(actorWith('bow', 5, 0), weapon('bow', [['ranged', 30]])), null);
});
