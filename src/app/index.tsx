import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, SectionList, StyleSheet, Switch, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '../data/api';
import { DEBUG_TOOLS } from '../data/config';
import {
  dateKeyAt,
  durationMinutes,
  endDayOffset,
  findCurrentJob,
  formatDate,
  formatDuration,
  formatRelativeStart,
  groupByDay,
  parseWallClock,
} from '../domain/schedule';
import { hasUnacknowledgedChange } from '../domain/status';
import type { Assignment } from '../domain/types';
import { useAssignments } from '../state/AssignmentsContext';
import { useAuth } from '../state/AuthContext';
import { BusRoad } from '../ui/BusRoad';
import { AllDone, CompletedCard, CompletedRow, Folding } from '../ui/CompletedJobs';
import { completedFold, useCompletedFold, useLingeringIds } from '../ui/completedFold';
import { storage } from '../data/storage';
import { Button, EmptyState, Entrance, panelStyle, ScreenHeader, StatusPill, Txt, useNow } from '../ui/components';
import {
  cardChrome,
  easing,
  fonts,
  motion,
  radius,
  space,
  type as typeScale,
  useTheme,
  type Colors,
  type Scheme,
  type ThemePreference,
} from '../ui/theme';

export default function AssignmentsScreen() {
  const { session, logout } = useAuth();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    assignments,
    hydrated,
    loading,
    offline,
    outbox,
    lastSyncedAt,
    refresh,
    simulateOffline,
    setSimulateOffline,
  } = useAssignments();
  const router = useRouter();
  const now = useNow();

  const days = useMemo(() => groupByDay(assignments, now), [assignments, now]);
  const current = useMemo(() => findCurrentJob(assignments), [assignments]);

  // ---- completed jobs fold into one row per day; expanding is remembered until the end of the day
  const driverId = session?.driver.id;
  const todayKey =
    days.find((d) => d.title === 'Today')?.dateKey ??
    (assignments[0] ? dateKeyAt(now, parseWallClock(assignments[0].start.time).offsetMinutes) : null);
  const [expandedDay, setExpandedDay] = useState<string | null>(null);
  useEffect(() => {
    if (!driverId) return;
    storage.loadCompletedExpandedDay(driverId).then(setExpandedDay);
  }, [driverId]);
  const expanded = !!todayKey && expandedDay === todayKey;
  const toggleCompleted = () => {
    const next = expanded ? null : todayKey;
    setExpandedDay(next);
    if (driverId) storage.saveCompletedExpandedDay(driverId, next).catch(() => {});
  };

  // A just-completed card stays a moment once the list is on screen, then folds into the row.
  const foldVersion = useCompletedFold();
  const lingering = useLingeringIds();
  useFocusEffect(
    useCallback(() => {
      if (!lingering) return;
      const t = setTimeout(() => completedFold.startFolding(lingering.split(',')), motion.completedLinger);
      return () => clearTimeout(t);
    }, [lingering]),
  );

  const sections = useMemo(() => {
    void foldVersion; // the fold phases live outside React state
    return days.map((d) => {
      const open: ListItem[] = [];
      const done: Assignment[] = [];
      for (const a of d.data) {
        if (a.status !== 'completed') open.push({ kind: 'job', a });
        else if (completedFold.phase(a.id)) open.push({ kind: 'job', a, folding: completedFold.phase(a.id) === 'folding' });
        else done.push(a);
      }
      const items: ListItem[] = [];
      if (open.length === 0 && done.length > 0 && d.title === 'Today') items.push({ kind: 'all-done', key: `${d.dateKey}-all-done` });
      items.push(...open);
      if (done.length) {
        items.push({ kind: 'done-row', key: `${d.dateKey}-done`, count: done.length });
        if (expanded) items.push(...done.map((a) => ({ kind: 'done-job' as const, a })));
      }
      return { ...d, data: items };
    });
  }, [days, expanded, foldVersion]);

  // Cards rise in on the FIRST load only; refreshes and polling never re-animate them.
  const [entrance, setEntrance] = useState(true);
  const hasData = assignments.length > 0;
  useEffect(() => {
    if (!hasData) return;
    const t = setTimeout(() => setEntrance(false), 1500);
    return () => clearTimeout(t);
  }, [hasData]);
  const order = useMemo(() => {
    const m = new Map<string, number>();
    sections.flatMap((s) => s.data).forEach((item, i) => m.set(itemKey(item), i));
    return m;
  }, [sections]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.headerBg }}>
      <ScreenHeader
        sub={session?.driver.name}
        title="My assignments"
        footer={<SyncLine offline={offline} pending={outbox.length} lastSyncedAt={lastSyncedAt} loading={loading} />}
      />
      <View style={panelStyle(colors.bg)}>
        <SectionList
          sections={sections}
          keyExtractor={itemKey}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 48 }]}
          refreshControl={<RefreshControl refreshing={loading && hydrated} onRefresh={refresh} tintColor={colors.inkMuted} />}
          renderSectionHeader={({ section }) => (
            <View style={styles.dayHeader}>
              <Txt variant="title" accessibilityRole="header">
                {section.title}
              </Txt>
              {section.title !== formatDate(section.dateKey) ? (
                <Txt variant="caption" color={colors.inkMuted}>
                  {formatDate(section.dateKey)}
                </Txt>
              ) : null}
            </View>
          )}
          renderItem={({ item }) => (
            <Entrance index={order.get(itemKey(item)) ?? 0} enabled={entrance}>
              {item.kind === 'job' ? (
                <Folding id={item.a.id} folding={!!item.folding}>
                  <AssignmentCard
                    assignment={item.a}
                    isCurrent={item.a.id === current?.id}
                    now={now}
                    onPress={() => router.push(`/assignment/${item.a.id}`)}
                  />
                </Folding>
              ) : item.kind === 'done-row' ? (
                <CompletedRow count={item.count} expanded={expanded} onToggle={toggleCompleted} />
              ) : item.kind === 'done-job' ? (
                <CompletedCard assignment={item.a} onPress={() => router.push(`/assignment/${item.a.id}`)} />
              ) : (
                <AllDone />
              )}
            </Entrance>
          )}
          ItemSeparatorComponent={() => <View style={{ height: space[3] }} />}
          ListEmptyComponent={
            !hydrated || (loading && !lastSyncedAt) ? (
              <EmptyState title="Loading your schedule…" />
            ) : (
              <EmptyState
                title="No assignments"
                body={
                  offline && !lastSyncedAt
                    ? "We couldn't reach dispatch. Pull down to try again."
                    : 'Nothing scheduled for today or the coming days. New jobs from dispatch show up here.'
                }
              />
            )
          }
          ListFooterComponent={
            <Footer
              token={session?.token}
              onRefresh={refresh}
              onLogout={logout}
              simulateOffline={simulateOffline}
              onSimulateOffline={setSimulateOffline}
            />
          }
        />
      </View>
    </View>
  );
}

