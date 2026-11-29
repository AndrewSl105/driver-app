import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSessionRejected } from '../src/entities/session/core';
import { HttpError, NetworkError } from '../src/shared/api/errors';

test('a 401 or 403 means the saved session was rejected: no Face ID, straight to the password', async () => {
  assert.equal(await isSessionRejected(() => Promise.reject(new HttpError(401, { error: 'unauthorized' }))), true);
  assert.equal(await isSessionRejected(() => Promise.reject(new HttpError(403, {}))), true);
});

test('an accepted session keeps Face ID', async () => {
  assert.equal(await isSessionRejected(() => Promise.resolve({ ok: true })), false);
});

test("anything that can't tell keeps Face ID (local-first)", async () => {
  assert.equal(await isSessionRejected(() => Promise.reject(new NetworkError(new Error('offline')))), false);
  assert.equal(await isSessionRejected(() => Promise.reject(new HttpError(500, { error: 'server_error' }))), false);
  // An older mock server without the endpoint.
  assert.equal(await isSessionRejected(() => Promise.reject(new HttpError(404, { error: 'not_found' }))), false);
});

test('no answer in time keeps Face ID instead of holding the splash', async () => {
  const never = () => new Promise<never>(() => {});
  const started = Date.now();
  assert.equal(await isSessionRejected(never, 30), false);
  assert.ok(Date.now() - started < 1000);
});
