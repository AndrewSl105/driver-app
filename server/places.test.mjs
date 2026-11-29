import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanPlace, movePickup } from '../src/shared/api/mock/places.mjs';

test('movePickup rotates bays and gates and never stacks a suffix', () => {
  for (const start of ['Central Bus Station, Bay 4', 'Northfield Plant, Gate 2', 'Airport, Terminal 1, Coach Park C']) {
    let p = start;
    const seen = [];
    for (let i = 0; i < 5; i++) {
      p = movePickup(p);
      seen.push(p);
      assert.ok(p.length <= start.length + ' (alt. entrance)'.length, `grew: ${p}`);
      assert.ok(!/(\(.*\)).*\1/.test(p), `repeated suffix: ${p}`);
      assert.notEqual(p, seen[i - 1], 'each call moves it');
    }
  }
  assert.equal(movePickup('Central Bus Station, Bay 4'), 'Central Bus Station, Bay 7');
  assert.equal(movePickup('Central Bus Station, Bay 2'), 'Central Bus Station, Bay 4');
  assert.equal(movePickup('X, Gate 9'), 'X, Gate 1');
});

test('cleanPlace strips suffixes stacked by older mock versions', () => {
  assert.equal(cleanPlace('Northfield Plant, Gate 2 (north side) (north side) (north side)'), 'Northfield Plant, Gate 2');
  assert.equal(cleanPlace('Hotel (alt. entrance)'), 'Hotel');
  assert.equal(cleanPlace('Plain'), 'Plain');
});
