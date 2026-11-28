import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advanceBlockedReason, canTransition, nextStatus, STATUS_FLOW } from '../src/domain/status';
import { endDayOffset, findCurrentJob, formatRelativeStart, groupByDay, parseWallClock } from '../src/domain/schedule';
import { validateIdentifier } from '../src/domain/identifier';
import { applyOutbox, assignmentsReducer, initialAssignmentsState } from '../src/state/assignmentsReducer';
import type { Assignment, PendingOp } from '../src/domain/types';

function job(id: string, start: string, end: string, extra: Partial<Assignment> = {}): Assignment {
  return {
    id,
    driverId: 'drv-014',
    type: 'shuttle',
    client: 'Client',
    bus: { plate: 'ABC-123', seats: 49 },
    start: { time: start, place: 'A' },
    end: { time: end, place: 'B' },
    passengers: 10,
    itinerary: [],
    status: 'not_started',
    updatedAt: start,
    version: 1,
    acknowledgedVersion: 1,
    changes: [],
    ...extra,
  };
}

const NOW = Date.parse('2026-12-02T04:00:00+01:00');

// ---------------------------------------------------------------- status machine

test('status moves strictly one step forward', () => {
  assert.equal(nextStatus('not_started'), 'on_the_way');
  assert.equal(nextStatus('in_progress'), 'completed');
  assert.equal(nextStatus('completed'), null);
  assert.ok(canTransition('on_the_way', 'arrived_at_pickup'));
  assert.ok(!canTransition('not_started', 'in_progress'), 'no skipping');
  assert.ok(!canTransition('in_progress', 'on_the_way'), 'no going back');
  assert.equal(STATUS_FLOW.length, 5);
});

test('an unacknowledged dispatch change blocks status updates', () => {
  const a = job('a', '2026-12-02T05:20:00+01:00', '2026-12-02T06:10:00+01:00', { version: 2, acknowledgedVersion: 1 });
  assert.equal(advanceBlockedReason(a, [a]), 'needs_ack');
});

test('cannot start a second job while one is underway', () => {
  const a = job('a', '2026-12-02T05:20:00+01:00', '2026-12-02T06:10:00+01:00', { status: 'in_progress' });
  const b = job('b', '2026-12-02T07:00:00+01:00', '2026-12-02T08:00:00+01:00');
  assert.equal(advanceBlockedReason(b, [a, b]), 'other_job_active');
  assert.equal(advanceBlockedReason(a, [a, b]), null);
});

// ---------------------------------------------------------------- schedule

test('wall-clock time comes from the string, not the device zone', () => {
  assert.deepEqual(parseWallClock('2026-12-02T05:20:00+01:00'), { date: '2026-12-02', time: '05:20', offsetMinutes: 60 });
});

test('groups by start day and sorts by start time', () => {
  const late = job('late', '2026-12-02T14:30:00+01:00', '2026-12-02T15:20:00+01:00');
  const early = job('early', '2026-12-02T05:20:00+01:00', '2026-12-02T06:10:00+01:00');
  const tomorrow = job('tmr', '2026-12-03T09:00:00+01:00', '2026-12-03T10:00:00+01:00');
  const sections = groupByDay([tomorrow, late, early], NOW);
  assert.deepEqual(sections.map((s) => s.title), ['Today', 'Tomorrow']);
  assert.deepEqual(sections[0].data.map((a) => a.id), ['early', 'late']);
});

test('a trip past midnight stays on the day it starts and is marked +1', () => {
  const night = job('night', '2026-12-02T22:45:00+01:00', '2026-12-03T00:40:00+01:00');
  const sections = groupByDay([night], NOW);
  assert.equal(sections[0].title, 'Today');
  assert.equal(endDayOffset(night), 1);
});

test('a job starting just after midnight belongs to the next day', () => {
  const j = job('j', '2026-12-03T00:15:00+01:00', '2026-12-03T00:55:00+01:00');
  assert.equal(groupByDay([j], NOW)[0].title, 'Tomorrow');
});

test('after midnight, yesterday’s unfinished trip is still listed; finished ones are not', () => {
  const after = Date.parse('2026-12-03T00:20:00+01:00');
  const open = job('open', '2026-12-02T22:45:00+01:00', '2026-12-03T00:40:00+01:00', { status: 'in_progress' });
  const done = job('done', '2026-12-02T05:20:00+01:00', '2026-12-02T06:10:00+01:00', { status: 'completed' });
  const sections = groupByDay([open, done], after);
  assert.equal(sections.length, 1);
  assert.equal(sections[0].title, 'Yesterday');
  assert.deepEqual(sections[0].data.map((a) => a.id), ['open']);
});

