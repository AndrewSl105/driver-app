import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { assignmentsApi as api } from '../api/assignmentsApi';
import { isSimulatingOffline, setSimulateOffline } from '../../../shared/api/debugSwitches';
import { SYNC_INTERVAL_MS } from '../../../shared/config/sync';
import { backoffMs, classify } from '../../../shared/api/errors';
import { snapshotStorage } from '../api/snapshotStorage';
import { canCheckIn } from './itinerary';
import { advanceBlockedReason, canTransition, hasUnacknowledgedChange } from './status';
import type { Assignment, AssignmentStatus, PendingOp, ReportCode } from './types';
import { applyOutbox, assignmentsReducer, initialAssignmentsState, type AssignmentsState } from './assignmentsReducer';
import { flushOutbox, type FlushOutcome } from './flushOutbox';

interface AssignmentsValue extends AssignmentsState {
  /** Server state with pending driver actions applied: what the UI shows. */
  assignments: Assignment[];
  refresh: () => Promise<void>;
  /** `boarded` is only used on the move to in_progress. */
  advanceStatus: (id: string, to: AssignmentStatus, extra?: { boarded?: number }) => void;
  acknowledge: (id: string) => void;
  checkInStop: (id: string, index: number) => void;
  /** Undo a check-in: drops it from the queue if it hasn't gone out, otherwise sends a compensating op. */
  undoCheckIn: (id: string, index: number) => void;
  /** Returns the report's id (the op id), so the UI can follow its delivery and undo it. */
  sendReport: (id: string, code: ReportCode) => string | null;
  /** Withdraw a report: dropped from the queue if still queued, otherwise "dispatch, ignore it". */
  cancelReport: (id: string, reportId: string) => void;
  dismissNotice: () => void;
  /** A confirmed copy of the schedule is on this phone (possibly empty): the list never needs a full-screen error. */
  hasCache: boolean;
  /** When the next automatic sync runs after a failure (epoch ms), for "Retrying in 12 s"; null when healthy. */
  nextRetryAt: number | null;
  /** Debug "first launch": forget the saved schedule, keep the outbox. */
  forgetCache: () => void;
  /** Debug: every non-debug request fails as if the phone had no signal. */
  simulateOffline: boolean;
  setSimulateOffline: (on: boolean) => void;
}

const AssignmentsContext = createContext<AssignmentsValue | null>(null);

/**
 * Also the idempotency key the server dedupes on. Time + counter orders ops from this launch; the
 * random part keeps two phones (or two launches in the same millisecond) from producing the same id,
 * which the server would read as a retry and silently drop.
 */
