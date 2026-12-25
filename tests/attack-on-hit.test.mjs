import test from 'node:test';
import assert from 'node:assert/strict';
import { getAttackOnHitSave } from '../module/helpers/attackStatusRules.mjs';

test('the on-hit save of a Martial Arts attack needs a status and a DC', () => {
  assert.equal(getAttackOnHitSave({}), null);
  assert.equal(getAttackOnHitSave({ saveStatus: 'poisonMild' }), null);
  assert.equal(getAttackOnHitSave({ saveDc: '10' }), null);
  assert.deepEqual(getAttackOnHitSave({ saveStatus: 'poisonMild', saveDc: ' 10 ' }),
    { status: 'poisonMild', dc: '10', stacks: 1, attribute: 'con' });
  assert.deepEqual(getAttackOnHitSave({ saveStatus: 'prone', saveDc: '8 + @attributes.str.mod', saveStacks: 2, saveAttribute: 'dex' }),
    { status: 'prone', dc: '8 + @attributes.str.mod', stacks: 2, attribute: 'dex' });
});
