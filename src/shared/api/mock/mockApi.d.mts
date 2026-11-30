// Types for mockApi.mjs (plain JS so that Node runs it without a build step).

export interface MockStore {
  load(): unknown;
  save(db: unknown): void;
}

export interface MockReply {
  status: number;
  body: unknown;
}

export interface MockRequest {
  method: string;
  path: string;
  token?: string;
  body?: unknown;
}

export interface MockApi {
  reset(options?: { keepSessions?: boolean }): unknown;
  load(): unknown;
  /** Reseed (keeping sessions) when the schedule is stale; true when it did. */
  ensureFresh(): boolean;
  /** A planned debug failure: 'drop' (no answer, like a dead connection), a reply, or null. */
  preflight(path: string): 'drop' | MockReply | null;
  handle(request: MockRequest): MockReply;
}

export function createMockApi(options: {
  seed: unknown;
  store: MockStore;
  newToken: () => string;
  rebase?: boolean;
  log?: (line: string) => void;
}): MockApi;

export const FIRST_JOB_LEAD_MIN: number;
export const STALE_AFTER_MS: number;
export const STATUS_FLOW: readonly string[];
export const REPORT_CODES: readonly string[];
