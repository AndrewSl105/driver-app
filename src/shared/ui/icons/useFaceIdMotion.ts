import { useEffect } from 'react';
import {
  cancelAnimation,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { authMotion, easing, functional } from '../theme';

export type FaceIdPhase = 'idle' | 'scanning' | 'success' | 'failed';

/** A little longer than the ✓ path (≈ 17.3 units). */
export const CHECK_LEN = 18;

/**
 * Drives FaceIdGlyph's layers from its phase (see the glyph for what each phase looks like).
 * `check` is the ✓'s dash offset: CHECK_LEN = hidden, 0 = drawn.
 */
export function useFaceIdMotion(phase: FaceIdPhase) {
  const reduced = useReducedMotion();
  const corners = useSharedValue(1);
  const features = useSharedValue(1);
  const check = useSharedValue(CHECK_LEN);

  useEffect(() => {
    cancelAnimation(corners);
    cancelAnimation(features);
    cancelAnimation(check);
    if (phase === 'scanning') {
      check.set(CHECK_LEN);
      corners.set(1);
      features.set(1);
      if (reduced) return;
      const half = authMotion.breathe / 2;
      corners.set(withRepeat(withSequence(withTiming(0.88, { duration: half, easing: easing.inOut }), withTiming(1, { duration: half, easing: easing.inOut })), -1));
      features.set(withRepeat(withSequence(withTiming(0.35, { duration: half, easing: easing.inOut }), withTiming(1, { duration: half, easing: easing.inOut })), -1));
    } else if (phase === 'success') {
      features.set(withTiming(0, { duration: 200, ...functional }));
      corners.set(withTiming(1.08, { duration: 350, easing: easing.inOut, ...functional }));
      check.set(withDelay(100, withTiming(0, { duration: authMotion.checkDraw, easing: easing.out, ...functional })));
    } else {
      corners.set(withTiming(1, { duration: 200, ...functional }));
      features.set(withTiming(1, { duration: 200, ...functional }));
      check.set(CHECK_LEN);
    }
  }, [phase, reduced, corners, features, check]);

  const cornerStyle = useAnimatedStyle(() => ({ transform: [{ scale: corners.get() }] }));
  const featureStyle = useAnimatedStyle(() => ({ opacity: features.get() }));
  const checkProps = useAnimatedProps(() => ({ strokeDashoffset: check.get() }));
  return { check, cornerStyle, featureStyle, checkProps };
}
