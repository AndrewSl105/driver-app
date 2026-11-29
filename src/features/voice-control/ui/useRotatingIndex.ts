import { useEffect, useState } from 'react';
import { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { motion } from '../../../shared/ui/theme';

/**
 * Steps an index through 0…count-1 every `everyMs`, cross-fading out and back in around each swap.
 * Reduce Motion: swaps without the fade. Returns the current index and the fade style.
 */
export function useRotatingIndex(count: number, everyMs: number) {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const opacity = useSharedValue(1);
  const fadeStyle = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  useEffect(() => {
    const half = motion.base / 2;
    let swap: ReturnType<typeof setTimeout> | undefined;
    const tick = setInterval(() => {
      if (reduced) {
        setIndex((n) => (n + 1) % count);
        return;
      }
      opacity.set(withSequence(withTiming(0, { duration: half }), withTiming(1, { duration: half })));
      swap = setTimeout(() => setIndex((n) => (n + 1) % count), half);
    }, everyMs);
    return () => {
      clearInterval(tick);
      if (swap) clearTimeout(swap);
    };
  }, [reduced, opacity, count, everyMs]);

  return { index, fadeStyle };
}
