import { API_URL, DEMO_MODE, REQUEST_TIMEOUT_MS } from '../config/env';
import { isDeviceOffline } from '../lib/network';
import { debugGate } from './debugSwitches';
import { demoFetch } from './demoBackend';
import { HttpError, NetworkError, type HttpErrorBody } from './errors';

export { HttpError, NetworkError } from './errors';

/** An error reply is server data too: keep only what the app reads, in the shape it expects. */
function errorBody(data: unknown): HttpErrorBody {
  if (typeof data !== 'object' || data === null) return {};
  const d = data as Record<string, unknown>;
  return {
    ...(typeof d.error === 'string' ? { error: d.error } : {}),
    ...(typeof d.message === 'string' ? { message: d.message } : {}),
    ...(d.assignment !== undefined ? { assignment: d.assignment } : {}),
    ...(typeof d.retryAfterSec === 'number' && Number.isFinite(d.retryAfterSec) ? { retryAfterSec: d.retryAfterSec } : {}),
  };
}

/** One request to the API. Entities wrap it in their own api segment. */
export async function request<T>(
  path: string,
  init: { method?: string; body?: unknown; token?: string; bypassOffline?: boolean } = {},
): Promise<T> {
  // Demo switches (simulated offline, a slow first load). A no-op unless the debug tools set one.
  if (!init.bypassOffline) await debugGate();
  // The phone has no connection at all (airplane mode): fail now instead of waiting out the timeout.
  if (isDeviceOffline()) throw new NetworkError('device offline');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    // The demo build answers in the browser (no server); everything after this line is the same.
    const send = DEMO_MODE ? demoFetch : fetch;
    res = await send(`${API_URL}${path}`, {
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
export const malformed = () => new HttpError(502, { error: 'malformed_response' });
