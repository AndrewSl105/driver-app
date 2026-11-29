import { useFocusEffect, useIsFocused, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, SectionList, StyleSheet, Switch, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { biometrics, faceIdPrompt, type ScanOutcome } from '../auth/biometrics';
import { api, slowDownNextRequest, type DebugFailKind, type DebugScenario } from '../data/api';
import { DEBUG_TOOLS } from '../data/config';
import { userMessage } from '../data/errors';
import { formatPhone } from '../domain/phone';
import { dateKeyAt, findCurrentJob, formatDate, groupByDay, parseWallClock } from '../domain/schedule';
import { actionCopy, callDispatchLabel, daySummary, daySummaryLine, emptyCopy, retryCountdown } from '../domain/stateCopy';
import { shouldShowOfflineShade } from '../state/assignmentsReducer';
import { dialDispatch } from '../ui/CallRow';
import { simulateMapsFailure } from '../ui/NavigateButton';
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
import { useFaceIdPrompt } from '../ui/FaceIdModal';
import { PhraseChip } from '../ui/VoiceSheet';
import { useSpeakReplies, voiceReplies } from '../ui/voiceReplies';
import { DEMO_PHRASES, demoQueue } from '../voice/recognizer';
import { voiceAvailable } from '../voice/voicePlan';
import { completedFold, useCompletedFold, useLingeringIds } from '../ui/handoverStore';
import { Button, Entrance, panelStyle, Txt, useNow } from '../ui/components';
import { ConnectionPill } from '../ui/ConnectionPill';
import { HeroCard } from '../ui/HeroCard';
import { OfflineShade } from '../ui/OfflineShade';
import { useSheet, useToast } from '../ui/SheetHost';
import { easing, fonts, functional, handover, motion, radius, space, useTheme, type ThemePreference } from '../ui/theme';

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

/** "Test Driver" → "TD". */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (parts[0][0] + last).toUpperCase();
}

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

/** The avatar's sheet: who is signed in, theme, Face ID unlock, voice replies, log out. */
function SettingsSheet({ driverName, onLogout }: { driverName: string; onLogout: () => void }) {
  const { colors, preference, setPreference } = useTheme();
  return (
    <View style={styles.sheet}>
      {driverName ? (
        <Txt variant="title" accessibilityRole="header">
          {driverName}
        </Txt>
      ) : null}
      <View style={styles.themeRow}>
        <Txt variant="label" color={colors.inkMuted}>
          Theme
        </Txt>
        <Segmented options={THEME_OPTIONS} value={preference} onChange={setPreference} label="Theme" />
      </View>
      <FaceIdSetting />
      <SpeakRepliesSetting />
      <Button label="Log out" variant="secondary" onPress={onLogout} />
    </View>
  );
}

// ---------------------------------------------------------------- card

const FACE_ID_OPTIONS: { value: ScanOutcome; label: string }[] = [
  { value: 'success', label: 'Success' },
  { value: 'fail', label: 'Fail' },
];

