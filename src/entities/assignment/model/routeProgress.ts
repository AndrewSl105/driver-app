import { t } from '../i18n';
import { plannedStopTimes, punctuality, scheduleStatus, type Punctuality } from './itinerary';
import { completionDelayMinutes, formatClockAt, parseWallClock, toEpoch } from './schedule';
import type { Assignment, AssignmentStatus } from './types';

/**
 * The hero card's border is the whole job as one lap: start → pickup → stops → drop-off.
 * Everything here is pure (no measuring), so the drawing code only maps fractions to pixels.
 */

// ---------------------------------------------------------------- geometry

export interface RoadBox {
  /** Width and height of the road's rounded rectangle, and its corner radius. */
  w: number;
  h: number;
  r: number;
}

/** Share of the lap that is road: the rest is a gap so the finish and the start don't touch. */
export const LAP_SHARE = 0.94;
/** The "on the way" leg (start → pickup) always takes this share of the lap. */
export const PICKUP_FRACTION = 0.22;
/** While moving, the bus stops this far (as a share of the leg) before a point not yet checked in. */
export const WAIT_BEFORE = 0.93;
/** The departure leg is planned to start this long before the pickup time. */
export const DEPART_LEAD_MS = 20 * 60_000;

export function perimeter({ w, h, r }: RoadBox): number {
  'worklet';
  return 2 * (w - 2 * r) + 2 * (h - 2 * r) + 2 * Math.PI * r;
}

/** Usable lap length L. */
export function lapLength(box: RoadBox): number {
  'worklet';
  return perimeter(box) * LAP_SHARE;
}

export interface RoadPoint {
  x: number;
  y: number;
  /** Direction of travel in degrees (0 = right, 90 = down). */
  headingDeg: number;
}

/**
 * A point s along the road, clockwise from the top edge at x = r: top straight, top-right arc,
 * right straight, bottom-right arc, bottom straight, bottom-left arc, left straight, top-left arc.
 */
export function pointAt(s: number, { w, h, r }: RoadBox): RoadPoint {
  'worklet';
  const sw = w - 2 * r;
  const sh = h - 2 * r;
  const q = (Math.PI * r) / 2;
  const P = 2 * sw + 2 * sh + 4 * q;
  let d = ((s % P) + P) % P;
  // straights: x0, y0, dx, dy  ·  arcs: cx, cy, start angle (radians)
  const lines = [
    [r, 0, 1, 0],
    [w, r, 0, 1],
    [w - r, h, -1, 0],
    [0, h - r, 0, -1],
  ];
  const arcs = [
    [w - r, r, -Math.PI / 2],
    [w - r, h - r, 0],
    [r, h - r, Math.PI / 2],
    [r, r, Math.PI],
  ];
  for (let i = 0; i < 4; i++) {
    const len = i % 2 === 0 ? sw : sh;
    if (d <= len) {
      const [x0, y0, dx, dy] = lines[i];
      return { x: x0 + dx * d, y: y0 + dy * d, headingDeg: (Math.atan2(dy, dx) * 180) / Math.PI };
    }
    d -= len;
    if (d <= q) {
      const [cx, cy, a0] = arcs[i];
      const th = a0 + d / r;
      return { x: cx + r * Math.cos(th), y: cy + r * Math.sin(th), headingDeg: (th * 180) / Math.PI + 90 };
    }
    d -= q;
  }
  return { x: r, y: 0, headingDeg: 0 };
}

/** SVG path for the whole loop, starting at s = 0 (so dash offsets line up with `pointAt`). */
export function roadPathD({ w, h, r }: RoadBox): string {
  return (
    `M${r},0 H${w - r} A${r},${r} 0 0 1 ${w},${r} V${h - r} A${r},${r} 0 0 1 ${w - r},${h} ` +
    `H${r} A${r},${r} 0 0 1 0,${h - r} V${r} A${r},${r} 0 0 1 ${r},0`
  );
}

