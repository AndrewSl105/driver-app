import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectionState } from '../src/domain/connection';
import { daySummary, daySummaryLine, formatMmSs, jobPhrase, retryCountdown, tryAgainIn } from '../src/domain/stateCopy';
import type { Assignment } from '../src/domain/types';

function done(id: string, passengers: number, completedAt: string, boarded?: number): Assignment {
  return {
    id,
    driverId: 'drv-014',
    type: 'shuttle',
    client: 'Client',
    bus: { plate: 'ABC-123', seats: 57 },
    start: { time: '2026-12-02T05:20:00+01:00', place: 'A' },
    end: { time: '2026-12-02T06:05:00+01:00', place: 'B' },
    passengers,
    itinerary: [],
    status: 'completed',
    updatedAt: completedAt,
    version: 1,
    acknowledgedVersion: 1,
    changes: [],
    statusHistory: [{ status: 'completed', at: completedAt }],
    ...(boarded !== undefined ? { boarded } : {}),
  };
}

test('all done today: trips, passengers (boarded wins), on time', () => {
  const jobs = [done('a', 50, '2026-12-02T06:05:00+01:00', 48), done('b', 49, '2026-12-02T06:06:00+01:00'), done('c', 50, '2026-12-02T06:00:00+01:00')];
  assert.deepEqual(daySummary(jobs), { trips: 3, passengers: 147, late: 0 });
  assert.equal(daySummaryLine(daySummary(jobs)), '3 trips · 147 passengers · on time.');
  const late = [...jobs.slice(0, 2), done('c', 50, '2026-12-02T06:30:00+01:00')];
  assert.equal(daySummaryLine(daySummary(late)), '3 trips · 147 passengers · 2 on time, 1 late.');
  assert.equal(daySummaryLine({ trips: 1, passengers: 1, late: 0 }), '1 trip · 1 passenger · on time.');
});

test('countdown copy', () => {
  assert.equal(formatMmSs(299), '4:59');
  assert.equal(formatMmSs(0), '0:00');
  assert.equal(tryAgainIn(299), 'Try again in 4:59');
  assert.equal(retryCountdown(12), 'Retrying in 12 s…');
});

test('a removed job is named by its time, client and kind', () => {
  assert.equal(jobPhrase({ start: '2026-12-02T14:30:00+01:00', client: 'Northfield', type: 'shuttle' }), 'the 14:30 Northfield shuttle');
});

test('pill: a server error reads as Syncing, never Live', () => {
  const now = Date.parse('2026-12-02T12:00:10Z');
  const base = { offline: false, outboxLength: 0, lastSyncedAt: '2026-12-02T12:00:00Z' };
  assert.equal(connectionState(base, now), 'live');
  assert.equal(connectionState({ ...base, serverTrouble: true }, now), 'syncing');
  assert.equal(connectionState({ ...base, offline: true, serverTrouble: true }, now), 'offline');
});
