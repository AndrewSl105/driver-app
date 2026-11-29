import type { OutboxState } from './sync';
import type { Assignment, PendingOp } from './types';

/** The outbox: the driver's queued writes, replayed on top of the server's list. Pure. */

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
export function shouldShowOfflineShade(s: Pick<OutboxState, 'offline' | 'failedSyncs' | 'outbox'>): boolean {
  return s.offline && (s.failedSyncs >= 2 || s.outbox.length > 0);
}

export function pendingCountFor(outbox: readonly PendingOp[], assignmentId: string): number {
  return outbox.filter((o) => o.assignmentId === assignmentId).length;
}
