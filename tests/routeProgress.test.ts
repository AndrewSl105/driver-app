import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkpoints,
  lapLength,
  perimeter,
  PICKUP_FRACTION,
  pointAt,
  routeProgress,
  tripPunctuality,
  WAIT_BEFORE,
} from '../src/domain/routeProgress';
import { stopDelayMinutes } from '../src/domain/itinerary';
import { completionDelayMinutes, shownDelayMinutes } from '../src/domain/schedule';
import type { Assignment } from '../src/domain/types';

const T = (hhmm: string, day = '02') => `2026-12-${day}T${hhmm}:00+01:00`;
const at = (hhmm: string, day = '02') => Date.parse(T(hhmm, day));

function job(extra: Partial<Assignment> = {}): Assignment {
  return {
    id: 'a',
    driverId: 'drv-014',
    type: 'shuttle',
    client: 'Client',
    bus: { plate: 'ABC-123', seats: 49 },
    start: { time: T('15:30'), place: 'Northfield Plant, Gate 2' },
    end: { time: T('16:20'), place: 'Central Bus Station, Bay 4' },
    passengers: 50,
    itinerary: [
      { time: '15:30', stop: 'Northfield Plant' },
      { time: '15:45', stop: 'Market Square' },
      { time: '16:02', stop: 'Oak Street' },
      { time: '16:20', stop: 'Central Bus Station' },
    ],
    status: 'not_started',
    updatedAt: T('12:00'),
    version: 1,
    acknowledgedVersion: 1,
    changes: [],
    ...extra,
  };
}

const close = (a: number, b: number, msg?: string) => assert.ok(Math.abs(a - b) < 1e-6, `${msg ?? ''} ${a} ≈ ${b}`);

// ---------------------------------------------------------------- geometry

test('road geometry: perimeter, lap and points along a rounded rectangle', () => {
  const box = { w: 300, h: 200, r: 24 };
  close(perimeter(box), 2 * 252 + 2 * 152 + 2 * Math.PI * 24);
  close(lapLength(box), perimeter(box) * 0.94);
  assert.deepEqual(pointAt(0, box), { x: 24, y: 0, headingDeg: 0 });
  const right = pointAt(252 + (Math.PI * 24) / 2 + 10, box);
  close(right.x, 300);
  close(right.y, 34);
  close(right.headingDeg, 90);
  const wrapped = pointAt(perimeter(box) + 5, box);
  close(wrapped.x, 29, 'wraps around the loop');
});

// ---------------------------------------------------------------- checkpoints

test('checkpoints: start, pickup at 22 %, stops by planned time, drop-off at 100 %', () => {
  const cps = checkpoints(job());
  assert.deepEqual(
    cps.map((c) => c.kind),
    ['start', 'pickup', 'stop', 'stop', 'dropoff'],
  );
  assert.equal(cps[0].fraction, 0);
  assert.equal(cps[0].time, '15:10', 'start = pickup − 20 min, in the job time zone');
  assert.equal(cps[1].fraction, PICKUP_FRACTION);
  close(cps[2].fraction, 0.22 + 0.78 * (15 / 50));
  close(cps[3].fraction, 0.22 + 0.78 * (32 / 50));
  assert.equal(cps[4].fraction, 1);
});

test('checkpoints past midnight keep their order', () => {
  const night = job({
    start: { time: T('22:45'), place: 'Airport' },
    end: { time: T('00:40', '03'), place: 'Hotel' },
    itinerary: [
      { time: '22:45', stop: 'Airport' },
      { time: '23:50', stop: 'Rest stop' },
      { time: '00:40', stop: 'Hotel' },
    ],
  });
  const cps = checkpoints(night);
  assert.equal(cps[3].plannedMs, at('00:40', '03'));
  close(cps[2].fraction, 0.22 + 0.78 * (65 / 115));
  assert.equal(cps[3].fraction, 1);
});

// ---------------------------------------------------------------- progress by status

test('not started: nothing reached, bus at the start', () => {
  const p = routeProgress(job(), at('15:00'));
  assert.equal(p.reachedIndex, -1);
  assert.equal(p.targetFraction, 0);
  assert.deepEqual(p.punctuality, { kind: 'on_time' });
});

test('on the way: follows the clock toward the pickup', () => {
  const a = job({ status: 'on_the_way', statusHistory: [{ status: 'on_the_way', at: T('15:10') }] });
  const p = routeProgress(a, at('15:20'));
  assert.equal(p.reachedIndex, 0);
  assert.equal(p.nextIndex, 1);
  close(p.targetFraction, PICKUP_FRACTION * 0.5, 'half way through a 20-min leg');
});

test('on the way, late: the bus waits before the pickup and the job is late', () => {
  const a = job({ status: 'on_the_way', statusHistory: [{ status: 'on_the_way', at: T('15:10') }] });
  const p = routeProgress(a, at('15:40'));
  close(p.targetFraction, PICKUP_FRACTION * WAIT_BEFORE, 'clamped before the unchecked pickup');
  assert.deepEqual(p.punctuality, { kind: 'late', minutes: 10 });
});

