// Zero-dependency mock backend for the driver app.
// State lives in server/data/db.json (created from seed.json on first start or reset).
//
//   node server/index.mjs [--port 4000] [--no-rebase]
//   MOCK_DELAY_MS=600 MOCK_FAIL_RATE=0.3 node server/index.mjs   # simulate a bad network
//
// Debug failures (see README, "Empty & error states"):
//   POST /debug/fail     { kind: '500' | '401' | '409' | '404' | '429' | 'off' | 'clear', times?: n }
//   POST /debug/scenario { name: 'empty' | 'no-today' | 'all-done' }   (needs the driver's token)

import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanPlace, movePickup } from './places.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const SEED_PATH = join(here, 'seed.json');
const DATA_DIR = join(here, 'data');
const DB_PATH = join(DATA_DIR, 'db.json');

const args = process.argv.slice(2);
const PORT = Number(argValue('--port') ?? process.env.PORT ?? 4000);
const REBASE = !args.includes('--no-rebase');
const RESET_ON_START = args.includes('--reset');
const DELAY_MS = Number(process.env.MOCK_DELAY_MS ?? 250);
const FAIL_RATE = Number(process.env.MOCK_FAIL_RATE ?? 0);

const STATUS_FLOW = ['not_started', 'on_the_way', 'arrived_at_pickup', 'in_progress', 'completed'];
const REPORT_CODES = ['delay_10', 'traffic', 'breakdown', 'passenger_issue'];

// ---------------------------------------------------------------- persistence

function argValue(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function loadDb() {
  if (!existsSync(DB_PATH)) return resetDb();
  return JSON.parse(readFileSync(DB_PATH, 'utf8'));
}

function saveDb(db) {
  mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${DB_PATH}.tmp`;
  writeFileSync(tmp, JSON.stringify(db, null, 2));
  renameSync(tmp, DB_PATH); // atomic on the same filesystem
}

/** `keepSessions`: the debug "Reset mock data" keeps drivers signed in (a restart with --reset doesn't). */
function resetDb({ keepSessions = false } = {}) {
  const seed = JSON.parse(readFileSync(SEED_PATH, 'utf8'));
  const previous = keepSessions && existsSync(DB_PATH) ? JSON.parse(readFileSync(DB_PATH, 'utf8')) : null;
  const db = {
    meta: { seededAt: new Date().toISOString(), scenario: 0 },
    users: seed.users,
    drivers: seed.drivers,
    dispatch: seed.dispatch,
    sessions: previous?.sessions ?? {},
    assignments: REBASE ? rebase(seed) : seed.assignments.map((a) => ({ ...a, start: { ...a.start, place: cleanPlace(a.start.place) } })),
  };
  saveDb(db);
  return db;
}

// ---------------------------------------------------------------- date helpers

function parseOffset(offset) {
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(offset);
  if (!m) return 0;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

const pad = (n) => String(n).padStart(2, '0');

/** Format an epoch as ISO-8601 with a fixed offset, e.g. 2026-12-02T05:20:00+01:00 */
function formatWithOffset(epochMs, offset) {
  const d = new Date(epochMs + parseOffset(offset) * 60_000);
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}${offset}`
  );
}

const offsetOf = (iso) => /([+-]\d{2}:\d{2})$/.exec(iso)?.[1] ?? '+00:00';
const shiftIso = (iso, ms) => formatWithOffset(Date.parse(iso) + ms, offsetOf(iso));

