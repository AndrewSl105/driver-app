import type { Assignment, AssignmentType, PendingOp } from '../domain/types';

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

/**
 * Local-first model:
 *  - `server` is the last list confirmed by the server (cached on disk).
 *  - `outbox` holds driver actions not yet confirmed (also on disk).
 *  - What the UI shows = server state with the outbox replayed on top.
 * A status tap therefore shows instantly, survives a restart, and syncs when the network allows.
 */
export interface AssignmentsState {
  hydrated: boolean;
  server: Assignment[];
  outbox: PendingOp[];
  lastSyncedAt: string | null;
  loading: boolean;
  /** Set when the last request failed for network reasons; cleared on the next success. */
  offline: boolean;
  /** Server refused an action (e.g. dispatch already changed the job). Shown once. */
  notice: string | null;
  /** Schedule fetches that failed for network reasons in a row (not flushes: one sync can do both). */
  failedSyncs: number;
  /** Dispatch answered, but with a server error (5xx, rate limit). Cleared on the next success. */
  serverTrouble: boolean;
  /** Jobs that disappeared from the list this session, by id: the job screen explains instead of going blank. */
  removed: Record<string, RemovedJob>;
}

export const initialAssignmentsState: AssignmentsState = {
  hydrated: false,
  server: [],
  outbox: [],
  lastSyncedAt: null,
  loading: false,
  offline: false,
  notice: null,
  failedSyncs: 0,
  serverTrouble: false,
  removed: {},
};

export type AssignmentsAction =
  | { type: 'hydrated'; server: Assignment[]; outbox: PendingOp[]; lastSyncedAt: string | null }
  | { type: 'fetch_started' }
  | { type: 'fetch_succeeded'; assignments: Assignment[]; at: string }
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

export function assignmentsReducer(state: AssignmentsState, action: AssignmentsAction): AssignmentsState {
  switch (action.type) {
    case 'hydrated':
      return { ...state, hydrated: true, server: action.server, outbox: action.outbox, lastSyncedAt: action.lastSyncedAt };
    case 'fetch_started':
      return { ...state, loading: true };
    case 'fetch_succeeded': {
      // Jobs that were on the list and are gone now: dispatch reassigned or removed them.
      const ids = new Set(action.assignments.map((a) => a.id));
      const gone = state.server.filter((a) => !ids.has(a.id));
      return {
        ...markRemoved(state, gone, action.at),
        loading: false,
        offline: false,
        serverTrouble: false,
        failedSyncs: 0,
        server: action.assignments,
        lastSyncedAt: action.at,
      };
    }
    case 'fetch_discarded':
      return { ...state, loading: false, offline: false, serverTrouble: false };
    case 'network_failed':
      return { ...state, loading: false, offline: true, serverTrouble: false };
    case 'server_failed':
      // We did reach dispatch, so we're not offline.
      return { ...state, loading: false, offline: false, serverTrouble: true };
    case 'job_removed': {
      const gone = state.server.filter((a) => a.id === action.assignmentId);
      const next = markRemoved(state, gone, action.at);
      // Even if the job was never in `server` (e.g. it was already dropped), its ops have to go.
      return { ...next, server: next.server.filter((a) => a.id !== action.assignmentId), outbox: next.outbox.filter((o) => o.assignmentId !== action.assignmentId) };
    }
    case 'cache_forgotten':
      return { ...state, server: [], lastSyncedAt: null, removed: {} };
    case 'sync_failed':
      return { ...state, failedSyncs: state.failedSyncs + 1 };
    case 'enqueued':
      return { ...state, outbox: [...state.outbox, action.op] };
    case 'dequeued':
      return { ...state, outbox: state.outbox.filter((o) => o.opId !== action.opId) };
    case 'op_confirmed':
      return {
        ...state,
        offline: false,
        serverTrouble: false,
        failedSyncs: 0,
        outbox: state.outbox.filter((o) => o.opId !== action.opId),
        server: upsert(state.server, action.assignment),
      };
    case 'op_rejected':
      return {
        ...state,
        // Drop the rejected op and anything queued after it for the same job: those were built on top of it.
        outbox: dropFrom(state.outbox, action.opId),
        server: action.assignment ? upsert(state.server, action.assignment) : state.server,
        notice: action.message,
      };
    case 'notice_dismissed':
      return { ...state, notice: null };
  }
}

