/**
 * Copy for the empty and "nothing wrong" states, next to the numbers they show. Error copy lives in
 * shared/api/errors.ts (userMessage); copy about jobs lives in entities/assignment/model/summary.ts. Pure, so the tests can check it.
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
