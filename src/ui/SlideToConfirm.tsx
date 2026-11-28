import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { haptics } from './haptics';
import { easing, fonts, functional, motion, radius, size, space, useTheme } from './theme';

const THUMB = 60;
const INSET = (size.tapPrimary - THUMB) / 2;
/** Released past this share of the track, the slide confirms. */
const CONFIRM_AT = 0.85;

/**
 * Slide-to-confirm for reversible status steps: a tap in a moving bus can't change the status,
 * a deliberate drag can. Released early, the thumb springs back and nothing happens.
 */
export function SlideToConfirm({
  label,
  confirmedLabel,
  blockedReason,
  onConfirm,
}: {
  /** The next step, e.g. "I'm on the way". Shown as "Slide · …". */
  label: string;
  /** Shown for a moment after confirming, e.g. the new status. */
  confirmedLabel: string;
  /** When set, the thumb is hidden and the reason fills the track. */
  blockedReason?: string | null;
  onConfirm: () => void;
}) {
  const { colors, scheme } = useTheme();
  // Text on the success fill: white passes by day, the bright Night green needs the dark ink.
  const onSuccess = scheme === 'day' ? colors.onBrand : colors.onWarn;
  const reduced = useReducedMotion();
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const x = useSharedValue(0);
  const max = useSharedValue(0);
  const ok = useSharedValue(0);
  const chev = useSharedValue(0);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  // Re-arm whenever the step changes (the parent passes the next label).
  useEffect(() => {
    x.set(0);
    ok.set(0);
  }, [label, x, ok]);

  useEffect(() => {
    if (reduced || done || blockedReason) return;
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
  }, [reduced, done, blockedReason, chev]);

  const confirm = () => {
    if (done) return;
    setDone(true);
    x.set(withTiming(max.get(), { duration: motion.base, easing: easing.out, ...functional }));
    ok.set(withTiming(1, { duration: motion.base, ...functional }));
    haptics.slideConfirmed();
    // After the gesture handler has finished with this pointer: the confirm usually re-renders the
    // parent (status change, a sheet opening), and on web Gesture Handler still releases pointer
    // capture on the element after this callback returns.
    setTimeout(onConfirm, 0);
    timer.current = setTimeout(() => {
      setDone(false);
      x.set(0);
      ok.set(0);
    }, motion.confirmedLabel);
  };

  // The gesture worklet calls one stable function that always runs the latest `confirm`.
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
      if (max.get() > 0 && x.get() >= max.get() * CONFIRM_AT) {
        scheduleOnRN(fire);
      } else {
        x.set(withTiming(0, { duration: motion.snapBack, easing: easing.inOut, ...functional }));
      }
    },
  });

  const brand = colors.brand;
  const success = colors.success;
  const thumbDone = colors.surface;
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }],
    backgroundColor: interpolateColor(ok.get(), [0, 1], [brand, thumbDone]),
  }));
  // The fill runs from the left edge to the thumb's right edge: a full-width bar shifted left.
  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() - max.get() }],
    backgroundColor: interpolateColor(ok.get(), [0, 1], [brand, success]),
  }));
  const chevStyle = useAnimatedStyle(() => ({
    opacity: 0.25 + 0.45 * chev.get(),
    transform: [{ translateX: 6 * chev.get() }],
  }));

  const a11y = {
    accessible: true,
    accessibilityRole: 'adjustable' as const,
    accessibilityLabel: blockedReason ? blockedReason : `Slide to confirm: ${label}`,
    accessibilityHint: blockedReason ? undefined : 'Double-tap to confirm',
    accessibilityState: { disabled: !!blockedReason },
    accessibilityActions: blockedReason ? [] : [{ name: 'activate' as const }],
    onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => {
      if (e.nativeEvent.actionName === 'activate' && !blockedReason) confirm();
    },
  };

  // While the confirmed label shows, stay mounted even if the parent already reports a block.
  if (blockedReason && !done) {
    return (
      <View style={[styles.track, styles.blocked, { backgroundColor: colors.surface2 }]} {...a11y}>
        <Text style={[styles.blockedText, { color: colors.inkMuted }]}>{blockedReason}</Text>
      </View>
    );
  }

  return (
    <View
      style={[styles.track, { backgroundColor: colors.surface2 }]}
      onLayout={(e) => max.set(Math.max(0, e.nativeEvent.layout.width - THUMB - INSET * 2))}
      {...a11y}
    >
      <Animated.View style={[styles.fill, fillStyle]} />
      <View style={styles.labelWrap} pointerEvents="none">
        <Text style={[styles.label, { color: done ? onSuccess : colors.ink }]} numberOfLines={1}>
          {done ? confirmedLabel : `Slide · ${label}`}
        </Text>
        {!done ? <Animated.Text style={[styles.chevrons, { color: colors.ink }, chevStyle]}>›››</Animated.Text> : null}
      </View>
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.thumb, thumbStyle]}>
          <Text pointerEvents="none" style={[styles.thumbIcon, { color: done ? success : colors.onBrand }]}>{done ? '✓' : '→'}</Text>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: size.tapPrimary, borderRadius: radius.pill, overflow: 'hidden', justifyContent: 'center' },
  blocked: { paddingHorizontal: space[5] },
  blockedText: { fontFamily: fonts[600], fontSize: 16, lineHeight: 20, textAlign: 'center' },
  fill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    borderRadius: radius.pill,
  },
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
  label: { fontFamily: fonts[700], fontSize: 18, lineHeight: 22, flexShrink: 1 },
  chevrons: { fontFamily: fonts[700], fontSize: 18, marginLeft: space[2], letterSpacing: -3 },
  thumb: {
    position: 'absolute',
    left: INSET,
    top: INSET,
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0px 2px 6px rgba(0,0,0,0.2)',
  },
  thumbIcon: { fontFamily: fonts[800], fontSize: 26, lineHeight: 30 },
});
