import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, useLongPressGesture } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import Svg, { Path } from 'react-native-svg';
import { type Assignment, completionDelayMinutes, formatClockAt, formatDuration, formatPunctuality, nextStopIndex, parseWallClock, plannedStopTimes, punctuality } from '../../../entities/assignment/core';
import { PulseRing } from '../../../shared/ui/components';
import { CountdownRing } from '../../../shared/ui/CountdownRing';
import { haptics } from '../../../shared/lib/haptics';
import { easing, fonts, functional, motion, space, tripMotion, useTheme } from '../../../shared/ui/theme';
import { t } from '../i18n';
import { plural } from '../../../shared/lib/i18n';

/**
 * Zone 1, "Now": the next stop and the one primary action on the screen.
 * Check in → the button turns green with a drawn ✓, Undo is offered for 5 s, and after a moment the
 * next stop slides in. After the last stop the button becomes a hold bar to complete the trip, and
 * once completed the card turns into a short success summary.
 */
export function NowCard({
  assignment: a,
  now,
  completed,
  onCheckIn,
  onUndoCheckIn,
  onComplete,
  onPassed,
}: {
  assignment: Assignment;
  now: number;
  /** Completed in this session: show the success state. */
  completed: boolean;
  onCheckIn: (index: number) => void;
  onUndoCheckIn: (index: number) => void;
  onComplete: () => void;
  /** A stop has just been passed (after the slide): the stops list flashes its row. */
  onPassed: (index: number) => void;
}) {
  const { colors, scheme } = useTheme();
  const reduced = useReducedMotion();
  const offset = parseWallClock(a.start.time).offsetMinutes;
  const lastIdx = a.itinerary.length - 1;
  const next = nextStopIndex(a);

  const [confirm, setConfirm] = useState<{ index: number; at: string } | null>(null);
  const [undo, setUndo] = useState<{ index: number; key: number } | null>(null);
  const swapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (swapTimer.current) clearTimeout(swapTimer.current);
    },
    [],
  );

  // The stop shown: the one just checked in (for a moment), else the next one, else the last.
  const allDone = next === -1 && !confirm;
  const shown = confirm ? confirm.index : next === -1 ? lastIdx : next;
  const stop = a.itinerary[shown];

  // ---- the stop block slides: out to the left after a check-in, in from the right (or back from the left on undo)
  const x = useSharedValue(0);
  const o = useSharedValue(1);
  const prevKey = useRef<number | null>(null);
  const key = allDone ? lastIdx + 1 : shown;
  useEffect(() => {
    const prev = prevKey.current;
    prevKey.current = key;
    if (prev === null || prev === key || reduced) return;
    const dir = key > prev ? 1 : -1;
    x.set(dir * tripMotion.stopSlideOffset);
    o.set(0);
    x.set(withTiming(0, { duration: tripMotion.stopSlide, easing: easing.out }));
    o.set(withTiming(1, { duration: tripMotion.stopSlide, easing: easing.out }));
  }, [key, reduced, x, o]);

  const finishSwap = useCallback(
    (index: number) => {
      setConfirm(null);
      onPassed(index);
    },
    [onPassed],
  );

  const checkIn = () => {
    if (next < 0 || confirm) return;
    const at = new Date().toISOString();
    haptics.stopCheckIn();
    onCheckIn(next);
    setConfirm({ index: next, at });
    setUndo({ index: next, key: Date.now() });
    const index = next;
    swapTimer.current = setTimeout(() => {
      if (reduced) {
        finishSwap(index);
        return;
      }
      x.set(withTiming(-tripMotion.stopSlideOffset, { duration: motion.base, easing: easing.in }));
      o.set(
        withTiming(0, { duration: motion.base, easing: easing.in }, (done) => {
          if (done) scheduleOnRN(finishSwap, index);
        }),
      );
    }, tripMotion.checkedHold);
  };

  const undoCheckIn = () => {
    if (!undo) return;
    if (swapTimer.current) clearTimeout(swapTimer.current);
    haptics.selection();
    onUndoCheckIn(undo.index);
    setUndo(null);
    if (confirm) {
      setConfirm(null);
      x.set(0);
      o.set(1);
    }
  };

  const blockStyle = useAnimatedStyle(() => ({ opacity: o.get(), transform: [{ translateX: x.get() }] }));

  if (completed) return <CompletedState a={a} offset={offset} />;

  // ---- labels
  const planned = plannedStopTimes(a);
  const mins = Math.round((planned[shown] - now) / 60_000);
  let due: { text: string; color: string };
  if (confirm) due = { text: t('due.checkedIn', { time: formatClockAt(confirm.at, offset) }), color: colors.success };
  else if (allDone && stop?.passedAt) due = { text: t('due.reached', { time: formatClockAt(stop.passedAt, offset) }), color: colors.success };
  else if (mins > 1) due = { text: t('due.in', { duration: formatDuration(mins) }), color: colors.inkMuted };
  else if (mins >= -1) due = { text: t('due.now'), color: colors.ink };
  else due = { text: t('due.ago', { duration: formatDuration(-mins) }), color: colors.danger };
  // As the template literals printed it: "undefined" if the stop were ever missing.
  const stopName = String(stop?.stop);

  const onSuccess = scheme === 'day' ? '#ffffff' : colors.onWarn;

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.brand },
        scheme === 'day' ? { boxShadow: '0px 8px 24px rgba(14,22,56,0.12)' } : null,
      ]}
    >
      <Animated.View style={blockStyle}>
        <View style={styles.labels}>
          <Text style={[styles.zoneLabel, { color: colors.inkMuted }]}>
            {allDone ? t('zone.allDone') : shown === lastIdx ? t('zone.dropOff') : t('zone.next')}
          </Text>
          <Text style={[styles.count, { color: colors.inkMuted }]}>
            {t('count', { n: shown + 1, total: a.itinerary.length })}
          </Text>
        </View>
        <View style={styles.stop}>
          <Text style={[styles.time, { color: colors.ink }]}>{stop?.time}</Text>
          <View style={{ flex: 1 }}>
            <Text style={[styles.name, { color: colors.ink }]} numberOfLines={2}>
              {stop?.stop}
            </Text>
            <Text style={[styles.due, { color: due.color }]}>{due.text}</Text>
          </View>
        </View>
      </Animated.View>

      <MiniRoute a={a} currentIndex={next} />

      {allDone ? (
        <HoldBar onComplete={onComplete} />
      ) : (
        <Pressable
          onPress={checkIn}
          disabled={!!confirm}
          accessibilityRole="button"
          accessibilityLabel={confirm ? t('checkIn.a11yDone', { stop: stopName }) : t('checkIn.a11y', { stop: stopName })}
          style={({ pressed }) => [
            styles.primary,
            { backgroundColor: confirm ? colors.success : colors.brand },
            pressed && !confirm && { transform: [{ scale: 0.98 }] },
          ]}
        >
          {confirm ? <DrawnCheck color={onSuccess} /> : <MaterialCommunityIcons name="map-marker-outline" size={24} color={colors.onBrand} />}
          <Text style={[styles.primaryText, { color: confirm ? onSuccess : colors.onBrand }]} numberOfLines={1}>
            {confirm ? t('due.checkedIn', { time: formatClockAt(confirm.at, offset) }) : t('checkIn.label', { stop: stopName })}
          </Text>
        </Pressable>
      )}

      {undo ? (
        <Pressable onPress={undoCheckIn} accessibilityRole="button" accessibilityLabel={t('undo.a11y')} hitSlop={8} style={styles.undo}>
          <CountdownRing
            key={undo.key}
            durationMs={tripMotion.undoWindow}
            size={18}
            color={colors.ink}
            track={colors.line}
            onEnd={() => setUndo((u) => (u?.key === undo.key ? null : u))}
          />
          <Text style={[styles.undoText, { color: colors.ink }]}>{t('undo.label')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- mini route

function MiniRoute({ a, currentIndex }: { a: Assignment; currentIndex: number }) {
  const { colors } = useTheme();
  const [w, setW] = useState(0);
  const n = a.itinerary.length;
  const passed = a.itinerary.filter((s) => s.passedAt).length;
  const frac = n > 1 && passed > 0 ? (passed - 1) / (n - 1) : 0;
  const span = Math.max(0, w - NODE);

  const fill = useSharedValue(frac);
  useEffect(() => {
    fill.set(withTiming(frac, { duration: tripMotion.routeFill, easing: easing.out }));
  }, [frac, fill]);
  const fillStyle = useAnimatedStyle(() => ({ width: fill.get() * span }));

  return (
    <View style={styles.route} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessible accessibilityLabel={t('route.a11y', { passed, total: n })}>
      <View style={[styles.track, { backgroundColor: colors.line, left: NODE / 2, right: NODE / 2 }]} />
      <Animated.View style={[styles.track, { backgroundColor: colors.status.in_progress, left: NODE / 2 }, fillStyle]} />
      {w > 0
        ? a.itinerary.map((s, i) => {
            const isLast = i === n - 1;
            const isPassed = !!s.passedAt;
            const isCurrent = i === currentIndex;
            return (
              <View key={i} style={[styles.nodeWrap, { left: n > 1 ? (i / (n - 1)) * span : 0 }]}>
                {isCurrent ? <PulseRing color={colors.brand} diameter={12} maxScale={2.2} /> : null}
                <View
                  style={[
                    styles.node,
                    isLast && { borderRadius: 3 },
                    isPassed
                      ? { backgroundColor: colors.status.in_progress, borderColor: colors.status.in_progress }
                      : isCurrent
                        ? { backgroundColor: colors.brand, borderColor: colors.brand }
                        : { backgroundColor: colors.surface, borderColor: colors.line },
                  ]}
                />
              </View>
            );
          })
        : null}
    </View>
  );
}

// ---------------------------------------------------------------- drawn ✓

/** A check mark drawn left to right: a cover slides off it (transform only, so it works everywhere). */
function DrawnCheck({ color }: { color: string }) {
  const reduced = useReducedMotion();
  const p = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!reduced) p.set(withTiming(1, { duration: tripMotion.drawCheck, easing: easing.out }));
  }, [p, reduced]);
  const reveal = useAnimatedStyle(() => ({ transform: [{ scaleX: p.get() }] }));
  return (
    <Animated.View style={[{ width: 24, height: 24, transformOrigin: 'left' }, reveal]}>
      <Svg width={24} height={24} viewBox="0 0 24 24">
        <Path d="M5 12.5l4.5 4.5L19 7.5" stroke={color} strokeWidth={3} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </Animated.View>
  );
}

