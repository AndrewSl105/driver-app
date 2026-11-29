import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMockApi } from '../src/shared/api/mock/mockApi.mjs';

const seed = JSON.parse(readFileSync(new URL('../src/shared/api/mock/seed.json', import.meta.url), 'utf8'));

function memoryApi() {
  let saved = null;
  let n = 0;
  const store = { load: () => (saved ? structuredClone(saved) : null), save: (db) => (saved = structuredClone(db)) };
  return createMockApi({ seed, store, newToken: () => `tok-${++n}` });
}

const login = (api) => api.handle({ method: 'POST', path: '/auth/login', body: { identifier: 'driver@49x.test', password: 'shuttle123' } });

test('login, then only the signed-in driver sees their jobs', () => {
  const api = memoryApi();
  const res = login(api);
  assert.equal(res.status, 200);
  const list = api.handle({ method: 'GET', path: '/assignments', token: res.body.token });
  assert.equal(list.status, 200);
  assert.ok(list.body.assignments.length > 0);
  assert.ok(list.body.assignments.every((a) => a.driverId === res.body.driver.id));
  assert.equal(api.handle({ method: 'GET', path: '/assignments', token: 'nope' }).status, 401);
});

test('the debug reset keeps sessions, so Face ID never unlocks a token the server forgot', () => {
  const api = memoryApi();
  const { token } = login(api).body;
  assert.equal(api.handle({ method: 'POST', path: '/debug/reset' }).status, 200);
  assert.equal(api.handle({ method: 'GET', path: '/auth/session', token }).status, 200);
  // A full reset (restart with --reset) does sign everyone out.
  api.reset();
  assert.equal(api.handle({ method: 'GET', path: '/auth/session', token }).status, 401);
});

test('status moves one step at a time and a retry is idempotent', () => {
  const api = memoryApi();
  const { token } = login(api).body;
  const [a] = api.handle({ method: 'GET', path: '/assignments', token }).body.assignments.filter((x) => x.status === 'not_started');
  const post = (body) => api.handle({ method: 'POST', path: `/assignments/${a.id}/status`, token, body });
  assert.equal(post({ from: 'not_started', to: 'arrived_at_pickup' }).status, 409);
  assert.equal(post({ from: 'not_started', to: 'on_the_way' }).status, 200);
  assert.equal(post({ from: 'not_started', to: 'on_the_way' }).status, 200);
});

test('planned debug failures: a drop, then a 500, and debug routes are exempt', () => {
  const api = memoryApi();
  api.handle({ method: 'POST', path: '/debug/fail', body: { kind: 'off', times: 1 } });
  api.handle({ method: 'POST', path: '/debug/fail', body: { kind: '500', times: 1 } });
  assert.equal(api.preflight('/debug/reset'), null);
  assert.equal(api.preflight('/assignments'), 'drop');
  assert.equal(api.preflight('/assignments').status, 500);
  assert.equal(api.preflight('/assignments'), null);
});
