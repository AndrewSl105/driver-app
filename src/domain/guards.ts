import { REPORT_CODES } from './reports';
import { STATUS_FLOW } from './status';
import type { Assignment, AssignmentStatus, PendingOp, ReportCode, Session } from './types';

/**
 * Runtime checks at the two trust boundaries: what the server sends and what was read back from disk.
 * TypeScript's types end there. A reply or a saved file with the wrong shape must be refused (or
 * skipped) here, not crash a screen later, or worse, crash the app on every start.
 *
 * Deliberately structural and small: only the fields the app reads without a fallback are checked.
 * Pure: no React Native imports, so the node tests load it.
 */

type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNonEmptyStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isIndex = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isStatus = (v: unknown): v is AssignmentStatus => STATUS_FLOW.includes(v as AssignmentStatus);
const isReportCode = (v: unknown): v is ReportCode => REPORT_CODES.includes(v as ReportCode);
const optional = (v: unknown, check: (x: unknown) => boolean) => v === undefined || v === null || check(v);

const isEndpoint = (v: unknown) => isRec(v) && isStr(v.time) && isStr(v.place);

export function isSession(v: unknown): v is Session {
  return (
    isRec(v) &&
    isNonEmptyStr(v.token) &&
    isRec(v.driver) &&
    isNonEmptyStr(v.driver.id) &&
    isStr(v.driver.name) &&
    isRec(v.dispatch) &&
    isStr(v.dispatch.name) &&
    isStr(v.dispatch.phone)
  );
}

export function isAssignment(v: unknown): v is Assignment {
  return (
    isRec(v) &&
    isNonEmptyStr(v.id) &&
    isStr(v.client) &&
    (v.type === 'shuttle' || v.type === 'transfer') &&
    isStatus(v.status) &&
    isEndpoint(v.start) &&
    isEndpoint(v.end) &&
    isRec(v.bus) &&
    isStr(v.bus.plate) &&
    isNum(v.bus.seats) &&
    isNum(v.passengers) &&
    isNum(v.version) &&
    isNum(v.acknowledgedVersion) &&
    Array.isArray(v.itinerary) &&
    v.itinerary.every((s) => isRec(s) && isStr(s.time) && isStr(s.stop) && optional(s.passedAt, isStr)) &&
    Array.isArray(v.changes) &&
    v.changes.every((c) => isRec(c) && isStr(c.field) && isStr(c.from) && isStr(c.to)) &&
    optional(v.statusHistory, (h) => Array.isArray(h) && h.every((e) => isRec(e) && isStatus(e.status) && isStr(e.at))) &&
    optional(v.reports, (r) => Array.isArray(r) && r.every((e) => isRec(e) && isStr(e.id) && isReportCode(e.code) && isStr(e.at))) &&
    optional(v.notes, isStr) &&
    optional(v.boarded, isNum)
  );
}

export function isPendingOp(v: unknown): v is PendingOp {
  if (!isRec(v) || !isNonEmptyStr(v.opId) || !isNonEmptyStr(v.assignmentId) || !isStr(v.at)) return false;
  switch (v.kind) {
    case 'status':
      return isStatus(v.from) && isStatus(v.to) && optional(v.boarded, isIndex);
    case 'ack':
      return isNum(v.version);
    case 'stop':
    case 'unstop':
      return isIndex(v.index);
    case 'report':
      return isReportCode(v.code);
    case 'cancel_report':
      return isNonEmptyStr(v.reportId);
    default:
      return false;
  }
}

/** A server reply that should carry a list of jobs. Throws on a reply that isn't one. */
export function parseAssignmentList(v: unknown): Assignment[] {
  if (!Array.isArray(v) || !v.every(isAssignment)) throw new TypeError('Malformed assignment list');
  return v;
}

export interface StoredSnapshot {
  server: Assignment[];
  outbox: PendingOp[];
  lastSyncedAt: string | null;
}

/**
 * What was saved on this phone. Unlike a server reply it is salvaged rather than refused: a damaged
 * job is dropped from the cached list (the next sync brings it back), and every queued driver update
 * that is still readable is kept, because that is work the driver has already done.
 */
export function parseSnapshot(v: unknown): StoredSnapshot | null {
  if (!isRec(v)) return null;
  const server = Array.isArray(v.server) ? v.server.filter(isAssignment) : [];
  const outbox = Array.isArray(v.outbox) ? v.outbox.filter(isPendingOp) : [];
  // A list that lost entries is no longer "the schedule as of then": don't present it as synced.
  const intact = Array.isArray(v.server) && server.length === v.server.length;
  const lastSyncedAt = intact && isStr(v.lastSyncedAt) && Number.isFinite(Date.parse(v.lastSyncedAt)) ? v.lastSyncedAt : null;
  return { server, outbox, lastSyncedAt };
}
