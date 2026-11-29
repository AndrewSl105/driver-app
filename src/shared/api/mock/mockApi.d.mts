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
  ensureToday(): void;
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

export function seededFor(db: unknown): string | undefined;
export const STATUS_FLOW: readonly string[];
export const REPORT_CODES: readonly string[];
