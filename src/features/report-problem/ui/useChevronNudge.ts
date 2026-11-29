import { useEffect } from 'react';
import {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { easing, motion } from '../../../shared/ui/theme';

/** The "›››" hint nudging toward the end of the track while `active`. Still under Reduce Motion. */
export function useChevronNudge(active: boolean) {
  const reduced = useReducedMotion();
  const chev = useSharedValue(0);
  useEffect(() => {
    cancelAnimation(chev);
    chev.set(0);
    if (reduced || !active) return;
    chev.set(
      withRepeat(
        withSequence(
          withTiming(1, { duration: motion.chevron / 2, easing: easing.inOut }),
          withTiming(0, { duration: motion.chevron / 2, easing: easing.inOut }),
        ),
        -1,
      ),
    );
    return () => cancelAnimation(chev);
  }, [reduced, active, chev]);
  return useAnimatedStyle(() => ({ opacity: 0.35 + 0.5 * chev.get(), transform: [{ translateX: 6 * chev.get() }] }));
}
