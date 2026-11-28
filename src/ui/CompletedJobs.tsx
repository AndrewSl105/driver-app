import { useEffect, useRef, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { formatPunctuality, punctuality } from '../domain/itinerary';
import { completionDelayMinutes, endDayOffset, parseWallClock } from '../domain/schedule';
import type { Assignment } from '../domain/types';
import { completedFold } from './completedFold';
import { Txt } from './components';
import { cardChrome, easing, fonts, functional, motion, radius, space, useTheme } from './theme';

/** "40 of 42 on board · 3 min late": what happened, which is what dispatch asks about afterwards. */
export function completedFacts(a: Assignment): { onBoard: string; timing: string | null; late: boolean } {
  const onBoard = a.boarded !== undefined ? `${a.boarded} of ${a.passengers} on board` : `${a.passengers} expected`;
  const delay = completionDelayMinutes(a);
  if (delay === null) return { onBoard, timing: null, late: false };
  const p = punctuality(delay);
  return { onBoard, timing: formatPunctuality(p), late: p.kind === 'late' };
}

/** The folded row at the end of a day: "✓ Completed · 2". Tap to expand or fold. */
export function CompletedRow({ count, expanded, onToggle }: { count: number; expanded: boolean; onToggle: () => void }) {
  const { colors } = useTheme();
  // A small pop when a just-finished job lands in the row.
  const pop = useSharedValue(1);
  const prev = useRef(count);
  useEffect(() => {
    if (count > prev.current) {
      pop.set(
        withSequence(
          withTiming(1.25, { duration: motion.tap, easing: easing.out }),
          withTiming(1, { duration: motion.base, easing: easing.inOut }),
        ),
      );
    }
    prev.current = count;
  }, [count, pop]);
  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.get() }] }));

  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      accessibilityLabel={`${count} completed job${count > 1 ? 's' : ''}`}
      accessibilityHint={expanded ? 'Hides completed jobs' : 'Shows completed jobs'}
      style={({ pressed }) => [styles.row, { backgroundColor: colors.surface2 }, pressed && { opacity: 0.8 }]}
    >
      <View style={[styles.check, { backgroundColor: colors.success }]}>
        <Text style={[styles.checkText, { color: colors.surface }]}>✓</Text>
      </View>
      <Txt variant="bodyLg" style={{ flex: 1 }}>
        Completed
      </Txt>
      <Animated.View style={[styles.count, { backgroundColor: colors.surface }, popStyle]}>
        <Text style={[styles.countText, { color: colors.ink }]}>{count}</Text>
      </Animated.View>
      <Txt variant="title" color={colors.inkMuted} style={styles.chevron}>
        {expanded ? '▴' : '▾'}
      </Txt>
    </Pressable>
  );
}

/** A completed job, expanded: compact, showing the facts rather than the plan. */
export function CompletedCard({ assignment: a, onPress }: { assignment: Assignment; onPress: () => void }) {
  const { colors, scheme } = useTheme();
  const facts = completedFacts(a);
  const start = parseWallClock(a.start.time).time;
  const end = parseWallClock(a.end.time).time;
  const plus = endDayOffset(a);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Completed: ${start} to ${end}, ${a.client}. ${facts.onBoard}${facts.timing ? `, ${facts.timing}` : ''}`}
      style={({ pressed }) => [styles.card, { backgroundColor: colors.surface }, cardChrome(colors, scheme), pressed && { opacity: 0.85 }]}
    >
      <View style={styles.cardTop}>
        <Text style={[styles.times, { color: colors.ink }]}>
          {start} → {end}
          {plus > 0 ? <Text style={{ color: colors.accentSky }}> +{plus}</Text> : null}
        </Text>
        <Txt variant="caption" color={colors.inkMuted} numberOfLines={1} style={{ flexShrink: 1 }}>
          {a.bus.plate}
        </Txt>
      </View>
      <Txt color={colors.inkMuted} numberOfLines={1}>
        {a.client}
      </Txt>
      <Txt variant="bodyLg" style={{ marginTop: space[1] }}>
        <Text style={{ color: colors.success }}>✓ </Text>
        {facts.onBoard}
        {facts.timing ? <Text style={{ color: facts.late ? colors.danger : colors.success }}>{` · ${facts.timing}`}</Text> : null}
      </Txt>
    </Pressable>
  );
}

/** Shown on a day where nothing is left to do. */
export function AllDone() {
  const { colors } = useTheme();
  return (
    <View style={styles.allDone} accessibilityRole="text">
      <Txt variant="title" color={colors.success}>
        All trips for today done ✓
      </Txt>
    </View>
  );
}

/**
 * Wraps a just-completed card. While it lingers it's an ordinary card; when its fold starts it
 * shrinks and fades toward the row, then hands over to the count.
 */
export function Folding({ id, folding, children }: { id: string; folding: boolean; children: ReactNode }) {
  const p = useSharedValue(0);
  useEffect(() => {
    if (!folding) return;
    p.set(
      withTiming(1, { duration: motion.sheet, easing: easing.in, ...functional }, (done) => {
        if (done) scheduleOnRN(completedFold.folded, id);
      }),
    );
  }, [folding, id, p]);
  const style = useAnimatedStyle(() => ({
    opacity: 1 - p.get(),
    transform: [{ translateY: 24 * p.get() }, { scale: 1 - 0.08 * p.get() }],
  }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  row: {
    minHeight: 56,
    borderRadius: radius.md,
    paddingHorizontal: space[4],
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
  },
  check: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  checkText: { fontFamily: fonts[800], fontSize: 13 },
  count: { minWidth: 32, height: 28, borderRadius: radius.pill, paddingHorizontal: space[2], alignItems: 'center', justifyContent: 'center' },
  countText: { fontFamily: fonts[800], fontSize: 15, fontVariant: ['tabular-nums'] },
  chevron: { width: 20, textAlign: 'center' },
  card: { borderRadius: radius.lg, padding: space[4], gap: 2 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space[3] },
  times: { fontFamily: fonts[700], fontSize: 20, lineHeight: 26, fontVariant: ['tabular-nums'] },
  allDone: { paddingVertical: space[4], paddingHorizontal: space[1] },
});