// ---------------------------------------------------------------- hold bar

function HoldBar({ onComplete }: { onComplete: () => void }) {
  const { colors, scheme } = useTheme();
  const [w, setW] = useState(0);
  const [over, setOver] = useState(false);
  const p = useSharedValue(0);
  const finished = useSharedValue(0);

  const fired = useRef(false);
  const act = () => {
    if (fired.current) return;
    fired.current = true;
    haptics.holdComplete('success');
    setTimeout(onComplete, 0);
  };
  const actRef = useRef(act);
  useLayoutEffect(() => {
    actRef.current = act;
  });
  const fireAct = useCallback(() => actRef.current(), []);

  const gesture = useLongPressGesture({
    minDuration: motion.hold,
    maxDistance: 24,
    onBegin: () => {
      if (finished.get()) return;
      scheduleOnRN(haptics.holdStart);
      cancelAnimation(p);
      p.set(
        withTiming(1, { duration: motion.hold * (1 - p.get()), easing: Easing.linear, ...functional }, (done) => {
          if (done) finished.set(1);
        }),
      );
    },
    onFinalize: () => {
      // The action runs as the finger lifts (the bar never disappears under an active pointer).
      if (finished.get()) {
        scheduleOnRN(fireAct);
        return;
      }
      cancelAnimation(p);
      p.set(withTiming(0, { duration: motion.holdDrain * p.get(), easing: Easing.linear, ...functional }));
    },
  });

  // Text turns white once the fill passes it.
  const onFill = scheme === 'day' ? '#ffffff' : colors.onWarn;
  useAnimatedReaction(
    () => p.get() > 0.5,
    (half, prev) => {
      if (half !== prev) scheduleOnRN(setOver, half);
    },
  );
  const fillStyle = useAnimatedStyle(() => ({ transform: [{ translateX: (p.get() - 1) * w }] }));

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={[styles.hold, { backgroundColor: colors.surface2 }]}
        onLayout={(e) => setW(e.nativeEvent.layout.width)}
        accessible
        accessibilityRole="button"
        accessibilityLabel={t('hold.a11y')}
        accessibilityHint={t('hold.hint')}
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityAction={(e) => e.nativeEvent.actionName === 'activate' && act()}
      >
        <Animated.View pointerEvents="none" style={[styles.holdFill, { backgroundColor: colors.success }, fillStyle]} />
        <Text pointerEvents="none" style={[styles.holdText, { color: over ? onFill : colors.ink }]}>
          {t('hold.label')}
        </Text>
      </View>
    </GestureDetector>
  );
}

