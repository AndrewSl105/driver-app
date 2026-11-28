import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatPunctuality } from '../domain/itinerary';
import { checkpoints, routeProgress, type Checkpoint, type RouteProgress } from '../domain/routeProgress';
import { formatClockAt, formatDuration, parseWallClock } from '../domain/schedule';
import { hasUnacknowledgedChange } from '../domain/status';
import type { Assignment, AssignmentStatus } from '../domain/types';
import { PulseRing } from './components';
import { RouteBorder } from './RouteBorder';
import { fonts, radius, space, useTheme, type Colors, type Scheme } from './theme';

export const HERO_RADIUS = 26;

const NOW_LABEL: Record<AssignmentStatus, string> = {
  not_started: 'Not started · next job',
  on_the_way: 'Now · on the way',
  arrived_at_pickup: 'Now · at pickup',
  in_progress: 'Now · in progress',
  completed: 'Trip completed',
};

type ChipTone = 'sky' | 'late' | 'done';

interface HeroContent {
  key: string;
  time: string;
  place: string;
  then: { lead: string; bold?: string; tail?: string };
  chip: { text: string; tone: ChipTone };
}

/** What the hero shows: the NEXT point, not the whole job. Each place appears once. */
export function heroContent(a: Assignment, cps: Checkpoint[], p: RouteProgress, nowMs: number): HeroContent {
  const last = cps.length - 1;
  const offset = parseWallClock(a.start.time).offsetMinutes;
  const late = p.punctuality.kind === 'late';
  const lateText = late ? formatPunctuality(p.punctuality) : null;

  if (p.completed) {
    const done = [...(a.statusHistory ?? [])].reverse().find((e) => e.status === 'completed');
    const onBoard = a.boarded !== undefined ? `${a.boarded} of ${a.passengers}` : `${a.passengers}`;
    return {
      key: 'Dropped off',
      time: done ? formatClockAt(done.at, offset) : cps[last].time,
      place: a.end.place,
      then: { lead: '', bold: onBoard, tail: ' on board' },
      chip: { text: lateText ? `Done · ${lateText}` : 'Done · on time', tone: 'done' },
    };
  }

  // The point the driver is heading to (the pickup until the trip starts).
  const focus = a.status === 'in_progress' ? (p.nextIndex ?? last) : 1;
  const cp = cps[focus];
  const key =
    a.status === 'arrived_at_pickup' ? 'Boarding now' : focus === 1 ? 'Pickup' : focus === last ? 'Drop-off' : 'Next stop';
  const place = focus === 1 ? a.start.place : focus === last ? a.end.place : cp.label;

  const after = cps[focus + 1];
  const then = after
    ? { lead: 'Then ', bold: focus + 1 === last ? 'drop-off' : after.label, tail: ` · ${after.time}` }
    : { lead: 'Last stop of the trip' };

  let chip: HeroContent['chip'];
  if (lateText) chip = { text: lateText, tone: 'late' };
  else if (p.boarding) chip = { text: `leaves ${cp.time}`, tone: 'sky' };
  else {
    const mins = Math.round((cp.plannedMs - nowMs) / 60_000);
    chip = { text: mins <= 0 ? 'due now' : `in ${formatDuration(mins)}`, tone: 'sky' };
  }
  return { key, time: cp.time, place, then, chip };
}

/**
 * The current job, filled navy so it stands apart from the white cards, with the trip drawn on its
 * border. It shows the next point in the largest type on screen.
 */