/** Record jobs that left the list, and drop their queued ops (they would only come back as 404s). */
function markRemoved(state: AssignmentsState, gone: readonly Assignment[], at: string): AssignmentsState {
  if (gone.length === 0) return state;
  const removed = { ...state.removed };
  const goneIds = new Set(gone.map((a) => a.id));
  for (const a of gone) {
    removed[a.id] = {
      at,
      start: a.start.time,
      client: a.client,
      type: a.type,
      droppedOps: state.outbox.filter((o) => o.assignmentId === a.id).length,
    };
  }
  return { ...state, removed, outbox: state.outbox.filter((o) => !goneIds.has(o.assignmentId)) };
}

function upsert(list: Assignment[], next: Assignment): Assignment[] {
  const i = list.findIndex((a) => a.id === next.id);
  if (i < 0) return [...list, next];
  const copy = list.slice();
  copy[i] = next;
  return copy;
}

/**
 * Drop the rejected op and the later ops for the same job that were built on top of it.
 * Problem reports never depend on job state, so a rejected status update must not swallow a
 * "breakdown" report queued after it.
 */
export function dropFrom(outbox: PendingOp[], opId: string): PendingOp[] {
  const rejected = outbox.find((o) => o.opId === opId);
  if (!rejected) return outbox;
  const idx = outbox.indexOf(rejected);
  return outbox.filter(
    (o, i) =>
      i < idx || o.assignmentId !== rejected.assignmentId || (i > idx && (o.kind === 'report' || o.kind === 'cancel_report')),
  );
}

/** Server state + pending local actions = what the driver sees. */
export function applyOutbox(server: readonly Assignment[], outbox: readonly PendingOp[]): Assignment[] {
  if (outbox.length === 0) return server as Assignment[];
  const byId = new Map(server.map((a) => [a.id, a]));
  for (const op of outbox) {
    const a = byId.get(op.assignmentId);
    if (!a) continue;
    byId.set(a.id, applyOp(a, op));
  }
  return server.map((a) => byId.get(a.id) ?? a);
}

function applyOp(a: Assignment, op: PendingOp): Assignment {
  switch (op.kind) {
    case 'status':
      return {
        ...a,
        status: op.to,
        statusHistory: [...(a.statusHistory ?? []), { status: op.to, at: op.at }],
        ...(op.boarded !== undefined ? { boarded: op.boarded } : {}),
      };
    case 'ack': {
      const acknowledgedVersion = Math.max(a.acknowledgedVersion, op.version);
      return { ...a, acknowledgedVersion, changes: acknowledgedVersion >= a.version ? [] : a.changes };
    }
    case 'stop': {
      if (!a.itinerary[op.index] || a.itinerary[op.index].passedAt) return a;
      const itinerary = a.itinerary.map((s, i) => (i === op.index ? { ...s, passedAt: op.at } : s));
      return { ...a, itinerary };
    }
    case 'report':
      if (a.reports?.some((r) => r.id === op.opId)) return a;
      return { ...a, reports: [...(a.reports ?? []), { id: op.opId, code: op.code, at: op.at }] };
    case 'unstop': {
      if (!a.itinerary[op.index]?.passedAt) return a;
      const itinerary = a.itinerary.map((s, i) => (i === op.index ? { ...s, passedAt: undefined } : s));
      return { ...a, itinerary };
    }
    case 'cancel_report':
      return { ...a, reports: (a.reports ?? []).filter((r) => r.id !== op.reportId) };
    default: {
      const never: never = op;
      return never;
    }
  }
}

/**
 * When the "No signal" shade shows. One failed sync is often a blip (a tunnel, a lift), so wait for
 * two in a row; but if the driver has just done something that is now stuck on the phone, say so at once.
 */
export function shouldShowOfflineShade(s: Pick<AssignmentsState, 'offline' | 'failedSyncs' | 'outbox'>): boolean {
  return s.offline && (s.failedSyncs >= 2 || s.outbox.length > 0);
}

export function pendingCountFor(outbox: readonly PendingOp[], assignmentId: string): number {
  return outbox.filter((o) => o.assignmentId === assignmentId).length;
}