// ---------------------------------------------------------------- completed

function CompletedState({ a, offset }: { a: Assignment; offset: number }) {
  const { colors, scheme } = useTheme();
  const reduced = useReducedMotion();
  const pop = useSharedValue(reduced ? 1 : 0.3);
  useEffect(() => {
    if (!reduced) pop.set(withSpring(1, { damping: 10, stiffness: 200 }));
  }, [pop, reduced]);
  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.get() }] }));

  const done = [...(a.statusHistory ?? [])].reverse().find((e) => e.status === 'completed');
  const delay = completionDelayMinutes(a);
  const p = delay === null ? null : punctuality(delay);
  const facts = [
    done ? formatClockAt(done.at, offset) : null,
    t(`completed.passengers${plural(a.boarded ?? a.passengers)}`, { n: a.boarded ?? a.passengers }),
    p ? (p.kind === 'on_time' ? t('completed.onTime') : formatPunctuality(p)) : null,
  ]
    .filter(Boolean)
    .join(t('completed.separator'));

  return (
    <View
      style={[styles.card, styles.completed, { backgroundColor: colors.surface, borderColor: colors.success }]}
      accessibilityRole="alert"
      accessibilityLabel={t('completed.a11y', { facts })}
    >
      <Animated.View style={[styles.disc, { backgroundColor: colors.success }, popStyle]}>
        <Text style={[styles.discCheck, { color: scheme === 'day' ? '#ffffff' : colors.onWarn }]}>✓</Text>
      </Animated.View>
      <Text style={[styles.completedTitle, { color: colors.ink }]}>{t('completed.title')}</Text>
      <Text style={[styles.completedFacts, { color: p?.kind === 'late' ? colors.danger : colors.inkMuted }]}>{facts}</Text>
    </View>
  );
}

