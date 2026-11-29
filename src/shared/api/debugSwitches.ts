import { NetworkError } from './errors';

/**
 * Demo switches for the API client, set from the debug tools. Kept out of api.ts so the client has
 * one line that knows about them (`debugGate`), and everything else here can be deleted with the tools.
 */

/**
 * When on, every request fails like a dead connection, so the offline queue can be shown without
 * touching the phone's network settings. Debug endpoints bypass it, the same way the mock server's
 * MOCK_FAIL_RATE does, so dispatch can still "change" a job while the driver is offline.
 */
let simulateOffline = false;
const offlineListeners = new Set<() => void>();
export const setSimulateOffline = (on: boolean) => {
  simulateOffline = on;
  offlineListeners.forEach((l) => l());
};
export const isSimulatingOffline = () => simulateOffline;
/** For the debug UI (client state): re-render when the switch flips. */
export const subscribeSimulateOffline = (listener: () => void) => {
  offlineListeners.add(listener);
  return () => {
    offlineListeners.delete(listener);
  };
};

/**
 * Hold the NEXT request this long before it goes out. Outside the request timeout, so a slow first
 * load shows the skeleton and "Taking longer than usual…" instead of timing out.
 */
let slowNextMs = 0;
export const slowDownNextRequest = (ms: number) => {
  slowNextMs = ms;
};

/** Called by the API client before each non-debug request. */
export async function debugGate(): Promise<void> {
  if (simulateOffline) throw new NetworkError('simulated offline');
  if (slowNextMs > 0) {
    const ms = slowNextMs;
    slowNextMs = 0;
    await new Promise((r) => setTimeout(r, ms));
  }
}
