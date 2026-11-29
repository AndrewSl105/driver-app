import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { t } from '../i18n';
import { formatPunctuality } from '../model/itinerary';
import { checkpoints, routeProgress, type Checkpoint, type RouteProgress } from '../model/routeProgress';
import { formatClockAt, formatDuration, parseWallClock } from '../model/schedule';
import { splitPlace } from '../model/place';
import { hasUnacknowledgedChange } from '../model/status';
import type { Assignment, AssignmentStatus } from '../model/types';
import { PulseRing } from '../../../shared/ui/components';
import { RouteBorder } from './RouteBorder';
import { fonts, radius, space, useTheme, type Colors, type Scheme } from '../../../shared/ui/theme';

export const HERO_RADIUS = 26;

const NOW_LABEL: Record<AssignmentStatus, string> = {
  not_started: t('heroCard.now.not_started'),
  on_the_way: t('heroCard.now.on_the_way'),
  arrived_at_pickup: t('heroCard.now.arrived_at_pickup'),
  in_progress: t('heroCard.now.in_progress'),
  completed: t('heroCard.now.completed'),
};

type ChipTone = 'sky' | 'late' | 'done';

/** A relative time beyond this for a job underway today is the day-rollover bug, not a real time. */
const ABSURD_MIN = 12 * 60;

interface HeroContent {
  key: string;
  time: string;
  /** The stop name: the largest text, a driver recognises it on the road. */
  name: string;
  /** Gate, bay or terminal, on its own line (null when the place has none). */
  detail: string | null;
  then: { lead: string; bold?: string; tail?: string };
  /** Null when there's nothing sane to say (see ABSURD_MIN). */
  chip: { text: string; tone: ChipTone } | null;
}

/** What the hero shows: the NEXT point, not the whole job. Each place appears once. */
export function heroContent(a: Assignment, cps: Checkpoint[], p: RouteProgress, nowMs: number): HeroContent {
  const last = cps.length - 1;
  const offset = parseWallClock(a.start.time).offsetMinutes;
  const lateMin = p.punctuality.kind === 'late' ? p.punctuality.minutes : 0;
  const lateText = lateMin > 0 && lateMin <= ABSURD_MIN ? formatPunctuality(p.punctuality) : null;

  if (p.completed) {
    const done = [...(a.statusHistory ?? [])].reverse().find((e) => e.status === 'completed');
    const onBoard = a.boarded !== undefined ? t('heroCard.boardedOf', { boarded: a.boarded, passengers: a.passengers }) : `${a.passengers}`;
    const place = splitPlace(a.end.place);
    return {
      key: t('heroCard.droppedOff'),
      time: done ? formatClockAt(done.at, offset) : cps[last].time,
      ...place,
      then: { lead: '', bold: onBoard, tail: t('heroCard.onBoard') },
      chip: { text: lateText ? t('heroCard.doneLate', { late: lateText }) : t('heroCard.doneOnTime'), tone: 'done' },
    };
  }

  // The point the driver is heading to (the pickup until the trip starts).
  const focus = a.status === 'in_progress' ? (p.nextIndex ?? last) : 1;
  const cp = cps[focus];
  const key =
    a.status === 'arrived_at_pickup'
      ? t('heroCard.boardingNow')
      : focus === 1
        ? t('heroCard.pickup')
        : focus === last
          ? t('heroCard.dropoff')
          : t('heroCard.nextStop');
  const place = splitPlace(focus === 1 ? a.start.place : focus === last ? a.end.place : cp.label);

  const after = cps[focus + 1];
  const afterName = after ? splitPlace(focus + 1 === last ? a.end.place : after.label).name : null;
  const then =
    after && afterName
      ? { lead: t('heroCard.then'), bold: afterName, tail: t('heroCard.thenTime', { time: after.time }) }
      : { lead: t('heroCard.lastStop') };

  const mins = Math.round((cp.plannedMs - nowMs) / 60_000);
  let chip: HeroContent['chip'];
  if (Math.abs(mins) > ABSURD_MIN) chip = null;
  else if (lateText) chip = { text: lateText, tone: 'late' };
  else if (p.boarding) chip = { text: t('heroCard.leaves', { time: cp.time }), tone: 'sky' };
  else chip = { text: mins <= 0 ? t('heroCard.dueNow') : t('relative.in', { duration: formatDuration(mins) }), tone: 'sky' };
  return { key, time: cp.time, ...place, then, chip };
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
  const chip = c.chip ? chipColors(colors, c.chip.tone) : null;

  const a11y = t('heroCard.a11y', {
    job: a.status === 'not_started' ? t('heroCard.nextJob') : t('heroCard.currentJob'),
    now: NOW_LABEL[a.status],
    key: c.key,
    time: c.time,
    name: c.name,
    detail: c.detail ? t('heroCard.a11yDetail', { detail: c.detail }) : '',
    chip: c.chip ? t('heroCard.a11yChip', { chip: c.chip.text }) : '',
    then: c.then.bold ? t('heroCard.a11yThen', { name: c.then.bold, tail: c.then.tail ?? '' }) : '',
  });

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
            <Text style={[styles.plateText, { color: changed ? colors.onWarn : colors.heroBg }]}>{changed ? t('badge.changed') : a.bus.plate}</Text>
          </View>
        </View>

        <View style={styles.focus}>
          <Text style={[styles.key, { color: colors.heroMuted }]}>{c.key}</Text>
          {/* Never truncated: wraps (balanced on Android) instead. */}
          <Text style={[styles.name, { color: colors.heroInk }]} textBreakStrategy="balanced">
            {c.name}
          </Text>
          {c.detail ? <Text style={[styles.detail, { color: colors.heroMuted }]}>{c.detail}</Text> : null}
          <View style={styles.timeRow}>
            <Text style={[styles.time, { color: colors.heroInk }]}>{c.time}</Text>
            {c.chip && chip ? (
              <View style={[styles.chip, { backgroundColor: chip.bg }]}>
                <Text style={[styles.chipText, { color: chip.fg }]}>{c.chip.text}</Text>
              </View>
            ) : null}
          </View>
        </View>

        <View style={[styles.foot, { borderTopColor: 'rgba(255,255,255,0.14)' }]}>
          <Text style={[styles.then, { color: colors.heroMuted }]} numberOfLines={1}>
            {c.then.lead}
            {c.then.bold ? <Text style={{ color: colors.heroInk, fontFamily: fonts[700] }}>{c.then.bold}</Text> : null}
            {c.then.tail ?? ''}
          </Text>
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
  focus: { marginTop: space[4] },
  key: { fontFamily: fonts[700], fontSize: 13, lineHeight: 16, letterSpacing: 0.6, textTransform: 'uppercase' },
  name: { fontFamily: fonts[800], fontSize: 30, lineHeight: 34, letterSpacing: -0.4, marginTop: space[1] },
  detail: { fontFamily: fonts[700], fontSize: 18, lineHeight: 23, marginTop: 2 },
  timeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3], marginTop: space[2] },
  time: { fontFamily: fonts[800], fontSize: 44, lineHeight: 48, letterSpacing: -1.2, fontVariant: ['tabular-nums'] },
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
