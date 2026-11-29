import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backoffMs,
  BACKOFF_SECONDS,
  classify,
  errorCode,
  HttpError,
  NetworkError,
  safetyChip,
  toastLine,
  userMessage,
  type AppErrorKind,
} from '../src/shared/api/errors';

// ---------------------------------------------------------------- classify

const garbageJson = (() => {
  try {
    JSON.parse('<html>502 Bad Gateway</html>');
  } catch (e) {
    return e;
  }
})();

const CASES: [string, unknown, AppErrorKind][] = [
  ['fetch TypeError (no connection)', new TypeError('Network request failed'), 'offline'],
  ['fetch TypeError (browser)', new TypeError('Failed to fetch'), 'offline'],
  ['AbortError (timeout)', Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }), 'offline'],
  ['DOMException AbortError', new DOMException('aborted', 'AbortError'), 'offline'],
  ['NetworkError wrapper', new NetworkError(new TypeError('x')), 'offline'],
  ['401', new HttpError(401, { error: 'unauthorized' }), 'unauthorized'],
  ['404', new HttpError(404, { error: 'not_found' }), 'not_found'],
  ['409', new HttpError(409, { error: 'invalid_transition' }), 'conflict'],
  ['400', new HttpError(400, { error: 'invalid_report' }), 'validation'],
  ['422', new HttpError(422, {}), 'validation'],
  ['429', new HttpError(429, { retryAfterSec: 30 }), 'rate_limited'],
  ['500', new HttpError(500, { error: 'server_error' }), 'server'],
  ['503', new HttpError(503, {}), 'server'],
  ['garbage JSON (SyntaxError)', garbageJson, 'server'],
  ['unreadable body wrapped by api.request', new HttpError(502, { error: 'unreadable_response' }), 'server'],
  ['plain object with a status', { status: 409 }, 'conflict'],
  ['a render bug', new RangeError('Invalid array length'), 'unknown'],
  ['a TypeError that is not fetch', new TypeError("Cannot read properties of undefined (reading 'id')"), 'unknown'],
  ['a string', 'boom', 'unknown'],
  ['undefined', undefined, 'unknown'],
];

for (const [name, err, kind] of CASES) {
  test(`classify: ${name} → ${kind}`, () => assert.equal(classify(err), kind));
}

// ---------------------------------------------------------------- userMessage

const KINDS: AppErrorKind[] = ['offline', 'server', 'unauthorized', 'conflict', 'not_found', 'validation', 'rate_limited', 'unknown'];

test('userMessage: one snapshot per kind (default context)', () => {
  const snapshot = Object.fromEntries(KINDS.map((k) => [k, userMessage(k)]));
  assert.deepEqual(snapshot, {
    offline: {
      title: 'Can’t reach dispatch',
      body: 'Your phone is offline, and there’s no saved schedule on this device yet. We’ll keep trying.',
    },
    server: { title: 'Dispatch is having trouble', body: 'Your updates are saved on this phone. We’ll keep trying.' },
    unauthorized: { title: 'Please sign in again', body: 'For security your session ended.' },
    conflict: { title: 'Dispatch already updated this job', body: 'Showing the latest.' },
    not_found: { title: 'This job was reassigned', body: 'Dispatch moved this job to another driver. It’s no longer on your list.' },
    validation: { title: 'Dispatch couldn’t take that update', body: 'Showing the latest.' },
    rate_limited: { title: 'Dispatch is having trouble', body: 'Your updates are saved on this phone. We’ll keep trying.' },
    unknown: {
      title: 'Something went wrong',
      body: 'This screen hit a problem. Your schedule and any unsent updates are safe on this phone.',
    },
  });
});

test('userMessage: context variants used by the screens', () => {
  assert.deepEqual(userMessage('offline', { hasCache: true, savedAt: '05:12', pending: 2 }), {
    title: 'No signal',
    body: 'Showing the schedule saved at 05:12 · 2 updates will send when you’re back online',
  });
  assert.equal(userMessage('offline', { hasCache: true, savedAt: '05:12', pending: 0 }).body, 'Showing the schedule saved at 05:12');
  assert.equal(userMessage('server', { retryIn: 30 }).body, 'Your updates are saved on this phone. Retrying in 30 s.');
  assert.equal(
    userMessage('not_found', { what: 'the 14:30 Northfield shuttle', at: '13:02' }).body,
    'Dispatch moved the 14:30 Northfield shuttle to another driver at 13:02. It’s no longer on your list.',
  );
  assert.deepEqual(userMessage('rate_limited', { what: 'sign-in', lockFor: '4:59' }), {
    title: 'Too many attempts',
    body: 'For your security, sign-in is paused for 4:59. You can try again after that, or ask dispatch to reset your password.',
  });
  assert.equal(userMessage('validation', { what: 'sign-in' }).title, 'Wrong phone/email or password.');
  assert.equal(userMessage('conflict', { reason: 'needs_ack' }).title, 'Dispatch changed this job');
  assert.equal(toastLine(userMessage('conflict')), 'Dispatch already updated this job. Showing the latest.');
  assert.equal(toastLine(userMessage('validation', { what: 'sign-in' })), 'Wrong phone/email or password. Check both and try again.');
});

test('userMessage: never a status code, an exception name or developer jargon', () => {
  const contexts = [{}, { what: 'sign-in' }, { hasCache: true, savedAt: '05:12', pending: 3 }, { retryIn: 15 }, { reason: 'needs_ack' }, { lockFor: '1:00', what: 'sign-in' }];
  const JARGON = /\b[1-5]\d\d\b|error|exception|http|network request|fetch|timeout|null|undefined|\[object|server|status code|token|401|409|500/i;
  for (const k of KINDS)
    for (const ctx of contexts) {
      const { title, body } = userMessage(k, ctx);
      assert.doesNotMatch(`${title} ${body}`, JARGON, `${k} ${JSON.stringify(ctx)}`);
      assert.ok(title.length > 0 && body.length > 0);
    }
});

test('safetyChip: says how many updates are safe, and nothing when none', () => {
  assert.equal(safetyChip(2, 'sign-in'), '✓ 2 updates saved · they’ll send after sign-in');
  assert.equal(safetyChip(1, 'sign-in'), '✓ 1 update saved · it’ll send after sign-in');
  assert.equal(safetyChip(0, 'sign-in'), null);
});

// ---------------------------------------------------------------- backoff

test('backoff: 5 s, 15 s, 30 s, then capped at 60 s', () => {
  assert.deepEqual(BACKOFF_SECONDS, [5, 15, 30, 60]);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 20].map(backoffMs), [5_000, 15_000, 30_000, 60_000, 60_000, 60_000, 60_000]);
  assert.equal(backoffMs(0), 5_000, 'a first failure never waits less than 5 s');
  assert.equal(backoffMs(-3), 5_000);
});

// ---------------------------------------------------------------- crash code

test('errorCode: short, stable for the same input, different for another message', () => {
  const at = new Date(2026, 10, 28, 23, 14, 5);
  const a = errorCode('Cannot read x', at);
  assert.match(a, /^RK-[0-9A-F]{4} · 23:14$/);
  assert.equal(errorCode('Cannot read x', at), a);
  assert.notEqual(errorCode('Cannot read y', at), a);
});
