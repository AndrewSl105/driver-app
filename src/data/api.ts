import type { Assignment, AssignmentStatus, ReportCode, Session } from '../domain/types';
import { isAssignment, isSession, parseAssignmentList } from '../domain/guards';
import { API_URL, REQUEST_TIMEOUT_MS } from './config';
import { debugGate } from './debugSwitches';
import { HttpError, NetworkError, type HttpErrorBody } from './errors';

export { HttpError, NetworkError } from './errors';

/** An error reply is server data too: keep only what the app reads, in the shape it expects. */
function errorBody(data: unknown): HttpErrorBody {
  if (typeof data !== 'object' || data === null) return {};
  const d = data as Record<string, unknown>;
  return {
    ...(typeof d.error === 'string' ? { error: d.error } : {}),
    ...(typeof d.message === 'string' ? { message: d.message } : {}),
    ...(isAssignment(d.assignment) ? { assignment: d.assignment } : {}),
    ...(typeof d.retryAfterSec === 'number' && Number.isFinite(d.retryAfterSec) ? { retryAfterSec: d.retryAfterSec } : {}),
  };
}

/** One request to the API. Exported for data/debugApi; screens and state go through `api`. */
export async function request<T>(
  path: string,
  init: { method?: string; body?: unknown; token?: string; bypassOffline?: boolean } = {},
): Promise<T> {
  // Demo switches (simulated offline, a slow first load). A no-op unless the debug tools set one.
  if (!init.bypassOffline) await debugGate();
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
  if (!res.ok) throw new HttpError(res.status, errorBody(data));
  return data as T;
}

/** A 2xx reply with the wrong shape is a server problem (502), handled like any other: kept and retried. */
const malformed = () => new HttpError(502, { error: 'malformed_response' });

/** Every job update answers with the job as the server now has it. */
async function jobUpdate(token: string, id: string, action: string, body: unknown): Promise<{ assignment: Assignment }> {
  const data = await request<{ assignment?: unknown }>(`/assignments/${encodeURIComponent(id)}/${action}`, {
    method: 'POST',
    body,
    token,
  });
  if (!isAssignment(data.assignment)) throw malformed();
  return { assignment: data.assignment };
}

export const api = {
  login: async (identifier: string, password: string): Promise<Session> => {
    const data = await request<unknown>('/auth/login', { method: 'POST', body: { identifier, password } });
    if (!isSession(data)) throw malformed();
    // Only the fields the app uses are kept (and later saved): nothing else the server may add.
    return { token: data.token, driver: { id: data.driver.id, name: data.driver.name }, dispatch: { name: data.dispatch.name, phone: data.dispatch.phone } };
  },

  /** Ends the session on the server. Best effort: the caller signs out locally whatever happens. */
  logout: (token: string) => request<{ ok: true }>('/auth/logout', { method: 'POST', token, bypassOffline: true }),

  listAssignments: async (token: string): Promise<{ assignments: Assignment[] }> => {
    const data = await request<{ assignments?: unknown }>('/assignments', { token });
    try {
      return { assignments: parseAssignmentList(data.assignments) };
    } catch {
      throw malformed();
    }
  },

  updateStatus: (token: string, id: string, body: { from: AssignmentStatus; to: AssignmentStatus; at: string; boarded?: number }) =>
    jobUpdate(token, id, 'status', body),

  acknowledge: (token: string, id: string, version: number) => jobUpdate(token, id, 'ack', { version }),

  checkInStop: (token: string, id: string, index: number, at: string) => jobUpdate(token, id, 'stops', { index, at }),

  undoStop: (token: string, id: string, index: number, at: string) => jobUpdate(token, id, 'stops/undo', { index, at }),

  cancelReport: (token: string, id: string, reportId: string, at: string) => jobUpdate(token, id, 'reports/cancel', { reportId, at }),

  /** `reportId` makes the call idempotent: a retry of a report that already landed is not duplicated. */
  report: (token: string, id: string, body: { reportId: string; code: ReportCode; at: string }) => jobUpdate(token, id, 'reports', body),
};
