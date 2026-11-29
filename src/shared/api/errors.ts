/**
 * One error model for the whole app.
 *
 *   anything thrown ──classify()──▶ AppErrorKind ──userMessage()──▶ { title, body } in driver language
 *
 * Pure: no React Native imports, so the node tests load it. Every surface (screens, banners, toasts,
 * sheets) takes its copy from `userMessage`; no component writes its own error strings. The text is
 * in shared/i18n/en.json.
 */
import { t } from '../i18n';
import { plural } from '../lib/i18n';

/** The request never got an answer (offline, timeout, dropped connection). Safe to retry. */
export class NetworkError extends Error {
  constructor(cause?: unknown) {
    super('Network unavailable');
    this.name = 'NetworkError';
    this.cause = cause;
  }
}

export interface HttpErrorBody {
  error?: string;
  message?: string;
  /** 409: the job as the server has it. Unchecked here; the assignment entity validates it. */
  assignment?: unknown;
  /** 429: seconds until the server accepts the request again. */
  retryAfterSec?: number;
}

/** The server answered with an error status (or with a body we couldn't read). */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: HttpErrorBody,
  ) {
    super(body.message ?? `HTTP ${status}`);
    this.name = 'HttpError';
  }
}

export type AppErrorKind =
  | 'offline' // fetch failed / timeout
  | 'server' // 5xx, or an unreadable response
  | 'unauthorized' // 401
  | 'conflict' // 409: server has a newer state
  | 'not_found' // 404 on a job the driver had open
  | 'validation' // 400/422 on login etc.
  | 'rate_limited' // 429, or too many login attempts
  | 'unknown';

/** Errors the sync loop retries on its own (with backoff): nothing the driver did is wrong. */
export const RETRYABLE: readonly AppErrorKind[] = ['offline', 'server', 'rate_limited'];
export const isRetryable = (k: AppErrorKind) => RETRYABLE.includes(k);

function statusOf(err: unknown): number | null {
  if (err instanceof HttpError) return err.status;
  if (typeof err === 'object' && err !== null && 'status' in err) {
    const s = (err as { status: unknown }).status;
    if (typeof s === 'number' && Number.isInteger(s)) return s;
  }
  return null;
}

function kindForStatus(status: number): AppErrorKind {
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 404 || status === 410) return 'not_found';
  if (status === 409) return 'conflict';
  if (status === 429) return 'rate_limited';
  if (status === 400 || status === 422) return 'validation';
  if (status >= 500) return 'server';
  return 'unknown';
}

export function classify(err: unknown): AppErrorKind {
  if (err instanceof NetworkError) return 'offline';
  const status = statusOf(err);
  if (status !== null) return kindForStatus(status);
  if (typeof err === 'object' && err !== null) {
    const name = (err as { name?: unknown }).name;
    // fetch() rejects with a TypeError when there is no connection; an aborted (timed out) one with AbortError.
    if (name === 'AbortError' || name === 'TimeoutError') return 'offline';
    if (err instanceof TypeError && /fetch|network|load failed/i.test(err.message)) return 'offline';
    // A body that wasn't JSON (a proxy's HTML error page, a truncated reply).
    if (err instanceof SyntaxError) return 'server';
  }
  return 'unknown';
}

/** Seconds the server asked us to wait (429), if it said. */
export function retryAfterSec(err: unknown): number | null {
  if (err instanceof HttpError && typeof err.body.retryAfterSec === 'number' && err.body.retryAfterSec > 0) {
    return Math.ceil(err.body.retryAfterSec);
  }
  return null;
}

// ---------------------------------------------------------------- retry schedule

/** Automatic retries after a failed sync: 5 s, 15 s, 30 s, then every 60 s. */
export const BACKOFF_SECONDS = [5, 15, 30, 60] as const;

/** Delay before the next automatic retry after `failures` failed syncs in a row (1 = the first failure). */
export function backoffMs(failures: number): number {
  const i = Math.min(Math.max(1, Math.floor(failures)), BACKOFF_SECONDS.length) - 1;
  return BACKOFF_SECONDS[i] * 1000;
}

// ---------------------------------------------------------------- copy