/** Two or three options in a row; the selected one sits on a raised surface. */
function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.segment, { backgroundColor: colors.surface2 }]} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = value === o.value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={[
              styles.segmentItem,
              on && {
                backgroundColor: colors.surface,
                boxShadow: '0px 1px 3px rgba(0,0,0,0.15)',
              },
            ]}
          >
            <Txt style={{ fontFamily: fonts[700] }}>{o.label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Settings: simulated Face ID unlock. Turning it on runs one (simulated) scan first. */
function FaceIdSetting() {
  const { colors } = useTheme();
  const { account, setBiometricEnabled } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const on = !!account?.biometricEnabled;
  const change = async (next: boolean) => {
    if (!next) {
      await setBiometricEnabled(false);
      toast({ text: 'Face ID unlock is off' });
      return;
    }
    setBusy(true);
    const r = await biometrics.authenticate();
    setBusy(false);
    if (r.success) {
      await setBiometricEnabled(true);
      toast({ text: 'Face ID unlock is on' });
    }
  };
  return (
    <View style={styles.switchRow}>
      <Txt variant="bodyLg">Unlock with Face ID</Txt>
      <Switch
        value={on || busy}
        onValueChange={change}
        disabled={busy}
        trackColor={{ true: colors.brand, false: colors.line }}
        accessibilityLabel="Unlock with Face ID"
        accessibilityHint="Simulated in this demo. Skips the password at the start of a shift"
      />
    </View>
  );
}

/** Read voice replies aloud with expo-speech. Off by default; the reply is always shown as text. */
function SpeakRepliesSetting() {
  const { colors } = useTheme();
  const on = useSpeakReplies();
  return (
    <View style={styles.switchRow}>
      <Txt variant="bodyLg">Speak voice replies</Txt>
      <Switch
        value={on}
        onValueChange={voiceReplies.set}
        trackColor={{ true: colors.brand, false: colors.line }}
        accessibilityLabel="Speak voice replies"
        accessibilityHint="Reads the voice command replies aloud"
      />
    </View>
  );
}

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
  const { lock } = useAuth();
  const { assignments, forgetCache } = useAssignments();
  const router = useRouter();
  const [crash, setCrash] = useState(false);
  /** Opens the job that's under way with the mic on, and "says" the phrase there. */
  const sayOnTrip = (phrase: string) => {
    const job = assignments.find(voiceAvailable);
    if (!job) {
      setResult('Voice works on a trip that is under way. Start one first (slide “I’m on the way”).');
      return;
    }
    demoQueue.set(phrase);
    router.push(`/assignment/${job.id}?voice=1`);
  };
  const { nextOutcome: nextFaceId } = useFaceIdPrompt();
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  // Collapsed by default: the debug tools are for demos, not part of the driver's settings.
  const [debugOpen, setDebugOpen] = useState(false);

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
        <Segmented options={THEME_OPTIONS} value={preference} onChange={setPreference} label="Theme" />
      </View>
      <FaceIdSetting />
      <SpeakRepliesSetting />

      {DEBUG_TOOLS && token ? (
        <View style={[styles.debug, { borderColor: colors.line }]}>
          <Pressable
            onPress={() => setDebugOpen((o) => !o)}
            accessibilityRole="button"
            accessibilityState={{ expanded: debugOpen }}
            accessibilityLabel={`Debug, simulate dispatch${simulateOffline ? ', offline simulation on' : ''}`}
            hitSlop={8}
            style={styles.debugHeader}
          >
            <Txt variant="label" color={colors.inkMuted} style={{ flex: 1 }}>
              Debug · simulate dispatch
              {!debugOpen && simulateOffline ? ' · offline on' : ''}
            </Txt>
            <Txt variant="label" color={colors.inkMuted} style={{ transform: [{ rotate: debugOpen ? '180deg' : '0deg' }] }}>
              ▾
            </Txt>
          </Pressable>
          {debugOpen ? (
            <>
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
              <Txt variant="label" color={colors.inkMuted} style={{ marginTop: space[2] }}>
                Empty & error states
              </Txt>
              <View style={styles.chips}>
                {DEBUG_SCENARIOS.map((d) => (
                  <DebugChip
                    key={d.label}
                    label={d.label}
                    busy={busy === d.label}
                    onPress={() => run(d.label, () => api.debugScenario(token, d.name), d.done)}
                  />
                ))}
                {DEBUG_FAILURES.map((d) => (
                  <DebugChip
                    key={d.label}
                    label={d.label}
                    busy={busy === d.label}
                    onPress={() => run(d.label, () => api.debugFail(token, d.kind, d.times), d.done)}
                  />
                ))}
                <DebugChip
                  label="Reassign next job in 10 s (404)"
                  onPress={() => {
                    setResult('Open the next job now: dispatch reassigns it in 10 s.');
                    setTimeout(() => {
                      api
                        .debugFail(token, '404')
                        .then(onRefresh)
                        .catch(() => {});
                    }, 10_000);
                  }}
                />
                <DebugChip
                  label="First launch, offline"
                  onPress={() => {
                    forgetCache(); // the outbox is kept
                    onSimulateOffline(true);
                    setResult('Saved schedule forgotten and offline on. Turn “Simulate offline” off to recover.');
                  }}
                />
                <DebugChip
                  label="Slow first load"
                  onPress={() => {
                    forgetCache();
                    slowDownNextRequest(12_000);
                    onRefresh();
                    setResult('The next request waits 12 s: skeleton, then “Taking longer than usual…”.');
                  }}
                />
                <DebugChip
                  label="Maps can’t open"
                  onPress={() => {
                    simulateMapsFailure(true);
                    setResult('The next Navigate fails. Open a job and tap “Navigate to pickup”.');
                  }}
                />
                <DebugChip label="Crash this screen" onPress={() => setCrash(true)} />
              </View>
              {crash ? <Crash /> : null}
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
              <View style={styles.themeRow}>
                <Txt variant="bodyLg">Next Face ID</Txt>
                <Segmented options={FACE_ID_OPTIONS} value={nextFaceId} onChange={faceIdPrompt.setNextOutcome} label="Next Face ID result" />
              </View>
              <Button label="Lock app (simulate relaunch)" variant="outline" onPress={lock} />
              <Txt variant="label" color={colors.inkMuted} style={{ marginTop: space[2] }}>
                Voice demo phrases
              </Txt>
              <View style={styles.chips}>
                {DEMO_PHRASES.map((p) => (
                  <PhraseChip key={p} phrase={p} onPress={() => sayOnTrip(p)} />
                ))}
              </View>
              {result ? (
                <Txt variant="caption" color={colors.inkMuted}>
                  {result}
                </Txt>
              ) : null}
            </>
          ) : null}
        </View>
      ) : null}
      <Button label="Log out" variant="secondary" onPress={onLogout} />
    </View>
  );
}

