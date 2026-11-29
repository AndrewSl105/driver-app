import { ON_TIME_TOLERANCE_MIN } from './itinerary';
import { completionDelayMinutes, parseWallClock } from './schedule';
import type { Assignment, AssignmentType } from './types';

/** Copy about a day's jobs. Pure, so the tests can check it. */

export interface DaySummary {
  trips: number;
  passengers: number;
  /** Trips completed later than the tolerance. */
  late: number;
}

export function daySummary(jobs: readonly Assignment[]): DaySummary {
  const done = jobs.filter((a) => a.status === 'completed');
  let late = 0;
  for (const a of done) {
    const d = completionDelayMinutes(a);
    if (d !== null && d > ON_TIME_TOLERANCE_MIN) late += 1;
  }
  return { trips: done.length, passengers: done.reduce((n, a) => n + (a.boarded ?? a.passengers), 0), late };
}

/** "3 trips · 147 passengers · on time." */
export function daySummaryLine({ trips, passengers, late }: DaySummary): string {
  const t = `${trips} trip${trips === 1 ? '' : 's'}`;
  const p = `${passengers} passenger${passengers === 1 ? '' : 's'}`;
  const punctual = late === 0 ? 'on time' : trips - late > 0 ? `${trips - late} on time, ${late} late` : 'all late';
  return `${t} · ${p} · ${punctual}.`;
}

/** "the 14:30 Northfield Mfg. shuttle" — how a removed job is named to the driver. */
export function jobPhrase(job: { start: string; client: string; type: AssignmentType }): string {
  let time = '';
  try {
    time = `${parseWallClock(job.start).time} `;
  } catch {
    // keep it without the time
  }
  return `the ${time}${job.client} ${job.type}`;
}
