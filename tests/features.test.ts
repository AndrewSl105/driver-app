import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advanceBlockedReason, applyOutbox, type Assignment, applySyncEvent, canCheckIn, completionDelayMinutes, dropFrom, formatClockAt, formatDurationCompact, formatPunctuality, initialSyncModel, nextStopIndex, type PendingOp, plannedStopTimes, scheduleStatus, shouldShowOfflineShade, splitPlace, stopDelayMinutes } from '../src/entities/assignment/core';
import { directionsUrl } from '../src/features/navigate/model/navigation';
import { formatPhone } from '../src/shared/lib/phone';

function job(extra: Partial<Assignment> = {}): Assignment {
  return {
    id: 'a',
    driverId: 'drv-014',
    type: 'shuttle',
    client: 'Client',
    bus: { plate: 'ABC-123', seats: 49 },
    start: { time: '2026-12-02T05:20:00+01:00', place: 'Central Bus Station, Bay 4' },
    end: { time: '2026-12-02T06:10:00+01:00', place: 'Northfield Plant' },
    passengers: 42,
    itinerary: [
      { time: '05:20', stop: 'Central Bus Station' },
      { time: '05:35', stop: 'Market Square' },
      { time: '06:10', stop: 'Northfield Plant' },
    ],
    status: 'in_progress',
    updatedAt: '2026-12-02T05:00:00+01:00',
    version: 1,
    acknowledgedVersion: 1,
    changes: [],
    ...extra,
  };
}

const at = (iso: string) => Date.parse(iso);

// ---------------------------------------------------------------- itinerary

test('planned stop times use the job offset and roll over midnight', () => {
  const night = job({
    start: { time: '2026-12-02T22:45:00+01:00', place: 'Airport' },
    end: { time: '2026-12-03T00:40:00+01:00', place: 'Hotel' },
    itinerary: [
      { time: '22:45', stop: 'Airport' },
      { time: '23:50', stop: 'Rest stop' },
      { time: '00:40', stop: 'Hotel' },
    ],
  });
  assert.deepEqual(plannedStopTimes(night), [
    at('2026-12-02T22:45:00+01:00'),
    at('2026-12-02T23:50:00+01:00'),
    at('2026-12-03T00:40:00+01:00'),
  ]);
});

test('stops are checked in order and only while in progress', () => {
  const a = job();
  assert.equal(nextStopIndex(a), 0);
  assert.ok(canCheckIn(a, 0));
  assert.ok(!canCheckIn(a, 1), 'no skipping');
  assert.ok(!canCheckIn({ ...a, status: 'arrived_at_pickup' }, 0), 'not before the trip starts');
});

test('delay at a passed stop and overall punctuality', () => {
  const a = job();
  a.itinerary[0].passedAt = '2026-12-02T05:21:00+01:00';
  a.itinerary[1].passedAt = '2026-12-02T05:42:00+01:00';
  assert.equal(stopDelayMinutes(a, 0), 1);
  assert.equal(stopDelayMinutes(a, 1), 7);
  assert.equal(stopDelayMinutes(a, 2), null);
  assert.deepEqual(scheduleStatus(a, at('2026-12-02T05:50:00+01:00')), { kind: 'late', minutes: 7 });
});

test('an overdue next stop counts as late even before checking in', () => {
  const a = job();
  a.itinerary[0].passedAt = '2026-12-02T05:20:00+01:00';
  assert.deepEqual(scheduleStatus(a, at('2026-12-02T05:30:00+01:00')), { kind: 'on_time' });
  assert.deepEqual(scheduleStatus(a, at('2026-12-02T05:47:00+01:00')), { kind: 'late', minutes: 12 });
  assert.equal(scheduleStatus(job(), at('2026-12-02T05:21:00+01:00')), null, 'nothing to say yet');
});

test('check-in times are shown in the job time zone', () => {
  assert.equal(formatClockAt('2026-12-02T04:42:00Z', 60), '05:42');
});

// ---------------------------------------------------------------- outbox

