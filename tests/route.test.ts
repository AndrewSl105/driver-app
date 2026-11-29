import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute } from '../src/domain/route';
import type { Assignment } from '../src/domain/types';

type RouteInput = Pick<Assignment, 'start' | 'end' | 'itinerary'>;

const job = (start: [string, string], end: [string, string], stops: [string, string][]): RouteInput => ({
  start: { time: start[0], place: start[1] },
  end: { time: end[0], place: end[1] },
  itinerary: stops.map(([time, stop]) => ({ time, stop })),
});

test('route: a direct job is just pickup and drop-off, the itinerary ends are not repeated', () => {
  const r = buildRoute(
    job(['2026-12-03T00:15:00+01:00', 'Riverside Depot, Gate A'], ['2026-12-03T00:55:00+01:00', 'Central Bus Station, Bay 2'], [
      ['00:15', 'Riverside Depot'],
      ['00:55', 'Central Bus Station'],
    ]),
  );
  assert.deepEqual(r.pickup, { time: '00:15', dayOffset: 0, name: 'Riverside Depot', detail: 'Gate A', location: undefined });
  assert.deepEqual(r.dropoff, { time: '00:55', dayOffset: 0, name: 'Central Bus Station', detail: 'Bay 2', location: undefined });
  assert.equal(r.stops.length, 0);
  assert.equal(r.durationMinutes, 40);
  assert.equal(r.summary, '40 min · direct');
});

test('route: intermediate stops sit between pickup and drop-off', () => {
  const r = buildRoute(
    job(['2026-12-02T05:20:00+01:00', 'Central Bus Station · Bay 4'], ['2026-12-02T06:10:00+01:00', 'Northfield Plant, Gate 2'], [
      ['05:20', 'Central Bus Station'],
      ['05:35', 'Market Square'],
      ['05:50', 'Lake Promenade'],
      ['06:10', 'Northfield Plant'],
    ]),
  );
  assert.deepEqual(r.pickup.name, 'Central Bus Station');
  assert.deepEqual(r.pickup.detail, 'Bay 4');
  assert.deepEqual(
    r.stops.map((s) => [s.time, s.name]),
    [
      ['05:35', 'Market Square'],
      ['05:50', 'Lake Promenade'],
    ],
  );
  assert.equal(r.summary, '50 min · 2 stops');
});

test('route: a multi-part itinerary name is used as the place name', () => {
  const r = buildRoute(
    job(['2026-12-02T22:45:00+01:00', 'Airport, Terminal 1, Coach Park C'], ['2026-12-02T23:30:00+01:00', 'Hotel Bergblick, Main Entrance'], [
      ['22:45', 'Airport, Terminal 1'],
      ['23:30', 'Hotel Bergblick'],
    ]),
  );
  assert.equal(r.pickup.name, 'Airport, Terminal 1');
  assert.equal(r.pickup.detail, 'Coach Park C');
  assert.equal(r.stops.length, 0);
});

test('route: first and last entries that do not match start/end stay as stops', () => {
  const r = buildRoute(
    job(['2026-12-02T14:30:00+01:00', 'Northfield Plant, Gate 2'], ['2026-12-02T15:20:00+01:00', 'Central Bus Station, Bay 4'], [
      ['14:35', 'Old Town Visitor Centre'],
      ['15:00', 'Market Square'],
      ['15:10', 'Rest stop Lindenau'],
    ]),
  );
  // Pickup/drop-off fall back to splitting start/end; no stop is hidden.
  assert.equal(r.pickup.name, 'Northfield Plant');
  assert.equal(r.dropoff.name, 'Central Bus Station');
  assert.deepEqual(
    r.stops.map((s) => s.name),
    ['Old Town Visitor Centre', 'Market Square', 'Rest stop Lindenau'],
  );
  assert.equal(r.summary, '50 min · 3 stops');
});

test('route: a name that only starts like the place is not a match', () => {
  const r = buildRoute(
    job(['2026-12-02T05:00:00+01:00', 'Central Bus Station, Bay 5'], ['2026-12-02T05:30:00+01:00', 'Market Square'], [
      ['05:00', 'Central'],
      ['05:30', 'Market Square'],
    ]),
  );
  assert.deepEqual(r.stops.map((s) => s.name), ['Central']);
  assert.equal(r.dropoff.detail, null);
  assert.equal(r.summary, '30 min · 1 stop');
});

test('route: past midnight, later stops and the drop-off are marked as the next day', () => {
  const r = buildRoute(
    job(['2026-12-02T22:45:00+01:00', 'Airport, Terminal 1, Coach Park C'], ['2026-12-03T00:40:00+01:00', 'Hotel Bergblick, Main Entrance'], [
      ['22:45', 'Airport, Terminal 1'],
      ['23:50', 'Rest stop Lindenau'],
      ['00:10', 'Old Town Visitor Centre'],
      ['00:40', 'Hotel Bergblick'],
    ]),
  );
  assert.deepEqual(
    r.stops.map((s) => [s.time, s.dayOffset]),
    [
      ['23:50', 0],
      ['00:10', 1],
    ],
  );
  assert.equal(r.dropoff.time, '00:40');
  assert.equal(r.dropoff.dayOffset, 1);
  assert.equal(r.durationMinutes, 115);
  assert.equal(r.summary, '1 h 55 min · 2 stops');
});

test('route: an itinerary with only the pickup does not reuse it as the drop-off', () => {
  const r = buildRoute(
    job(['2026-12-02T05:00:00+01:00', 'Riverside Depot'], ['2026-12-02T05:40:00+01:00', 'Riverside Depot'], [['05:00', 'Riverside Depot']]),
  );
  assert.equal(r.stops.length, 0);
  assert.equal(r.dropoff.name, 'Riverside Depot');
});
