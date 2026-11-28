import type { Assignment, PendingOp } from '../domain/types';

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
};

export type AssignmentsAction =
  | { type: 'hydrated'; server: Assignment[]; outbox: PendingOp[]; lastSyncedAt: string | null }
  | { type: 'fetch_started' }
  | { type: 'fetch_succeeded'; assignments: Assignment[]; at: string }
  | { type: 'fetch_discarded' }
  | { type: 'network_failed' }
  | { type: 'sync_failed' }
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
    case 'fetch_succeeded':
      return { ...state, loading: false, offline: false, failedSyncs: 0, server: action.assignments, lastSyncedAt: action.at };
    case 'fetch_discarded':
      return { ...state, loading: false, offline: false };
    case 'network_failed':
      return { ...state, loading: false, offline: true };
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
