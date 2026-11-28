import { useEffect, useState, type ReactNode } from 'react';
import { Platform, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';
import { authMotion, easing, functional } from '../theme';

/**
 * The Face ID glyph, in the icon family's line style: a 32-unit grid, stroke 2, round caps and joins.
 * Four corner brackets, two eyes, a nose and a smile; a ✓ that is hidden until success.
 *
 * Corners and features are separate Animated.View layers over the same grid, so they animate with
 * transform/opacity on the UI thread, on web too. Only the ✓'s dash offset is an animated SVG prop
 * (native); on web it's mirrored into state, like RouteBorder.
 *
 *  phase 'idle'     · still
 *        'scanning' · corners breathe 1 → 0.88 → 1, features fade 1 ↔ 0.35 (900 ms loop)
 *        'success'  · features fade out, corners grow to 1.08, the ✓ draws in (400 ms)
 *        'failed'   · still (the caller turns it red)
 *
 * Reduce Motion: no breathing loop; the fade and the ✓ still play.
 */
export type FaceIdPhase = 'idle' | 'scanning' | 'success' | 'failed';

const VB = 32;
const CORNERS = 'M3 10V6a3 3 0 0 1 3-3h4M22 3h4a3 3 0 0 1 3 3v4M29 22v4a3 3 0 0 1-3 3h-4M10 29H6a3 3 0 0 1-3-3v-4';
const EYES_NOSE = 'M11 12v2.5M21 12v2.5M16 12v6a1.5 1.5 0 0 1-1.5 1.5H14';
const SMILE = 'M11.5 22c2.5 2 6.5 2 9 0';
const CHECK = 'M10 16.5l4 4 8-8.5';
/** A little longer than the ✓ path (≈ 17.3 units). */
const CHECK_LEN = 18;

const AnimatedPath = Animated.createAnimatedComponent(Path);
const NATIVE = Platform.OS !== 'web';

function Layer({ size, style, children }: { size: number; style?: object; children: ReactNode }) {
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, top: 0, width: size, height: size }, style]}>
      <Svg width={size} height={size} viewBox={`0 0 ${VB} ${VB}`}>
        {children}
      </Svg>
    </Animated.View>
  );
}

export function FaceIdGlyph({ size = 64, color, phase = 'idle' }: { size?: number; color: string; phase?: FaceIdPhase }) {
  const reduced = useReducedMotion();
  const corners = useSharedValue(1);
  const features = useSharedValue(1);
  const check = useSharedValue(CHECK_LEN); // dash offset: CHECK_LEN = hidden, 0 = drawn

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

  const [webCheck, setWebCheck] = useState(CHECK_LEN);
  useAnimatedReaction(
    () => Math.round(check.get() * 2) / 2,
    (v, prev) => {
      if (!NATIVE && v !== prev) scheduleOnRN(setWebCheck, v);
    },
  );

  const stroke = { stroke: color, strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  const checkHidden = NATIVE ? false : webCheck >= CHECK_LEN;

  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Layer size={size} style={cornerStyle}>
        <Path d={CORNERS} {...stroke} />
      </Layer>
      <Layer size={size} style={featureStyle}>
        <Path d={EYES_NOSE} {...stroke} />
        <Path d={SMILE} {...stroke} />
      </Layer>
      <Layer size={size}>
        {NATIVE ? (
          <AnimatedPath d={CHECK} {...stroke} strokeWidth={2.5} strokeDasharray={`${CHECK_LEN} ${CHECK_LEN}`} strokeDashoffset={CHECK_LEN} animatedProps={checkProps} />
        ) : checkHidden ? null : (
          <Path d={CHECK} {...stroke} strokeWidth={2.5} strokeDasharray={`${CHECK_LEN} ${CHECK_LEN}`} strokeDashoffset={webCheck} />
        )}
      </Layer>
    </View>
  );
}
