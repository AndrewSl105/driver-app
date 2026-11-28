import type { Assignment, AssignmentStatus, ReportCode, Session } from '../domain/types';
import { API_URL, REQUEST_TIMEOUT_MS } from './config';

/** The request never got an answer (offline, timeout, dropped connection). Safe to retry. */
export class NetworkError extends Error {
  constructor(cause?: unknown) {
    super('Network unavailable');
    this.name = 'NetworkError';
    this.cause = cause;
  }
}

/** The server answered with an error. Retrying the same request won't help. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: { error?: string; message?: string; assignment?: Assignment },
  ) {
    super(body.message ?? `HTTP ${status}`);
    this.name = 'HttpError';
  }
}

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

async function request<T>(
  path: string,
  init: { method?: string; body?: unknown; token?: string; bypassOffline?: boolean } = {},
): Promise<T> {
  if (simulateOffline && !init.bypassOffline) throw new NetworkError('simulated offline');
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

  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new HttpError(res.status, data);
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
};
