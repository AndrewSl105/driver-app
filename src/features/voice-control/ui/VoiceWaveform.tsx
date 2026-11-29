import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue, type SharedValue } from 'react-native-reanimated';

const BARS = 22;
const MAX_H = 52;
const QUIET_H = 6;
const TICK_MS = 90;
/** Bars are taller in the middle, like a voice in the mic. */
const shape = Array.from({ length: BARS }, (_, i) => 1 - Math.abs(i - (BARS - 1) / 2) / (BARS / 2 + 1));

/**
 * The listening waveform: 22 bars driven by a simulated input level. Everything runs on the UI
 * thread: a frame callback picks new random targets every ~90 ms and eases each bar toward its own.
 * When listening ends (or under Reduce Motion) the bars settle into quiet dots.
 */
export function VoiceWaveform({ active, color }: { active: boolean; color: string }) {
  const reduced = useReducedMotion();
  const levels = useSharedValue<number[]>(Array(BARS).fill(QUIET_H));
  const targets = useSharedValue<number[]>(Array(BARS).fill(QUIET_H));
  const lastTick = useSharedValue(0);
  const live = useSharedValue(false);

  const frame = useFrameCallback((f) => {
    'worklet';
    const on = live.get();
    if (on && f.timestamp - lastTick.get() > TICK_MS) {
      lastTick.set(f.timestamp);
      targets.modify((t) => {
        'worklet';
        for (let i = 0; i < BARS; i++) t[i] = 8 + Math.random() * (MAX_H - 8) * shape[i];
        return t;
      });
    }
    const t = targets.get();
    levels.modify((l) => {
      'worklet';
      for (let i = 0; i < BARS; i++) {
        const goal = on ? t[i] : QUIET_H;
        l[i] = l[i] + (goal - l[i]) * 0.35;
      }
      return l;
    });
  }, false);

  const run = active && !reduced;
  useEffect(() => {
    live.set(run);
    // Keep running a moment after listening ends so the bars can settle, then stop.
    frame.setActive(true);
    if (run) return () => frame.setActive(false);
    const t = setTimeout(() => frame.setActive(false), 600);
    return () => {
      clearTimeout(t);
      frame.setActive(false);
    };
  }, [run, frame, live]);

  return (
    <View style={styles.row} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {shape.map((_, i) => (
        <Bar key={i} i={i} levels={levels} color={color} quiet={!active} />
      ))}
    </View>
  );
}

function Bar({ i, levels, color, quiet }: { i: number; levels: SharedValue<number[]>; color: string; quiet: boolean }) {
  const style = useAnimatedStyle(() => ({ height: levels.get()[i] }));
  return <Animated.View style={[styles.bar, { backgroundColor: color, opacity: quiet ? 0.4 : 1 }, style]} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, height: 56, marginVertical: 4 },
  bar: { width: 6, borderRadius: 3 },
});
