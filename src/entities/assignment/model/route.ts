import { plural } from '../../../shared/lib/i18n';
import { t } from '../i18n';
import { plannedStopTimes } from './itinerary';
import { splitPlace } from './place';
import { dateKeyAt, daysBetween, durationMinutes, formatDuration, parseWallClock } from './schedule';
import type { Assignment, GeoPoint } from './types';

/**
 * The job's route before the trip, as one list: pickup → stops in between → drop-off.
 *
 * `start` and `end` carry the full place ("Riverside Depot, Gate A"); the itinerary repeats them as its
 * first and last entries by name only ("Riverside Depot"). Those two entries are dropped so no place or
 * time shows twice. If they don't match `start` / `end` (a dispatcher edited one and not the other),
 * they stay as ordinary stops: never hide a stop the driver has to make.
 */

export interface RoutePoint {
  /** "HH:mm" wall clock in the operator's zone. */
  time: string;
  /** Days after the job's start day (1 = past midnight). */
  dayOffset: number;
  name: string;
  /** Gate, bay, terminal… Null when the place has none. */
  detail: string | null;
  location?: GeoPoint;
}

export interface RoutePlan {
  pickup: RoutePoint;
  stops: RoutePoint[];
  dropoff: RoutePoint;
  durationMinutes: number;
  /** "40 min · 2 stops", "40 min · direct". */
  summary: string;
}

const SEPARATOR_AT_START = /^\s*[,·]\s*/;
const norm = (s: string) => s.trim().toLowerCase();

/**
 * Splits `place` using the itinerary's name for it when that name is a prefix of the place:
 * "Airport, Terminal 1, Coach Park C" with stop "Airport, Terminal 1" → name "Airport, Terminal 1",
 * detail "Coach Park C". Null when the stop is a different place.
 */
function matchPlace(place: string, stop: string): { name: string; detail: string | null } | null {
  const p = place.trim();
  const s = stop.trim();
  if (!s) return null;
  if (norm(p) === norm(s)) return { name: s, detail: null };
  // The place continues after the stop's name with ", " or " · " (any spacing): the rest is the detail.
  if (!norm(p).startsWith(norm(s))) return null;
  const tail = p.slice(s.length);
  if (!SEPARATOR_AT_START.test(tail)) return null;
  const rest = tail.replace(SEPARATOR_AT_START, '').trim();
  return { name: s, detail: rest || null };
}

export function buildRoute(a: Pick<Assignment, 'start' | 'end' | 'itinerary'>): RoutePlan {
  const start = parseWallClock(a.start.time);
  const end = parseWallClock(a.end.time);
  const planned = plannedStopTimes(a);
  const it = a.itinerary;

  const first = it.length > 0 ? matchPlace(a.start.place, it[0].stop) : null;
  const from = first ? 1 : 0;
  const lastIdx = it.length - 1;
  const last = lastIdx >= from ? matchPlace(a.end.place, it[lastIdx].stop) : null;
  const to = last ? lastIdx : it.length;

  const pickupName = first ?? splitPlace(a.start.place);
  const dropoffName = last ?? splitPlace(a.end.place);

  const stops: RoutePoint[] = it.slice(from, to).map((s, k) => {
    const i = from + k;
    return {
      time: s.time,
      dayOffset: Math.max(0, daysBetween(start.date, dateKeyAt(planned[i], start.offsetMinutes))),
      // A stop is shown by its full itinerary name.
      name: s.stop.trim(),
      detail: null,
      location: s.location,
    };
  });

  const minutes = durationMinutes(a);
  const n = stops.length;
  return {
    pickup: { time: start.time, dayOffset: 0, ...pickupName, location: a.start.location },
    stops,
    dropoff: {
      time: end.time,
      dayOffset: Math.max(0, daysBetween(start.date, end.date)),
      ...dropoffName,
      location: a.end.location,
    },
    durationMinutes: minutes,
    summary: t('route.summary', { duration: formatDuration(minutes), stops: n === 0 ? t('route.direct') : t(`route.stops${plural(n)}`, { n }) }),
  };
}

/** Stops shown before "+N more stops". */
export const ROUTE_STOPS_VISIBLE = 4;
