// The mock backend's routes and rules, with no Node or browser APIs, so two hosts share them:
//   - server/index.mjs wraps it in node:http and keeps the data in server/data/db.json;
//   - the web demo build (EXPO_PUBLIC_DEMO=1, see ../demoBackend.ts) runs it in the browser, data in localStorage.
//
// Debug failures (see README, "Empty & error states"):
//   POST /debug/fail     { kind: '500' | '401' | '409' | '404' | '429' | 'off' | 'clear', times?: n }
//   POST /debug/scenario { name: 'empty' | 'no-today' | 'all-done' }   (needs the driver's token)

import { cleanPlace, movePickup } from './places.mjs';

export const STATUS_FLOW = ['not_started', 'on_the_way', 'arrived_at_pickup', 'in_progress', 'completed'];
export const REPORT_CODES = ['delay_10', 'traffic', 'breakdown', 'passenger_issue'];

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

/** How far ahead of "now" the first job starts after a reset, so the demo opens on an upcoming job. */
export const FIRST_JOB_LEAD_MIN = 20;
/** An untouched schedule older than this is stale: its first job would already read as late. */
export const STALE_AFTER_MS = 2 * 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/**
 * Slide the whole timetable so its first job starts FIRST_JOB_LEAD_MIN from now (rounded up to 5 min).
 * Every job moves by the same amount, so the order and the gaps between jobs stay as written; the clock
 * times change, and so does which job crosses midnight. Opened at 16:38, the brief's 05:20 job starts at 17:00.
 */
function rebase(seed, nowMs = Date.now()) {
  const firstStart = Math.min(...seed.assignments.map((a) => Date.parse(a.start.time)));
  const step = 5 * 60_000;
  const target = Math.ceil((nowMs + FIRST_JOB_LEAD_MIN * 60_000) / step) * step;
  const ms = target - firstStart;
  const minutes = Math.round(ms / 60_000);
  return seed.assignments.map((a) => ({
    ...a,
    start: { ...a.start, place: cleanPlace(a.start.place), time: shiftIso(a.start.time, ms) },
    end: { ...a.end, time: shiftIso(a.end.time, ms) },
    itinerary: a.itinerary.map((st) => ({ ...st, time: shiftHhmm(st.time, minutes) })),
    updatedAt: shiftIso(a.updatedAt, ms),
  }));
}