test('day is decided in the operator offset, not UTC', () => {
  // 00:30 CET on Dec 3 is still Dec 2 in UTC.
  const j = job('j', '2026-12-03T00:30:00+01:00', '2026-12-03T01:00:00+01:00');
  const now = Date.parse('2026-12-02T23:50:00+01:00');
  assert.equal(groupByDay([j], now)[0].title, 'Tomorrow');
});

test('no assignments -> no sections', () => {
  assert.deepEqual(groupByDay([], NOW), []);
});

test('current job prefers the one underway over the next not started', () => {
  const a = job('a', '2026-12-02T05:20:00+01:00', '2026-12-02T06:10:00+01:00', { status: 'completed' });
  const b = job('b', '2026-12-02T07:00:00+01:00', '2026-12-02T08:00:00+01:00', { status: 'on_the_way' });
  const c = job('c', '2026-12-02T06:30:00+01:00', '2026-12-02T06:50:00+01:00');
  assert.equal(findCurrentJob([a, b, c])?.id, 'b');
  assert.equal(findCurrentJob([a, c])?.id, 'c');
});

test('relative start labels', () => {
  assert.equal(formatRelativeStart('2026-12-02T05:20:00+01:00', NOW), 'in 1 h 20 min');
  assert.equal(formatRelativeStart('2026-12-02T03:55:00+01:00', NOW), '5 min ago');
});

// ---------------------------------------------------------------- login

test('login identifier accepts email or phone', () => {
  assert.equal(validateIdentifier('driver@49x.test'), null);
  assert.equal(validateIdentifier('+49 151 1234-5678'), null);
  assert.notEqual(validateIdentifier('driver@'), null);
  assert.notEqual(validateIdentifier('123'), null);
  assert.notEqual(validateIdentifier('  '), null);
});

// ---------------------------------------------------------------- outbox

const base = job('a', '2026-12-02T05:20:00+01:00', '2026-12-02T06:10:00+01:00', {
  version: 2,
  acknowledgedVersion: 1,
  changes: [{ field: 'start.place', from: 'Bay 4', to: 'Bay 7' }],
});
const statusOp: PendingOp = { opId: 'o1', kind: 'status', assignmentId: 'a', from: 'not_started', to: 'on_the_way', at: 'x' };
const ackOp: PendingOp = { opId: 'o0', kind: 'ack', assignmentId: 'a', version: 2, at: 'x' };

test('pending actions are replayed on top of server data', () => {
  const [shown] = applyOutbox([base], [ackOp, statusOp]);
  assert.equal(shown.status, 'on_the_way');
  assert.equal(shown.acknowledgedVersion, 2);
  assert.deepEqual(shown.changes, []);
  assert.equal(base.status, 'not_started', 'server copy untouched');
});

test('confirmed op leaves the outbox and updates server state', () => {
  let s = assignmentsReducer(initialAssignmentsState, { type: 'hydrated', server: [base], outbox: [], lastSyncedAt: null });
  s = assignmentsReducer(s, { type: 'enqueued', op: statusOp });
  assert.equal(s.outbox.length, 1);
  s = assignmentsReducer(s, { type: 'op_confirmed', opId: 'o1', assignment: { ...base, status: 'on_the_way' } });
  assert.equal(s.outbox.length, 0);
  assert.equal(s.server[0].status, 'on_the_way');
});

test('a rejected op also drops later ops for the same job', () => {
  const next: PendingOp = { opId: 'o2', kind: 'status', assignmentId: 'a', from: 'on_the_way', to: 'arrived_at_pickup', at: 'x' };
  const other: PendingOp = { opId: 'o3', kind: 'ack', assignmentId: 'b', version: 2, at: 'x' };
  let s = assignmentsReducer(initialAssignmentsState, { type: 'hydrated', server: [base], outbox: [statusOp, next, other], lastSyncedAt: null });
  s = assignmentsReducer(s, { type: 'op_rejected', opId: 'o1', message: 'nope' });
  assert.deepEqual(s.outbox.map((o) => o.opId), ['o3']);
  assert.equal(s.notice, 'nope');
});

test('network failure keeps the outbox', () => {
  let s = assignmentsReducer(initialAssignmentsState, { type: 'hydrated', server: [base], outbox: [statusOp], lastSyncedAt: null });
  s = assignmentsReducer(s, { type: 'network_failed' });
  assert.equal(s.offline, true);
  assert.equal(s.outbox.length, 1);
});
