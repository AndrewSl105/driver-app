import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { easing, fonts, functional, motion, radius, space, useTheme } from '../../../shared/ui/theme';

const H = 64;
const THUMB = 52;
const INSET = (H - THUMB) / 2;
const CONFIRM_AT = 0.85;

/**
 * "Slide to report breakdown": alarming, so it takes a deliberate drag, never a tap. Same mechanics
 * as SlideToConfirm (past 85 % confirms, earlier springs back), on a danger track. Once reported it
 * stays filled ("Breakdown reported · 15:41") until the report is undone.
 */
export function BreakdownSlide({
  reportedAt,
  disabled,
  animate,
  onConfirm,
}: {
  /** "15:41" while a breakdown report is active; null otherwise. */
  reportedAt: string | null;
  disabled?: boolean;
  animate: boolean;
  onConfirm: () => void;
}) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const reported = reportedAt !== null;

  const x = useSharedValue(0);
  const max = useSharedValue(0);
  const chev = useSharedValue(0);

  // Undo (or a fresh screen) resets the thumb; a confirmed report keeps it at the end.
  useEffect(() => {
    x.set(reported ? max.get() : withTiming(0, { duration: motion.snapBack, easing: easing.inOut, ...functional }));
  }, [reported, x, max]);

  useEffect(() => {
    cancelAnimation(chev);
    chev.set(0);
    if (reduced || reported || !animate) return;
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
  }, [reduced, reported, animate, chev]);

  const confirm = () => {
    if (reported || disabled) return;
    x.set(withTiming(max.get(), { duration: motion.base, easing: easing.out, ...functional }));
    // After the gesture handler is done with the pointer (see SlideToConfirm).
    setTimeout(onConfirm, 0);
  };
  const confirmRef = useRef(confirm);
  useLayoutEffect(() => {
    confirmRef.current = confirm;
  });
  const fire = useCallback(() => confirmRef.current(), []);

  const pan = usePanGesture({
    activeOffsetX: [-10, 10],
    failOffsetY: [-12, 12],
    onUpdate: (e) => {
      x.set(Math.min(Math.max(e.translationX, 0), max.get()));
    },
    onDeactivate: () => {
      if (max.get() > 0 && x.get() >= max.get() * CONFIRM_AT) scheduleOnRN(fire);
      else x.set(withTiming(0, { duration: motion.snapBack, easing: easing.inOut, ...functional }));
    },
  });

  const thumbStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  const fillStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() - max.get() }] }));
  const chevStyle = useAnimatedStyle(() => ({ opacity: 0.35 + 0.5 * chev.get(), transform: [{ translateX: 6 * chev.get() }] }));

  const label = reported ? `Breakdown reported · ${reportedAt}` : 'Slide to report breakdown';
  const body = (
    <View
      style={[styles.track, { backgroundColor: colors.dangerSoft }, disabled && !reported && { opacity: 0.4 }]}
      onLayout={(e) => {
        max.set(Math.max(0, e.nativeEvent.layout.width - THUMB - INSET * 2));
        if (reported) x.set(Math.max(0, e.nativeEvent.layout.width - THUMB - INSET * 2));
      }}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={reported ? label : 'Slide to report a breakdown'}
      accessibilityHint={reported ? undefined : 'Double-tap to report a breakdown to dispatch'}
      accessibilityState={{ disabled: !!disabled || reported }}
      accessibilityActions={reported || disabled ? [] : [{ name: 'activate' }]}
      onAccessibilityAction={(e) => e.nativeEvent.actionName === 'activate' && confirm()}
    >
      <Animated.View style={[styles.fill, { backgroundColor: colors.dangerFill }, fillStyle, !reported && { opacity: 0.18 }]} />
      <View style={[styles.labelWrap, reported && { left: space[5] }]} pointerEvents="none">
        <Text style={[styles.label, { color: reported ? '#ffffff' : colors.danger }]} numberOfLines={1}>
          {label}
        </Text>
        {!reported ? <Animated.Text style={[styles.chev, { color: colors.danger }, chevStyle]}>›››</Animated.Text> : null}
      </View>
      <Animated.View style={[styles.thumb, { backgroundColor: reported ? '#ffffff' : colors.danger }, thumbStyle]} pointerEvents="none">
        {reported ? (
          <Text style={[styles.check, { color: colors.dangerFill }]}>✓</Text>
        ) : (
          <MaterialCommunityIcons name="wrench-outline" size={24} color="#ffffff" />
        )}
      </Animated.View>
    </View>
  );

  return reported || disabled ? body : <GestureDetector gesture={pan}>{body}</GestureDetector>;
}

const styles = StyleSheet.create({
  track: { height: H, borderRadius: radius.pill, overflow: 'hidden', justifyContent: 'center' },
  fill: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: radius.pill },
  labelWrap: {
    position: 'absolute',
    left: THUMB + INSET * 2,
    right: space[4],
    top: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontFamily: fonts[700], fontSize: 16, flexShrink: 1 },
  chev: { fontFamily: fonts[700], fontSize: 16, marginLeft: space[2], letterSpacing: -3 },
  thumb: {
    position: 'absolute',
    left: INSET,
    top: INSET,
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  check: { fontFamily: fonts[800], fontSize: 24, lineHeight: 28 },
});
