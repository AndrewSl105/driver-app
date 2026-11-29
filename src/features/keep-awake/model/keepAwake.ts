import type { AssignmentStatus } from '../../../entities/assignment/core';

/** The trip is under way from "I'm on the way" until it's completed: the phone sits in the dash mount. */
const TRIP_STATUSES: ReadonlySet<AssignmentStatus> = new Set(['on_the_way', 'arrived_at_pickup', 'in_progress']);

/**
 * Whether the screen should stay on. Only on the job screen or the list (for its hero job), only while
 * that job is under way, only with the setting on, and never while the app is locked. Foreground and
 * focus are the hook's business (useTripKeepAwake); this is the pure rule.
 */
export function shouldKeepAwake(input: {
  screen: 'job' | 'list' | 'other';
  /** The job on screen, or the list's hero job; null when there is none. */
  status: AssignmentStatus | null;
  settingOn: boolean;
  /** Welcome back / session expired sheet. */
  locked: boolean;
}): boolean {
  const { screen, status, settingOn, locked } = input;
  if (!settingOn || locked || screen === 'other' || status === null) return false;
  return TRIP_STATUSES.has(status);
}
