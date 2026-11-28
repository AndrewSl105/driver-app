import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  connectionA11yLabel,
  connectionDetail,
  connectionState,
  formatSyncTime,
  LIVE_WINDOW_MS,
  SYNC_INTERVAL_MS,
} from '../src/domain/connection';

const NOW = Date.parse('2026-11-28T21:11:20Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();

test('live window is two poll intervals', () => {
  assert.equal(LIVE_WINDOW_MS, 2 * SYNC_INTERVAL_MS);
});

test('live: recent sync and an empty outbox', () => {
  assert.equal(connectionState({ offline: false, outboxLength: 0, lastSyncedAt: ago(5_000) }, NOW), 'live');
  assert.equal(connectionState({ offline: false, outboxLength: 0, lastSyncedAt: ago(LIVE_WINDOW_MS) }, NOW), 'live');
});

test('syncing: pending ops while online, never live even right after a sync', () => {
  assert.equal(connectionState({ offline: false, outboxLength: 2, lastSyncedAt: ago(0) }, NOW), 'syncing');
});

test('offline: the offline flag wins over pending ops and a fresh sync', () => {
  assert.equal(connectionState({ offline: true, outboxLength: 2, lastSyncedAt: ago(0) }, NOW), 'offline');
  assert.equal(connectionState({ offline: true, outboxLength: 0, lastSyncedAt: null }, NOW), 'offline');
});

test('stale: last sync older than the live window → syncing', () => {
  assert.equal(connectionState({ offline: false, outboxLength: 0, lastSyncedAt: ago(LIVE_WINDOW_MS + 1) }, NOW), 'syncing');
});

test('never synced yet → syncing', () => {
  assert.equal(connectionState({ offline: false, outboxLength: 0, lastSyncedAt: null }, NOW), 'syncing');
});

test('a11y labels', () => {
  assert.equal(connectionA11yLabel('live', 0), 'Connection: live');
  assert.equal(connectionA11yLabel('syncing', 2), 'Connection: syncing, 2 updates pending');
  assert.equal(connectionA11yLabel('syncing', 1), 'Connection: syncing, 1 update pending');
  assert.equal(connectionA11yLabel('offline', 3), 'Connection: offline');
});

test('toast detail carries the sync time', () => {
  const at = new Date(2026, 10, 28, 22, 11).toISOString(); // local 22:11
  assert.equal(formatSyncTime(at), '22:11');
  assert.equal(connectionDetail('live', { offline: false, outboxLength: 0, lastSyncedAt: at }), 'Connected · last sync 22:11 · 0 pending');
  assert.equal(connectionDetail('offline', { offline: true, outboxLength: 2, lastSyncedAt: at }), 'Offline · 2 updates saved on this phone');
  assert.equal(connectionDetail('offline', { offline: true, outboxLength: 1, lastSyncedAt: at }), 'Offline · 1 update saved on this phone');
  assert.equal(connectionDetail('syncing', { offline: false, outboxLength: 0, lastSyncedAt: null }), 'Syncing · not synced yet · 0 pending');
});
