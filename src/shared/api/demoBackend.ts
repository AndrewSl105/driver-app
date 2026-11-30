import { createMockApi } from './mock/mockApi.mjs';
import seed from './mock/seed.json';

/**
 * The web demo build (EXPO_PUBLIC_DEMO=1, e.g. on GitHub Pages) has no server: the mock API's own
 * routes (mock/mockApi.mjs, shared with server/index.mjs) answer in the browser, and the data lives
 * in this browser's localStorage. Every visitor gets their own copy; "Reset mock data" reseeds it.
 *
 * `demoFetch` has fetch's shape, so the request client, its timeout, error model and the offline
 * debug switch all work unchanged.
 */

const STORAGE_KEY = 'driver-app/demo/db';
/** About the mock server's default latency, so loading and "Sending…" states still show. */
const LATENCY_MS = 250;

// localStorage can be missing or throw (private windows, blocked storage): keep a copy in memory too.
let memory: string | null = null;
const store = {
  load(): unknown {
    let raw: string | null = memory;
    try {
      raw = globalThis.localStorage?.getItem(STORAGE_KEY) ?? memory;
    } catch {
      // fall back to the in-memory copy
    }
    return raw ? JSON.parse(raw) : null;
  },
  save(db: unknown) {
    memory = JSON.stringify(db);
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, memory);
    } catch {
      // the in-memory copy keeps the demo working for this visit
    }
  },
};

const newToken = () =>
  globalThis.crypto?.randomUUID?.() ?? `demo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

const api = createMockApi({ seed, store, newToken });
let checkedFresh = false;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function demoFetch(url: string, init: RequestInit = {}): Promise<Response> {
  await wait(LATENCY_MS);
  if (!checkedFresh) {
    api.ensureFresh();
    checkedFresh = true;
  }
  const path = new URL(url, 'http://demo.local').pathname;
  const planned = api.preflight(path);
  // A planned "drop the connection": fail like fetch does without a network.
  if (planned === 'drop') throw new TypeError('Network request failed');

  let reply = planned;
  if (!reply) {
    const headers = (init.headers ?? {}) as Record<string, string>;
    const token = /^Bearer (.+)$/.exec(headers.Authorization ?? '')?.[1];
    let body: unknown = {};
    try {
      body = typeof init.body === 'string' ? JSON.parse(init.body) : {};
    } catch {
      body = {};
    }
    reply = api.handle({ method: init.method ?? 'GET', path, token, body });
  }
  return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'Content-Type': 'application/json' } });
}
