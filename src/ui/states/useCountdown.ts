import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** Seconds left until `targetMs` (epoch), ticking once a second; null without a target. */
export function useSecondsLeft(targetMs: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (targetMs === null) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0); // catch up at once when the target changes
    const t = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [targetMs]);
  if (targetMs === null) return null;
  return Math.max(0, Math.ceil((targetMs - now) / 1000));
}

/**
 * Screen readers hear a countdown twice: when it starts and when it ends, never every second.
 * The ticking text itself must stay out of any accessibilityLiveRegion.
 */
export function useCountdownAnnouncements(
  targetMs: number | null,
  secondsLeft: number | null,
  /** Builds the start announcement from the seconds left at that moment. */
  start: ((secondsLeft: number) => string) | null,
  end: string | null,
) {
  const announced = useRef<{ target: number | null; ended: boolean }>({ target: null, ended: false });
  useEffect(() => {
    if (targetMs === null) return;
    if (announced.current.target !== targetMs) {
      announced.current = { target: targetMs, ended: false };
      if (start) AccessibilityInfo.announceForAccessibility(start(Math.max(1, Math.ceil((targetMs - Date.now()) / 1000))));
    }
  }, [targetMs, start]);
  useEffect(() => {
    if (targetMs === null || secondsLeft !== 0 || announced.current.ended) return;
    announced.current.ended = true;
    if (end) AccessibilityInfo.announceForAccessibility(end);
  }, [targetMs, secondsLeft, end]);
}

/** Announce `message` once each time it appears or changes (banners and toasts). */
export function useAnnounce(message: string | null) {
  useEffect(() => {
    if (message) AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
}
