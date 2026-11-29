import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type Assignment, isAssignment, isPendingOp, parseAssignmentList, parseSnapshot, type PendingOp } from '../src/entities/assignment/core';
import { isSession } from '../src/entities/session/core';
import { initials } from '../src/shared/lib/names';
import { directionsUrl } from '../src/features/navigate/model/navigation';
import { telUrl } from '../src/shared/lib/phone';

const job = (extra: Record<string, unknown> = {}): Assignment =>
  ({
    id: 'a1',
    driverId: 'drv-014',
    type: 'shuttle',
    client: 'Client',
    bus: { plate: 'ABC-123', seats: 49 },
    start: { time: '2026-12-02T05:20:00+01:00', place: 'A' },
    end: { time: '2026-12-02T06:20:00+01:00', place: 'B' },
    passengers: 10,
    itinerary: [{ time: '05:20', stop: 'A' }],
    status: 'not_started',
    updatedAt: '2026-12-02T05:00:00+01:00',
    version: 1,
    acknowledgedVersion: 1,
    changes: [],
    ...extra,
  }) as Assignment;

const op: PendingOp = { opId: 'op-1', kind: 'stop', assignmentId: 'a1', index: 0, at: '2026-12-02T05:21:00+01:00' };

test('guards: a session needs a token, a driver id and a dispatch contact', () => {
  const ok = { token: 't', driver: { id: 'd', name: 'N' }, dispatch: { name: 'D', phone: '+49301' } };
  assert.ok(isSession(ok));
  assert.ok(!isSession({ ...ok, token: '' }));
  assert.ok(!isSession({ ...ok, driver: { name: 'N' } }));
  assert.ok(!isSession({ ...ok, dispatch: null }));
  assert.ok(!isSession(null));
  assert.ok(!isSession('token'));
});

test('guards: a job is accepted with or without its optional fields, refused when a required one is wrong', () => {
  assert.ok(isAssignment(job()));
  assert.ok(isAssignment(job({ reports: [{ id: 'r', code: 'traffic', at: 'x' }], statusHistory: [], notes: 'n', boarded: 3 })));
  assert.ok(!isAssignment(job({ status: 'teleported' })));
  assert.ok(!isAssignment(job({ itinerary: null })));
  assert.ok(!isAssignment(job({ start: { time: 5, place: 'A' } })));
  assert.ok(!isAssignment(job({ bus: undefined })));
  assert.ok(!isAssignment(job({ changes: [{ field: 'start.time' }] })));
  assert.ok(!isAssignment(job({ reports: [{ id: 'r', code: 'explosion', at: 'x' }] })));
  assert.ok(!isAssignment(job({ version: Number.NaN })));
});

test('guards: one bad job refuses the whole server list', () => {
  assert.equal(parseAssignmentList([job(), job({ id: 'a2' })]).length, 2);
  assert.throws(() => parseAssignmentList([job(), { id: 'a2' }]));
  assert.throws(() => parseAssignmentList({ assignments: [] }));
  assert.throws(() => parseAssignmentList(undefined));
});

test('guards: queued updates are checked per kind', () => {
  assert.ok(isPendingOp(op));
  assert.ok(isPendingOp({ opId: 'o', kind: 'status', assignmentId: 'a1', from: 'not_started', to: 'on_the_way', at: 'x' }));
  assert.ok(isPendingOp({ opId: 'o', kind: 'cancel_report', assignmentId: 'a1', reportId: 'r', at: 'x' }));
  assert.ok(!isPendingOp({ ...op, index: -1 }));
  assert.ok(!isPendingOp({ ...op, index: '0' }));
  assert.ok(!isPendingOp({ ...op, kind: 'delete_everything' }));
  assert.ok(!isPendingOp({ ...op, assignmentId: undefined }));
  assert.ok(!isPendingOp({ opId: 'o', kind: 'report', assignmentId: 'a1', code: 'nope', at: 'x' }));
});

test('guards: a damaged saved file never crashes the start and keeps the readable driver updates', () => {
  assert.equal(parseSnapshot(null), null);
  assert.equal(parseSnapshot('garbage'), null);
  assert.deepEqual(parseSnapshot({}), { server: [], outbox: [], lastSyncedAt: null });
  assert.deepEqual(parseSnapshot({ server: 'x', outbox: 7, lastSyncedAt: 3 }), { server: [], outbox: [], lastSyncedAt: null });

  const at = '2026-12-02T04:00:00.000Z';
  const intact = parseSnapshot({ server: [job()], outbox: [op], lastSyncedAt: at });
  assert.deepEqual(intact, { server: [job()], outbox: [op], lastSyncedAt: at });

  const damaged = parseSnapshot({ server: [job(), { id: 'broken' }], outbox: [op, { opId: 'x' }], lastSyncedAt: at });
  assert.equal(damaged?.server.length, 1);
  assert.deepEqual(damaged?.outbox, [op], 'the readable update is kept, the unreadable one dropped');
  assert.equal(damaged?.lastSyncedAt, null, 'a list that lost a job is not shown as the synced schedule');
});

test('tel links carry digits and one leading plus; anything else is refused, not cleaned up', () => {
  assert.equal(telUrl('+49 30 1234-5678'), 'tel:+493012345678');
  assert.equal(telUrl('030 123456'), 'tel:030123456');
  assert.equal(telUrl('+4930123,,*21*5550000#'), null);
  assert.equal(telUrl('+49 (30) 123.456'), 'tel:+4930123456');
  assert.equal(telUrl('*#06#'), null);
  assert.equal(telUrl(''), null);
  assert.equal(telUrl('tel:javascript'), null);
});

test('directions use coordinates only when they are real numbers in range', () => {
  assert.match(directionsUrl('google', 'Gate 2', { lat: 52.5, lng: 13.4 }), /destination=52\.5,13\.4&/);
  const bad = { lat: '0&x=1' as unknown as number, lng: 13.4 };
  assert.match(directionsUrl('google', 'Gate 2', bad), /destination=Gate%202&/);
  assert.match(directionsUrl('waze', 'Gate 2', { lat: 91, lng: 0 }), /\?q=Gate%202&/);
  assert.match(directionsUrl('apple', 'A&B', { lat: Number.NaN, lng: 0 }), /daddr=A%26B&/);
});

test('initials: first and last name, one name, no name', () => {
  assert.equal(initials('Test Driver'), 'TD');
  assert.equal(initials('  anna maria  schmidt '), 'AS');
  assert.equal(initials('Cher'), 'C');
  assert.equal(initials('   '), '?');
});