export function HeroCard({
  assignment: a,
  now,
  active,
  onPress,
}: {
  assignment: Assignment;
  now: number;
  /** The list is focused and this card is on screen: the route border may animate. */
  active: boolean;
  onPress: () => void;
}) {
  const { colors, scheme } = useTheme();
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const cps = useMemo(() => checkpoints(a), [a]);
  const progress = useMemo(() => routeProgress(a, now), [a, now]);
  const c = heroContent(a, cps, progress, now);
  const changed = hasUnacknowledgedChange(a);
  const chip = chipColors(colors, c.chip.tone);

  const a11y =
    `${a.status === 'not_started' ? 'Next job' : 'Current job'}. ${NOW_LABEL[a.status]}. ` +
    `${c.key} ${c.time} at ${c.place}, ${c.chip.text}.` +
    (c.then.bold ? ` Then ${c.then.bold}${c.then.tail ?? ''}.` : '');

  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y} style={styles.outer}>
      <View
        onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        style={[styles.card, { backgroundColor: colors.heroBg }, heroShadow(scheme)]}
      >
        <View style={styles.top}>
          <View style={styles.now}>
            <View style={styles.liveDot}>
              {a.status !== 'not_started' && !progress.completed ? <PulseRing color={colors.routeOnTime} diameter={9} maxScale={2} /> : null}
              <View style={[styles.dot, { backgroundColor: progress.completed ? colors.routeDone : colors.routeOnTime }]} />
            </View>
            {/* Wraps rather than truncates: "NOT STARTED · NEXT JOB" is long at 360 px. */}
            <Text style={[styles.nowText, { color: colors.heroMuted }]}>{NOW_LABEL[a.status]}</Text>
          </View>
          <View style={[styles.plate, { backgroundColor: changed ? colors.warn : colors.heroInk }]}>
            <Text style={[styles.plateText, { color: changed ? colors.onWarn : colors.heroBg }]}>{changed ? 'CHANGED' : a.bus.plate}</Text>
          </View>
        </View>

        <View style={styles.focus}>
          <Text style={[styles.time, { color: colors.heroInk }]}>{c.time}</Text>
          <View style={{ flex: 1 }}>
            <Text style={[styles.key, { color: colors.heroMuted }]}>{c.key}</Text>
            <Text style={[styles.place, { color: colors.heroInk }]} numberOfLines={2}>
              {c.place}
            </Text>
          </View>
        </View>

        <View style={[styles.foot, { borderTopColor: 'rgba(255,255,255,0.14)' }]}>
          <Text style={[styles.then, { color: colors.heroMuted }]} numberOfLines={1}>
            {c.then.lead}
            {c.then.bold ? <Text style={{ color: colors.heroInk, fontFamily: fonts[700] }}>{c.then.bold}</Text> : null}
            {c.then.tail ?? ''}
          </Text>
          <View style={[styles.chip, { backgroundColor: chip.bg }]}>
            <Text style={[styles.chipText, { color: chip.fg }]}>{c.chip.text}</Text>
          </View>
        </View>

        {size ? (
          <RouteBorder width={size.w} height={size.h} radius={HERO_RADIUS} checkpoints={cps} progress={progress} active={active} />
        ) : null}
      </View>
    </Pressable>
  );
}

function chipColors(c: Colors, tone: ChipTone) {
  if (tone === 'late') return { fg: c.routeLate, bg: 'rgba(255,107,107,0.18)' };
  if (tone === 'done') return { fg: c.routeDone, bg: 'rgba(61,214,140,0.18)' };
  return { fg: c.routeOnTime, bg: 'rgba(90,184,255,0.18)' };
}

const heroShadow = (scheme: Scheme) => (scheme === 'day' ? { boxShadow: '0px 14px 30px rgba(15,31,92,0.28)' } : {});

const styles = StyleSheet.create({
  outer: { marginHorizontal: 6, marginVertical: space[2] },
  card: { borderRadius: HERO_RADIUS, padding: space[6] },
  top: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space[3] },
  now: { flexDirection: 'row', alignItems: 'center', gap: space[2], flex: 1, minHeight: 30 },
  liveDot: { width: 9, height: 9, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 9, height: 9, borderRadius: 4.5 },
  nowText: { fontFamily: fonts[800], fontSize: 13, lineHeight: 16, letterSpacing: 0.8, textTransform: 'uppercase', flexShrink: 1 },
  plate: { borderRadius: 8, paddingHorizontal: 9, paddingVertical: 6 },
  plateText: { fontFamily: fonts[800], fontSize: 14, letterSpacing: 0.4, fontVariant: ['tabular-nums'] },
  focus: { flexDirection: 'row', alignItems: 'flex-end', gap: space[4], marginTop: space[4] },
  time: { fontFamily: fonts[800], fontSize: 52, lineHeight: 54, letterSpacing: -1.5, fontVariant: ['tabular-nums'] },
  key: { fontFamily: fonts[700], fontSize: 13, lineHeight: 16, letterSpacing: 0.6, textTransform: 'uppercase' },
  place: { fontFamily: fonts[700], fontSize: 18, lineHeight: 23, marginTop: 2 },
  foot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
    marginTop: space[4],
    paddingTop: space[3] + 2,
    borderTopWidth: 1,
  },
  then: { flex: 1, fontFamily: fonts[500], fontSize: 15, lineHeight: 20 },
  chip: { flexShrink: 0, borderRadius: radius.pill, paddingHorizontal: 11, paddingVertical: 7 },
  chipText: { fontFamily: fonts[800], fontSize: 14, lineHeight: 18, fontVariant: ['tabular-nums'] },
});