/** Move every date in the seed so that seed.anchorDate == today (in the operator's offset). */
function rebase(seed) {
  const today = formatWithOffset(Date.now(), seed.operatorUtcOffset).slice(0, 10);
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${seed.anchorDate}T00:00:00Z`)) / 86_400_000);
  const ms = days * 86_400_000;
  return seed.assignments.map((a) => ({
    ...a,
    start: { ...a.start, place: cleanPlace(a.start.place), time: shiftIso(a.start.time, ms) },
    end: { ...a.end, time: shiftIso(a.end.time, ms) },
    updatedAt: shiftIso(a.updatedAt, ms),
  }));
}

function shiftHhmm(hhmm, minutes) {
  const [h, m] = hhmm.split(':').map(Number);
  const total = (((h * 60 + m + minutes) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

const nowIso = (offset = '+01:00') => formatWithOffset(Date.now(), offset);

// ---------------------------------------------------------------- dispatcher simulation

/** Applies a dispatcher-side change to the driver's next open assignment. */
function simulateDispatcherChange(db, driverId) {
  const open = db.assignments
    .filter((a) => a.driverId === driverId && a.status !== 'completed')
    .sort((a, b) => Date.parse(a.start.time) - Date.parse(b.start.time));
  const target = open[0];
  if (!target) return null;

  const scenario = db.meta.scenario++ % 2;
  const changes = [];
  const record = (field, from, to) => changes.push({ field, from: String(from), to: String(to) });

  if (scenario === 0) {
    const ms = 15 * 60_000;
    const pickupDone = target.status === 'arrived_at_pickup' || target.status === 'in_progress';
    if (!pickupDone) {
      // Pickup moved and delayed by 15 minutes. start, end and every stop move together, so the
      // pickup stop never ends up earlier than start.time.
      // A deterministic rotation (Bay 4 → 7 → 2, Gate 1 → 2 → 3) that never grows the string.
      const finalPlace = movePickup(target.start.place);
      record('start.place', target.start.place, finalPlace);
      target.start.place = finalPlace;
      const newStart = shiftIso(target.start.time, ms);
      record('start.time', target.start.time, newStart);
      target.start.time = newStart;
      target.end.time = shiftIso(target.end.time, ms);
      target.itinerary = target.itinerary.map((s) => ({ ...s, time: shiftHhmm(s.time, 15) }));
    } else {
      // The pickup has already happened, so dispatch can only move what's ahead: the remaining
      // stops and the drop-off, 15 minutes later. Stops already passed keep their planned time.
      const newEnd = shiftIso(target.end.time, ms);
      record('end.time', target.end.time, newEnd);
      target.end.time = newEnd;
      target.itinerary = target.itinerary.map((s, i) => (i === 0 || s.passedAt ? s : { ...s, time: shiftHhmm(s.time, 15) }));
    }
  } else {
    // More passengers and a bigger bus.
    const passengers = target.passengers + 6;
    record('passengers', target.passengers, passengers);
    target.passengers = passengers;
    const bus = { plate: 'KLM-472', seats: 57 };
    if (target.bus.plate !== bus.plate) {
      record('bus.plate', target.bus.plate, bus.plate);
      target.bus = bus;
    }
  }

  target.version += 1;
  target.changes = changes;
  target.updatedAt = nowIso(offsetOf(target.start.time));
  return target;
}

// ---------------------------------------------------------------- http plumbing

const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(body === undefined ? '' : JSON.stringify(body));
};

/** No request here is bigger than a few hundred bytes; refuse anything that tries to fill memory. */
const MAX_BODY_BYTES = 64 * 1024;

class BodyTooLarge extends Error {}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY_BYTES) throw new BodyTooLarge();
  }
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    // Routes destructure the body: anything but a plain object (null, a number, an array) counts as empty.
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

const normalizePhone = (v) => v.replace(/[\s()-]/g, '');

function authDriver(db, req) {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
  // Own keys only: "Bearer constructor" must not resolve to something inherited from Object.prototype.
  return token && Object.hasOwn(db.sessions, token) ? db.sessions[token] : undefined;
}

const publicAssignment = (a) => a; // hook for hiding server-only fields later

// ---------------------------------------------------------------- debug failures (in memory)

/** How many upcoming requests fail, per kind. 'off' drops the connection like a dead network. */
const FAIL_KINDS = ['500', '401', '409', '429', 'off'];
const failPlan = Object.fromEntries(FAIL_KINDS.map((k) => [k, 0]));
const clearFailures = () => {
  for (const k of FAIL_KINDS) failPlan[k] = 0;
  loginAttempts.clear();
};

/** Wrong passwords per identifier. The 5th in a row pauses sign-in for 5 minutes (429). */
const MAX_LOGIN_FAILURES = 5;
const LOGIN_LOCK_MS = 5 * 60_000;
const loginAttempts = new Map();

const takeFailure = (kind) => {
  if (failPlan[kind] <= 0) return false;
  failPlan[kind] -= 1;
  return true;
};

/** Dispatch hands the driver's next open job to another driver ('404': the job is gone for this driver). */
function reassignNextJob(db, driverId) {
  const next = db.assignments
    .filter((a) => a.driverId === driverId && a.status !== 'completed')
    .sort((a, b) => Date.parse(a.start.time) - Date.parse(b.start.time))[0];
  if (!next) return null;
  const other = db.drivers.find((d) => d.id !== driverId)?.id ?? 'drv-unassigned';
  next.driverId = other;
  next.updatedAt = nowIso(offsetOf(next.start.time));
  return next;
}

const todayIn = (iso) => formatWithOffset(Date.now(), offsetOf(iso)).slice(0, 10);

/** Reshape one driver's schedule so the empty states can be shown. Reset brings the seed back. */
function applyScenario(db, driverId, name) {
  const mine = (a) => a.driverId === driverId;
  const isToday = (a) => a.start.time.slice(0, 10) === todayIn(a.start.time);
  if (name === 'empty') {
    db.assignments = db.assignments.filter((a) => !mine(a));
    return true;
  }
  if (name === 'no-today') {
    db.assignments = db.assignments.filter((a) => !(mine(a) && isToday(a)));
    return true;
  }
  if (name === 'all-done') {
    for (const a of db.assignments.filter((x) => mine(x) && isToday(x))) {
      const day = a.start.time.slice(0, 10);
      const off = offsetOf(a.start.time);
      a.status = 'completed';
      a.boarded = a.passengers;
      a.acknowledgedVersion = a.version;
      a.changes = [];
      a.itinerary = a.itinerary.map((st) => ({ ...st, passedAt: `${day}T${st.time}:00${off}` }));
      // On time: each step at its planned moment, completed exactly at the planned drop-off.
      a.statusHistory = [
        { status: 'on_the_way', at: shiftIso(a.start.time, -20 * 60_000) },
        { status: 'arrived_at_pickup', at: shiftIso(a.start.time, -5 * 60_000) },
        { status: 'in_progress', at: a.start.time },
        { status: 'completed', at: a.end.time },
      ];
    }
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- routes

async function handle(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const path = url.pathname;
  const method = req.method;
  const db = loadDb();

  if (method === 'GET' && path === '/health') return json(res, 200, { ok: true });

  if (method === 'POST' && path === '/auth/login') {
    const { identifier = '', password = '' } = await readBody(req);
    const id = String(identifier).trim().toLowerCase();
    const key = normalizePhone(id);
    const attempts = loginAttempts.get(key) ?? { count: 0, until: 0 };
    const locked = (a) => json(res, 429, { error: 'too_many_attempts', retryAfterSec: Math.ceil((a.until - Date.now()) / 1000) });
    if (attempts.until > Date.now()) return locked(attempts);
    const user = db.users.find(
      (u) => u.email.toLowerCase() === id || normalizePhone(u.phone) === normalizePhone(id),
    );
    if (!user || typeof password !== 'string' || user.password !== password) {
      const next = { count: attempts.until ? 1 : attempts.count + 1, until: 0 };
      if (next.count >= MAX_LOGIN_FAILURES) next.until = Date.now() + LOGIN_LOCK_MS;
      loginAttempts.set(key, next);
      if (next.until) return locked(next);
      return json(res, 401, { error: 'invalid_credentials', message: 'Wrong phone/email or password.' });
    }
    loginAttempts.delete(key);
    const token = randomUUID();
    db.sessions[token] = user.driverId;
    saveDb(db);
    const driver = db.drivers.find((d) => d.id === user.driverId);
    return json(res, 200, { token, driver, dispatch: db.dispatch });
  }

  if (method === 'POST' && path === '/debug/reset') {
    clearFailures();
    const fresh = resetDb({ keepSessions: true });
    return json(res, 200, { ok: true, assignments: fresh.assignments.length });
  }

  if (method === 'POST' && path === '/debug/fail') {
    const { kind, times } = await readBody(req);
    if (kind === 'clear') {
      clearFailures();
      return json(res, 200, { ok: true, cleared: true });
    }
    if (kind === '404') {
      const driverId = authDriver(db, req) ?? db.drivers[0]?.id;
      const moved = reassignNextJob(db, driverId);
      saveDb(db);
      console.log(moved ? `  ⇄ ${moved.id} reassigned from ${driverId} to ${moved.driverId}` : '  ⇄ nothing to reassign');
      return moved ? json(res, 200, { ok: true, reassigned: moved.id }) : json(res, 404, { error: 'no_open_assignment' });
    }
    if (!FAIL_KINDS.includes(kind)) return json(res, 400, { error: 'invalid_kind', kinds: [...FAIL_KINDS, '404', 'clear'] });
    const n = Number.isInteger(times) && times >= 0 ? times : 1;
    failPlan[kind] = n;
    console.log(`  ✗ next ${n} request(s) fail with ${kind}`);
    return json(res, 200, { ok: true, kind, times: n });
  }

  // Everything below needs a session.
  const driverId = authDriver(db, req);
  if (!driverId) return json(res, 401, { error: 'unauthorized' });

  if (method === 'POST' && path === '/auth/logout') {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    delete db.sessions[token];
    saveDb(db);
    return json(res, 200, { ok: true });
  }

  // Is this saved token still signed in? The app asks on launch, before it offers Face ID.
  if (method === 'GET' && path === '/auth/session') return json(res, 200, { ok: true, driverId });

  if (method === 'GET' && path === '/assignments') {
    const list = db.assignments.filter((a) => a.driverId === driverId).map(publicAssignment);
    return json(res, 200, { assignments: list, serverTime: new Date().toISOString() });
  }

  if (method === 'POST' && path === '/debug/scenario') {
    const { name } = await readBody(req);
    if (!applyScenario(db, driverId, name)) return json(res, 400, { error: 'invalid_scenario' });
    saveDb(db);
    return json(res, 200, { ok: true, name });
  }

  if (method === 'POST' && path === '/debug/dispatcher-change') {
    const changed = simulateDispatcherChange(db, driverId);
    saveDb(db);
    return changed ? json(res, 200, { assignment: changed }) : json(res, 404, { error: 'no_open_assignment' });
  }

  const match = /^\/assignments\/([^/]+)\/(status|ack|stops|reports|stops\/undo|reports\/cancel)$/.exec(path);
  if (match && method === 'POST') {
    const [, id, action] = match;
    const a = db.assignments.find((x) => x.id === id && x.driverId === driverId);
    if (!a) return json(res, 404, { error: 'not_found' });
    const body = await readBody(req);
    // Debug '409': dispatch already moved this job on; answer with its current state.
    if (takeFailure('409')) return json(res, 409, { error: 'invalid_transition', assignment: a });

    switch (action) {
      case 'status': {
        const { from, to, at, boarded } = body;
        // Idempotent: a retried request that already landed is a success.
        if (a.status === to) return json(res, 200, { assignment: a });
        const valid = a.status === from && STATUS_FLOW.indexOf(to) === STATUS_FLOW.indexOf(from) + 1;
        if (!valid) return json(res, 409, { error: 'invalid_transition', assignment: a });
        if (a.version > a.acknowledgedVersion) return json(res, 409, { error: 'needs_ack', assignment: a });
        a.status = to;
        a.statusHistory = [...(a.statusHistory ?? []), { status: to, at: at ?? nowIso() }];
        if (to === 'in_progress' && Number.isInteger(boarded) && boarded >= 0) a.boarded = boarded;
        a.updatedAt = nowIso(offsetOf(a.start.time));
        saveDb(db);
        return json(res, 200, { assignment: a });
      }

      case 'ack': {
        const version = Number(body.version);
        if (!Number.isFinite(version) || version > a.version) return json(res, 409, { error: 'invalid_version', assignment: a });
        a.acknowledgedVersion = Math.max(a.acknowledgedVersion, version);
        if (a.acknowledgedVersion === a.version) a.changes = [];
        saveDb(db);
        return json(res, 200, { assignment: a });
      }

      case 'stops': {
        // Check-ins arrive in order; a retry of one that already landed is a success.
        const index = Number(body.index);
        const stop = a.itinerary[index];
        if (!stop) return json(res, 409, { error: 'invalid_stop', assignment: a });
        if (stop.passedAt) return json(res, 200, { assignment: a });
        const next = a.itinerary.findIndex((s) => !s.passedAt);
        if (a.status !== 'in_progress' || index !== next) return json(res, 409, { error: 'invalid_stop', assignment: a });
        stop.passedAt = body.at ?? nowIso(offsetOf(a.start.time));
        saveDb(db);
        return json(res, 200, { assignment: a });
      }

      case 'stops/undo': {
        // Only the most recent check-in can be undone; undoing one that isn't set is a no-op (retry-safe).
        const index = Number(body.index);
        const stop = a.itinerary[index];
        if (!stop) return json(res, 409, { error: 'invalid_stop', assignment: a });
        if (!stop.passedAt) return json(res, 200, { assignment: a });
        if (a.itinerary.slice(index + 1).some((s) => s.passedAt)) return json(res, 409, { error: 'invalid_stop', assignment: a });
        delete stop.passedAt;
        saveDb(db);
        return json(res, 200, { assignment: a });
      }

      case 'reports/cancel': {
        const before = (a.reports ?? []).length;
        a.reports = (a.reports ?? []).filter((r) => r.id !== body.reportId);
        if (a.reports.length !== before) {
          console.log(`  ↺ report ${body.reportId} withdrawn by ${driverId} on ${a.id}`);
          saveDb(db);
        }
        return json(res, 200, { assignment: a });
      }

      case 'reports': {
        const { reportId, code, at } = body;
        if (!REPORT_CODES.includes(code) || !reportId) return json(res, 400, { error: 'invalid_report' });
        a.reports ??= [];
        if (!a.reports.some((r) => r.id === reportId)) {
          a.reports.push({ id: reportId, code, at: at ?? nowIso() });
          console.log(`  ⚠ report from ${driverId} on ${a.id}: ${code}`);
          saveDb(db);
        }
        return json(res, 200, { assignment: a });
      }
    }
  }

  return json(res, 404, { error: 'not_found' });
}

createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return json(res, 204);

  await new Promise((r) => setTimeout(r, DELAY_MS));
  // Sign-out is exempt like the debug routes, so it never uses up a failure meant for the demo.
  const isDebug = req.url?.startsWith('/debug') || req.url?.startsWith('/health') || req.url?.startsWith('/auth/logout');
  if (!isDebug && (Math.random() < FAIL_RATE || takeFailure('off'))) {
    req.socket.destroy(); // looks like a dropped connection to the client
    return;
  }
  if (!isDebug) {
    const isLogin = req.url?.startsWith('/auth/login');
    let forced = null;
    if (takeFailure('429')) forced = [429, { error: 'rate_limited', retryAfterSec: 30 }];
    else if (takeFailure('500')) forced = [500, { error: 'server_error' }];
    // A 401 on the login route would read as a wrong password, so it only hits signed-in requests.
    else if (!isLogin && takeFailure('401')) forced = [401, { error: 'unauthorized' }];
    if (forced) {
      json(res, ...forced);
      console.log(`${req.method} ${req.url} -> ${res.statusCode} (debug)`);
      return;
    }
  }
  try {
    await handle(req, res);
  } catch (err) {
    if (err instanceof BodyTooLarge) {
      json(res, 413, { error: 'payload_too_large' });
      req.destroy();
    } else {
      console.error(err);
      json(res, 500, { error: 'server_error' });
    }
  }
  console.log(`${req.method} ${req.url} -> ${res.statusCode}`);
}).listen(PORT, '0.0.0.0', () => {
  if (RESET_ON_START) resetDb();
  const db = loadDb();
  const seededDay = db.meta.seededAt.slice(0, 10);
  if (REBASE && seededDay !== new Date().toISOString().slice(0, 10)) {
    console.warn(`Data was seeded on ${seededDay}. Run \`npm run server:reset\` to move the schedule to today.`);
  }
  console.log(`Mock API on http://localhost:${PORT} (rebase=${REBASE}, delay=${DELAY_MS}ms, failRate=${FAIL_RATE})`);
  console.log('Login: driver@49x.test or +49 151 12345678, password shuttle123');
});