// ---------------------------------------------------------------- checkpoints

export type CheckpointKind = 'start' | 'pickup' | 'stop' | 'dropoff';

export interface Checkpoint {
  kind: CheckpointKind;
  label: string;
  /** "HH:mm" in the job's own time zone. */
  time: string;
  plannedMs: number;
  /** Position as a share of the usable lap L (0 … 1). */
  fraction: number;
  /** When the driver reached it, if they have. */
  actualMs?: number;
}

interface RoutePoint {
  label: string;
  time: string;
  plannedMs: number;
  passedAt?: string;
}

/** Pickup, stops and drop-off. Jobs with fewer than two itinerary stops use their start and end. */
function routePoints(a: Assignment): RoutePoint[] {
  if (a.itinerary.length >= 2) {
    const planned = plannedStopTimes(a);
    return a.itinerary.map((s, i) => ({ label: s.stop, time: s.time, plannedMs: planned[i], passedAt: s.passedAt }));
  }
  const hhmm = (iso: string) => iso.slice(11, 16);
  return [
    { label: a.start.place, time: hhmm(a.start.time), plannedMs: toEpoch(a.start.time), passedAt: a.itinerary[0]?.passedAt },
    { label: a.end.place, time: hhmm(a.end.time), plannedMs: toEpoch(a.end.time) },
  ];
}

const eventAt = (a: Assignment, status: AssignmentStatus): number | undefined => {
  const e = [...(a.statusHistory ?? [])].reverse().find((x) => x.status === status);
  return e ? toEpoch(e.at) : undefined;
};

/**
 * The lap's checkpoints. The start sits at 0, the pickup at 22 %, the drop-off at 100 %, and the
 * stops in between are spaced by their planned times (plannedStopTimes handles midnight).
 */
export function checkpoints(a: Assignment): Checkpoint[] {
  const pts = routePoints(a);
  const first = pts[0];
  const last = pts[pts.length - 1];
  const span = last.plannedMs - first.plannedMs;
  const startMs = first.plannedMs - DEPART_LEAD_MS;
  const start: Checkpoint = {
    kind: 'start',
    label: t('checkpoint.start'),
    time: formatClockAt(new Date(startMs).toISOString(), parseWallClock(a.start.time).offsetMinutes),
    plannedMs: startMs,
    fraction: 0,
    actualMs: eventAt(a, 'on_the_way'),
  };
  const rest = pts.map((p, i): Checkpoint => {
    const kind: CheckpointKind = i === 0 ? 'pickup' : i === pts.length - 1 ? 'dropoff' : 'stop';
    const byTime = span > 0 ? (p.plannedMs - first.plannedMs) / span : i / (pts.length - 1);
    return {
      kind,
      label: p.label,
      time: p.time,
      plannedMs: p.plannedMs,
      fraction: i === 0 ? PICKUP_FRACTION : PICKUP_FRACTION + (1 - PICKUP_FRACTION) * Math.min(1, Math.max(0, byTime)),
      actualMs: p.passedAt ? toEpoch(p.passedAt) : undefined,
    };
  });
  // Arriving at the pickup counts as reaching it, even before its stop is checked off.
  const arrived = eventAt(a, 'arrived_at_pickup');
  if (rest[0].actualMs === undefined && arrived !== undefined) rest[0].actualMs = arrived;
  return [start, ...rest];
}

// ---------------------------------------------------------------- punctuality

/**
 * How the trip stands against the plan, for the job screen header: while in progress the delay at
 * the last stop (or an overdue next one), once completed the drop-off delay. Null when there's
 * nothing to say yet. Starting the trip counts as leaving the pickup even if its stop wasn't ticked off.
 */