type ListItem =
  | { kind: 'job'; a: Assignment; folding?: boolean }
  | { kind: 'done-job'; a: Assignment }
  | { kind: 'done-row'; key: string; count: number }
  | { kind: 'all-done'; key: string };

const itemKey = (item: ListItem) => ('a' in item ? item.a.id : item.key);

function SyncLine({
  offline,
  pending,
  lastSyncedAt,
  loading,
}: {
  offline: boolean;
  pending: number;
  lastSyncedAt: string | null;
  loading: boolean;
}) {
  const { colors } = useTheme();
  let text: string;
  let dot = colors.success;
  if (offline) {
    dot = colors.danger;
    text = pending > 0 ? `Offline · ${pending} update${pending > 1 ? 's' : ''} waiting` : 'Offline · showing saved schedule';
  } else if (pending > 0) {
    dot = colors.warn;
    text = `Sending ${pending} update${pending > 1 ? 's' : ''}…`;
  } else if (lastSyncedAt) {
    const t = new Date(lastSyncedAt);
    text = `Up to date · ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
  } else {
    dot = colors.onHeader;
    text = loading ? 'Connecting…' : 'Not synced yet';
  }
  return (
    <View style={styles.sync} accessibilityLiveRegion="polite" accessible accessibilityLabel={text}>
      <View style={[styles.syncDot, { backgroundColor: dot }]} />
      <Txt variant="caption" color={colors.onHeader} style={{ fontFamily: fonts[600], opacity: 0.9 }}>
        {text}
      </Txt>
    </View>
  );
}

// ---------------------------------------------------------------- card

/** Text on the sky accent: white passes by day, the light Night sky needs the dark ink. */
const onAccent = (c: Colors, scheme: Scheme) => (scheme === 'day' ? c.onBrand : c.onWarn);

function AssignmentCard({
  assignment: a,
  isCurrent,
  now,
  onPress,
}: {
  assignment: Assignment;
  isCurrent: boolean;
  now: number;
  onPress: () => void;
}) {
  const { colors, scheme } = useTheme();
  const scale = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  const start = parseWallClock(a.start.time).time;
  const end = parseWallClock(a.end.time).time;
  const plusDays = endDayOffset(a);
  const changed = hasUnacknowledgedChange(a);
  const done = a.status === 'completed';
  const [startName, ...startRest] = a.start.place.split(', ');
  const [endName] = a.end.place.split(', ');
  const meta = [startRest.join(', '), `${a.passengers} passengers`].filter(Boolean).join(' · ');
  const timeStyle = isCurrent ? styles.timeCurrent : typeScale.time;
  // The route line uses the in-progress colour: the brand by day, a lighter blue that reads on Night cards.
  const route = colors.status.in_progress;
  // The current job's border becomes a road with a bus on it (it replaces the outline).
  const road = isCurrent && !done;
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const eta = currentEta(a, now, startRest.join(', ') || startName);

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => scale.set(withTiming(0.98, { duration: motion.tap, easing: easing.out }))}
      onPressOut={() => scale.set(withTiming(1, { duration: motion.tap, easing: easing.out }))}
      accessibilityRole="button"
      accessibilityLabel={`${changed ? 'Changed by dispatch. ' : ''}${start} to ${end}, ${a.client}, from ${a.start.place}`}
    >
      <Animated.View style={pressStyle}>
        <View
          onLayout={road ? (e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height }) : undefined}
          style={[
            styles.card,
            { backgroundColor: colors.surface },
            cardChrome(colors, scheme),
            isCurrent && !road && { borderWidth: 2.5, borderColor: colors.brand },
          ]}
        >
          <View style={styles.tabs}>
            <CardTab
              label={changed ? 'CHANGED' : a.bus.plate}
              bg={changed ? colors.warn : colors.brand}
              fg={changed ? colors.onWarn : colors.onBrand}
              first
            />
            {a.type === 'transfer' ? <CardTab label="TRANSFER" bg={colors.accentSky} fg={onAccent(colors, scheme)} /> : null}
          </View>

          <View style={styles.ends}>
            <Txt color={colors.inkMuted} style={styles.endText} numberOfLines={1}>
              {startName}
            </Txt>
            <Txt color={colors.inkMuted} style={[styles.endText, { textAlign: 'right' }]} numberOfLines={1}>
              {endName}
            </Txt>
          </View>

          <View style={styles.route}>
            <Text style={[timeStyle, { color: colors.ink }]}>{start}</Text>
            <View style={styles.track}>
              <View style={[styles.trackLine, { backgroundColor: route }]} />
              <View style={[styles.nodeA, { borderColor: route, backgroundColor: colors.surface }]} />
              <Text style={[styles.duration, { color: route }]} numberOfLines={1}>
                {formatDuration(durationMinutes(a))}
              </Text>
              <View style={[styles.nodeB, { backgroundColor: route }]} />
            </View>
            <Text style={[timeStyle, { color: colors.ink }]}>
              {end}
              {plusDays > 0 ? <Text style={[styles.plus, { color: colors.accentSky }]}> +{plusDays}</Text> : null}
            </Text>
          </View>

          <Txt color={colors.inkMuted} style={styles.meta} numberOfLines={1}>
            {meta}
          </Txt>

          <View style={styles.bottom}>
            <StatusPill status={a.status} />
            {isCurrent && eta ? (
              <Txt variant="bodyLg" color={eta.late ? colors.danger : colors.ink} style={styles.eta} numberOfLines={1}>
                {eta.text}
              </Txt>
            ) : null}
          </View>
        </View>
        {road && size ? <BusRoad status={a.status} width={size.w} height={size.h} /> : null}
      </Animated.View>
    </Pressable>
  );
}

/** What the current card says next to its status, step by step. */
function currentEta(a: Assignment, now: number, pickupSpot: string): { text: string; late: boolean } | null {
  const rel = (iso: string) => formatRelativeStart(iso, now);
  const startLate = Date.parse(a.start.time) < now;
  switch (a.status) {
    case 'not_started':
      return { text: startLate ? `due ${rel(a.start.time)}` : rel(a.start.time), late: startLate };
    case 'on_the_way':
      return { text: startLate ? `Pickup due ${rel(a.start.time)}` : `Pickup ${rel(a.start.time)}`, late: startLate };
    case 'arrived_at_pickup':
      return { text: `At ${pickupSpot}`, late: false };
    case 'in_progress': {
      const endLate = Date.parse(a.end.time) < now;
      return { text: endLate ? `Drop-off due ${rel(a.end.time)}` : `Drop-off ${rel(a.end.time)}`, late: endLate };
    }
    default:
      return null;
  }
}

const TAB_H = 30;
const CUT = 12;

/** Angled tab at the card's top-left: square left, the right edge cut on a 12 px diagonal. */
function CardTab({ label, bg, fg, first }: { label: string; bg: string; fg: string; first?: boolean }) {
  return (
    <View style={[styles.tab, !first && { marginLeft: -CUT + 4 }]}>
      {!first ? <View style={[styles.cutLeft, { borderBottomColor: bg }]} /> : null}
      <View style={[styles.tabBody, { backgroundColor: bg }, first && { borderTopLeftRadius: radius.lg, paddingLeft: space[5] }]}>
        <Text style={[styles.tabText, { color: fg }]}>{label}</Text>
      </View>
      <View style={[styles.cutRight, { borderTopColor: bg }]} />
    </View>
  );
}

// ---------------------------------------------------------------- footer

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'day', label: 'Day' },
  { value: 'night', label: 'Night' },
];

function Footer({
  token,
  onRefresh,
  onLogout,
  simulateOffline,
  onSimulateOffline,
}: {
  token?: string;
  onRefresh: () => Promise<void>;
  onLogout: () => void;
  simulateOffline: boolean;
  onSimulateOffline: (on: boolean) => void;
}) {
  const { colors, preference, setPreference } = useTheme();
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const run = async (name: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(name);
    setResult(null);
    try {
      await fn();
      await onRefresh();
      setResult(ok);
    } catch {
      setResult('Mock server not reachable. Is `npm run server` running?');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.footer}>
      <View style={styles.themeRow}>
        <Txt variant="label" color={colors.inkMuted}>
          Theme
        </Txt>
        <View style={[styles.segment, { backgroundColor: colors.surface2 }]} accessibilityRole="radiogroup">
          {THEME_OPTIONS.map((o) => {
            const on = preference === o.value;
            return (
              <Pressable
                key={o.value}
                onPress={() => setPreference(o.value)}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                style={[styles.segmentItem, on && { backgroundColor: colors.surface, boxShadow: '0px 1px 3px rgba(0,0,0,0.15)' }]}
              >
                <Txt style={{ fontFamily: fonts[700] }}>{o.label}</Txt>
              </Pressable>
            );
          })}
        </View>
      </View>

      {DEBUG_TOOLS && token ? (
        <View style={[styles.debug, { borderColor: colors.line }]}>
          <Txt variant="label" color={colors.inkMuted}>
            Debug · simulate dispatch
          </Txt>
          <Button
            label="Dispatcher changes next job"
            variant="outline"
            loading={busy === 'change'}
            onPress={() => run('change', () => api.debugDispatcherChange(token), 'Change sent. It pops up as soon as the app syncs.')}
          />
          <Button
            label="Reset mock data"
            variant="outline"
            loading={busy === 'reset'}
            onPress={() => run('reset', () => api.debugReset(), 'Server data reset to seed.')}
          />
          <View style={styles.switchRow}>
            <Txt variant="bodyLg">Simulate offline</Txt>
            <Switch
              value={simulateOffline}
              onValueChange={onSimulateOffline}
              trackColor={{ true: colors.brand, false: colors.line }}
              accessibilityLabel="Simulate offline"
              accessibilityHint="Makes every request fail as if the phone had no signal"
            />
          </View>
          {result ? (
            <Txt variant="caption" color={colors.inkMuted}>
              {result}
            </Txt>
          ) : null}
        </View>
      ) : null}
      <Button label="Log out" variant="secondary" onPress={onLogout} />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: space[4], paddingTop: space[5], maxWidth: 640, width: '100%', alignSelf: 'center' },
  sync: { flexDirection: 'row', alignItems: 'center', gap: space[2] - 2, paddingHorizontal: space[5], paddingTop: space[2] + 2 },
  syncDot: { width: 8, height: 8, borderRadius: 4 },
  dayHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginHorizontal: space[1],
    marginTop: space[5],
    marginBottom: space[3],
  },
  card: { borderRadius: radius.lg, paddingHorizontal: space[5], paddingBottom: space[5], paddingTop: TAB_H + space[3] + 2, overflow: 'hidden' },
  tabs: { position: 'absolute', top: 0, left: 0, flexDirection: 'row' },
  tab: { flexDirection: 'row', height: TAB_H },
  tabBody: { height: TAB_H, justifyContent: 'center', paddingLeft: space[2] },
  tabText: { fontFamily: fonts[800], fontSize: 14, letterSpacing: 0.3, fontVariant: ['tabular-nums'] },
  cutRight: {
    width: 0,
    height: 0,
    borderTopWidth: TAB_H,
    borderRightWidth: CUT,
    borderRightColor: 'transparent',
  },
  cutLeft: {
    width: 0,
    height: 0,
    borderBottomWidth: TAB_H,
    borderLeftWidth: CUT,
    borderLeftColor: 'transparent',
  },
  ends: { flexDirection: 'row', justifyContent: 'space-between', gap: space[3] },
  endText: { flex: 1, fontFamily: fonts[500] },
  route: { flexDirection: 'row', alignItems: 'center', gap: space[3], marginTop: 2 },
  timeCurrent: { ...typeScale.timeXl, fontSize: 34, lineHeight: 40 },
  track: { flex: 1, minWidth: 60, height: 40, flexDirection: 'row', alignItems: 'flex-end', paddingBottom: 4 },
  trackLine: { position: 'absolute', left: 6, right: 6, bottom: 10, height: 2 },
  nodeA: { width: 14, height: 14, borderRadius: 7, borderWidth: 2.5 },
  nodeB: { width: 14, height: 14, borderRadius: 7, marginLeft: 'auto' },
  duration: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 2,
    textAlign: 'center',
    fontFamily: fonts[700],
    fontSize: 13,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  plus: { fontFamily: fonts[800], fontSize: 13 },
  meta: { marginTop: space[1] + 2, fontFamily: fonts[500] },
  eta: { fontFamily: fonts[700], flexShrink: 1, textAlign: 'right' },
  bottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3], marginTop: space[3] + 2 },
  footer: { marginTop: 40, gap: space[3] },
  themeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3] },
  segment: { flexDirection: 'row', borderRadius: 12, padding: 3, gap: 3 },
  segmentItem: { minHeight: 44, minWidth: 64, paddingHorizontal: space[3], borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  debug: { gap: space[2], padding: space[3], borderRadius: radius.md, borderWidth: 1.5, borderStyle: 'dashed' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 56 },
});
