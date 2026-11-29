import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AFTERNOON_FROM_HOUR, DEFAULT_LOCKOUT_SEC, EVENING_FROM_HOUR, FACE_ID_TINT_NIGHT } from '../src/features/auth/lib/constants';
import { announceLock, faceIdCaption, faceIdTint, firstName, greeting, lockedUntil } from '../src/features/auth/lib/helpers';

const at = (hour: number) => new Date(2026, 10, 29, hour, 30);

test('greeting switches at the named hours', () => {
  assert.equal(greeting(at(0)), 'Good morning');
  assert.equal(greeting(at(AFTERNOON_FROM_HOUR - 1)), 'Good morning');
  assert.equal(greeting(at(AFTERNOON_FROM_HOUR)), 'Good afternoon');
  assert.equal(greeting(at(EVENING_FROM_HOUR - 1)), 'Good afternoon');
  assert.equal(greeting(at(EVENING_FROM_HOUR)), 'Good evening');
  assert.equal(greeting(at(23)), 'Good evening');
});

test('firstName takes the first word, and copes with odd spacing', () => {
  assert.equal(firstName('Lena Hoffmann'), 'Lena');
  assert.equal(firstName('  Lena   Hoffmann '), 'Lena');
  assert.equal(firstName('Lena'), 'Lena');
  assert.equal(firstName(''), '');
});

test('lockedUntil uses Retry-After, or the default pause without it', () => {
  assert.equal(lockedUntil(90, 1_000), 1_000 + 90_000);
  assert.equal(lockedUntil(null, 1_000), 1_000 + DEFAULT_LOCKOUT_SEC * 1000);
});

test('Face ID tint and caption', () => {
  assert.equal(faceIdTint('day', '#123'), '#123');
  assert.equal(faceIdTint('night', '#123'), FACE_ID_TINT_NIGHT);
  assert.equal(faceIdCaption('scanning'), 'Face ID');
  assert.equal(faceIdCaption('success'), 'Face ID');
  assert.equal(faceIdCaption('failed'), 'Face not recognised');
  assert.equal(faceIdCaption('lockout'), 'Too many attempts');
});

test('announceLock reads the countdown as one sentence pair', () => {
  const line = announceLock(65);
  assert.match(line, /1:05/);
  assert.match(line, /\. /);
});