test('applyOutbox applies stop check-ins, reports and the boarded count', () => {
  const server = [job({ status: 'arrived_at_pickup' })];
  const outbox: PendingOp[] = [
    { opId: 'o1', kind: 'status', assignmentId: 'a', from: 'arrived_at_pickup', to: 'in_progress', at: 'T1', boarded: 40 },
    { opId: 'o2', kind: 'stop', assignmentId: 'a', index: 0, at: 'T2' },
    { opId: 'o3', kind: 'report', assignmentId: 'a', code: 'traffic', at: 'T3' },
  ];
  const [a] = applyOutbox(server, outbox);
  assert.equal(a.status, 'in_progress');
  assert.equal(a.boarded, 40);
  assert.equal(a.itinerary[0].passedAt, 'T2');
  assert.equal(a.itinerary[1].passedAt, undefined);
  assert.deepEqual(a.reports, [{ id: 'o3', code: 'traffic', at: 'T3' }]);
  assert.equal(server[0].itinerary[0].passedAt, undefined, 'server state is not mutated');
});

test('a report the server already has is not shown twice', () => {
  const server = [job({ reports: [{ id: 'o3', code: 'traffic', at: 'T3' }] })];
  const [a] = applyOutbox(server, [{ opId: 'o3', kind: 'report', assignmentId: 'a', code: 'traffic', at: 'T3' }]);
  assert.equal(a.reports?.length, 1);
});

test('a rejected status update drops later ops for the job, but never a report', () => {
  const outbox: PendingOp[] = [
    { opId: 's1', kind: 'status', assignmentId: 'a', from: 'arrived_at_pickup', to: 'in_progress', at: 'T1' },
    { opId: 'c1', kind: 'stop', assignmentId: 'a', index: 0, at: 'T2' },
    { opId: 'r1', kind: 'report', assignmentId: 'a', code: 'breakdown', at: 'T3' },
    { opId: 'x1', kind: 'stop', assignmentId: 'b', index: 0, at: 'T4' },
  ];
  assert.deepEqual(
    dropFrom(outbox, 's1').map((o) => o.opId),
    ['r1', 'x1'],
  );
});

test('a dispatcher change blocks starting the trip from the head-count dialog too', () => {
  const a = job({ status: 'arrived_at_pickup', version: 2, acknowledgedVersion: 1 });
  assert.equal(advanceBlockedReason(a, [a]), 'needs_ack');
});

// ---------------------------------------------------------------- navigation

test('directions prefer coordinates over the address', () => {
  const loc = { lat: 52.5, lng: 13.4 };
  assert.equal(directionsUrl('waze', 'Bay 4', loc), 'https://waze.com/ul?ll=52.5,13.4&navigate=yes');
  assert.match(directionsUrl('google', 'Bay 4', loc), /destination=52\.5,13\.4/);
  assert.match(directionsUrl('apple', 'Bay 4, Berlin'), /daddr=Bay%204%2C%20Berlin/);
});

// ---------------------------------------------------------------- offline shade

test('the offline shade waits for two failed syncs, unless an action is stuck', () => {
  let s = applySyncEvent(initialSyncModel, { type: 'network_failed' });
  s = applySyncEvent(s, { type: 'sync_failed' });
  assert.equal(shouldShowOfflineShade(s.sync), false, 'one blip is not enough');
  s = applySyncEvent(s, { type: 'sync_failed' });
  assert.equal(shouldShowOfflineShade(s.sync), true);
  s = applySyncEvent(s, { type: 'fetch_succeeded', assignments: [], at: 'T' });
  assert.equal(s.sync.failedSyncs, 0);
  assert.equal(shouldShowOfflineShade(s.sync), false);

  let t = applySyncEvent(initialSyncModel, { type: 'network_failed' });
  t = applySyncEvent(t, { type: 'enqueued', op: { opId: 'o', kind: 'stop', assignmentId: 'a', index: 0, at: 'T' } });
  assert.equal(shouldShowOfflineShade(t.sync), true, 'a tap while offline shows it at once');
});

// ---------------------------------------------------------------- completed jobs

test('completion delay compares the completed event with the planned drop-off', () => {
  const end = '2026-12-02T06:10:00+01:00';
  assert.equal(completionDelayMinutes({ end: { time: end, place: 'B' }, statusHistory: [] }), null);
  assert.equal(
    completionDelayMinutes({
      end: { time: end, place: 'B' },
      statusHistory: [
        { status: 'in_progress', at: '2026-12-02T04:20:00Z' },
        { status: 'completed', at: '2026-12-02T05:13:00Z' },
      ],
    }),
    3,
  );
});

