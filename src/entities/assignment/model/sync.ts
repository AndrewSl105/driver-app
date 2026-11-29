import { dropFrom } from './outbox';
import type { Assignment, AssignmentType, PendingOp } from './types';

/**
 * Local-first sync model, split by owner. Each part lives in a different place in the app:
 *
 *   server  SERVER STATE, the last list the server confirmed    → TanStack Query cache (persisted per driver)
 *   sync    SERVER STATE, writes not confirmed yet + link health → the outbox store (persisted per driver)
 *   client  CLIENT STATE, what the UI still has to tell the driver → a client store (memory only)
 *
 * What the UI shows = `server` with the `sync.outbox` replayed on top (applyOutbox), so a tap shows
 * at once, survives a restart, and syncs when the network allows.
 *
 * One pure transition (`applySyncEvent`) keeps the three in step: a server reply often touches more
 * than one owner at once (a 409 drops queued ops, applies the server's copy of the job and raises a
 * notice). The provider writes each part back to its own owner. Pure, so the node tests run it.
 */

/** Server state: the job list as the server last confirmed it. The TanStack Query data. */
export interface ServerCache {
  assignments: Assignment[];
  /** When this list was fetched (ISO); null if it never was (nothing cached yet). */
  syncedAt: string | null;
}

/** Server state that is not confirmed yet: the driver's queued writes, and how the last requests went. */
export interface OutboxState {
  outbox: PendingOp[];
  /** Set when the last request failed for network reasons; cleared on the next success. */
  offline: boolean;
  /** Schedule fetches that failed for network reasons in a row (not flushes: one sync can do both). */
  failedSyncs: number;
  /** Dispatch answered, but with a server error (5xx, rate limit). Cleared on the next success. */
  serverTrouble: boolean;
}

/** A job that left this driver's list while the app was running (reassigned or removed by dispatch). */
export interface RemovedJob {
  /** When the app noticed (ISO). */
  at: string;
  start: string;
  client: string;
  type: AssignmentType;
  /** Queued driver updates for it that were dropped. */
  droppedOps: number;
}

/** Client state: things the UI still has to tell the driver. Never persisted, never sent anywhere. */
export interface SyncNotices {
  /** Server refused an action (e.g. dispatch already changed the job). Shown once. */
  notice: string | null;
  /** Jobs that disappeared from the list this session, by id: the job screen explains instead of going blank. */
  removed: Record<string, RemovedJob>;
}

export interface SyncModel {
  server: ServerCache;
  sync: OutboxState;
  client: SyncNotices;
}

export const EMPTY_CACHE: ServerCache = { assignments: [], syncedAt: null };
export const initialOutboxState: OutboxState = { outbox: [], offline: false, failedSyncs: 0, serverTrouble: false };
export const initialNotices: SyncNotices = { notice: null, removed: {} };
export const initialSyncModel: SyncModel = { server: EMPTY_CACHE, sync: initialOutboxState, client: initialNotices };

/** Something to have a saved copy of: a fetched list (even an empty one) or jobs from before. */
export const hasCache = (c: ServerCache | undefined): boolean => !!c && (c.syncedAt !== null || c.assignments.length > 0);

export type SyncEvent =
  | { type: 'fetch_succeeded'; assignments: Assignment[]; at: string }
  /** The fetch was dropped (a write was confirmed meanwhile, or the session expired): only clears the error flags. */
  | { type: 'fetch_discarded' }
  | { type: 'network_failed' }
  | { type: 'server_failed' }
  | { type: 'sync_failed' }
  /** A 404 on a job's update: dispatch took the job away. Its queued ops can never land. */
  | { type: 'job_removed'; assignmentId: string; at: string }
  /** Debug "first launch": forget the saved schedule. The outbox (the driver's work) is kept. */
  | { type: 'cache_forgotten' }
  | { type: 'enqueued'; op: PendingOp }
  /** An op withdrawn before it was sent (undo while still queued). */
  | { type: 'dequeued'; opId: string }
  | { type: 'op_confirmed'; opId: string; assignment: Assignment }
  | { type: 'op_rejected'; opId: string; assignment?: Assignment; message: string }
  | { type: 'notice_dismissed' };

