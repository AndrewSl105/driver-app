import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HttpError, NetworkError } from '../src/shared/api/errors';
import { storageKeys } from '../src/shared/lib/storage/keys';
import { applySyncEvent, type Assignment, flushOutbox, initialNotices, initialOutboxState, type PendingOp, type SyncEvent, type SyncModel } from '../src/entities/assignment/core';

function job(id: string, extra: Partial<Assignment> = {}): Assignment {
  return {
    id,
    driverId: 'drv-014',
    type: 'shuttle',
    client: 'Northfield',
    bus: { plate: 'ABC-123', seats: 49 },
    start: { time: '2026-12-02T14:30:00+01:00', place: 'A' },
    end: { time: '2026-12-02T15:30:00+01:00', place: 'B' },
    passengers: 10,
    itinerary: [],
    status: 'not_started',
    updatedAt: '2026-12-02T08:00:00+01:00',
    version: 1,
    acknowledgedVersion: 1,
    changes: [],
    ...extra,
  };
}

const op = (opId: string, assignmentId: string): PendingOp => ({
  opId,
  kind: 'status',
  assignmentId,
  from: 'not_started',
  to: 'on_the_way',
  at: '2026-12-02T14:00:00+01:00',
});

/** A harness that behaves like the provider: dispatch applies the event, getOutbox reads the outbox store. */
function harness(init: SyncModel) {
  let state = init;
  const dispatch = (e: SyncEvent) => {
    state = applySyncEvent(state, e);
  };
  return { dispatch, get: () => state, getOutbox: () => state.sync.outbox };
}

/** What the provider starts from after reading the saved snapshot. */
const hydrated = (server: Assignment[], outbox: PendingOp[], syncedAt: string | null = '2026-12-02T05:12:00Z'): SyncModel => ({
  server: { assignments: server, syncedAt },
  sync: { ...initialOutboxState, outbox },
  client: initialNotices,
});

/** What the provider writes to disk on every change (see snapshotStorage.saveAssignments). */
const snapshotOf = (s: SyncModel) => JSON.stringify({ server: s.server.assignments, outbox: s.sync.outbox, lastSyncedAt: s.server.syncedAt });

test('outbox survives a 401 → re-login → flush, per driver', async () => {
  const disk = new Map<string, string>();
  const a = job('asg-1');
  const ops = [op('op-1', 'asg-1'), { ...op('op-2', 'asg-1'), from: 'on_the_way', to: 'arrived_at_pickup' } as PendingOp];

  // 1. Signed in as drv-014, two updates queued; the server says the session ended.
  const before = harness(hydrated([a], ops));
  const expired = await flushOutbox({
    getOutbox: before.getOutbox,
    dispatch: before.dispatch,
    send: async () => {
      throw new HttpError(401, { error: 'unauthorized' });
    },
  });
  assert.equal(expired, 'unauthorized');
  assert.deepEqual(before.get().sync.outbox.map((o) => o.opId), ['op-1', 'op-2'], 'a 401 keeps every queued update');
  assert.equal(before.get().client.notice, null, 'and never tells the driver an update failed');
  disk.set(storageKeys.assignments('drv-014'), snapshotOf(before.get()));

  // 2. Another driver signs in on the same phone meanwhile: they never see drv-014's updates.
  assert.equal(disk.get(storageKeys.assignments('drv-020')), undefined);
  assert.notEqual(storageKeys.assignments('drv-014'), storageKeys.assignments('drv-020'));

  // 3. drv-014 signs in again: a fresh provider hydrates from their key and flushes with the new token.
  const snap = JSON.parse(disk.get(storageKeys.assignments('drv-014'))!);
  const after = harness(hydrated(snap.server, snap.outbox, snap.lastSyncedAt));
  const sent: string[] = [];
  const done = await flushOutbox({
    getOutbox: after.getOutbox,
    dispatch: after.dispatch,
    send: async (o) => {
      sent.push(o.opId);
      return { assignment: { ...a, status: o.kind === 'status' ? o.to : a.status } };
    },
  });
  assert.equal(done, 'done');
  assert.deepEqual(sent, ['op-1', 'op-2'], 'sent in order, each once');
  assert.deepEqual(after.get().sync.outbox, []);
  assert.equal(after.get().server.assignments[0].status, 'arrived_at_pickup');
});

test('flush: offline and 5xx keep the op and stop; the next ops wait their turn', async () => {
  for (const [err, outcome] of [
    [new NetworkError(), 'offline'],
    [new HttpError(503, {}), 'server'],
    [new HttpError(429, { retryAfterSec: 30 }), 'server'],
  ] as const) {
    const h = harness(hydrated([job('asg-1')], [op('op-1', 'asg-1'), op('op-2', 'asg-1')]));
    let calls = 0;
    const r = await flushOutbox({
      getOutbox: h.getOutbox,
      dispatch: h.dispatch,
      send: async () => {
        calls += 1;
        throw err;
      },
    });
    assert.equal(r, outcome);
    assert.equal(calls, 1, 'stops at the first failure');
    assert.equal(h.get().sync.outbox.length, 2, 'nothing is dropped');
    assert.equal(h.get().sync.offline, outcome === 'offline');
    assert.equal(h.get().sync.serverTrouble, outcome === 'server');
  }
});

