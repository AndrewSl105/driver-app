import type { Assignment, AssignmentStatus, ReportCode, Session } from '../domain/types';
import { API_URL, REQUEST_TIMEOUT_MS } from './config';
import { HttpError, NetworkError, type HttpErrorBody } from './errors';

export { HttpError, NetworkError } from './errors';

/**
 * Debug switch: when on, every request fails like a dead connection, so the offline queue can be
 * shown without touching the phone's network settings. Debug endpoints bypass it, the same way the
 * mock server's MOCK_FAIL_RATE does, so dispatch can still "change" a job while the driver is offline.
 */
let simulateOffline = false;
export const setSimulateOffline = (on: boolean) => {
  simulateOffline = on;
};
export const isSimulatingOffline = () => simulateOffline;

/**
 * Debug switch: hold the NEXT request this long before it goes out. Outside the request timeout, so
 * a slow first load shows the skeleton and "Taking longer than usual…" instead of timing out.
 */
let slowNextMs = 0;
export const slowDownNextRequest = (ms: number) => {
  slowNextMs = ms;
};

async function request<T>(
  path: string,
  init: { method?: string; body?: unknown; token?: string; bypassOffline?: boolean } = {},
): Promise<T> {
  if (simulateOffline && !init.bypassOffline) throw new NetworkError('simulated offline');
  if (slowNextMs > 0 && !init.bypassOffline) {
    const ms = slowNextMs;
    slowNextMs = 0;
    await new Promise((r) => setTimeout(r, ms));
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: controller.signal,
    });
  } catch (err) {
    throw new NetworkError(err);
  } finally {
    clearTimeout(timer);
  }

  let data: unknown;
  try {
    const text = await res.text();
    data = text ? JSON.parse(text) : {};
  } catch {
    // A body we can't read (an HTML error page from a proxy, a cut-off reply). Keep the status for
    // classify(); a "successful" reply we can't read counts as a server problem.
    throw new HttpError(res.ok ? 502 : res.status, { error: 'unreadable_response' });
  }
  if (!res.ok) throw new HttpError(res.status, (data ?? {}) as HttpErrorBody);
  return data as T;
}

export const api = {
  login: (identifier: string, password: string) =>
    request<Session>('/auth/login', { method: 'POST', body: { identifier, password } }),

  listAssignments: (token: string) =>
    request<{ assignments: Assignment[]; serverTime: string }>('/assignments', { token }),

  updateStatus: (
    token: string,
    id: string,
    body: { from: AssignmentStatus; to: AssignmentStatus; at: string; boarded?: number },
  ) =>
    request<{ assignment: Assignment }>(`/assignments/${encodeURIComponent(id)}/status`, { method: 'POST', body, token }),

  acknowledge: (token: string, id: string, version: number) =>
    request<{ assignment: Assignment }>(`/assignments/${encodeURIComponent(id)}/ack`, {
      method: 'POST',
      body: { version },
      token,
    }),

  checkInStop: (token: string, id: string, index: number, at: string) =>
    request<{ assignment: Assignment }>(`/assignments/${encodeURIComponent(id)}/stops`, {
      method: 'POST',
      body: { index, at },
      token,
    }),

  undoStop: (token: string, id: string, index: number, at: string) =>
    request<{ assignment: Assignment }>(`/assignments/${encodeURIComponent(id)}/stops/undo`, {
      method: 'POST',
      body: { index, at },
      token,
    }),

  cancelReport: (token: string, id: string, reportId: string, at: string) =>
    request<{ assignment: Assignment }>(`/assignments/${encodeURIComponent(id)}/reports/cancel`, {
      method: 'POST',
      body: { reportId, at },
      token,
    }),

  /** `reportId` makes the call idempotent: a retry of a report that already landed is not duplicated. */
  report: (token: string, id: string, body: { reportId: string; code: ReportCode; at: string }) =>
    request<{ assignment: Assignment }>(`/assignments/${encodeURIComponent(id)}/reports`, {
      method: 'POST',
      body,
      token,
    }),

  debugDispatcherChange: (token: string) =>
    request<{ assignment: Assignment }>('/debug/dispatcher-change', { method: 'POST', token, bypassOffline: true }),

  debugReset: () => request<{ ok: true }>('/debug/reset', { method: 'POST', bypassOffline: true }),

  /** Make the mock server fail the next `times` requests the given way (see server/index.mjs). */
  debugFail: (token: string, kind: DebugFailKind, times?: number) =>
    request<{ ok: true }>('/debug/fail', { method: 'POST', body: { kind, times }, token, bypassOffline: true }),

  /** Reshape this driver's mock schedule; "Reset mock data" brings it back. */
  debugScenario: (token: string, name: DebugScenario) =>
    request<{ ok: true }>('/debug/scenario', { method: 'POST', body: { name }, token, bypassOffline: true }),
};

export type DebugFailKind = '500' | '401' | '409' | '404' | '429' | 'off' | 'clear';
export type DebugScenario = 'empty' | 'no-today' | 'all-done';
