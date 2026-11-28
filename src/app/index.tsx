import { useFocusEffect, useIsFocused, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, SectionList, StyleSheet, Switch, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { api } from '../data/api';
import { DEBUG_TOOLS } from '../data/config';
import { findCurrentJob, formatDate, groupByDay } from '../domain/schedule';
import type { Assignment } from '../domain/types';
import { useAssignments } from '../state/AssignmentsContext';
import { useAuth } from '../state/AuthContext';
import { CompactCard } from '../ui/CompactCard';
import { CompletedFold } from '../ui/CompletedFold';
import { completedFold, useCompletedFold, useLingeringIds } from '../ui/handoverStore';
import { Button, EmptyState, Entrance, panelStyle, ScreenHeader, Txt, useNow } from '../ui/components';
import { HeroCard } from '../ui/HeroCard';
import { easing, fonts, functional, handover, motion, radius, space, useTheme, type ThemePreference } from '../ui/theme';

type ListItem =
  | { kind: 'hero'; a: Assignment; folding: boolean }
  | { kind: 'job'; a: Assignment }
  | { kind: 'all-done'; key: string }
  | { kind: 'fold'; key: string; dayKey: string; jobs: Assignment[] };

const itemKey = (item: ListItem) => ('a' in item ? item.a.id : item.key);
const VIEWABILITY = { itemVisiblePercentThreshold: 10 };

export default function AssignmentsScreen() {
  const { session, logout } = useAuth();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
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
  // The route border recomputes on this 15 s tick (and on every state change), not every frame.
  const now = useNow(15_000);
  const days = useMemo(() => groupByDay(assignments, now), [assignments, now]);

  // ---- handover: a job completed in this session stays the hero for a moment, then folds away
  const foldVersion = useCompletedFold();
  const lingering = useLingeringIds();
  useFocusEffect(
    useCallback(() => {
      if (!lingering) return;
      const t = setTimeout(() => completedFold.startFolding(lingering.split(',')), motion.completedLinger);
      return () => clearTimeout(t);
    }, [lingering]),
  );

  const heroId = useMemo(() => {
    void foldVersion; // fold phases live outside React state
    const handingOver = assignments.find((a) => a.status === 'completed' && completedFold.phase(a.id));
    return (handingOver ?? findCurrentJob(assignments))?.id ?? null;
  }, [assignments, foldVersion]);

  const sections = useMemo(() => {
    void foldVersion;
    return days.map((d) => {
      const items: ListItem[] = [];
      const hero = d.data.find((a) => a.id === heroId);
      const open = d.data.filter((a) => a.status !== 'completed' && a.id !== heroId);
      const done = d.data.filter((a) => a.status === 'completed' && a.id !== heroId && !completedFold.phase(a.id));
      if (hero) items.push({ kind: 'hero', a: hero, folding: completedFold.phase(hero.id) === 'folding' });
      if (!hero && open.length === 0 && done.length > 0 && d.title === 'Today') items.push({ kind: 'all-done', key: `${d.dateKey}-all-done` });
      items.push(...open.map((a) => ({ kind: 'job' as const, a })));
      if (done.length) items.push({ kind: 'fold', key: `${d.dateKey}-fold`, dayKey: d.dateKey, jobs: done });
      return { ...d, data: items };
    });
  }, [days, heroId, foldVersion]);

  // ---- only the hero animates, and only while it's on screen
  const [heroVisible, setHeroVisible] = useState(true);
  // Stable identity: the list doesn't allow onViewableItemsChanged to change after mount.
  const onViewable = useCallback(({ viewableItems }: { viewableItems: { item?: ListItem | null }[] }) => {
    setHeroVisible(viewableItems.some((v) => v.item?.kind === 'hero'));
  }, []);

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

  const open = (id: string) => router.push(`/assignment/${id}`);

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
          viewabilityConfig={VIEWABILITY}
          onViewableItemsChanged={onViewable}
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
              {item.kind === 'hero' ? (
                <Handover id={item.a.id} folding={item.folding}>
                  <HeroCard assignment={item.a} now={now} active={focused && heroVisible} onPress={() => open(item.a.id)} />
                </Handover>
              ) : item.kind === 'job' ? (
                <CompactCard assignment={item.a} now={now} onPress={() => open(item.a.id)} />
              ) : item.kind === 'fold' ? (
                <CompletedFold dayKey={item.dayKey} jobs={item.jobs} onOpenJob={open} />
              ) : (
                <View style={styles.allDone}>
                  <Txt variant="title" color={colors.success}>
                    All of today&apos;s jobs are done ✓
                  </Txt>
                </View>
              )}
            </Entrance>
          )}
          ItemSeparatorComponent={() => <View style={{ height: space[3] + 2 }} />}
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

/**
 * The hero's exit when its job was completed in this session: it fades, shrinks and closes up
 * (600 ms), then the job is counted in the Completed fold, which bumps.
 */
function Handover({ id, folding, children }: { id: string; folding: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  const [h, setH] = useState(0);
  const p = useSharedValue(0);
  useEffect(() => {
    if (!folding) return;
    if (reduced) {
      completedFold.folded(id);
      return;
    }
    p.set(
      withTiming(1, { duration: handover.collapse, easing: easing.inOut, ...functional }, (done) => {
        if (done) scheduleOnRN(completedFold.folded, id);
      }),
    );
  }, [folding, reduced, id, p]);
  const style = useAnimatedStyle(() =>
    p.get() === 0
      ? { opacity: 1 }
      : { opacity: 1 - p.get(), height: h * (1 - p.get()), overflow: 'hidden', transform: [{ scale: 1 - 0.04 * p.get() }] },
  );
  return (
    <Animated.View style={style}>
      <View onLayout={(e) => setH(e.nativeEvent.layout.height)}>{children}</View>
    </Animated.View>
  );
}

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
  allDone: { paddingVertical: space[2], paddingHorizontal: space[1] },
  footer: { marginTop: 40, gap: space[3] },
  themeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3] },
  segment: { flexDirection: 'row', borderRadius: 12, padding: 3, gap: 3 },
  segmentItem: { minHeight: 44, minWidth: 64, paddingHorizontal: space[3], borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  debug: { gap: space[2], padding: space[3], borderRadius: radius.md, borderWidth: 1.5, borderStyle: 'dashed' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 56 },
});
