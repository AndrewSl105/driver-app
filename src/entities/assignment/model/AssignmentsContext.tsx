import { MutationObserver, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, type Context, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { backoffMs, classify } from '../../../shared/api/errors';
import { SYNC_INTERVAL_MS } from '../../../shared/config/sync';
import { createStore, useStore, type Store } from '../../../shared/lib/store';
import { assignmentsApi as api } from '../api/assignmentsApi';
import { snapshotStorage } from '../api/snapshotStorage';
import { flushOutbox, type FlushOutcome } from './flushOutbox';
import { canCheckIn } from './itinerary';
import { applyOutbox } from './outbox';
import { advanceBlockedReason, canTransition, hasUnacknowledgedChange } from './status';
import {
  applySyncEvent,
  EMPTY_CACHE,
  hasCache as cacheExists,
  initialNotices,
  initialOutboxState,
  type OutboxState,
  type RemovedJob,
  type ServerCache,
  type SyncEvent,
  type SyncNotices,
} from './sync';
import type { Assignment, AssignmentStatus, PendingOp, ReportCode } from './types';

/*
 * SERVER STATE                                          CLIENT STATE
 *   useAssignments()        the list + queued writes      useSyncNotices()  toasts and "job was removed" notes
 *   useSyncStatus()         fetching, offline, retry      (debug switches live in shared/api/debugSwitches)
 *   useAssignmentActions()  writes (queued, then sent)
 *
 * The list is a TanStack Query (`assignmentsQueryKey`). The outbox is the app's own ordered queue on
 * top of it: TanStack mutations can't withdraw an op that is waiting for a retry (undo) or drop the
 * ops built on a rejected one, so the queue decides what goes out and each send runs as a mutation.
 */

/** Server data, with the driver's pending writes applied. */
export interface AssignmentsData {
  /** What the UI shows: the server's list with the queued actions replayed on top. */
  assignments: Assignment[];
  /** The list exactly as the server last confirmed it. */
  server: Assignment[];
  /** Driver actions not confirmed by the server yet, oldest first. */
  outbox: PendingOp[];
  /** The saved copy has been read from the phone (until then nothing is known). */
  hydrated: boolean;
  /** A confirmed copy of the schedule is on this phone (possibly empty): the list never needs a full-screen error. */
  hasCache: boolean;
}

/** How talking to the server is going. */
export interface SyncStatus extends Omit<OutboxState, 'outbox'> {
  /** A sync (flush + fetch) is running. */
  loading: boolean;
  /** When the list was last fetched (ISO), null if never. */
  lastSyncedAt: string | null;
  /** When the next automatic sync runs after a failure (epoch ms), for "Retrying in 12 s"; null when healthy. */
  nextRetryAt: number | null;
  refresh: () => Promise<void>;
  /** Debug "first launch": forget the saved schedule, keep the outbox. */
  forgetCache: () => void;
}

/** Writes. Each one shows at once (queued) and is sent in order when the network allows. */
export interface AssignmentActions {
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
}

/** Client state about the sync: what the UI still has to tell the driver. */
export interface SyncNoticesValue extends SyncNotices {
  dismissNotice: () => void;
}

export const assignmentsQueryKey = (driverId: string) => ['assignments', driverId] as const;

const DataContext = createContext<AssignmentsData | null>(null);
const StatusContext = createContext<SyncStatus | null>(null);
const ActionsContext = createContext<AssignmentActions | null>(null);
const NoticesContext = createContext<SyncNoticesValue | null>(null);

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

/** Keeps the latest value of a prop for async code, without re-creating callbacks. */
function useLatest<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}

