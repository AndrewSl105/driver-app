import { updatesCount } from '../../../shared/api/errors';
import { SYNC_INTERVAL_MS } from '../../../shared/config/sync';
import { t } from '../i18n';

export { SYNC_INTERVAL_MS };

/**
 * The header's connection pill. The app POLLS dispatch (it has no push channel), so "live" means
 * "connected and synced recently", not a real-time stream.
 * Pure: no React Native imports, so the node tests can load it.
 */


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

/** Local wall-clock "hh:mm" of the last sync. */
export function formatSyncTime(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const CONNECTION_LABEL: Record<ConnectionState, string> = {
  live: t('connection.label.live'),
  syncing: t('connection.label.syncing'),
  offline: t('connection.label.offline'),
};

/** Screen-reader label for the pill. */
export function connectionA11yLabel(state: ConnectionState, outboxLength: number): string {
  if (state === 'live') return t('connection.a11y.live');
  if (state === 'offline') return t('connection.a11y.offline');
  return outboxLength > 0
    ? t('connection.a11y.syncingPending', { updates: updatesCount(outboxLength) })
    : t('connection.a11y.syncing');
}

/** The toast shown when the pill is tapped. It's the only place the sync time appears. */
export function connectionDetail(state: ConnectionState, { outboxLength, lastSyncedAt }: ConnectionInput): string {
  const last = lastSyncedAt ? t('connection.lastSync', { time: formatSyncTime(lastSyncedAt) }) : t('connection.notSynced');
  if (state === 'offline') {
    return outboxLength > 0
      ? t('connection.offlineSaved', { updates: updatesCount(outboxLength) })
      : t('connection.offlineShowing');
  }
  if (state === 'live') return t('connection.liveDetail', { last, n: outboxLength });
  return t('connection.syncingDetail', { last, n: outboxLength });
}
