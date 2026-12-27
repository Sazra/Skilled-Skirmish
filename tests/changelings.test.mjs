import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeSelfEffectVariants, withGrantedAttacks } from '../module/helpers/naturalWeapons.mjs';
import {
  computeBloodlineSkillTotals, computeElementBonuses, lineElements, isAbilityRunning, isBloodlineEffectSuppressed,
} from '../module/helpers/bloodlines.mjs';

const line = (name, origin, skills, share = 100, abilities = []) => ({
  type: 'bloodline', name, system: { origin, share, abilities, skillBonuses: skills.map(skill => ({ skill, bonus: 8 })) },
});
const semi = {
  name: 'Semigestalt', type: 'passive', notWhile: 'Drachenwandlung',
  elementBonus: { from: 'Dracos', values: [1, 1, 2, 2, 3], single: [2, 2, 3, 4, 5] },
};
const changer = share => line('Linie der Drachenwandler', 'Wechsling', [], share, [semi]);

test('the elements of a line come from its magic schools and resistances', () => {
  assert.deepEqual(lineElements(line('a', 'Dracos', ['fire', 'fireResistance'])), ['fire']);
  assert.deepEqual(lineElements(line('b', 'Dracos', ['dark', 'death', 'martialArts'])), ['dark', 'death']);
});

test('Semigestalt: one element gives the higher levels, several the lower ones', () => {
  const single = [changer(100), line('feurig', 'Dracos, Drake', ['fire', 'fireResistance'], 20)];
  assert.deepEqual(computeElementBonuses(single), { fireResistance: 5 });
  const two = [changer(60), line('dunkel', 'Dracos, Drake', ['dark', 'death'], 30)];
  assert.deepEqual(computeElementBonuses(two), { darkResistance: 2, deathResistance: 2 });
  // Without a line of that origin (or below 5%) there is nothing to resist, below 20% of its own line no ability.
  assert.deepEqual(computeElementBonuses([changer(100), line('x', 'Dämonen', ['fire'])]), {});
  assert.deepEqual(computeElementBonuses([changer(100), line('x', 'Dracos', ['fire'], 4)]), {});
  assert.deepEqual(computeElementBonuses([changer(19), line('x', 'Dracos', ['fire'])]), {});
});

test('the element levels come on top of the line bonuses', () => {
  const items = [changer(100), line('feurig', 'Dracos', ['fireResistance'], 50)];
  assert.equal(computeBloodlineSkillTotals(items).fireResistance, 4 + 5);
});

test('Semigestalt is out of force while the Drachenwandlung runs', () => {
  const own = changer(100);
  const items = [own, line('feurig', 'Dracos', ['fire'], 0)];
  items[1].system.share = 20;
  const transform = { name: 'Drachenwandlung' };
  const actor = {
    items: Object.assign([...items], { get: id => (id === 'abc' ? { system: { abilities: [semi, transform] } } : undefined) }),
    effects: [],
  };
  own.actor = actor;
  assert.equal(isAbilityRunning(actor, 'Drachenwandlung'), false);
  assert.equal(isBloodlineEffectSuppressed(own, 0), false);
  actor.effects = [{ id: 'e', flags: { sksk: { shape: { abilityKey: 'abc:1' } } } }];
  assert.equal(isAbilityRunning(actor, 'Drachenwandlung'), true);
  assert.equal(isBloodlineEffectSuppressed(own, 0), true);
  assert.deepEqual(computeElementBonuses(items), {});
  actor.effects = [{ flags: { sksk: { selfEffect: { origin: 'Item.x#Drachenwandlung' } } } }];
  assert.equal(isAbilityRunning(actor, 'Drachenwandlung'), true);
});

const variants = [
  { label: 'Klauen', changes: 'system.unarmedBaseDie=1d6', reminder: '' },
  { label: 'Schwanz', changes: '', attack: { name: 'Schwanz (4 m)', formula: '', strikes: '1 + floor(min(@skills.reflexes, 4) / 2)', noReaction: true } },
  { label: 'Stacheln', changes: 'system.retaliation.melee=(floor(@ac / 5))[piercing]', attackDie: { attack: 'Schwanz (4 m)', formula: '1d8' } },
];

test('picked options make one effect', () => {
  const merged = mergeSelfEffectVariants({ endless: true, changes: '', reminder: 'Wandlung' }, variants);
  assert.equal(merged.endless, true);
  assert.equal(merged.changes, 'system.unarmedBaseDie=1d6\nsystem.retaliation.melee=(floor(@ac / 5))[piercing]');
  assert.equal(merged.reminder, 'Wandlung');
  assert.equal(merged.nameSuffix, 'Klauen, Schwanz, Stacheln');
  assert.deepEqual(merged.attacks, [{ name: 'Schwanz (4 m)', formula: '1d8', strikes: '1 + floor(min(@skills.reflexes, 4) / 2)', noReaction: true }]);
  // Without Stacheln the tail hits like the own unarmed attack.
  assert.equal(mergeSelfEffectVariants({}, variants.slice(1, 2)).attacks[0].formula, '');
});

test('a running effect adds its attacks to the unarmed ones', () => {
  const own = [{ name: 'Faust', formula: '1d4', apCost: 1, damageType: 'blunt', wounds: 1, saveStatus: 'prone' }];
  const effect = { flags: { sksk: { selfEffect: { attacks: [{ name: 'Schwanz', formula: '', strikes: '2', noReaction: true }] } } } };
  const [, tail] = withGrantedAttacks(own, [effect]);
  assert.deepEqual(
    { name: tail.name, formula: tail.formula, apCost: tail.apCost, strikes: tail.strikes, noReaction: tail.noReaction, granted: tail.granted, wounds: tail.wounds, saveStatus: tail.saveStatus },
    { name: 'Schwanz', formula: '1d4', apCost: 1, strikes: '2', noReaction: true, granted: true, wounds: 0, saveStatus: '' },
  );
  assert.equal(withGrantedAttacks(own, [{ ...effect, disabled: true }]), own);
  assert.equal(withGrantedAttacks(own, []), own);
});
