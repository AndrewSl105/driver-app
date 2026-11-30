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

// ---------------------------------------------------------------- demo timetable

const HOUR = 60 * 60_000;
const hhmm = (iso) => iso.slice(11, 16);

/** A memory-backed API whose saved data the test can age. */
function agedApi() {
  let saved = null;
  const store = { load: () => (saved ? structuredClone(saved) : null), save: (db) => (saved = structuredClone(db)) };
  const api = createMockApi({ seed, store, newToken: () => 'tok' });
  const age = (ms) => {
    saved.meta.seededAt = new Date(Date.now() - ms).toISOString();
  };
  return { api, age, db: () => saved };
}

test('a reset slides the timetable: the first job starts ~20 min from now, gaps as in the brief', () => {
  const api = memoryApi();
  const db = api.reset();
  const starts = db.assignments.map((a) => Date.parse(a.start.time));
  const lead = (Math.min(...starts) - Date.now()) / 60_000;
  assert.ok(lead >= 20 && lead < 25, `first job in ${lead.toFixed(1)} min`);
  const seedStarts = seed.assignments.map((a) => Date.parse(a.start.time));
  const shift = starts[0] - seedStarts[0];
  starts.forEach((s, i) => assert.equal(s - seedStarts[i], shift, `${db.assignments[i].id} moved with the rest`));
  for (const a of db.assignments) {
    assert.equal(a.itinerary[0].time, hhmm(a.start.time), `${a.id}: first stop follows the pickup`);
    assert.equal(a.itinerary.at(-1).time, hhmm(a.end.time), `${a.id}: last stop follows the drop-off`);
  }
});

test('the demo reseeds a stale schedule, but never a driver’s work from today', () => {
  const { api, age, db } = agedApi();
  assert.equal(api.ensureFresh(), true, 'nothing saved yet: seed');
  assert.equal(api.ensureFresh(), false, 'just seeded: keep');

  age(3 * HOUR);
  assert.equal(api.ensureFresh(), true, 'untouched and 3 h old: its first job would read as late');

  const { token } = api.handle({ method: 'POST', path: '/auth/login', body: { identifier: 'driver@49x.test', password: 'shuttle123' } }).body;
  const first = db().assignments.filter((a) => a.driverId === 'drv-014').sort((a, b) => Date.parse(a.start.time) - Date.parse(b.start.time))[0];
  assert.equal(api.handle({ method: 'POST', path: `/assignments/${first.id}/status`, token, body: { from: 'not_started', to: 'on_the_way' } }).status, 200);
  age(3 * HOUR);
  assert.equal(api.ensureFresh(), false, 'the driver started a job: keep their work');
  assert.equal(api.handle({ method: 'GET', path: '/auth/session', token }).status, 200, 'sessions survive a reseed');

  age(25 * HOUR);
  assert.equal(api.ensureFresh(), true, 'a day old: reseed whatever happened');
  assert.equal(api.handle({ method: 'GET', path: '/auth/session', token }).status, 200, 'still signed in');
});
