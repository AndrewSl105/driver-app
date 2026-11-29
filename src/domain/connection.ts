/**
 * The header's connection pill. The app POLLS dispatch (it has no push channel), so "live" means
 * "connected and synced recently", not a real-time stream.
 * Pure: no React Native imports, so the node tests can load it.
 */

/** How often the app polls dispatch. Re-exported from data/config, which the sync loop reads. */
export const SYNC_INTERVAL_MS = 15_000;

/** A sync newer than this (two polls) still counts as live, so one slow poll doesn't flicker the pill. */
export const LIVE_WINDOW_MS = 2 * SYNC_INTERVAL_MS;

export type ConnectionState = 'live' | 'syncing' | 'offline';

export interface ConnectionInput {
  offline: boolean;
  outboxLength: number;
  lastSyncedAt: string | null;
  /** Dispatch answered with a server error: reachable, but not synced. */
  serverTrouble?: boolean;
}

export function connectionState({ offline, outboxLength, lastSyncedAt, serverTrouble }: ConnectionInput, nowMs: number): ConnectionState {
  if (offline) return 'offline';
  if (serverTrouble) return 'syncing';
  if (outboxLength > 0) return 'syncing';
  if (!lastSyncedAt) return 'syncing';
  const at = Date.parse(lastSyncedAt);
  if (!Number.isFinite(at) || nowMs - at > LIVE_WINDOW_MS) return 'syncing';
  return 'live';
}

const updates = (n: number) => `${n} update${n === 1 ? '' : 's'}`;

/** Local wall-clock "hh:mm" of the last sync. */
export function formatSyncTime(iso: string): string {
  const t = new Date(iso);
  return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
}

export const CONNECTION_LABEL: Record<ConnectionState, string> = { live: 'Live', syncing: 'Syncing', offline: 'Offline' };

/** Screen-reader label for the pill. */
export function connectionA11yLabel(state: ConnectionState, outboxLength: number): string {
  if (state === 'live') return 'Connection: live';
  if (state === 'offline') return 'Connection: offline';
  return outboxLength > 0 ? `Connection: syncing, ${updates(outboxLength)} pending` : 'Connection: syncing';
}

/** The toast shown when the pill is tapped. It's the only place the sync time appears. */
export function connectionDetail(state: ConnectionState, { outboxLength, lastSyncedAt }: ConnectionInput): string {
  const last = lastSyncedAt ? `last sync ${formatSyncTime(lastSyncedAt)}` : 'not synced yet';
  if (state === 'offline') {
    return outboxLength > 0 ? `Offline · ${updates(outboxLength)} saved on this phone` : 'Offline · showing saved schedule';
  }
  if (state === 'live') return `Connected · ${last} · ${outboxLength} pending`;
  return `Syncing · ${last} · ${outboxLength} pending`;
}
