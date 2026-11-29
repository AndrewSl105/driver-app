import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capacity, plateForSpeech } from '../src/entities/assignment/core';

const bus = (seats: number) => ({ plate: 'ABC-123', seats });

test('capacity: expected load against the seats', () => {
  const c = capacity({ passengers: 42, bus: bus(49) });
  assert.equal(c.state, 'normal');
  assert.equal(`${c.value} ${c.unit}`, '42 passengers');
  assert.equal(c.sub, 'of 49 seats');
  assert.equal(Math.round(c.expectedFraction * 100), 86);
  assert.equal(c.boardedFraction, null);
  assert.equal(c.warning, null);
  assert.equal(c.accessibilityLabel, '42 passengers, 49 seats');
});

test('capacity: a full bus fills the gauge without a warning', () => {
  const c = capacity({ passengers: 49, bus: bus(49) });
  assert.equal(c.state, 'full');
  assert.equal(c.expectedFraction, 1);
  assert.equal(c.overBy, 0);
  assert.equal(c.warning, null);
});

test('capacity: over capacity caps the gauge at 100% and says how many', () => {
  const c = capacity({ passengers: 55, bus: bus(49) });
  assert.equal(c.state, 'over');
  assert.equal(c.expectedFraction, 1);
  assert.equal(c.overBy, 6);
  assert.equal(c.warning, '6 over capacity · call dispatch');
  assert.equal(c.accessibilityLabel, '55 passengers, 49 seats, 6 over capacity, call dispatch');
});

test('capacity: after boarding, boarded over expected', () => {
  const c = capacity({ passengers: 42, boarded: 40, bus: bus(49) });
  assert.equal(c.state, 'boarded');
  assert.equal(`${c.value} ${c.unit}`, '40 of 42 boarded');
  assert.equal(c.sub, '49 seats');
  assert.equal(c.boardedFraction, 40 / 49);
  assert.equal(c.expectedFraction, 42 / 49);
  assert.equal(c.accessibilityLabel, '40 of 42 passengers boarded, 49 seats');

  const tooMany = capacity({ passengers: 42, boarded: 52, bus: bus(49) });
  assert.equal(tooMany.state, 'over', 'the boarded count is what has to fit');
  assert.equal(tooMany.boardedFraction, 1);
  assert.equal(tooMany.warning, '3 over capacity · call dispatch');
});

test('capacity: edge cases (one passenger, no seats on record)', () => {
  assert.equal(capacity({ passengers: 1, bus: bus(49) }).unit, 'passenger');
  const none = capacity({ passengers: 3, bus: bus(0) });
  assert.equal(none.expectedFraction, 1);
  assert.equal(none.overBy, 3);
});

test('plate read out character by character', () => {
  assert.equal(plateForSpeech('ABC-123'), 'A B C 1 2 3');
  assert.equal(plateForSpeech('KLM 472'), 'K L M 4 7 2');
});