let opCounter = 0;
const newOpId = () => `op-${Date.now().toString(36)}-${(opCounter++).toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

interface Props {
  /** The signed-in driver: the outbox and cache are kept per driver. */
  driverId: string;
  token: string;
  /** Called when the server no longer accepts the token. The outbox stays on disk for the next sign-in. */
  onUnauthorized: () => void;
  /** The session expired: no requests until the driver signs in again (the outbox waits). */
  paused?: boolean;
  /** A sync went through: the server accepts this session. */
  onAuthorized?: () => void;
  children: ReactNode;
}

export function AssignmentsProvider({ driverId, token, onUnauthorized, onAuthorized, paused = false, children }: Props) {
  const [state, dispatch] = useReducer(assignmentsReducer, initialAssignmentsState);

  // Refs let the async sync loop read the latest state without re-creating callbacks.
  // Updated during commit, so an await of setTimeout(0) in the sync loop already sees it.
  const stateRef = useRef(state);
  useLayoutEffect(() => {
    stateRef.current = state;
  });
  const flushing = useRef(false);
  /** The op currently on the wire: it can no longer be withdrawn from the queue, only compensated. */
  const inFlight = useRef<string | null>(null);
  const confirmedCount = useRef(0);
  const writeChain = useRef<Promise<unknown>>(Promise.resolve());

  // ---- hydrate from disk
  useEffect(() => {
    let cancelled = false;
    snapshotStorage.loadAssignments(driverId).then((snap) => {
      if (cancelled) return;
      dispatch({
        type: 'hydrated',
        server: snap?.server ?? [],
        outbox: snap?.outbox ?? [],
        lastSyncedAt: snap?.lastSyncedAt ?? null,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [driverId]);

  // ---- persist every change (writes are chained so they can't land out of order)
  useEffect(() => {
    if (!state.hydrated) return;
    const snap = { server: state.server, outbox: state.outbox, lastSyncedAt: state.lastSyncedAt };
    writeChain.current = writeChain.current.then(() => snapshotStorage.saveAssignments(driverId, snap)).catch(() => {});
  }, [driverId, state.hydrated, state.server, state.outbox, state.lastSyncedAt]);

  // ---- send queued actions, oldest first; stop at the first failure that a retry could fix
  const flush = useCallback(async (): Promise<FlushOutcome> => {
    if (flushing.current) return 'done';
    flushing.current = true;
    try {
      const outcome = await flushOutbox({
        getOutbox: () => stateRef.current.outbox,
        send: (op) => send(token, op),
        dispatch,
        onInFlight: (opId) => {
          inFlight.current = opId;
        },
        onConfirmed: () => {
          confirmedCount.current += 1;
        },
        // Give React a chance to commit, so ops enqueued meanwhile become visible in stateRef.
        yieldToUi: () => new Promise((r) => setTimeout(r, 0)),
        log: (m) => console.info(m),
      });
      if (outcome === 'unauthorized') onUnauthorized();
      return outcome;
    } finally {
      flushing.current = false;
      inFlight.current = null;
    }
  }, [token, onUnauthorized]);

  // ---- sync: every 15 s while healthy; after a failure, back off 5 s → 15 s → 30 s → 60 s
  const failures = useRef(0);
  const [nextRetryAt, setNextRetryAt] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pausedRef = useRef(paused);
  useLayoutEffect(() => {
    pausedRef.current = paused;
  });
  const refreshRef = useRef<() => Promise<void>>(async () => {});
  const schedule = useCallback((ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = pausedRef.current ? null : setTimeout(() => refreshRef.current(), ms);
  }, []);

  const refresh = useCallback(async () => {
    if (pausedRef.current) return;
    dispatch({ type: 'fetch_started' });
    const flushed = await flush(); // push local changes first, so the fetch already reflects them
    if (flushed === 'unauthorized') {
      dispatch({ type: 'fetch_discarded' });
      return; // paused until the driver signs in again; nothing is lost
    }
    const confirmedBefore = confirmedCount.current;
    let failed = false;
    try {
      const { assignments } = await api.listAssignments(token);
      if (confirmedCount.current !== confirmedBefore) {
        // An action was confirmed while this list was in flight, so the list may be older than
        // what we already have. Drop it; the next sync fetches a fresh one.
        dispatch({ type: 'fetch_discarded' });
      } else {
        // Jobs that left the list take their queued updates with them (the reducer drops them): log it.
        const ids = new Set(assignments.map((a) => a.id));
        for (const gone of stateRef.current.server.filter((a) => !ids.has(a.id))) {
          const n = stateRef.current.outbox.filter((o) => o.assignmentId === gone.id).length;
          console.info(`[outbox] ${gone.id} is no longer on this driver's list${n ? `: dropped ${n} queued update(s)` : ''}`);
        }
        dispatch({ type: 'fetch_succeeded', assignments, at: new Date().toISOString() });
        onAuthorized?.();
      }
    } catch (err) {
      const kind = classify(err);
      if (kind === 'unauthorized') {
        dispatch({ type: 'fetch_discarded' });
        onUnauthorized();
        return;
      }
      failed = true;
      if (kind === 'offline') {
        dispatch({ type: 'sync_failed' });
        dispatch({ type: 'network_failed' });
      } else {
        dispatch({ type: 'server_failed' });
      }
    }
    // A flush that stopped on a retryable failure counts as a failed sync too.
    if (failed || flushed !== 'done') {
      failures.current += 1;
      const ms = backoffMs(failures.current);
      setNextRetryAt(Date.now() + ms);
      schedule(ms);
    } else {
      failures.current = 0;
      setNextRetryAt(null);
      schedule(SYNC_INTERVAL_MS);
    }
  }, [token, flush, onUnauthorized, onAuthorized, schedule]);
  useLayoutEffect(() => {
    refreshRef.current = refresh;
  });

  // ---- sync on start (and when a paused session resumes), on the schedule above, and whenever
  // the app returns to the foreground
  useEffect(() => {
    if (!state.hydrated || paused) return;
    refreshRef.current();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refreshRef.current());
    return () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      sub.remove();
    };
  }, [state.hydrated, paused]);

  const assignments = useMemo(() => applyOutbox(state.server, state.outbox), [state.server, state.outbox]);
  const assignmentsRef = useRef(assignments);
  useLayoutEffect(() => {
    assignmentsRef.current = assignments;
  });

  const enqueue = useCallback(
    (op: PendingOp) => {
      dispatch({ type: 'enqueued', op });
      setTimeout(flush, 0);
    },
    [flush],
  );

  const advanceStatus = useCallback(
    (id: string, to: AssignmentStatus, extra?: { boarded?: number }) => {
      const all = assignmentsRef.current;
      const current = all.find((a) => a.id === id);
      if (!current || !canTransition(current.status, to)) return; // double tap or stale screen
      // Re-checked here, not only in the UI: a dispatch change can land while a dialog is open.
      if (advanceBlockedReason(current, all) !== null) return;
      const boarded = to === 'in_progress' ? extra?.boarded : undefined;
      enqueue({
        opId: newOpId(),
        kind: 'status',
        assignmentId: id,
        from: current.status,
        to,
        at: new Date().toISOString(),
        ...(boarded !== undefined ? { boarded } : {}),
      });
    },
    [enqueue],
  );

  const checkInStop = useCallback(
    (id: string, index: number) => {
      const current = assignmentsRef.current.find((a) => a.id === id);
      if (!current || !canCheckIn(current, index)) return;
      enqueue({ opId: newOpId(), kind: 'stop', assignmentId: id, index, at: new Date().toISOString() });
    },
    [enqueue],
  );

  const sendReport = useCallback(
    (id: string, code: ReportCode) => {
      if (!assignmentsRef.current.some((a) => a.id === id)) return null;
      const opId = newOpId();
      enqueue({ opId, kind: 'report', assignmentId: id, code, at: new Date().toISOString() });
      return opId;
    },
    [enqueue],
  );

  /** Withdraw a queued op if it hasn't gone out yet; true if it was withdrawn. */
  const withdraw = useCallback((match: (o: PendingOp) => boolean): boolean => {
    const queued = stateRef.current.outbox.find((o) => match(o) && o.opId !== inFlight.current);
    if (!queued) return false;
    dispatch({ type: 'dequeued', opId: queued.opId });
    return true;
  }, []);

  const undoCheckIn = useCallback(
    (id: string, index: number) => {
      if (withdraw((o) => o.kind === 'stop' && o.assignmentId === id && o.index === index)) return;
      const current = assignmentsRef.current.find((a) => a.id === id);
      if (!current?.itinerary[index]?.passedAt) return;
      enqueue({ opId: newOpId(), kind: 'unstop', assignmentId: id, index, at: new Date().toISOString() });
    },
    [withdraw, enqueue],
  );

  const cancelReport = useCallback(
    (id: string, reportId: string) => {
      if (withdraw((o) => o.kind === 'report' && o.opId === reportId)) return;
      enqueue({ opId: newOpId(), kind: 'cancel_report', assignmentId: id, reportId, at: new Date().toISOString() });
    },
    [withdraw, enqueue],
  );

  const [simulateOffline, setSimulateOfflineState] = useState(isSimulatingOffline);
  const toggleOffline = useCallback(
    (on: boolean) => {
      setSimulateOffline(on);
      setSimulateOfflineState(on);
      // Going offline: the failed sync shows the banner at once. Back online: the outbox flushes now.
      refresh();
    },
    [refresh],
  );

  const acknowledge = useCallback(
    (id: string) => {
      const current = assignmentsRef.current.find((a) => a.id === id);
      if (!current || !hasUnacknowledgedChange(current)) return;
      enqueue({ opId: newOpId(), kind: 'ack', assignmentId: id, version: current.version, at: new Date().toISOString() });
    },
    [enqueue],
  );

  const dismissNotice = useCallback(() => dispatch({ type: 'notice_dismissed' }), []);
  const forgetCache = useCallback(() => dispatch({ type: 'cache_forgotten' }), []);
  const hasCache = state.lastSyncedAt !== null || state.server.length > 0;

  const value = useMemo<AssignmentsValue>(
    () => ({
      ...state,
      assignments,
      refresh,
      advanceStatus,
      acknowledge,
      checkInStop,
      undoCheckIn,
      sendReport,
      cancelReport,
      dismissNotice,
      hasCache,
      nextRetryAt,
      forgetCache,
      simulateOffline,
      setSimulateOffline: toggleOffline,
    }),
    [
      state,
      assignments,
      refresh,
      advanceStatus,
      acknowledge,
      checkInStop,
      undoCheckIn,
      sendReport,
      cancelReport,
      dismissNotice,
      hasCache,
      nextRetryAt,
      forgetCache,
      simulateOffline,
      toggleOffline,
    ],
  );

  return <AssignmentsContext.Provider value={value}>{children}</AssignmentsContext.Provider>;
}

