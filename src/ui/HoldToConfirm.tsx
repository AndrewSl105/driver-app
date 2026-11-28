import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { GestureDetector, useLongPressGesture } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withTiming, Easing } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { haptics } from './haptics';
import { easing, fonts, functional, motion, size, space, useTheme } from './theme';

/**
 * Hold-to-confirm for irreversible or alarming actions (complete trip, report a breakdown).
 * A disc fills over 1.2 s while pressed; let go early and it drains back at 3× speed.
 */
export function HoldToConfirm({
  title,
  consequence,
  tone = 'success',
  compact,
  onConfirm,
  style,
}: {
  title: string;
  consequence?: string;
  tone?: 'success' | 'danger';
  /** Small disc for a grid cell (the breakdown report). */
  compact?: boolean;
  onConfirm: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const c = tone === 'danger' ? colors.danger : colors.success;
  const disc = compact ? 64 : size.hold;
  const [label, setLabel] = useState<'HOLD' | 'HOLD…' | '✓'>('HOLD');

  const p = useSharedValue(0);
  const finished = useSharedValue(0);
  const burst = useSharedValue(0);

  // Full: haptic and ✓ at once; the action runs when the finger lifts, so the disc never
  // disappears from under a pointer that Gesture Handler is still tracking (web pointer capture).
  const fired = useRef(false);
  const complete = () => {
    haptics.holdComplete(tone);
    setLabel('✓');
  };
  const act = () => {
    if (fired.current) return;
    fired.current = true;
    setTimeout(onConfirm, 0);
  };
  const pressIn = () => {
    haptics.holdStart();
    setLabel('HOLD…');
  };
  const release = () => setLabel((l) => (l === '✓' ? l : 'HOLD'));

  // Worklets call stable functions that always run the latest props.
  const completeRef = useRef(complete);
  const actRef = useRef(act);
  useLayoutEffect(() => {
    completeRef.current = complete;
    actRef.current = act;
  });
  const fireComplete = useCallback(() => completeRef.current(), []);
  const fireAct = useCallback(() => actRef.current(), []);

  const gesture = useLongPressGesture({
    minDuration: motion.hold,
    maxDistance: 24,
    onBegin: () => {
      if (finished.get()) return;
      scheduleOnRN(pressIn);
      cancelAnimation(p);
      p.set(
        withTiming(1, { duration: motion.hold * (1 - p.get()), easing: Easing.linear, ...functional }, (done) => {
          if (!done || finished.get()) return;
          finished.set(1);
          burst.set(withTiming(1, { duration: motion.burst, easing: easing.out, ...functional }));
          scheduleOnRN(fireComplete);
        }),
      );
    },
    onFinalize: () => {
      if (finished.get()) {
        scheduleOnRN(fireAct);
        return;
      }
      cancelAnimation(p);
      p.set(withTiming(0, { duration: motion.holdDrain * p.get(), easing: Easing.linear, ...functional }));
      scheduleOnRN(release);
    },
  });

  const fill = useAnimatedStyle(() => ({ transform: [{ scale: p.get() }] }));
  const ring = useAnimatedStyle(() => ({
    opacity: burst.get() === 0 ? 0 : 1 - burst.get(),
    transform: [{ scale: 1 + 0.5 * burst.get() }],
  }));
  const filled = label === '✓';

  return (
    <View
      style={[styles.row, compact && styles.rowCompact, style]}
      accessible
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={consequence ?? 'Press and hold to confirm'}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'activate' && !finished.get()) {
          finished.set(1);
          p.set(1);
          complete();
          act();
        }
      }}
    >
      <GestureDetector gesture={gesture}>
        <View style={{ width: disc, height: disc }}>
          <Animated.View pointerEvents="none" style={[styles.abs, { borderRadius: disc / 2, borderWidth: 3, borderColor: c }, ring]} />
          <View pointerEvents="none" style={[styles.disc, { width: disc, height: disc, borderRadius: disc / 2, borderColor: c, backgroundColor: colors.surface }]}>
            <Animated.View style={[styles.abs, { borderRadius: disc / 2, backgroundColor: c }, fill]} />
            <Text style={[styles.discText, { color: filled ? colors.surface : c, fontSize: compact ? 13 : 15 }]}>{label}</Text>
          </View>
        </View>
      </GestureDetector>
      <View style={{ flex: 1 }}>
        <Text style={[compact ? styles.titleCompact : styles.title, { color: compact ? c : colors.ink }]}>{title}</Text>
        {consequence ? <Text style={[styles.consequence, { color: colors.inkMuted }]}>{consequence}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  rowCompact: { gap: space[2] },
  abs: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  disc: { borderWidth: 3, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  discText: { fontFamily: fonts[800], letterSpacing: 0.5 },
  title: { fontFamily: fonts[700], fontSize: 18, lineHeight: 24 },
  titleCompact: { fontFamily: fonts[700], fontSize: 16, lineHeight: 20 },
  consequence: { fontFamily: fonts[400], fontSize: 16, lineHeight: 22, marginTop: 2 },
});