export function AssignmentsProvider({ driverId, token, onUnauthorized, onAuthorized, paused = false, children }: Props) {
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => assignmentsQueryKey(driverId), [driverId]);
  // Server state not confirmed yet (the queue) and client state: one store each, per driver.
  const [outboxStore] = useState<Store<OutboxState>>(() => createStore(initialOutboxState));
  const [noticesStore] = useState<Store<SyncNotices>>(() => createStore(initialNotices));

  const tokenRef = useLatest(token);
  const pausedRef = useLatest(paused);
  const onUnauthorizedRef = useLatest(onUnauthorized);
  const onAuthorizedRef = useLatest(onAuthorized);

  const flushing = useRef(false);
  /** The op currently on the wire: it can no longer be withdrawn from the queue, only compensated. */
  const inFlight = useRef<string | null>(null);
  const confirmedCount = useRef(0);
  const failures = useRef(0);
  const [nextRetryAt, setNextRetryAt] = useState<number | null>(null);
  const writeChain = useRef<Promise<unknown>>(Promise.resolve());

  /** Applies one sync event and writes each part back to its owner: query cache, outbox store, notices store. */
  const handle = useCallback(
    (e: SyncEvent) => {
      const before = {
        server: queryClient.getQueryData<ServerCache>(queryKey) ?? EMPTY_CACHE,
        sync: outboxStore.get(),
        client: noticesStore.get(),
      };
      const after = applySyncEvent(before, e);
      if (after.server !== before.server) queryClient.setQueryData<ServerCache>(queryKey, after.server);
      outboxStore.set(after.sync);
      noticesStore.set(after.client);
    },
    [queryClient, queryKey, outboxStore, noticesStore],
  );

  // ---- hydrate from disk (same per-driver snapshot as before: no migration)
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    let cancelled = false;
    snapshotStorage.loadAssignments(driverId).then((snap) => {
      if (cancelled) return;
      const saved: ServerCache = { assignments: snap?.server ?? [], syncedAt: snap?.lastSyncedAt ?? null };
      // A list already in memory (the app was locked, not killed) is at least as new as the saved one.
      if (cacheExists(saved) && queryClient.getQueryData(queryKey) === undefined) {
        queryClient.setQueryData<ServerCache>(queryKey, saved, { updatedAt: 0 });
      }
      outboxStore.set((s) => ({ ...s, outbox: snap?.outbox ?? [] }));
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, [driverId, queryClient, queryKey, outboxStore]);

  // ---- one send = one TanStack mutation (no retry: the queue decides what happens after a failure)
  const sendOp = useCallback(
    (op: PendingOp) =>
      new MutationObserver<{ assignment: Assignment }, unknown, PendingOp>(queryClient, {
        mutationKey: [...queryKey, 'op', op.kind],
        mutationFn: (o) => send(tokenRef.current, o),
      }).mutate(op),
    [queryClient, queryKey, tokenRef],
  );

  // ---- send queued actions, oldest first; stop at the first failure that a retry could fix
  const flush = useCallback(async (): Promise<FlushOutcome> => {
    if (flushing.current) return 'done';
    flushing.current = true;
    try {
      const outcome = await flushOutbox({
        getOutbox: () => outboxStore.get().outbox,
        send: sendOp,
        dispatch: handle,
        onInFlight: (opId) => {
          inFlight.current = opId;
        },
        onConfirmed: () => {
          confirmedCount.current += 1;
        },
        yieldToUi: () => new Promise((r) => setTimeout(r, 0)),
        log: (m) => console.info(m),
      });
      if (outcome === 'unauthorized') onUnauthorizedRef.current();
      return outcome;
    } finally {
      flushing.current = false;
      inFlight.current = null;
    }
  }, [outboxStore, sendOp, handle, onUnauthorizedRef]);

  // ---- one sync = push local changes first (so the fetch already reflects them), then fetch the list
  const sync = useCallback(async (): Promise<ServerCache> => {
    const current = () => queryClient.getQueryData<ServerCache>(queryKey) ?? EMPTY_CACHE;
    const flushed = await flush();
    if (flushed === 'unauthorized') {
      handle({ type: 'fetch_discarded' });
      return current(); // paused until the driver signs in again; nothing is lost
    }
    const confirmedBefore = confirmedCount.current;
    let failure: unknown = null;
    try {
      const { assignments } = await api.listAssignments(tokenRef.current);
      if (confirmedCount.current !== confirmedBefore) {
        // An action was confirmed while this list was in flight, so the list may be older than
        // what we already have. Drop it; the next sync fetches a fresh one.
        handle({ type: 'fetch_discarded' });
      } else {
        // Jobs that left the list take their queued updates with them: log it.
        const ids = new Set(assignments.map((a) => a.id));
        const outbox = outboxStore.get().outbox;
        for (const gone of current().assignments.filter((a) => !ids.has(a.id))) {
          const n = outbox.filter((o) => o.assignmentId === gone.id).length;
          console.info(`[outbox] ${gone.id} is no longer on this driver's list${n ? `: dropped ${n} queued update(s)` : ''}`);
        }
        handle({ type: 'fetch_succeeded', assignments, at: new Date().toISOString() });
        onAuthorizedRef.current?.();
      }
    } catch (err) {
      const kind = classify(err);
      if (kind === 'unauthorized') {
        handle({ type: 'fetch_discarded' });
        onUnauthorizedRef.current();
        return current();
      }
      failure = err;
      if (kind === 'offline') {
        handle({ type: 'sync_failed' });
        handle({ type: 'network_failed' });
      } else {
        handle({ type: 'server_failed' });
      }
    }
    // A flush that stopped on a retryable failure counts as a failed sync too: back off 5 s → 15 s → 30 s → 60 s.
    if (failure !== null || flushed !== 'done') {
      failures.current += 1;
      setNextRetryAt(Date.now() + backoffMs(failures.current));
    } else {
      failures.current = 0;
      setNextRetryAt(null);
    }
    if (failure !== null) throw failure; // the query keeps the last good list
    return current();
  }, [queryClient, queryKey, flush, handle, outboxStore, tokenRef, onAuthorizedRef, onUnauthorizedRef]);

  // ---- the list: on start (and when a paused session resumes), every 15 s while healthy, with
  // backoff after a failure, and whenever the app returns to the foreground (see shared/api/queryClient)
  const query = useQuery({
    queryKey,
    queryFn: sync,
    enabled: hydrated && !paused,
    refetchInterval: () => (pausedRef.current ? false : failures.current > 0 ? backoffMs(failures.current) : SYNC_INTERVAL_MS),
  });
  const cache = query.data;

  const refresh = useCallback(async () => {
    if (pausedRef.current) return;
    await queryClient.refetchQueries({ queryKey, exact: true }, { cancelRefetch: false });
  }, [queryClient, queryKey, pausedRef]);

  // ---- persist every change (writes are chained so they can't land out of order)
  const outboxState = useStore(outboxStore);
  useEffect(() => {
    if (!hydrated) return;
    const snap = { server: cache?.assignments ?? [], outbox: outboxState.outbox, lastSyncedAt: cache?.syncedAt ?? null };
    writeChain.current = writeChain.current.then(() => snapshotStorage.saveAssignments(driverId, snap)).catch(() => {});
  }, [driverId, hydrated, cache, outboxState.outbox]);

  const server = cache?.assignments ?? EMPTY_CACHE.assignments;
  const assignments = useMemo(() => applyOutbox(server, outboxState.outbox), [server, outboxState.outbox]);
  const assignmentsRef = useLatest(assignments);

  // ---- writes
  const enqueue = useCallback(
    (op: PendingOp) => {
      handle({ type: 'enqueued', op });
      setTimeout(flush, 0);
    },
    [handle, flush],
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
    [enqueue, assignmentsRef],
  );

  const checkInStop = useCallback(
    (id: string, index: number) => {
      const current = assignmentsRef.current.find((a) => a.id === id);
      if (!current || !canCheckIn(current, index)) return;
      enqueue({ opId: newOpId(), kind: 'stop', assignmentId: id, index, at: new Date().toISOString() });
    },
    [enqueue, assignmentsRef],
  );

  const sendReport = useCallback(
    (id: string, code: ReportCode) => {
      if (!assignmentsRef.current.some((a) => a.id === id)) return null;
      const opId = newOpId();
      enqueue({ opId, kind: 'report', assignmentId: id, code, at: new Date().toISOString() });
      return opId;
    },
    [enqueue, assignmentsRef],
  );

  /** Withdraw a queued op if it hasn't gone out yet; true if it was withdrawn. */
  const withdraw = useCallback(
    (match: (o: PendingOp) => boolean): boolean => {
      const queued = outboxStore.get().outbox.find((o) => match(o) && o.opId !== inFlight.current);
      if (!queued) return false;
      handle({ type: 'dequeued', opId: queued.opId });
      return true;
    },
    [outboxStore, handle],
  );

  const undoCheckIn = useCallback(
    (id: string, index: number) => {
      if (withdraw((o) => o.kind === 'stop' && o.assignmentId === id && o.index === index)) return;
      const current = assignmentsRef.current.find((a) => a.id === id);
      if (!current?.itinerary[index]?.passedAt) return;
      enqueue({ opId: newOpId(), kind: 'unstop', assignmentId: id, index, at: new Date().toISOString() });
    },
    [withdraw, enqueue, assignmentsRef],
  );

  const cancelReport = useCallback(
    (id: string, reportId: string) => {
      if (withdraw((o) => o.kind === 'report' && o.opId === reportId)) return;
      enqueue({ opId: newOpId(), kind: 'cancel_report', assignmentId: id, reportId, at: new Date().toISOString() });
    },
    [withdraw, enqueue],
  );

  const acknowledge = useCallback(
    (id: string) => {
      const current = assignmentsRef.current.find((a) => a.id === id);
      if (!current || !hasUnacknowledgedChange(current)) return;
      enqueue({ opId: newOpId(), kind: 'ack', assignmentId: id, version: current.version, at: new Date().toISOString() });
    },
    [enqueue, assignmentsRef],
  );

  const forgetCache = useCallback(() => handle({ type: 'cache_forgotten' }), [handle]);
  const notices = useStore(noticesStore);
  const dismissNotice = useCallback(() => handle({ type: 'notice_dismissed' }), [handle]);

  const data = useMemo<AssignmentsData>(
    () => ({ assignments, server, outbox: outboxState.outbox, hydrated, hasCache: cacheExists(cache) }),
    [assignments, server, outboxState.outbox, hydrated, cache],
  );
  const status = useMemo<SyncStatus>(
    () => ({
      loading: query.isFetching,
      offline: outboxState.offline,
      serverTrouble: outboxState.serverTrouble,
      failedSyncs: outboxState.failedSyncs,
      lastSyncedAt: cache?.syncedAt ?? null,
      nextRetryAt,
      refresh,
      forgetCache,
    }),
    [query.isFetching, outboxState, cache, nextRetryAt, refresh, forgetCache],
  );
  const actions = useMemo<AssignmentActions>(
    () => ({ advanceStatus, acknowledge, checkInStop, undoCheckIn, sendReport, cancelReport }),
    [advanceStatus, acknowledge, checkInStop, undoCheckIn, sendReport, cancelReport],
  );
  const noticesValue = useMemo<SyncNoticesValue>(() => ({ ...notices, dismissNotice }), [notices, dismissNotice]);

  return (
    <DataContext.Provider value={data}>
      <StatusContext.Provider value={status}>
        <ActionsContext.Provider value={actions}>
          <NoticesContext.Provider value={noticesValue}>{children}</NoticesContext.Provider>
        </ActionsContext.Provider>
      </StatusContext.Provider>
    </DataContext.Provider>
  );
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

function useRequired<T>(ctx: Context<T | null>, name: string): T {
  const v = useContext(ctx);
  if (!v) throw new Error(`${name} must be used inside AssignmentsProvider`);
  return v;
}

/** Server state: the list (with queued writes applied) and the queue itself. */
export const useAssignments = (): AssignmentsData => useRequired(DataContext, 'useAssignments');
/** Server state: how syncing with dispatch is going. */
export const useSyncStatus = (): SyncStatus => useRequired(StatusContext, 'useSyncStatus');
/** Server state writes. */
export const useAssignmentActions = (): AssignmentActions => useRequired(ActionsContext, 'useAssignmentActions');
/** Client state: notices the UI still has to show. */
export const useSyncNotices = (): SyncNoticesValue => useRequired(NoticesContext, 'useSyncNotices');

export function useAssignment(id: string | undefined): Assignment | undefined {
  const { assignments } = useAssignments();
  return useMemo(() => assignments.find((a) => a.id === id), [assignments, id]);
}

export type { RemovedJob };