export function tripPunctuality(a: Assignment, nowMs: number): Punctuality | null {
  if (a.status === 'completed') {
    const d = completionDelayMinutes(a);
    return d === null ? null : punctuality(d);
  }
  if (a.status !== 'in_progress') return null;
  const startedAt = eventAt(a, 'in_progress');
  const forSchedule =
    a.itinerary[0] && !a.itinerary[0].passedAt && startedAt !== undefined
      ? { ...a, itinerary: a.itinerary.map((s, i) => (i === 0 ? { ...s, passedAt: new Date(startedAt).toISOString() } : s)) }
      : a;
  return scheduleStatus(forSchedule, nowMs);
}

// ---------------------------------------------------------------- progress

export interface RouteProgress {
  /** Index into checkpoints() of the last point reached; −1 before the job starts. */
  reachedIndex: number;
  /** The next point to reach (null once completed). */
  nextIndex: number | null;
  /** Parked at the pickup while passengers board. */
  boarding: boolean;
  /** Where the bus should be, as a share of the lap L. */
  targetFraction: number;
  punctuality: Punctuality;
  completed: boolean;
}

const minutes = (ms: number) => Math.round(ms / 60_000);
/** Only lateness matters for an upcoming departure: being early is simply "on time". */
const lateness = (deltaMin: number): Punctuality => punctuality(Math.max(0, deltaMin));

/**
 * Where the bus is on the lap. While moving it follows the clock from the last point reached toward
 * the next, but never passes a point the driver hasn't checked in at: it waits just before it.
 */
export function routeProgress(a: Assignment, nowMs: number): RouteProgress {
  const cps = checkpoints(a);
  const last = cps.length - 1;
  const startLate = lateness(minutes(nowMs - toEpoch(a.start.time)));

  const moving = (from: number, departedMs: number): number => {
    const to = from + 1;
    const span = cps[to].plannedMs - Math.max(departedMs, cps[from].plannedMs);
    const f = span > 0 ? Math.min(WAIT_BEFORE, Math.max(0, (nowMs - departedMs) / span)) : WAIT_BEFORE;
    return cps[from].fraction + f * (cps[to].fraction - cps[from].fraction);
  };

  switch (a.status) {
    case 'not_started':
      return { reachedIndex: -1, nextIndex: 0, boarding: false, targetFraction: 0, punctuality: startLate, completed: false };

    case 'on_the_way':
      return {
        reachedIndex: 0,
        nextIndex: 1,
        boarding: false,
        targetFraction: moving(0, cps[0].actualMs ?? nowMs),
        punctuality: startLate,
        completed: false,
      };

    case 'arrived_at_pickup': {
      const arrived = cps[1].actualMs;
      return {
        reachedIndex: 1,
        nextIndex: 2,
        boarding: true,
        targetFraction: cps[1].fraction,
        punctuality: arrived !== undefined ? lateness(minutes(arrived - cps[1].plannedMs)) : startLate,
        completed: false,
      };
    }

    case 'in_progress': {
      // The last stop with passedAt (at least the pickup).
      let reached = 1;
      for (let i = 2; i <= last; i++) if (cps[i].actualMs !== undefined) reached = i;
      const sched = tripPunctuality(a, nowMs) ?? ({ kind: 'on_time' } as Punctuality);
      if (reached >= last) {
        return { reachedIndex: last, nextIndex: null, boarding: false, targetFraction: 1, punctuality: sched, completed: false };
      }
      // Left the pickup when the trip started (or when it was checked off, if that's later).
      const departed =
        reached === 1
          ? Math.max(cps[1].actualMs ?? 0, eventAt(a, 'in_progress') ?? 0) || nowMs
          : (cps[reached].actualMs ?? nowMs);
      return {
        reachedIndex: reached,
        nextIndex: reached + 1,
        boarding: false,
        targetFraction: moving(reached, departed),
        punctuality: sched,
        completed: false,
      };
    }

    case 'completed': {
      const delay = completionDelayMinutes(a);
      return {
        reachedIndex: last,
        nextIndex: null,
        boarding: false,
        targetFraction: 1,
        punctuality: delay === null ? { kind: 'on_time' } : punctuality(delay),
        completed: true,
      };
    }
  }
}
