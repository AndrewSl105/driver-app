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
import { api, HttpError, isSimulatingOffline, NetworkError, setSimulateOffline } from '../data/api';
import { SYNC_INTERVAL_MS } from '../data/config';
import { storage } from '../data/storage';
import { canCheckIn } from '../domain/itinerary';
import { advanceBlockedReason, canTransition, hasUnacknowledgedChange } from '../domain/status';
import type { Assignment, AssignmentStatus, PendingOp, ReportCode, Session } from '../domain/types';
import { applyOutbox, assignmentsReducer, initialAssignmentsState, type AssignmentsState } from './assignmentsReducer';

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
  /** Debug: every non-debug request fails as if the phone had no signal. */
  simulateOffline: boolean;
  setSimulateOffline: (on: boolean) => void;
}

const AssignmentsContext = createContext<AssignmentsValue | null>(null);

const REJECTION_MESSAGE: Record<string, string> = {
  invalid_transition: 'Status was already changed elsewhere. Showing the latest from dispatch.',
  needs_ack: 'Dispatch changed this job before your update arrived. Confirm the change, then update the status again.',
  invalid_stop: 'A stop check-in could not be saved. Showing the latest from dispatch.',
};

let opCounter = 0;
const newOpId = () => `op-${Date.now().toString(36)}-${(opCounter++).toString(36)}`;

interface Props {
  session: Session;
  /** Called when the server no longer accepts the token. */
  onUnauthorized: () => void;
  children: ReactNode;
}

export function AssignmentsProvider({ session, onUnauthorized, children }: Props) {
  const [state, dispatch] = useReducer(assignmentsReducer, initialAssignmentsState);
  const driverId = session.driver.id;
  const token = session.token;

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
    storage.loadAssignments(driverId).then((snap) => {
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
    writeChain.current = writeChain.current.then(() => storage.saveAssignments(driverId, snap)).catch(() => {});
  }, [driverId, state.hydrated, state.server, state.outbox, state.lastSyncedAt]);

  const handleError = useCallback(
    (err: unknown): 'network' | 'auth' | 'other' => {
      if (err instanceof NetworkError) {
        dispatch({ type: 'network_failed' });
        return 'network';
      }
      if (err instanceof HttpError && err.status === 401) {
        onUnauthorized();
        return 'auth';
      }
      return 'other';
    },
    [onUnauthorized],
  );

  // ---- send queued actions, oldest first; stop at the first network failure and retry later
  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    // stateRef only updates after React re-renders, so remember what this pass already handled.
    const handled = new Set<string>();
    try {
      for (;;) {
        const op: PendingOp | undefined = stateRef.current.outbox.find((o) => !handled.has(o.opId));
        if (!op) break;
        handled.add(op.opId);
        inFlight.current = op.opId;
        try {
          const { assignment } = await send(token, op);
          confirmedCount.current += 1;
          dispatch({ type: 'op_confirmed', opId: op.opId, assignment });
        } catch (err) {
          const kind = handleError(err);
          if (kind !== 'other') return;
          const body = err instanceof HttpError ? err.body : {};
          dispatch({
            type: 'op_rejected',
            opId: op.opId,
            assignment: body.assignment,
            message: REJECTION_MESSAGE[body.error ?? ''] ?? 'An update could not be saved. Showing the latest from dispatch.',
          });
        }
        inFlight.current = null;
        // Give React a chance to commit, so ops enqueued meanwhile become visible in stateRef.
        await new Promise((r) => setTimeout(r, 0));
      }
    } finally {
      flushing.current = false;
      inFlight.current = null;
    }
  }, [token, handleError]);

  const refresh = useCallback(async () => {
    dispatch({ type: 'fetch_started' });
    await flush(); // push local changes first, so the fetch already reflects them
    const confirmedBefore = confirmedCount.current;
    try {
      const { assignments } = await api.listAssignments(token);
      if (confirmedCount.current !== confirmedBefore) {
        // An action was confirmed while this list was in flight, so the list may be older than
        // what we already have. Drop it; the next sync fetches a fresh one.
        dispatch({ type: 'fetch_discarded' });
        return;
      }
      dispatch({ type: 'fetch_succeeded', assignments, at: new Date().toISOString() });
    } catch (err) {
      if (err instanceof NetworkError) dispatch({ type: 'sync_failed' });
      if (handleError(err) === 'other') dispatch({ type: 'network_failed' });
    }
  }, [token, flush, handleError]);

  // ---- sync on start, on an interval, and whenever the app returns to the foreground
  useEffect(() => {
    if (!state.hydrated) return;
    refresh();
    const timer = setInterval(refresh, SYNC_INTERVAL_MS);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [state.hydrated, refresh]);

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