function shiftHhmm(hhmm, minutes) {
  const [h, m] = hhmm.split(':').map(Number);
  const total = (((h * 60 + m + minutes) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

const nowIso = (offset = '+01:00') => formatWithOffset(Date.now(), offset);
const todayIn = (iso) => formatWithOffset(Date.now(), offsetOf(iso)).slice(0, 10);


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

const normalizePhone = (v) => v.replace(/[\s()-]/g, '');
const publicAssignment = (a) => a; // hook for hiding server-only fields later

/** Routes destructure the body: anything but a plain object (null, a number, an array) counts as empty. */
const asBody = (b) => (typeof b === 'object' && b !== null && !Array.isArray(b) ? b : {});

// ---------------------------------------------------------------- the API

/** Debug failures, per kind. 'off' drops the connection like a dead network. */
const FAIL_KINDS = ['500', '401', '409', '429', 'off'];
/** Wrong passwords per identifier. The 5th in a row pauses sign-in for 5 minutes (429). */
const MAX_LOGIN_FAILURES = 5;
const LOGIN_LOCK_MS = 5 * 60_000;

/**
 * @param {object} options
 * @param {object} options.seed           the parsed seed.json
 * @param {{ load(): any, save(db: any): void }} options.store  where the data lives between requests
 * @param {() => string} options.newToken  a fresh, unguessable session token
 * @param {boolean} [options.rebase]      slide the seed's timetable so the first job starts soon (default true)
 * @param {(line: string) => void} [options.log]
 */
export function createMockApi({ seed, store, newToken, rebase: shouldRebase = true, log = () => {} }) {
  const failPlan = Object.fromEntries(FAIL_KINDS.map((k) => [k, 0]));
  const loginAttempts = new Map();
  const clearFailures = () => {
    for (const k of FAIL_KINDS) failPlan[k] = 0;
    loginAttempts.clear();
  };
  const takeFailure = (kind) => {
    if (failPlan[kind] <= 0) return false;
    failPlan[kind] -= 1;
    return true;
  };

  /** `keepSessions`: the debug "Reset mock data" keeps drivers signed in (a restart with --reset doesn't). */
  function reset({ keepSessions = false } = {}) {
    const previous = keepSessions ? store.load() : null;
    const db = {
      meta: { seededAt: new Date().toISOString(), scenario: 0 },
      users: seed.users,
      drivers: seed.drivers,
      dispatch: seed.dispatch,
      sessions: previous?.sessions ?? {},
      assignments: shouldRebase ? rebase(seed) : seed.assignments.map((a) => ({ ...a, start: { ...a.start, place: cleanPlace(a.start.place) } })),
    };
    store.save(db);
    return db;
  }

  const load = () => store.load() ?? reset();
  const save = (db) => store.save(db);

  /**
   * Reseed (keeping sessions) when the schedule has gone stale, so whoever opens the demo later lands
   * on an upcoming job, not on one hours overdue. Stale: seeded over STALE_AFTER_MS ago with no job
   * started yet, or over a day ago whatever happened. A driver's work from the last day is kept.
   * Returns true when it reseeded.
   */
  function ensureFresh() {
    const db = store.load();
    if (db && !shouldRebase) return false;
    const age = db ? Date.now() - Date.parse(db.meta?.seededAt ?? '') : NaN;
    const untouched = !!db && db.assignments.every((a) => a.status === 'not_started');
    // A missing or unreadable seededAt (NaN) counts as old.
    const fresh = age < STALE_AFTER_MS || (age < DAY_MS && !untouched);
    if (db && fresh) return false;
    reset({ keepSessions: true });
    return true;
  }

  /** Debug routes, health and sign-out never use up a failure meant for the demo. */
  const isExempt = (path) => path.startsWith('/debug') || path.startsWith('/health') || path.startsWith('/auth/logout');

  /**
   * A debug failure planned for this request, before any route runs: 'drop' (no answer at all, like a
   * dead connection) or a reply. null: handle the request normally.
   */
  function preflight(path) {
    if (isExempt(path)) return null;
    if (takeFailure('off')) return 'drop';
    if (takeFailure('429')) return { status: 429, body: { error: 'rate_limited', retryAfterSec: 30 } };
    if (takeFailure('500')) return { status: 500, body: { error: 'server_error' } };
    // A 401 on the login route would read as a wrong password, so it only hits signed-in requests.
    if (!path.startsWith('/auth/login') && takeFailure('401')) return { status: 401, body: { error: 'unauthorized' } };
    return null;
  }

  /**
   * One request. `token` is the bearer token (or undefined), `body` the parsed JSON body.
   * @returns {{ status: number, body: any }}
   */
  function handle({ method, path, token, body: rawBody }) {
    const reply = (status, body) => ({ status, body });
    const body = asBody(rawBody);
    const db = load();

    if (method === 'GET' && path === '/health') return reply(200, { ok: true });

    if (method === 'POST' && path === '/auth/login') {
      const { identifier = '', password = '' } = body;
      const id = String(identifier).trim().toLowerCase();
      const key = normalizePhone(id);
      const attempts = loginAttempts.get(key) ?? { count: 0, until: 0 };
      const locked = (a) => reply(429, { error: 'too_many_attempts', retryAfterSec: Math.ceil((a.until - Date.now()) / 1000) });
      if (attempts.until > Date.now()) return locked(attempts);
      const user = db.users.find((u) => u.email.toLowerCase() === id || normalizePhone(u.phone) === normalizePhone(id));
      if (!user || typeof password !== 'string' || user.password !== password) {
        const next = { count: attempts.until ? 1 : attempts.count + 1, until: 0 };
        if (next.count >= MAX_LOGIN_FAILURES) next.until = Date.now() + LOGIN_LOCK_MS;
        loginAttempts.set(key, next);
        if (next.until) return locked(next);
        return reply(401, { error: 'invalid_credentials', message: 'Wrong phone/email or password.' });
      }
      loginAttempts.delete(key);
      const newSession = newToken();
      db.sessions[newSession] = user.driverId;
      save(db);
      const driver = db.drivers.find((d) => d.id === user.driverId);
      return reply(200, { token: newSession, driver, dispatch: db.dispatch });
    }

    if (method === 'POST' && path === '/debug/reset') {
      clearFailures();
      const fresh = reset({ keepSessions: true });
      return reply(200, { ok: true, assignments: fresh.assignments.length });
    }

    // Own keys only: "Bearer constructor" must not resolve to something inherited from Object.prototype.
    const driverId = token && Object.hasOwn(db.sessions, token) ? db.sessions[token] : undefined;

    if (method === 'POST' && path === '/debug/fail') {
      const { kind, times } = body;
      if (kind === 'clear') {
        clearFailures();
        return reply(200, { ok: true, cleared: true });
      }
      if (kind === '404') {
        const who = driverId ?? db.drivers[0]?.id;
        const moved = reassignNextJob(db, who);
        save(db);
        log(moved ? `  ⇄ ${moved.id} reassigned from ${who} to ${moved.driverId}` : '  ⇄ nothing to reassign');
        return moved ? reply(200, { ok: true, reassigned: moved.id }) : reply(404, { error: 'no_open_assignment' });
      }
      if (!FAIL_KINDS.includes(kind)) return reply(400, { error: 'invalid_kind', kinds: [...FAIL_KINDS, '404', 'clear'] });
      const n = Number.isInteger(times) && times >= 0 ? times : 1;
      failPlan[kind] = n;
      log(`  ✗ next ${n} request(s) fail with ${kind}`);
      return reply(200, { ok: true, kind, times: n });
    }

    // Everything below needs a session.
    if (!driverId) return reply(401, { error: 'unauthorized' });

    if (method === 'POST' && path === '/auth/logout') {
      delete db.sessions[token];
      save(db);
      return reply(200, { ok: true });
    }

    // Is this saved token still signed in? The app asks on launch, before it offers Face ID.
    if (method === 'GET' && path === '/auth/session') return reply(200, { ok: true, driverId });

    if (method === 'GET' && path === '/assignments') {
      const list = db.assignments.filter((a) => a.driverId === driverId).map(publicAssignment);
      return reply(200, { assignments: list, serverTime: new Date().toISOString() });
    }

    if (method === 'POST' && path === '/debug/scenario') {
      if (!applyScenario(db, driverId, body.name)) return reply(400, { error: 'invalid_scenario' });
      save(db);
      return reply(200, { ok: true, name: body.name });
    }

    if (method === 'POST' && path === '/debug/dispatcher-change') {
      const changed = simulateDispatcherChange(db, driverId);
      save(db);
      return changed ? reply(200, { assignment: changed }) : reply(404, { error: 'no_open_assignment' });
    }

    const match = /^\/assignments\/([^/]+)\/(status|ack|stops|reports|stops\/undo|reports\/cancel)$/.exec(path);
    if (match && method === 'POST') {
      const [, id, action] = match;
      const a = db.assignments.find((x) => x.id === id && x.driverId === driverId);
      if (!a) return reply(404, { error: 'not_found' });
      // Debug '409': dispatch already moved this job on; answer with its current state.
      if (takeFailure('409')) return reply(409, { error: 'invalid_transition', assignment: a });

      switch (action) {
        case 'status': {
          const { from, to, at, boarded } = body;
          // Idempotent: a retried request that already landed is a success.
          if (a.status === to) return reply(200, { assignment: a });
          const valid = a.status === from && STATUS_FLOW.indexOf(to) === STATUS_FLOW.indexOf(from) + 1;
          if (!valid) return reply(409, { error: 'invalid_transition', assignment: a });
          if (a.version > a.acknowledgedVersion) return reply(409, { error: 'needs_ack', assignment: a });
          a.status = to;
          a.statusHistory = [...(a.statusHistory ?? []), { status: to, at: at ?? nowIso() }];
          if (to === 'in_progress' && Number.isInteger(boarded) && boarded >= 0) a.boarded = boarded;
          a.updatedAt = nowIso(offsetOf(a.start.time));
          save(db);
          return reply(200, { assignment: a });
        }

        case 'ack': {
          const version = Number(body.version);
          if (!Number.isFinite(version) || version > a.version) return reply(409, { error: 'invalid_version', assignment: a });
          a.acknowledgedVersion = Math.max(a.acknowledgedVersion, version);
          if (a.acknowledgedVersion === a.version) a.changes = [];
          save(db);
          return reply(200, { assignment: a });
        }

        case 'stops': {
          // Check-ins arrive in order; a retry of one that already landed is a success.
          const index = Number(body.index);
          const stop = a.itinerary[index];
          if (!stop) return reply(409, { error: 'invalid_stop', assignment: a });
          if (stop.passedAt) return reply(200, { assignment: a });
          const next = a.itinerary.findIndex((s) => !s.passedAt);
          if (a.status !== 'in_progress' || index !== next) return reply(409, { error: 'invalid_stop', assignment: a });
          stop.passedAt = body.at ?? nowIso(offsetOf(a.start.time));
          save(db);
          return reply(200, { assignment: a });
        }

        case 'stops/undo': {
          // Only the most recent check-in can be undone; undoing one that isn't set is a no-op (retry-safe).
          const index = Number(body.index);
          const stop = a.itinerary[index];
          if (!stop) return reply(409, { error: 'invalid_stop', assignment: a });
          if (!stop.passedAt) return reply(200, { assignment: a });
          if (a.itinerary.slice(index + 1).some((s) => s.passedAt)) return reply(409, { error: 'invalid_stop', assignment: a });
          delete stop.passedAt;
          save(db);
          return reply(200, { assignment: a });
        }

        case 'reports/cancel': {
          const before = (a.reports ?? []).length;
          a.reports = (a.reports ?? []).filter((r) => r.id !== body.reportId);
          if (a.reports.length !== before) {
            log(`  ↺ report ${body.reportId} withdrawn by ${driverId} on ${a.id}`);
            save(db);
          }
          return reply(200, { assignment: a });
        }

        case 'reports': {
          const { reportId, code, at } = body;
          if (!REPORT_CODES.includes(code) || !reportId) return reply(400, { error: 'invalid_report' });
          a.reports ??= [];
          if (!a.reports.some((r) => r.id === reportId)) {
            a.reports.push({ id: reportId, code, at: at ?? nowIso() });
            log(`  ⚠ report from ${driverId} on ${a.id}: ${code}`);
            save(db);
          }
          return reply(200, { assignment: a });
        }
      }
    }

    return reply(404, { error: 'not_found' });
  }

  return { reset, load, ensureFresh, preflight, handle };
}
