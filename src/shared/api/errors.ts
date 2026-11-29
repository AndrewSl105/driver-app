/**
 * One error model for the whole app.
 *
 *   anything thrown ──classify()──▶ AppErrorKind ──userMessage()──▶ { title, body } in driver language
 *
 * Pure: no React Native imports, so the node tests load it. Every surface (screens, banners, toasts,
 * sheets) takes its copy from `userMessage`; no component writes its own error strings.
 */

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

const updates = (n: number) => `${n} update${n === 1 ? '' : 's'}`;

export function userMessage(kind: AppErrorKind, ctx: MessageContext = {}): UserMessage {
  switch (kind) {
    case 'offline':
      if (ctx.hasCache) {
        const saved = ctx.savedAt ? `Showing the schedule saved at ${ctx.savedAt}` : 'Showing the saved schedule';
        return {
          title: 'No signal',
          body: ctx.pending ? `${saved} · ${updates(ctx.pending)} will send when you’re back online` : saved,
        };
      }
      if (ctx.what === 'sign-in') return { title: 'Can’t reach dispatch', body: 'Check your signal and try again.' };
      return {
        title: 'Can’t reach dispatch',
        body: 'Your phone is offline, and there’s no saved schedule on this device yet. We’ll keep trying.',
      };
    case 'server':
    case 'rate_limited':
      if (kind === 'rate_limited' && ctx.what === 'sign-in') {
        return {
          title: 'Too many attempts',
          body: `For your security, sign-in is paused for ${ctx.lockFor ?? 'a few minutes'}. You can try again after that, or ask dispatch to reset your password.`,
        };
      }
      if (ctx.what === 'sign-in') return { title: 'Dispatch is having trouble', body: 'Please try again in a moment.' };
      return {
        title: 'Dispatch is having trouble',
        body: `Your updates are saved on this phone. ${ctx.retryIn ? `Retrying in ${ctx.retryIn} s.` : 'We’ll keep trying.'}`,
      };
    case 'unauthorized':
      return { title: 'Please sign in again', body: 'For security your session ended.' };
    case 'conflict':
      if (ctx.reason === 'needs_ack') {
        return {
          title: 'Dispatch changed this job',
          body: 'Confirm the change, then update the status again.',
        };
      }
      return { title: 'Dispatch already updated this job', body: 'Showing the latest.' };
    case 'not_found': {
      const what = ctx.what ?? 'this job';
      return {
        title: 'This job was reassigned',
        body: `Dispatch moved ${what} to another driver${ctx.at ? ` at ${ctx.at}` : ''}. It’s no longer on your list.`,
      };
    }
    case 'validation':
      if (ctx.what === 'sign-in') return { title: 'Wrong phone/email or password.', body: 'Check both and try again.' };
      return { title: 'Dispatch couldn’t take that update', body: 'Showing the latest.' };
    case 'unknown':
      if (ctx.what === 'sign-in') return { title: 'Sign-in didn’t work', body: 'Please try again in a moment.' };
      return {
        title: 'Something went wrong',
        body: 'This screen hit a problem. Your schedule and any unsent updates are safe on this phone.',
      };
  }
}

/** One line for a toast: "Dispatch already updated this job. Showing the latest." */
export function toastLine(m: UserMessage): string {
  const t = m.title.replace(/[.!?]$/, '');
  return `${t}. ${m.body}`;
}

/** The green chip that says the driver's work is safe. */
export function safetyChip(pending: number, until: 'sign-in' | 'online'): string | null {
  if (pending <= 0) return null;
  return `✓ ${updates(pending)} saved · ${pending === 1 ? 'it’ll' : 'they’ll'} send ${until === 'sign-in' ? 'after sign-in' : 'when you’re back online'}`;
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