// ---------------------------------------------------------------- day rollover and sanity

test('a pickup a little before start.time stays on the same day', () => {
  const a = job({
    start: { time: '2026-12-02T15:45:00+01:00', place: 'Plant' },
    end: { time: '2026-12-02T16:35:00+01:00', place: 'Station' },
    itinerary: [
      { time: '15:30', stop: 'Plant', passedAt: '2026-12-02T15:31:00+01:00' },
      { time: '16:15', stop: 'Market' },
      { time: '16:35', stop: 'Station' },
    ],
  });
  assert.equal(plannedStopTimes(a)[0], at('2026-12-02T15:30:00+01:00'), 'not tomorrow');
  assert.equal(stopDelayMinutes(a, 0), 1);
});

test('an absurd delay is treated as invalid, not shown', () => {
  const a = job();
  a.itinerary[0].passedAt = '2026-12-03T01:00:00+01:00'; // ~20 h after 05:20: a wrong day, not a delay
  assert.equal(stopDelayMinutes(a, 0), null);
  assert.equal(scheduleStatus(a, at('2026-12-03T01:10:00+01:00')), null);
});

test('a long delay reads in hours, not hundreds of minutes', () => {
  assert.equal(formatPunctuality({ kind: 'late', minutes: 7 }), '7 min late');
  assert.equal(formatPunctuality({ kind: 'late', minutes: 678 }), '11 h 18 min late');
  assert.equal(formatPunctuality({ kind: 'late', minutes: 120 }), '2 h late');
  assert.equal(formatPunctuality({ kind: 'early', minutes: 5 }), '5 min early');
});

// ---------------------------------------------------------------- phone

test('phone numbers are grouped for reading', () => {
  assert.equal(formatPhone('+493012345678'), '+49 30 1234 5678');
  assert.equal(formatPhone('+4930123456789'), '+49 301 2345 6789');
  assert.equal(formatPhone('+4915112345678'), '+49 151 1234 5678');
  assert.equal(formatPhone('0301234'), '0301234', 'not E.164: left alone');
});

// ---------------------------------------------------------------- undo

test('undo: a queued op is withdrawn; compensating ops undo a check-in or a report', () => {
  const stop: PendingOp = { opId: 's1', kind: 'stop', assignmentId: 'a', index: 0, at: 'T1' };
  let s = applySyncEvent(initialSyncModel, { type: 'enqueued', op: stop });
  s = applySyncEvent(s, { type: 'dequeued', opId: 's1' });
  assert.deepEqual(s.sync.outbox, []);

  const server = [job()];
  server[0].itinerary[0].passedAt = 'T1';
  server[0].reports = [{ id: 'r1', code: 'traffic', at: 'T2' }];
  const [a] = applyOutbox(server, [
    { opId: 'u1', kind: 'unstop', assignmentId: 'a', index: 0, at: 'T3' },
    { opId: 'c1', kind: 'cancel_report', assignmentId: 'a', reportId: 'r1', at: 'T4' },
  ]);
  assert.equal(a.itinerary[0].passedAt, undefined);
  assert.deepEqual(a.reports, []);
});

test('a rejected status update never swallows a queued report cancellation', () => {
  const outbox: PendingOp[] = [
    { opId: 's1', kind: 'status', assignmentId: 'a', from: 'in_progress', to: 'completed', at: 'T1' },
    { opId: 'c1', kind: 'cancel_report', assignmentId: 'a', reportId: 'r1', at: 'T2' },
  ];
  assert.deepEqual(dropFrom(outbox, 's1').map((o) => o.opId), ['c1']);
});

// ---------------------------------------------------------------- places on the list

test('a place splits into the name a driver recognises and its gate/bay detail', () => {
  assert.deepEqual(splitPlace('Northfield Plant · Gate 2'), { name: 'Northfield Plant', detail: 'Gate 2' });
  assert.deepEqual(splitPlace('Airport, Terminal 1, Coach Park C'), { name: 'Airport', detail: 'Terminal 1, Coach Park C' });
  assert.deepEqual(splitPlace('Hotel Bergblick'), { name: 'Hotel Bergblick', detail: null });
  assert.equal(formatDurationCompact(115), '1h 55m');
  assert.equal(formatDurationCompact(50), '50m');
  assert.equal(formatDurationCompact(120), '2h');
});
