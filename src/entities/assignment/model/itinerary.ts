import { t } from '../i18n';
import type { Assignment } from './types';
import { formatDuration, parseWallClock, shownDelayMinutes } from './schedule';

/**
 * Itinerary check-in.
 *
 * Stops carry a bare "HH:mm" in the operator's time zone. A stop belongs to the day the job starts,
 * and rolls to the next day only when its time jumps back by more than 12 h from the stop before
 * (22:45 → 23:50 → 00:40 means the last stop is after midnight). A small step back (a pickup listed
 * a minute before `start.time`, or a dispatcher change that moved `start` but not the stops) is a data
 * glitch on the same day, not midnight.
 */

const DAY_MS = 86_400_000;
/** A step back larger than this between consecutive times means the trip crossed midnight. */
const ROLLOVER_MIN = 12 * 60;
/** A delay beyond this is a data error (e.g. a wrong day), not a real one: show nothing instead. */
export const MAX_PLAUSIBLE_DELAY_MIN = 6 * 60;
/** Within this many minutes of the plan counts as on time. */
export const ON_TIME_TOLERANCE_MIN = 2;

const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** Planned instant (epoch ms) of every stop, in itinerary order. */
export function plannedStopTimes(a: Pick<Assignment, 'start' | 'itinerary'>): number[] {
  const { date, time, offsetMinutes } = parseWallClock(a.start.time);
  const midnight = Date.parse(`${date}T00:00:00Z`) - offsetMinutes * 60_000;
  let day = 0;
  let prev = toMinutes(time);
  return a.itinerary.map((s) => {
    const mins = toMinutes(s.time);
    if (prev - mins > ROLLOVER_MIN) day += 1;
    prev = mins;
    return midnight + day * DAY_MS + mins * 60_000;
  });
}

/** Index of the next stop to check off, or -1 when every stop is passed. */
export function nextStopIndex(a: Pick<Assignment, 'itinerary'>): number {
  return a.itinerary.findIndex((s) => !s.passedAt);
}

/** Stops are checked off in order, and only while the trip is underway. */
export function canCheckIn(a: Pick<Assignment, 'status' | 'itinerary'>, index: number): boolean {
  return a.status === 'in_progress' && index >= 0 && index === nextStopIndex(a);
}

export type Punctuality = { kind: 'on_time' } | { kind: 'late' | 'early'; minutes: number };

/** Signed minutes: positive = late. */
export function punctuality(deltaMinutes: number): Punctuality {
  if (Math.abs(deltaMinutes) <= ON_TIME_TOLERANCE_MIN) return { kind: 'on_time' };
  return deltaMinutes > 0 ? { kind: 'late', minutes: deltaMinutes } : { kind: 'early', minutes: -deltaMinutes };
}

/** How late (positive) or early (negative) a passed stop was, in whole minutes. Null when implausible or too early to show. */
export function stopDelayMinutes(a: Pick<Assignment, 'start' | 'itinerary'>, index: number): number | null {
  const passedAt = a.itinerary[index]?.passedAt;
  if (!passedAt) return null;
  const delta = Math.round((Date.parse(passedAt) - plannedStopTimes(a)[index]) / 60_000);
  return Math.abs(delta) > MAX_PLAUSIBLE_DELAY_MIN ? null : shownDelayMinutes(delta);
}

/**
 * Where the driver stands against the plan right now:
 *  - the delay at the last stop checked off, and
 *  - if the next stop is already overdue, at least that much (you can't be on time for a stop you haven't reached).
 * Null before the first check-in when nothing is overdue yet.
 */
export function scheduleStatus(a: Pick<Assignment, 'start' | 'itinerary'>, nowMs: number): Punctuality | null {
  const planned = plannedStopTimes(a);
  const next = nextStopIndex(a);
  const lastPassed = next === -1 ? a.itinerary.length - 1 : next - 1;

  let delta: number | null = lastPassed >= 0 ? stopDelayMinutes(a, lastPassed) : null;
  if (next !== -1) {
    const overdue = Math.round((nowMs - planned[next]) / 60_000);
    if (overdue > ON_TIME_TOLERANCE_MIN) delta = Math.max(delta ?? overdue, overdue);
  }
  if (delta === null || Math.abs(delta) > MAX_PLAUSIBLE_DELAY_MIN) return null;
  return punctuality(delta);
}

export function formatPunctuality(p: Punctuality): string {
  if (p.kind === 'on_time') return t('punctuality.onTime');
  const duration = formatDuration(p.minutes); // "678 min" reads as noise; "11 h 18 min" doesn't
  return p.kind === 'late' ? t('punctuality.late', { duration }) : t('punctuality.early', { duration });
}