export interface MessageContext {
  /** What the message is about, e.g. "the 14:30 Northfield shuttle". */
  what?: string;
  /** offline: a saved schedule is on screen. */
  hasCache?: boolean;
  /** offline with cache: wall-clock time of the saved copy, "05:12". */
  savedAt?: string;
  /** Driver updates waiting on this phone. */
  pending?: number;
  /** Seconds until the next automatic retry. */
  retryIn?: number;
  /** not_found: when we noticed, "13:02". */
  at?: string;
  /** rate_limited: time left, "4:59". */
  lockFor?: string;
  /** The server's reason code (409 needs_ack, login invalid_credentials …). */
  reason?: string;
}

export interface UserMessage {
  title: string;
  body: string;
}

export const updatesCount = (n: number) => t(`updates${plural(n)}`, { n });

/** "sign-in" is a sentinel for the login screen, not a job description. */
const SIGN_IN = 'sign-in';

export function userMessage(kind: AppErrorKind, ctx: MessageContext = {}): UserMessage {
  const signIn = ctx.what === SIGN_IN;
  switch (kind) {
    case 'offline':
      if (ctx.hasCache) {
        const saved = ctx.savedAt ? t('errors.offline.savedAt', { time: ctx.savedAt }) : t('errors.offline.saved');
        return {
          title: t('errors.offline.title'),
          body: ctx.pending ? t('errors.offline.savedWithPending', { saved, updates: updatesCount(ctx.pending) }) : saved,
        };
      }
      if (signIn) return { title: t('errors.offline.unreachableTitle'), body: t('errors.offline.signInBody') };
      return { title: t('errors.offline.unreachableTitle'), body: t('errors.offline.noCacheBody') };
    case 'server':
    case 'rate_limited':
      if (kind === 'rate_limited' && signIn) {
        return {
          title: t('errors.rateLimited.signInTitle'),
          body: t('errors.rateLimited.signInBody', { time: ctx.lockFor ?? t('errors.rateLimited.defaultTime') }),
        };
      }
      if (signIn) return { title: t('errors.server.title'), body: t('errors.server.signInBody') };
      return {
        title: t('errors.server.title'),
        body: t('errors.server.body', {
          retry: ctx.retryIn ? t('errors.server.retryIn', { sec: ctx.retryIn }) : t('errors.server.keepTrying'),
        }),
      };
    case 'unauthorized':
      return { title: t('errors.unauthorized.title'), body: t('errors.unauthorized.body') };
    case 'conflict':
      if (ctx.reason === 'needs_ack') {
        return { title: t('errors.conflict.needsAckTitle'), body: t('errors.conflict.needsAckBody') };
      }
      return { title: t('errors.conflict.title'), body: t('errors.conflict.body') };
    case 'not_found':
      return {
        title: t('errors.notFound.title'),
        body: t('errors.notFound.body', {
          what: ctx.what ?? t('errors.notFound.thisJob'),
          at: ctx.at ? t('errors.notFound.at', { time: ctx.at }) : '',
        }),
      };
    case 'validation':
      if (signIn) return { title: t('errors.validation.signInTitle'), body: t('errors.validation.signInBody') };
      return { title: t('errors.validation.title'), body: t('errors.validation.body') };
    case 'unknown':
      if (signIn) return { title: t('errors.unknown.signInTitle'), body: t('errors.unknown.signInBody') };
      return { title: t('errors.unknown.title'), body: t('errors.unknown.body') };
  }
}

/** One line for a toast: "Dispatch already updated this job. Showing the latest." */
export function toastLine(m: UserMessage): string {
  return t('errors.toastLine', { title: m.title.replace(/[.!?]$/, ''), body: m.body });
}

/** The green chip that says the driver's work is safe. */
export function safetyChip(pending: number, until: 'sign-in' | 'online'): string | null {
  if (pending <= 0) return null;
  return t('safety.chip', {
    updates: updatesCount(pending),
    they: pending === 1 ? t('safety.it') : t('safety.they'),
    until: until === 'sign-in' ? t('safety.afterSignIn') : t('safety.whenOnline'),
  });
}

// ---------------------------------------------------------------- crash code

/** A short code a driver can read to support, e.g. "RK-7F2A · 23:14". The full error goes to the log. */
export function errorCode(message: string, at: Date): string {
  const hh = String(at.getHours()).padStart(2, '0');
  const mm = String(at.getMinutes()).padStart(2, '0');
  const seed = `${message}|${at.toISOString()}`;
  // FNV-1a, 32 bit: tiny, stable, good enough to tell two crashes apart in a support call.
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const code = (h & 0xffff).toString(16).toUpperCase().padStart(4, '0');
  return `RK-${code} · ${hh}:${mm}`;
}
