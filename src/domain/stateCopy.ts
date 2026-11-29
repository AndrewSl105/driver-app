import { ON_TIME_TOLERANCE_MIN } from './itinerary';
import { completionDelayMinutes, parseWallClock } from './schedule';
import type { Assignment, AssignmentType } from './types';

/**
 * Copy for the empty and "nothing wrong" states, next to the numbers they show. Error copy lives in
 * src/data/errors.ts (userMessage). Pure, so the tests can check it.
 */

export const emptyCopy = {
  noJobs: {
    title: 'No jobs scheduled',
    body: 'Nothing is assigned to you for today or the coming days. New jobs appear here automatically.',
  },
  dayOff: 'No jobs today · enjoy the day off',
  allDone: 'All of today’s jobs are done',
  directTransfer: {
    title: 'Direct transfer',
    body: 'No stops on the way. Drive from pickup straight to drop-off.',
  },
  mapsFailed: 'Couldn’t open maps',
  mapsCopyHint: 'Press and hold the address to copy it.',
  noAddress: 'No address for this place',
  slowLoad: 'Taking longer than usual…',
  faceIdRenewFailed: 'Face ID can’t renew this session. Sign in with your password.',
  signInAgainAvailable: 'You can sign in again now.',
  retryingNow: 'Trying to reach dispatch again.',
};

export const actionCopy = {
  refresh: 'Refresh',
  tryAgain: 'Try again',
  retryNow: 'Retry now',
  callDispatch: 'Call dispatch',
  backToList: 'Back to my assignments',
  reload: 'Reload the app',
  signIn: 'Sign in',
  useFaceId: 'Use Face ID',
  copyAddress: 'Copy address',
};

/** "Call dispatch · +49 30 1234 5678" */
export const callDispatchLabel = (prettyPhone?: string) =>
  prettyPhone ? `${actionCopy.callDispatch} · ${prettyPhone}` : actionCopy.callDispatch;

/** 299 → "4:59" */
export function formatMmSs(totalSec: number): string {
  const s = Math.max(0, Math.ceil(totalSec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const retryCountdown = (sec: number) => `Retrying in ${Math.max(1, Math.ceil(sec))} s…`;
export const tryAgainIn = (sec: number) => `Try again in ${formatMmSs(sec)}`;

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