const healthy = (s: OutboxState): OutboxState => ({ ...s, offline: false, serverTrouble: false, failedSyncs: 0 });

export function applySyncEvent(m: SyncModel, e: SyncEvent): SyncModel {
  const { server, sync, client } = m;
  switch (e.type) {
    case 'fetch_succeeded': {
      // Jobs that were on the list and are gone now: dispatch reassigned or removed them.
      const ids = new Set(e.assignments.map((a) => a.id));
      const gone = markRemoved(m, server.assignments.filter((a) => !ids.has(a.id)), e.at);
      return { ...gone, server: { assignments: e.assignments, syncedAt: e.at }, sync: healthy(gone.sync) };
    }
    case 'fetch_discarded':
      return { ...m, sync: { ...sync, offline: false, serverTrouble: false } };
    case 'network_failed':
      return { ...m, sync: { ...sync, offline: true, serverTrouble: false } };
    case 'server_failed':
      // We did reach dispatch, so we're not offline.
      return { ...m, sync: { ...sync, offline: false, serverTrouble: true } };
    case 'sync_failed':
      return { ...m, sync: { ...sync, failedSyncs: sync.failedSyncs + 1 } };
    case 'job_removed': {
      const next = markRemoved(m, server.assignments.filter((a) => a.id === e.assignmentId), e.at);
      // Even if the job was never in `server` (e.g. it was already dropped), its ops have to go.
      return {
        ...next,
        server: { ...next.server, assignments: next.server.assignments.filter((a) => a.id !== e.assignmentId) },
        sync: { ...next.sync, outbox: next.sync.outbox.filter((o) => o.assignmentId !== e.assignmentId) },
      };
    }
    case 'cache_forgotten':
      return { ...m, server: EMPTY_CACHE, client: { ...client, removed: {} } };
    case 'enqueued':
      return { ...m, sync: { ...sync, outbox: [...sync.outbox, e.op] } };
    case 'dequeued':
      return { ...m, sync: { ...sync, outbox: sync.outbox.filter((o) => o.opId !== e.opId) } };
    case 'op_confirmed':
      return {
        ...m,
        server: { ...server, assignments: upsert(server.assignments, e.assignment) },
        sync: healthy({ ...sync, outbox: sync.outbox.filter((o) => o.opId !== e.opId) }),
      };
    case 'op_rejected':
      return {
        server: e.assignment ? { ...server, assignments: upsert(server.assignments, e.assignment) } : server,
        // Drop the rejected op and anything queued after it for the same job: those were built on top of it.
        sync: { ...sync, outbox: dropFrom(sync.outbox, e.opId) },
        client: { ...client, notice: e.message },
      };
    case 'notice_dismissed':
      return client.notice === null ? m : { ...m, client: { ...client, notice: null } };
  }
}

/** Record jobs that left the list, and drop their queued ops (they would only come back as 404s). */
function markRemoved(m: SyncModel, gone: readonly Assignment[], at: string): SyncModel {
  if (gone.length === 0) return m;
  const removed = { ...m.client.removed };
  const goneIds = new Set(gone.map((a) => a.id));
  for (const a of gone) {
    removed[a.id] = {
      at,
      start: a.start.time,
      client: a.client,
      type: a.type,
      droppedOps: m.sync.outbox.filter((o) => o.assignmentId === a.id).length,
    };
  }
  return {
    ...m,
    sync: { ...m.sync, outbox: m.sync.outbox.filter((o) => !goneIds.has(o.assignmentId)) },
    client: { ...m.client, removed },
  };
}

function upsert(list: Assignment[], next: Assignment): Assignment[] {
  const i = list.findIndex((a) => a.id === next.id);
  if (i < 0) return [...list, next];
  const copy = list.slice();
  copy[i] = next;
  return copy;
}