const DEBUG_SCENARIOS: { label: string; name: DebugScenario; done: string }[] = [
  { label: 'No jobs at all', name: 'empty', done: 'All jobs removed. “Reset mock data” brings them back.' },
  { label: 'Nothing today', name: 'no-today', done: 'Today’s jobs removed; later days stay.' },
  { label: 'All done today', name: 'all-done', done: 'Today’s jobs marked completed, on time.' },
];

const DEBUG_FAILURES: { label: string; kind: DebugFailKind; times?: number; done: string }[] = [
  { label: 'Server error ×3 (500)', kind: '500', times: 3, done: 'Next 3 requests fail with 500: banner, backoff 5 → 15 → 30 s.' },
  { label: 'Session expires (401)', kind: '401', times: 1, done: 'Next request answers 401: sign in again.' },
  { label: 'Next update rejected (409)', kind: '409', times: 1, done: 'Next job update is rejected: open a job and slide.' },
  { label: 'Rate limit ×2 (429)', kind: '429', times: 2, done: 'Next 2 requests answer 429.' },
  { label: 'Drop connection ×3', kind: 'off', times: 3, done: 'Next 3 requests drop the connection.' },
  { label: 'Clear failures', kind: 'clear', done: 'Server failures and sign-in lockouts cleared.' },
];

function DebugChip({ label, onPress, busy }: { label: string; onPress: () => void; busy?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.debugChip, { backgroundColor: colors.surface, borderColor: colors.line }, (pressed || busy) && { opacity: 0.6 }]}
    >
      <Txt style={{ fontFamily: fonts[600], fontSize: 14 }}>{label}</Txt>
    </Pressable>
  );
}

/** Debug "Crash this screen": throws while rendering, so the screen's error boundary takes over. */
function Crash(): ReactNode {
  throw new Error('Debug: forced render error');
}

const styles = StyleSheet.create({
  debugChip: { minHeight: 44, borderRadius: radius.pill, borderWidth: 1, paddingHorizontal: space[3], justifyContent: 'center' },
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
  sheet: {
    gap: space[3],
    paddingHorizontal: space[5],
    paddingBottom: space[4],
  },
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
  themeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
  },
  segment: { flexDirection: 'row', borderRadius: 12, padding: 3, gap: 3 },
  segmentItem: {
    minHeight: 44,
    minWidth: 64,
    paddingHorizontal: space[3],
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  debugHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    gap: space[2],
  },
  debug: {
    gap: space[2],
    padding: space[3],
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
  },
});
