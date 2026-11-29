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

/** A ±12° "ringing phone" wiggle, looping while `active`. Still under Reduce Motion. Returns the rotate style. */
export function useWiggle(active: boolean) {
  const reduced = useReducedMotion();
  const wiggle = useSharedValue(0);
  useEffect(() => {
    cancelAnimation(wiggle);
    wiggle.set(0);
    if (!active || reduced) return;
    wiggle.set(
      withRepeat(
        withSequence(
          withTiming(-12, { duration: 90 }),
          withTiming(12, { duration: 180 }),
          withTiming(-12, { duration: 180 }),
          withTiming(0, { duration: 90 }),
          withTiming(0, { duration: 460 }),
        ),
        -1,
      ),
    );
    return () => cancelAnimation(wiggle);
  }, [active, reduced, wiggle]);
  return useAnimatedStyle(() => ({ transform: [{ rotate: `${wiggle.get()}deg` }] }));
}
