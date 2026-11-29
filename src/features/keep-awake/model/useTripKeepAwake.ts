import { useIsFocused } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake, isAvailableAsync } from 'expo-keep-awake';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { shouldKeepAwake } from './keepAwake';
import type { AssignmentStatus } from '../../../entities/assignment/core';
import { useAuthFlow } from '../../../entities/session';
import { useKeepAwakeSetting } from './keepAwakeSetting';

/**
 * Keeps the screen on while the trip on this screen is under way (rule: shouldKeepAwake).
 *
 * - Only while this screen is focused, so a screen behind in the stack never holds the lock.
 * - One tag per screen ('trip:job', 'trip:list'): opening a job from the list focuses one and blurs
 *   the other in the same moment, and with a shared tag the list's late release could drop the job's lock.
 * - Foreground only. The OS releases the lock in the background; on web the browser drops the wake lock
 *   when the tab is hidden, so it is taken again on return.
 * - Unsupported (web without the Screen Wake Lock API) or rejected: silently nothing. Never an error.
 *
 * Returns whether the lock is wanted now, for the small header hint.
 */
export function useTripKeepAwake(screen: 'job' | 'list', status: AssignmentStatus | null): boolean {
  const focused = useIsFocused();
  const settingOn = useKeepAwakeSetting();
  const { locked } = useAuthFlow();
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');

  useEffect(() => {
    // 'inactive' (iOS Control Center, an incoming call banner) still counts as foreground: no flapping.
    const sub = AppState.addEventListener('change', (s) => setForeground(s !== 'background'));
    return () => sub.remove();
  }, []);

  const on = focused && foreground && shouldKeepAwake({ screen, status, settingOn, locked });
  const tag = `trip:${screen}`;

  useEffect(() => {
    if (!on) return;
    let cancelled = false;
    let activated = false;
    isAvailableAsync()
      .then((ok) => {
        if (!ok || cancelled) return;
        activated = true;
        return activateKeepAwakeAsync(tag);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (activated) deactivateKeepAwake(tag).catch(() => {});
    };
  }, [on, tag]);

  return on;
}