const NODE = 12;

const styles = StyleSheet.create({
  card: { borderRadius: 26, padding: space[5], borderWidth: 2, gap: space[4] },
  labels: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  zoneLabel: { fontFamily: fonts[800], fontSize: 13, letterSpacing: 0.8, textTransform: 'uppercase' },
  count: { fontFamily: fonts[700], fontSize: 13, fontVariant: ['tabular-nums'] },
  stop: { flexDirection: 'row', alignItems: 'flex-start', gap: space[4], marginTop: space[2] },
  time: { fontFamily: fonts[800], fontSize: 44, lineHeight: 48, letterSpacing: -1, fontVariant: ['tabular-nums'] },
  name: { fontFamily: fonts[700], fontSize: 20, lineHeight: 25, marginTop: 4 },
  due: { fontFamily: fonts[600], fontSize: 14, lineHeight: 18, marginTop: 2 },
  route: { height: 16, justifyContent: 'center' },
  track: { position: 'absolute', height: 3, top: 6.5, borderRadius: 2 },
  nodeWrap: { position: 'absolute', top: 2, width: NODE, height: NODE, alignItems: 'center', justifyContent: 'center' },
  node: { width: NODE, height: NODE, borderRadius: NODE / 2, borderWidth: 2 },
  primary: {
    minHeight: 72,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[2],
    paddingHorizontal: space[4],
  },
  primaryText: { fontFamily: fonts[700], fontSize: 18, flexShrink: 1 },
  undo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[2], minHeight: 44, marginTop: -space[2] },
  undoText: { fontFamily: fonts[700], fontSize: 15 },
  hold: { height: 72, borderRadius: 18, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  holdFill: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  holdText: { fontFamily: fonts[700], fontSize: 17 },
  completed: { alignItems: 'center', paddingVertical: space[6], gap: space[2] },
  disc: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  discCheck: { fontFamily: fonts[800], fontSize: 30, lineHeight: 34 },
  completedTitle: { fontFamily: fonts[800], fontSize: 22, lineHeight: 28, marginTop: space[2] },
  completedFacts: { fontFamily: fonts[600], fontSize: 15, textAlign: 'center' },
});

