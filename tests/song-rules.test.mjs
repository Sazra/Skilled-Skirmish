import test from 'node:test';
import assert from 'node:assert/strict';
import {
  singingDurationFactor, singingNeedsConcentration, songEchoRounds, tickSong, stopSong, songStillSounds, audienceTokens,
} from '../module/helpers/songRules.mjs';

/** The turn starts a record survives, paying as long as it is sung. */
function run(record, turns) {
  const actions = [];
  let now = record;
  for (let i = 0; i < turns; i++) {
    const step = tickSong(now);
    actions.push(step.action);
    now = step.action === 'pay' ? { ...step.record, paid: 1 } : step.record;
    if (step.action === 'end') break;
  }
  return actions;
}

test('Singing 5 doubles the duration, Singing 10 needs no Concentration', () => {
  assert.equal(singingDurationFactor(4), 1);
  assert.equal(singingDurationFactor(5), 2);
  assert.equal(singingNeedsConcentration(9), true);
  assert.equal(singingNeedsConcentration(10), false);
});

test('the echo grows with every Überladung and doubles with Singing 5', () => {
  assert.equal(songEchoRounds(1, 2, 0), 2);
  assert.equal(songEchoRounds(1, 2, 5), 4);
  assert.equal(songEchoRounds(0, 3, 10), 0);
});

test('a sung song is paid again once the paid rounds are over', () => {
  assert.deepEqual(run({ active: true, paid: 1, echo: 0 }, 2), ['pay', 'pay']);
  assert.deepEqual(run({ active: true, paid: 2, echo: 0 }, 3), ['hold', 'pay', 'pay']);
});

test('a stopped song sounds for the paid rounds and the echo, then ends', () => {
  assert.deepEqual(run(stopSong({ active: true, paid: 1, echo: 0 }), 3), ['end']);
  assert.deepEqual(run(stopSong({ active: true, paid: 1, echo: 1 }), 3), ['echo', 'end']);
  assert.deepEqual(run(stopSong({ active: true, paid: 2, echo: 0 }), 3), ['hold', 'end']);
});

test('a broken Concentration takes the further paid rounds, the echo stays', () => {
  assert.equal(stopSong({ active: true, paid: 2, echo: 0 }, true).paid, 0);
  assert.equal(stopSong({ active: true, paid: 2, echo: 2 }, true).paid, 1);
  assert.equal(songStillSounds(stopSong({ active: true, paid: 2, echo: 0 }, true), true), false);
  assert.equal(songStillSounds({ paid: 1, echo: 0 }, false), false);
});

test('allies share the disposition, enemies the opposite one', () => {
  const tokens = [{ uuid: 'a', disposition: 1 }, { uuid: 'b', disposition: -1 }, { uuid: 'c', disposition: 0 }];
  assert.deepEqual(audienceTokens(tokens, 1, 'allies').map(t => t.uuid), ['a']);
  assert.deepEqual(audienceTokens(tokens, 1, 'enemies').map(t => t.uuid), ['b']);
  assert.deepEqual(audienceTokens(tokens, -1, 'enemies').map(t => t.uuid), ['a']);
  assert.deepEqual(audienceTokens(tokens, 0, 'enemies'), []);
});
