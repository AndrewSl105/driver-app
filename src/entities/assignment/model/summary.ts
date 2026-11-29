import { ON_TIME_TOLERANCE_MIN } from './itinerary';
import { completionDelayMinutes, parseWallClock } from './schedule';
import { plural } from '../../../shared/lib/i18n';
import { t } from '../i18n';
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
  const punctual =
    late === 0 ? t('summary.onTime') : trips - late > 0 ? t('summary.someLate', { onTime: trips - late, late }) : t('summary.allLate');
  return t('summary.line', {
    trips: t(`summary.trips${plural(trips)}`, { n: trips }),
    passengers: t(`summary.passengers${plural(passengers)}`, { n: passengers }),
    punctual,
  });
}

/** "the 14:30 Northfield Mfg. shuttle" — how a removed job is named to the driver. */
export function jobPhrase(job: { start: string; client: string; type: AssignmentType }): string {
  const type = t(`summary.type.${job.type}`);
  try {
    return t('summary.jobPhrase', { time: parseWallClock(job.start).time, client: job.client, type });
  } catch {
    // keep it without the time
    return t('summary.jobPhraseNoTime', { client: job.client, type });
  }
}
