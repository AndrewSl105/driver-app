import { classify, HttpError, toastLine, userMessage } from '../../../shared/api/errors';
import { isAssignment } from './guards';
import type { Assignment, PendingOp } from './types';
import type { AssignmentsAction } from './assignmentsReducer';

/**
 * Sends queued driver actions, oldest first. Pure (no React, no RN), so the node tests run it.
 *
 * What a failure does to the op that failed:
 *   offline · server (5xx) · rate_limited  → kept, stop here, the sync loop retries with backoff
 *   unauthorized (401)                      → kept, stop here: the session must be renewed first
 *   not_found (404)                         → the job is gone: drop all of its ops (job_removed)
 *   conflict (409) · validation · unknown   → dropped with the ops built on it (op_rejected), and the
 *                                             server's copy of the job applied. Never shown as done.
 */

export type FlushOutcome = 'done' | 'offline' | 'server' | 'unauthorized';

export interface FlushDeps {
  /** The latest outbox (React state through a ref in the app). */
  getOutbox: () => readonly PendingOp[];
  send: (op: PendingOp) => Promise<{ assignment: Assignment }>;
  dispatch: (action: AssignmentsAction) => void;
  /** The op on the wire (it can no longer be withdrawn, only compensated), or null. */
  onInFlight?: (opId: string | null) => void;
  onConfirmed?: () => void;
  /** Lets React commit between ops, so ops enqueued meanwhile become visible to getOutbox. */
  yieldToUi?: () => Promise<void>;
  now?: () => string;
  log?: (message: string) => void;
}

export async function flushOutbox(deps: FlushDeps): Promise<FlushOutcome> {
  const { getOutbox, send, dispatch, onInFlight, onConfirmed, yieldToUi, now = () => new Date().toISOString(), log } = deps;
  // getOutbox may lag behind dispatches until React re-renders, so remember what this pass already handled.
  const handled = new Set<string>();
  try {
    for (;;) {
      const op = getOutbox().find((o) => !handled.has(o.opId));
      if (!op) return 'done';
      handled.add(op.opId);
      onInFlight?.(op.opId);
      try {
        const { assignment } = await send(op);
        onConfirmed?.();
        dispatch({ type: 'op_confirmed', opId: op.opId, assignment });
      } catch (err) {
        const kind = classify(err);
        if (kind === 'offline') {
          dispatch({ type: 'network_failed' });
          return 'offline';
        }
        if (kind === 'server' || kind === 'rate_limited') {
          dispatch({ type: 'server_failed' });
          return 'server';
        }
        if (kind === 'unauthorized') return 'unauthorized';
        if (kind === 'not_found') {
          const dropped = getOutbox().filter((o) => o.assignmentId === op.assignmentId).length;
          log?.(`[outbox] ${op.assignmentId} is no longer on this driver's list: dropped ${dropped} queued update(s)`);
          dispatch({ type: 'job_removed', assignmentId: op.assignmentId, at: now() });
        } else {
          const body = err instanceof HttpError ? err.body : {};
          dispatch({
            type: 'op_rejected',
            opId: op.opId,
            assignment: isAssignment(body.assignment) ? body.assignment : undefined,
            message: toastLine(userMessage(kind, { reason: body.error })),
          });
        }
      }
      onInFlight?.(null);
      await yieldToUi?.();
    }
  } finally {
    onInFlight?.(null);
  }
}
