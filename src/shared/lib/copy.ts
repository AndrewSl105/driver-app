/**
 * Copy for the empty and "nothing wrong" states, next to the numbers they show. Error copy lives in
 * shared/api/errors.ts (userMessage); copy about jobs lives in entities/assignment/model/summary.ts. The text itself is in
 * shared/i18n/en.json. Pure, so the tests can check it.
 */
import { strings, t } from '../i18n';

export const emptyCopy = strings.empty;

export const actionCopy = strings.actions;

/** "Call dispatch · +49 30 1234 5678" */
export const callDispatchLabel = (prettyPhone?: string) =>
  prettyPhone ? t('countdown.callDispatchWithPhone', { action: actionCopy.callDispatch, phone: prettyPhone }) : actionCopy.callDispatch;

/** 299 → "4:59" */
export function formatMmSs(totalSec: number): string {
  const s = Math.max(0, Math.ceil(totalSec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const retryCountdown = (sec: number) => t('countdown.retryingIn', { sec: Math.max(1, Math.ceil(sec)) });
export const tryAgainIn = (sec: number) => t('countdown.tryAgainIn', { time: formatMmSs(sec) });