test('arrived: parked at the pickup, boarding', () => {
  const a = job({
    status: 'arrived_at_pickup',
    statusHistory: [
      { status: 'on_the_way', at: T('15:10') },
      { status: 'arrived_at_pickup', at: T('15:28') },
    ],
  });
  const p = routeProgress(a, at('15:29'));
  assert.equal(p.reachedIndex, 1);
  assert.equal(p.boarding, true);
  assert.equal(p.targetFraction, PICKUP_FRACTION);
  assert.deepEqual(p.punctuality, { kind: 'on_time' });
});

test('in progress: reached = last stop checked in, never past the next unchecked one', () => {
  const a = job({ status: 'in_progress', statusHistory: [{ status: 'in_progress', at: T('15:31') }] });
  a.itinerary[0].passedAt = T('15:31');
  a.itinerary[1].passedAt = T('15:46');
  const cps = checkpoints(a);

  const mid = routeProgress(a, at('15:54'));
  assert.equal(mid.reachedIndex, 2);
  assert.equal(mid.nextIndex, 3);
  assert.ok(mid.targetFraction > cps[2].fraction && mid.targetFraction < cps[3].fraction);

  const overdue = routeProgress(a, at('16:30'));
  close(overdue.targetFraction, cps[2].fraction + WAIT_BEFORE * (cps[3].fraction - cps[2].fraction));
  assert.equal(overdue.punctuality.kind, 'late');
});

test('in progress with the pickup not ticked off: on time against the next stop, not late for the pickup', () => {
  const a = job({ status: 'in_progress', statusHistory: [{ status: 'in_progress', at: T('15:31') }] });
  const p = routeProgress(a, at('15:40'));
  assert.equal(p.reachedIndex, 1);
  assert.equal(p.nextIndex, 2);
  assert.deepEqual(p.punctuality, { kind: 'on_time' });
  assert.equal(a.itinerary[0].passedAt, undefined, 'the job itself is not modified');
});

test('completed: whole lap, punctuality from the completion time', () => {
  const a = job({
    status: 'completed',
    statusHistory: [{ status: 'completed', at: T('16:23') }],
  });
  const p = routeProgress(a, at('16:30'));
  assert.equal(p.completed, true);
  assert.equal(p.targetFraction, 1);
  assert.equal(p.nextIndex, null);
  assert.deepEqual(p.punctuality, { kind: 'late', minutes: 3 });
});

test('header punctuality: nothing before the trip, schedule while in progress, drop-off delay once done', () => {
  assert.equal(tripPunctuality(job({ status: 'on_the_way' }), at('15:00')), null);
  const running = job({ status: 'in_progress', statusHistory: [{ status: 'in_progress', at: T('15:31') }] });
  assert.deepEqual(tripPunctuality(running, at('15:40')), { kind: 'on_time' }, 'left the pickup 1 min after plan');
  assert.deepEqual(tripPunctuality(running, at('15:52')), { kind: 'late', minutes: 7 });
  const done = job({ status: 'completed', statusHistory: [{ status: 'completed', at: T('16:28') }] });
  assert.deepEqual(tripPunctuality(done, at('16:30')), { kind: 'late', minutes: 8 });
});

test('punctuality never says "N min early" for N > 15: that is a data or testing artefact, not information', () => {
  assert.equal(shownDelayMinutes(-15), -15);
  assert.equal(shownDelayMinutes(-16), null);
  assert.equal(shownDelayMinutes(25), 25, 'lateness is untouched');

  const startedAt = (hhmm: string) => job({ status: 'in_progress', statusHistory: [{ status: 'in_progress', at: T(hhmm) }] });
  assert.equal(tripPunctuality(startedAt('12:18'), at('12:20')), null, '192 min early shows nothing');
  assert.deepEqual(tripPunctuality(startedAt('15:15'), at('15:20')), { kind: 'early', minutes: 15 });
  assert.equal(tripPunctuality(startedAt('15:14'), at('15:20')), null);

  const checkedIn = (iso: string) =>
    job({ status: 'in_progress', itinerary: job().itinerary.map((s, i) => (i === 0 ? { ...s, passedAt: iso } : s)) });
  assert.equal(stopDelayMinutes(checkedIn(T('12:18')), 0), null);
  assert.equal(stopDelayMinutes(checkedIn(T('15:20')), 0), -10);

  const doneAt = (hhmm: string) => job({ status: 'completed', statusHistory: [{ status: 'completed', at: T(hhmm) }] });
  assert.deepEqual(tripPunctuality(doneAt('16:05'), at('16:30')), { kind: 'early', minutes: 15 });
  assert.equal(tripPunctuality(doneAt('16:04'), at('16:30')), null);
  assert.equal(completionDelayMinutes(doneAt('13:08')), null);
});