/** Sends one queued op to the server. */
function send(token: string, op: PendingOp): Promise<{ assignment: Assignment }> {
  switch (op.kind) {
    case 'status':
      return api.updateStatus(token, op.assignmentId, {
        from: op.from,
        to: op.to,
        at: op.at,
        ...(op.boarded !== undefined ? { boarded: op.boarded } : {}),
      });
    case 'ack':
      return api.acknowledge(token, op.assignmentId, op.version);
    case 'stop':
      return api.checkInStop(token, op.assignmentId, op.index, op.at);
    case 'report':
      return api.report(token, op.assignmentId, { reportId: op.opId, code: op.code, at: op.at });
    case 'unstop':
      return api.undoStop(token, op.assignmentId, op.index, op.at);
    case 'cancel_report':
      return api.cancelReport(token, op.assignmentId, op.reportId, op.at);
    default: {
      const never: never = op;
      return never;
    }
  }
}

export function useAssignments(): AssignmentsValue {
  const ctx = useContext(AssignmentsContext);
  if (!ctx) throw new Error('useAssignments must be used inside AssignmentsProvider');
  return ctx;
}

export function useAssignment(id: string | undefined): Assignment | undefined {
  const { assignments } = useAssignments();
  return useMemo(() => assignments.find((a) => a.id === id), [assignments, id]);
}
