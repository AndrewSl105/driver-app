import { useCallback } from 'react';
import { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { authMotion } from './theme';

/** A ±10 px "no" shake (420 ms), as in the Login v2 reference. Skipped under Reduce Motion. */
export function useShake() {
  const reduced = useReducedMotion();
  const x = useSharedValue(0);
  const shake = useCallback(() => {
    if (reduced) return;
    const q = authMotion.shake / 5;
    x.set(
      withSequence(
        withTiming(-10, { duration: q }),
        withTiming(8, { duration: q }),
        withTiming(-5, { duration: q }),
        withTiming(2, { duration: q }),
        withTiming(0, { duration: q }),
      ),
    );
  }, [reduced, x]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  return { shake, style };
}
