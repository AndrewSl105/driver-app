import { useFocusEffect, useIsFocused, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, SectionList, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { DEBUG_TOOLS } from '../data/config';
import { userMessage } from '../data/errors';
import { initials } from '../domain/names';
import { formatPhone } from '../domain/phone';
import { dateKeyAt, findCurrentJob, formatDate, groupByDay, parseWallClock } from '../domain/schedule';
import { actionCopy, callDispatchLabel, daySummary, daySummaryLine, emptyCopy, retryCountdown } from '../domain/stateCopy';
import { shouldShowOfflineShade } from '../state/assignmentsReducer';
import { dialDispatch } from '../ui/CallRow';
import {
  EmptyState,
  ErrorScreen,
  InlineBanner,
  RouteErrorBoundary,
  SectionEmpty,
  SkeletonList,
  useCountdownAnnouncements,
  useSecondsLeft,
} from '../ui/states';
import type { Assignment } from '../domain/types';
import { useAssignments } from '../state/AssignmentsContext';
import { useAuth } from '../state/AuthContext';
import { CompactCard } from '../ui/CompactCard';
import { CompletedFold } from '../ui/CompletedFold';
import { completedFold, useCompletedFold, useLingeringIds } from '../ui/handoverStore';
import { Button, Entrance, panelStyle, Txt, useNow } from '../ui/components';
import { ConnectionPill } from '../ui/ConnectionPill';
import { DebugPanel } from '../ui/debug/DebugPanel';
import { HeroCard } from '../ui/HeroCard';
import { useTripKeepAwake } from '../ui/useTripKeepAwake';
import { OfflineShade } from '../ui/OfflineShade';
import { SettingsRows, SettingsSheet } from '../ui/settings/Settings';
import { useSheet } from '../ui/SheetHost';
import { easing, fonts, functional, handover, motion, space, useTheme } from '../ui/theme';

export { RouteErrorBoundary as ErrorBoundary };

type ListItem =
  | { kind: 'hero'; a: Assignment; folding: boolean }
  | { kind: 'job'; a: Assignment }
  | { kind: 'all-done'; key: string; summary: string }
  | { kind: 'day-off'; key: string }
  | { kind: 'fold'; key: string; dayKey: string; jobs: Assignment[] };

/** Cached content while offline: slightly dimmed, the time of the saved copy is said once (in the shade). */
const STALE_OPACITY = 0.72;

const itemKey = (item: ListItem) => ('a' in item ? item.a.id : item.key);
const VIEWABILITY = { itemVisiblePercentThreshold: 10 };

export default function AssignmentsScreen() {
  const { session, logout } = useAuth();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const assignmentsState = useAssignments();
  const { assignments, hydrated, loading, offline, refresh, simulateOffline, setSimulateOffline, hasCache, serverTrouble, nextRetryAt } =
    assignmentsState;
  const stale = hasCache && shouldShowOfflineShade(assignmentsState);
  const dispatchPhone = session?.dispatch.phone;
  const router = useRouter();
  // The pull-to-refresh spinner shows only for a pull. Background syncs (every 15 s, on foreground,
  // after an action) also set `loading`; tying the spinner to that made iOS push the list down under
  // a spinner nobody asked for, e.g. on coming back from a job while a sync was in flight.
  const [pulling, setPulling] = useState(false);
  const pullToRefresh = useCallback(async () => {
    setPulling(true);
    try {
      await refresh();
    } finally {
      setPulling(false);
    }
  }, [refresh]);
  // The route border recomputes on this 15 s tick (and on every state change), not every frame.
  const now = useNow(15_000);
  const days = useMemo(() => {
    const grouped = groupByDay(assignments, now);
    // Nothing today but jobs later: keep the "Today" header with one calm line, then the next real day.
    if (grouped.length === 0 || grouped.some((d) => d.title === 'Today')) return grouped;
    const todayKey = dateKeyAt(now, parseWallClock(assignments[0].start.time).offsetMinutes);
    if (grouped[0].dateKey < todayKey) return grouped; // a trip from yesterday is still open: no day-off line
    return [{ dateKey: todayKey, title: 'Today', data: [] as Assignment[] }, ...grouped];
  }, [assignments, now]);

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
  // The hero job under way keeps the screen on here too (a completed hero, handing over, never does).
  useTripKeepAwake('list', assignments.find((a) => a.id === heroId)?.status ?? null);

  const sections = useMemo(() => {
    void foldVersion;
    return days.map((d) => {
      const items: ListItem[] = [];
      const hero = d.data.find((a) => a.id === heroId);
      const open = d.data.filter((a) => a.status !== 'completed' && a.id !== heroId);
      const done = d.data.filter((a) => a.status === 'completed' && a.id !== heroId && !completedFold.phase(a.id));
      if (hero)
        items.push({
          kind: 'hero',
          a: hero,
          folding: completedFold.phase(hero.id) === 'folding',
        });
      if (d.title === 'Today' && d.data.length === 0) items.push({ kind: 'day-off', key: `${d.dateKey}-day-off` });
      if (!hero && open.length === 0 && done.length > 0 && d.title === 'Today')
        items.push({ kind: 'all-done', key: `${d.dateKey}-all-done`, summary: daySummaryLine(daySummary(d.data)) });
      items.push(...open.map((a) => ({ kind: 'job' as const, a })));
      if (done.length)
        items.push({
          kind: 'fold',
          key: `${d.dateKey}-fold`,
          dayKey: d.dateKey,
          jobs: done,
        });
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
      <CompactHeader title="My assignments" driverName={session?.driver.name ?? ''} />
      <View style={[panelStyle(colors.bg), { marginTop: -COMPACT_OVERLAP }]}>
        <SectionList
          sections={sections}
          keyExtractor={itemKey}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 48 }]}
          refreshControl={<RefreshControl refreshing={pulling} onRefresh={pullToRefresh} tintColor={colors.inkMuted} />}
          viewabilityConfig={VIEWABILITY}
          onViewableItemsChanged={onViewable}
          ListHeaderComponent={serverTrouble ? <ServerTroubleBanner retryAt={nextRetryAt} onRetry={refresh} /> : undefined}
          renderSectionHeader={({ section }) => (
            <View style={[styles.dayHeader, stale && { opacity: STALE_OPACITY }]}>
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
              <View style={stale ? { opacity: STALE_OPACITY } : null}>
              {item.kind === 'hero' ? (
                <Handover id={item.a.id} folding={item.folding}>
                  <HeroCard assignment={item.a} now={now} active={focused && heroVisible} onPress={() => open(item.a.id)} />
                </Handover>
              ) : item.kind === 'job' ? (
                <CompactCard assignment={item.a} now={now} onPress={() => open(item.a.id)} />
              ) : item.kind === 'fold' ? (
                <CompletedFold dayKey={item.dayKey} jobs={item.jobs} onOpenJob={open} />
              ) : item.kind === 'day-off' ? (
                <SectionEmpty text={emptyCopy.dayOff} />
              ) : (
                <EmptyState variant="success" icon="calendar-check" title={emptyCopy.allDone} body={item.summary} align="top" />
              )}
              </View>
            </Entrance>
          )}
          ItemSeparatorComponent={() => <View style={{ height: space[3] + 2 }} />}
          ListEmptyComponent={
            !hydrated ? (
              <SkeletonList />
            ) : !hasCache && offline ? (
              <OfflineNoCache retryAt={nextRetryAt} onRetry={refresh} dispatchPhone={dispatchPhone} loading={loading} />
            ) : !hasCache ? (
              // First load, nothing saved: skeleton cards (a 5xx shows the banner above them, never a block).
              <SkeletonList />
            ) : (
              <EmptyState
                icon="calendar"
                title={emptyCopy.noJobs.title}
                body={emptyCopy.noJobs.body}
                primary={{ label: actionCopy.refresh, onPress: refresh, loading }}
                secondary={dispatchPhone ? { label: actionCopy.callDispatch, onPress: () => dialDispatch(dispatchPhone) } : undefined}
                style={styles.listState}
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
 * 5xx (or a rate limit): a quiet yellow banner over usable data. Never blocks the screen.
 * The countdown ticks in here, so only the banner re-renders each second, not the list.
 */
function ServerTroubleBanner({ retryAt, onRetry }: { retryAt: number | null; onRetry: () => void }) {
  const retryIn = useSecondsLeft(retryAt);
  const m = userMessage('server', { retryIn: retryIn && retryIn > 0 ? retryIn : undefined });
  return (
    <InlineBanner
      tone="warn"
      title={m.title}
      body={m.body}
      action={{ label: actionCopy.retryNow, onPress: onRetry }}
      announce={`${m.title}. ${userMessage('server').body}`}
    />
  );
}

/** The only full-screen error on the list: offline AND nothing saved on this phone yet. */
function OfflineNoCache({
  retryAt,
  onRetry,
  dispatchPhone,
  loading,
}: {
  retryAt: number | null;
  onRetry: () => void;
  dispatchPhone?: string;
  loading: boolean;
}) {
  const retryIn = useSecondsLeft(retryAt);
  const m = userMessage('offline');
  const note = retryIn !== null && retryIn > 0 ? retryCountdown(retryIn) : null;
  useCountdownAnnouncements(retryAt, retryIn, retryCountdown, emptyCopy.retryingNow);
  return (
    <ErrorScreen
      icon="cloud-off"
      tone="danger"
      title={m.title}
      body={m.body}
      note={note}
      primary={{ label: actionCopy.tryAgain, onPress: onRetry, loading }}
      secondary={
        dispatchPhone ? { label: callDispatchLabel(formatPhone(dispatchPhone)), onPress: () => dialDispatch(dispatchPhone) } : undefined
      }
      style={styles.listState}
    />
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
      : {
          opacity: 1 - p.get(),
          height: h * (1 - p.get()),
          overflow: 'hidden',
          transform: [{ scale: 1 - 0.04 * p.get() }],
        },
  );
  return (
    <Animated.View style={style}>
      <View onLayout={(e) => setH(e.nativeEvent.layout.height)}>{children}</View>
    </Animated.View>
  );
}

// ---------------------------------------------------------------- header

/** Panel overlap under this screen's compact header (the job screen keeps the taller default). */
const COMPACT_OVERLAP = 24;
const SETTINGS_SHEET = 'settings';

/**
 * One compact row (an iOS large title, collapsed): the screen label on the left, the connection
 * pill and the driver's avatar on the right. 96 px plus the safe area, including the panel overlap.
 */
function CompactHeader({ title, driverName }: { title: string; driverName: string }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { open, close } = useSheet();
  const { logout } = useAuth();
  const openSettings = () =>
    open({
      id: SETTINGS_SHEET,
      accessibilityLabel: 'Settings',
      render: () => (
        <SettingsSheet
          driverName={driverName}
          onLogout={() => {
            close(SETTINGS_SHEET);
            logout();
          }}
        />
      ),
    });
  return (
    <View
      style={{
        backgroundColor: colors.headerBg,
        paddingTop: insets.top,
        paddingBottom: COMPACT_OVERLAP + space[6],
      }}
    >
      <OfflineShade />
      <View style={styles.headerRow}>
        <Txt color={colors.onHeader} accessibilityRole="header" numberOfLines={1} style={styles.headerTitle}>
          {title}
        </Txt>
        <ConnectionPill />
        <Pressable
          onPress={openSettings}
          accessibilityRole="button"
          accessibilityLabel={driverName ? `${driverName}, settings` : 'Settings'}
          accessibilityHint="Theme, Face ID and log out"
          hitSlop={8}
          style={({ pressed }) => [styles.avatar, pressed && { opacity: 0.7 }]}
        >
          <Txt color={colors.onHeader} style={styles.avatarText}>
            {initials(driverName)}
          </Txt>
        </Pressable>
      </View>
    </View>
  );
}

/** The foot of the list: the settings again (reachable without the avatar), the demo tools, log out. */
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
  return (
    <View style={styles.footer}>
      <SettingsRows />
      {DEBUG_TOOLS && token ? (
        <DebugPanel token={token} onRefresh={onRefresh} simulateOffline={simulateOffline} onSimulateOffline={onSimulateOffline} />
      ) : null}
      <Button label="Log out" variant="secondary" onPress={onLogout} />
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: space[4],
    paddingTop: space[5],
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    height: 40,
    paddingHorizontal: space[5],
    marginTop: space[2],
  },
  headerTitle: {
    flex: 1,
    fontFamily: fonts[800],
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.3,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  avatarText: { fontFamily: fonts[700], fontSize: 15, lineHeight: 18 },
  dayHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginHorizontal: space[1],
    marginTop: space[5],
    marginBottom: space[3],
  },
  listState: { minHeight: 520 },
  footer: { marginTop: 40, gap: space[3] },
});
