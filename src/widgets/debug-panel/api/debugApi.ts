import type { Assignment } from '../../../entities/assignment/core';
import { request } from '../../../shared/api/client';

/**
 * The mock server's /debug routes (see server/index.mjs). Only the debug panel calls these.
 * They bypass the "simulate offline" switch, so dispatch can still act while the driver is "offline".
 */

export type DebugFailKind = '500' | '401' | '409' | '404' | '429' | 'off' | 'clear';
export type DebugScenario = 'empty' | 'no-today' | 'all-done';

const post = <T>(path: string, init: { token?: string; body?: unknown } = {}) =>
  request<T>(path, { method: 'POST', bypassOffline: true, ...init });

export const debugApi = {
  dispatcherChange: (token: string) => post<{ assignment: Assignment }>('/debug/dispatcher-change', { token }),

  reset: () => post<{ ok: true }>('/debug/reset'),

  /** Make the mock server fail the next `times` requests the given way. */
  fail: (token: string, kind: DebugFailKind, times?: number) => post<{ ok: true }>('/debug/fail', { token, body: { kind, times } }),

  /** Reshape this driver's mock schedule; "Reset mock data" brings it back. */
  scenario: (token: string, name: DebugScenario) => post<{ ok: true }>('/debug/scenario', { token, body: { name } }),
};
