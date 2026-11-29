import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createT, format, plural } from '../src/shared/lib/i18n';

const t = createT({ greeting: 'Hi {name}', nested: { deep: '{n} · {n}' }, stops_one: '{n} stop', stops_other: '{n} stops' });

test('t: dotted keys, placeholders, repeated placeholders', () => {
  assert.equal(t('greeting', { name: 'Lena' }), 'Hi Lena');
  assert.equal(t('nested.deep', { n: 3 }), '3 · 3');
});

test('t: a missing value leaves the placeholder visible, never "undefined"', () => {
  assert.equal(t('greeting'), 'Hi {name}');
  assert.equal(t('greeting', {}), 'Hi {name}');
});

test('t: an unknown key (hand-edited JSON) returns the key instead of crashing', () => {
  // @ts-expect-error: not a key of the dictionary
  assert.equal(t('nope.missing'), 'nope.missing');
  // @ts-expect-error: a branch, not a string
  assert.equal(t('nested'), 'nested');
});

test('plural picks _one only for exactly 1', () => {
  assert.equal(t(`stops${plural(1)}`, { n: 1 }), '1 stop');
  assert.equal(t(`stops${plural(0)}`, { n: 0 }), '0 stops');
  assert.equal(t(`stops${plural(2)}`, { n: 2 }), '2 stops');
});

test('format leaves text without placeholders alone', () => {
  assert.equal(format('No {braces} here'), 'No {braces} here');
  assert.equal(format('Price {x}', { x: 0 }), 'Price 0');
});
