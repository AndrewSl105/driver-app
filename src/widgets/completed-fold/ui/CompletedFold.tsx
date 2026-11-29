import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { type Assignment, completionDelayMinutes, formatClockAt, formatPunctuality, parseWallClock, punctuality, stopDelayMinutes } from '../../../entities/assignment/core';
import { Txt } from '../../../shared/ui/components';
import { completedFold } from '../../../entities/assignment';
import { plural } from '../../../shared/lib/i18n';
import { easing, fonts, functional, handover, space, useTheme } from '../../../shared/ui/theme';
import { t } from '../i18n';

/** Open/closed per day, in memory: the next day (or the next app start) begins collapsed. */
const openDays = new Map<string, boolean>();

/** "50 of 50 on board · on time": the facts of a finished job, which is what dispatch asks about. */
export function completedFacts(a: Assignment): { text: string; late: boolean } {
  const onBoard =
    a.boarded !== undefined
      ? t('facts.onBoard', { boarded: a.boarded, passengers: a.passengers })
      : t('facts.expected', { passengers: a.passengers });
  const lastIdx = a.itinerary.length - 1;
  const delay = (lastIdx >= 0 ? stopDelayMinutes(a, lastIdx) : null) ?? completionDelayMinutes(a);
  if (delay === null) return { text: onBoard, late: false };
  const p = punctuality(delay);
  return {
    text: t('facts.withPunctuality', { onBoard, punctuality: p.kind === 'on_time' ? t('facts.onTime') : formatPunctuality(p) }),
    late: p.kind === 'late',
  };
}

const short = (place: string) => place.split(', ')[0];

/** Actual times: left the pickup → completed (falling back to the plan when not recorded). */
function actualTimes(a: Assignment): string {
  const offset = parseWallClock(a.start.time).offsetMinutes;
  const ev = (s: string) => [...(a.statusHistory ?? [])].reverse().find((e) => e.status === s)?.at;
  const from = ev('in_progress') ?? a.start.time;
  const to = ev('completed') ?? a.end.time;
  return t('facts.times', { from: formatClockAt(from, offset), to: formatClockAt(to, offset) });
}

/** "✓ Completed (n) ▾". Collapsed by default; expands in place. */
export function CompletedFold({ dayKey, jobs, onOpenJob }: { dayKey: string; jobs: Assignment[]; onOpenJob: (id: string) => void }) {
  const { colors, scheme } = useTheme();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(() => openDays.get(dayKey) ?? false);
  const [contentH, setContentH] = useState(0);

  const p = useSharedValue(open ? 1 : 0);
  const h = useSharedValue(contentH);
  useEffect(() => {
    h.set(contentH);
  }, [contentH, h]);

  const toggle = () => {
    const next = !open;
    openDays.set(dayKey, next);
    setOpen(next);
    p.set(reduced ? (next ? 1 : 0) : withTiming(next ? 1 : 0, { duration: handover.foldOpen, easing: easing.inOut, ...functional }));
  };

  // The count bumps when a job handed over from the hero lands here, including the day's first one,
  // when this row has only just appeared.
  const bump = useSharedValue(1);
  const ids = jobs.map((j) => j.id).join(',');
  useEffect(() => {
    if (!completedFold.takeJustFolded(ids.split(','))) return;
    bump.set(1.35);
    bump.set(reduced ? 1 : withSpring(1, { damping: 8, stiffness: 220 }));
  }, [ids, bump, reduced]);

  const bodyStyle = useAnimatedStyle(() => ({ height: h.get() * p.get(), opacity: p.get() }));
  const chevron = useAnimatedStyle(() => ({ transform: [{ rotate: `${180 * p.get()}deg` }] }));
  const countStyle = useAnimatedStyle(() => ({ transform: [{ scale: bump.get() }] }));

  return (
    <View>
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={t(`fold.a11yLabel${plural(jobs.length)}`, { n: jobs.length })}
        accessibilityHint={open ? t('fold.hide') : t('fold.show')}
        style={({ pressed }) => [styles.row, { backgroundColor: colors.surface2 }, pressed && { opacity: 0.85 }]}
      >
        <View style={[styles.check, { backgroundColor: colors.success }]}>
          <Text style={[styles.checkText, { color: colors.surface }]}>✓</Text>
        </View>
        <Txt variant="bodyLg" style={{ flex: 1, fontFamily: fonts[700] }}>
          {t('fold.title')}
        </Txt>
        <Animated.View style={[styles.count, { backgroundColor: colors.surface }, countStyle]}>
          <Text style={[styles.countText, { color: colors.ink }]}>{jobs.length}</Text>
        </Animated.View>
        <Animated.Text style={[styles.chevron, { color: colors.inkMuted }, chevron]}>▾</Animated.Text>
      </Pressable>

      <Animated.View style={[styles.body, bodyStyle]} pointerEvents={open ? 'auto' : 'none'}>
        <View style={styles.measure} onLayout={(e) => setContentH(e.nativeEvent.layout.height)}>
          {jobs.map((a) => {
            const f = completedFacts(a);
            return (
              <Pressable
                key={a.id}
                onPress={() => onOpenJob(a.id)}
                accessibilityRole="button"
                accessibilityLabel={t('card.a11yLabel', { from: short(a.start.place), to: short(a.end.place), times: actualTimes(a), facts: f.text })}
                style={[
                  styles.card,
                  { backgroundColor: colors.surface },
                  scheme === 'night' ? { borderWidth: 1, borderColor: colors.line } : null,
                ]}
              >
                <View style={styles.cardTop}>
                  <Text style={[styles.plate, { color: colors.inkMuted }]} numberOfLines={1}>
                    {a.bus.plate}
                  </Text>
                  <Text style={[styles.times, { color: colors.inkMuted }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
                    {actualTimes(a)}
                  </Text>
                </View>
                <Txt style={{ fontFamily: fonts[600], marginTop: space[1] }} numberOfLines={1}>
                  {t('card.route', { from: short(a.start.place), to: short(a.end.place) })}
                </Txt>
                <Txt variant="caption" color={f.late ? colors.danger : colors.success} style={styles.fact}>
                  {f.text}
                </Txt>
              </Pressable>
            );
          })}
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 56, borderRadius: 18, paddingHorizontal: space[4], flexDirection: 'row', alignItems: 'center', gap: space[3] },
  check: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  checkText: { fontFamily: fonts[800], fontSize: 14 },
  count: { minWidth: 32, height: 28, borderRadius: 14, paddingHorizontal: space[2], alignItems: 'center', justifyContent: 'center' },
  countText: { fontFamily: fonts[800], fontSize: 14, fontVariant: ['tabular-nums'] },
  chevron: { fontFamily: fonts[700], fontSize: 18, width: 20, textAlign: 'center' },
  body: { overflow: 'hidden' },
  measure: { position: 'absolute', left: 0, right: 0, top: 0, gap: space[2] + 2, paddingTop: space[2] + 2 },
  card: { borderRadius: 22, paddingVertical: space[4], paddingHorizontal: space[5], opacity: 0.75 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[3] },
  plate: { flexShrink: 1, fontFamily: fonts[800], fontSize: 13, letterSpacing: 0.3 },
  times: { flexShrink: 0, fontFamily: fonts[700], fontSize: 14, fontVariant: ['tabular-nums'] },
  fact: { fontFamily: fonts[600], fontSize: 14, marginTop: space[2] },
});