test('flush: a 409 drops the op, applies the server copy and says so in driver language', async () => {
  const server = job('asg-1', { status: 'arrived_at_pickup', version: 2 });
  const h = harness(hydrated([job('asg-1')], [op('op-1', 'asg-1')]));
  const r = await flushOutbox({
    getOutbox: h.getOutbox,
    dispatch: h.dispatch,
    send: async () => {
      throw new HttpError(409, { error: 'invalid_transition', assignment: server });
    },
  });
  assert.equal(r, 'done');
  assert.deepEqual(h.get().sync.outbox, []);
  assert.equal(h.get().server.assignments[0].status, 'arrived_at_pickup', 'the rejected tap is never shown as done');
  assert.equal(h.get().client.notice, 'Dispatch already updated this job. Showing the latest.');
});

test('reducer: a 404 on an open job drops all of its ops, keeps the others, and remembers the job', async () => {
  const logs: string[] = [];
  const h = harness(hydrated([job('asg-1'), job('asg-2')], [op('op-1', 'asg-1'), op('op-2', 'asg-2'), op('op-3', 'asg-1')]));
  const sent: string[] = [];
  const r = await flushOutbox({
    getOutbox: h.getOutbox,
    dispatch: h.dispatch,
    now: () => '2026-12-02T12:02:00Z',
    log: (m) => logs.push(m),
    send: async (o) => {
      sent.push(o.opId);
      if (o.assignmentId === 'asg-1') throw new HttpError(404, { error: 'not_found' });
      return { assignment: job('asg-2', { status: 'on_the_way' }) };
    },
  });
  assert.equal(r, 'done');
  assert.deepEqual(sent, ['op-1', 'op-2'], 'op-3 for the removed job is never sent');
  assert.deepEqual(h.get().sync.outbox, []);
  assert.deepEqual(h.get().server.assignments.map((a) => a.id), ['asg-2']);
  assert.equal(h.get().client.removed['asg-1']?.client, 'Northfield');
  assert.equal(h.get().client.removed['asg-1']?.droppedOps, 2);
  assert.equal(h.get().client.notice, null, 'explained on the job screen, not as a failed-update toast');
  assert.match(logs[0], /asg-1.*dropped 2/);
});

test('reducer: a job missing from the next fetch is remembered and its queued ops dropped', () => {
  let s = hydrated([job('asg-1'), job('asg-2')], [op('op-1', 'asg-1'), op('op-2', 'asg-2')]);
  s = applySyncEvent(s, { type: 'fetch_succeeded', assignments: [job('asg-2')], at: '2026-12-02T12:02:00Z' });
  assert.deepEqual(s.sync.outbox.map((o) => o.opId), ['op-2']);
  assert.deepEqual(Object.keys(s.client.removed), ['asg-1']);
  assert.equal(s.client.removed['asg-1'].at, '2026-12-02T12:02:00Z');
});

test('reducer: forgetting the cache (debug "first launch") keeps the outbox', () => {
  let s = hydrated([job('asg-1')], [op('op-1', 'asg-1')]);
  s = applySyncEvent(s, { type: 'cache_forgotten' });
  assert.deepEqual(s.server.assignments, []);
  assert.equal(s.server.syncedAt, null);
  assert.equal(s.sync.outbox.length, 1);
});

test('reducer: a server error is not "offline", and a success clears it', () => {
  let s = hydrated([job('asg-1')], []);
  s = applySyncEvent(s, { type: 'network_failed' });
  s = applySyncEvent(s, { type: 'server_failed' });
  assert.equal(s.sync.offline, false);
  assert.equal(s.sync.serverTrouble, true);
  s = applySyncEvent(s, { type: 'fetch_succeeded', assignments: [job('asg-1')], at: '2026-12-02T12:00:00Z' });
  assert.equal(s.sync.serverTrouble, false);
});

test('separation: an event only replaces the parts it owns (query cache, outbox store, client notices)', () => {
  const s = hydrated([job('asg-1')], [op('op-1', 'asg-1')]);
  const same = (a: SyncModel, b: SyncModel) => ({ server: a.server === b.server, sync: a.sync === b.sync, client: a.client === b.client });

  // Client-only: the provider must not write to the query cache or the outbox for these.
  assert.deepEqual(same(s, applySyncEvent(s, { type: 'notice_dismissed' })), { server: true, sync: true, client: true });
  const noticed = applySyncEvent(s, { type: 'op_rejected', opId: 'op-1', message: 'nope' });
  assert.deepEqual(same(noticed, applySyncEvent(noticed, { type: 'notice_dismissed' })), { server: true, sync: true, client: false });

  // Link health and the queue are not server data: the cached list stays the same object.
  assert.deepEqual(same(s, applySyncEvent(s, { type: 'network_failed' })), { server: true, sync: false, client: true });
  assert.deepEqual(same(s, applySyncEvent(s, { type: 'enqueued', op: op('op-2', 'asg-1') })), { server: true, sync: false, client: true });

  // A confirmed write updates the server copy and the queue, never the client state.
  const confirmed = applySyncEvent(s, { type: 'op_confirmed', opId: 'op-1', assignment: job('asg-1', { status: 'on_the_way' }) });
  assert.deepEqual(same(s, confirmed), { server: false, sync: false, client: true });
});
