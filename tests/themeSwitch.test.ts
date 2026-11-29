import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextScheme, resolveScheme, revealRadius, shouldAnimate } from '../src/shared/lib/themeSwitch';
import en from '../src/features/toggle-theme/i18n/en.json';
import uk from '../src/features/toggle-theme/i18n/uk.json';

test('nextScheme toggles day and night', () => {
  assert.equal(nextScheme('day'), 'night');
  assert.equal(nextScheme('night'), 'day');
});

test('revealRadius reaches the farthest corner from any origin', () => {
  const w = 390;
  const h = 844;
  const diagonal = Math.hypot(w, h);
  for (const corner of [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: 0, y: h },
    { x: w, y: h },
  ]) {
    assert.equal(revealRadius(corner, w, h), diagonal);
  }
  assert.equal(revealRadius({ x: w / 2, y: h / 2 }, w, h), diagonal / 2);
  // The header button: near the top right, so the circle has to reach the bottom-left corner.
  assert.equal(revealRadius({ x: 300, y: 70 }, w, h), Math.hypot(300, h - 70));
});

test('shouldAnimate only when the scheme on screen changes', () => {
  assert.equal(shouldAnimate('day', 'night'), true);
  assert.equal(shouldAnimate('night', 'day'), true);
  // Auto → Day while the phone is already light: nothing to reveal.
  assert.equal(shouldAnimate('day', resolveScheme('auto', 'light')), false);
  assert.equal(shouldAnimate('day', resolveScheme('day', 'dark')), false);
  // Auto on a dark phone from Day: the screen does change.
  assert.equal(shouldAnimate('day', resolveScheme('auto', 'dark')), true);
});

test('resolveScheme: Auto follows the phone, and an unknown system setting reads as Day', () => {
  assert.equal(resolveScheme('auto', 'dark'), 'night');
  assert.equal(resolveScheme('auto', 'light'), 'day');
  assert.equal(resolveScheme('auto', null), 'day');
  assert.equal(resolveScheme('night', 'light'), 'night');
});

test('the Ukrainian texts have exactly the English keys', () => {
  const keys = (o: object, p = ''): string[] =>
    Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' && v ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
  assert.deepEqual(keys(uk).sort(), keys(en).sort());
});
