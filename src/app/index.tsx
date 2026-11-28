import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, SectionList, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../data/api';
import { DEBUG_TOOLS } from '../data/config';
import { endDayOffset, findCurrentJob, formatRelativeStart, groupByDay, parseWallClock } from '../domain/schedule';
import { hasUnacknowledgedChange } from '../domain/status';
import type { Assignment } from '../domain/types';
import { useAssignments } from '../state/AssignmentsContext';
import { useAuth } from '../state/AuthContext';
import { Button, EmptyState, OfflineBanner, StatusPill, Tag, useNow } from '../ui/components';
import { colors, font, radius, space } from '../ui/theme';

export default function AssignmentsScreen() {
  const { session, logout } = useAuth();
  const {
    assignments,
    hydrated,
    loading,
    offline,
    outbox,
    lastSyncedAt,
    notice,
    refresh,
    dismissNotice,
    simulateOffline,
    setSimulateOffline,
  } = useAssignments();
  const router = useRouter();
  const now = useNow();

  const sections = useMemo(() => groupByDay(assignments, now), [assignments, now]);
  const current = useMemo(() => findCurrentJob(assignments), [assignments]);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <SectionList
        sections={sections}
        keyExtractor={(a) => a.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading && hydrated} onRefresh={refresh} />}
        ListHeaderComponent={
          <View>
            <Text style={styles.greeting}>{session?.driver.name}</Text>
            <Text style={styles.title}>My assignments</Text>
            <SyncLine offline={offline} pending={outbox.length} lastSyncedAt={lastSyncedAt} />
            {offline ? <OfflineBanner pending={outbox.length} /> : null}
            {notice ? (
              <Pressable onPress={dismissNotice} style={styles.notice} accessibilityRole="button">
                <Text style={styles.noticeText}>{notice}</Text>
                <Text style={styles.noticeDismiss}>Dismiss</Text>
              </Pressable>
            ) : null}
          </View>
        }
        renderSectionHeader={({ section }) => (
          <Text style={styles.sectionHeader} accessibilityRole="header">
            {section.title}
          </Text>
        )}
        renderItem={({ item }) => (
          <AssignmentCard
            assignment={item}
            isCurrent={item.id === current?.id}
            now={now}
            onPress={() => router.push(`/assignment/${item.id}`)}
          />
        )}
        ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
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
    </SafeAreaView>
  );
}

function SyncLine({ offline, pending, lastSyncedAt }: { offline: boolean; pending: number; lastSyncedAt: string | null }) {
  let text: string;
  let tone = colors.textMuted;
  if (offline) {
    tone = colors.danger;
    text = pending > 0 ? `Offline · ${pending} update${pending > 1 ? 's' : ''} will send when back online` : 'Offline · showing saved schedule';
  } else if (pending > 0) {
    text = `Sending ${pending} update${pending > 1 ? 's' : ''}…`;
  } else if (lastSyncedAt) {
    const t = new Date(lastSyncedAt);
    text = `Up to date · ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
  } else {
    text = 'Connecting…';
  }
  return (
    <Text style={[styles.sync, { color: tone }]} accessibilityLiveRegion="polite">
      {text}
    </Text>
  );
}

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
  const start = parseWallClock(a.start.time).time;
  const end = parseWallClock(a.end.time).time;
  const plusDays = endDayOffset(a);
  const changed = hasUnacknowledgedChange(a);
  const done = a.status === 'completed';

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${start} to ${end}, ${a.client}, from ${a.start.place}`}
      style={({ pressed }) => [styles.card, isCurrent && styles.cardCurrent, done && styles.cardDone, pressed && { opacity: 0.85 }]}
    >
      <View style={styles.cardTop}>
        <Text style={styles.time}>
          {start}
          <Text style={styles.timeEnd}>
            {'  →  '}
            {end}
            {plusDays > 0 ? ` +${plusDays}` : ''}
          </Text>
        </Text>
        <View style={styles.tags}>
          {changed ? <Tag label="CHANGED" tone="warning" /> : null}
          {isCurrent && a.status === 'not_started' ? <Tag label="NEXT" /> : null}
        </View>
      </View>

      <Text style={styles.place} numberOfLines={2}>
        {a.start.place}
      </Text>
      <Text style={styles.meta} numberOfLines={1}>
        {a.client} · {a.bus.plate} · {a.passengers} pax
      </Text>

      <View style={styles.cardBottom}>
        <StatusPill status={a.status} />
        {isCurrent && a.status === 'not_started' ? (
          <Text style={[styles.relative, Date.parse(a.start.time) < now && { color: colors.danger }]}>
            {Date.parse(a.start.time) < now ? 'Due' : 'Starts'} {formatRelativeStart(a.start.time, now)}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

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
      {DEBUG_TOOLS && token ? (
        <View style={styles.debug}>
          <Text style={styles.debugTitle}>Debug · simulate dispatch</Text>
          <Button
            label="Dispatcher changes next job"
            variant="secondary"
            loading={busy === 'change'}
            onPress={() => run('change', () => api.debugDispatcherChange(token), 'Change sent. It pops up as soon as the app syncs.')}
          />
          <Button
            label="Reset mock data"
            variant="secondary"
            loading={busy === 'reset'}
            onPress={() => run('reset', () => api.debugReset(), 'Server data reset to seed.')}
          />
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Simulate offline</Text>
            <Switch
              value={simulateOffline}
              onValueChange={onSimulateOffline}
              accessibilityLabel="Simulate offline"
              accessibilityHint="Makes every request fail as if the phone had no signal"
            />
          </View>
          {result ? <Text style={styles.debugResult}>{result}</Text> : null}
        </View>
      ) : null}
      <Button label="Log out" variant="secondary" onPress={onLogout} />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, paddingBottom: 48, maxWidth: 640, width: '100%', alignSelf: 'center' },
  greeting: { fontSize: font.body, color: colors.textMuted, marginTop: space.sm },
  title: { fontSize: font.hero, fontWeight: '800', color: colors.text },
  sync: { fontSize: font.caption, marginTop: space.xs },
  notice: {
    marginTop: space.md,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: '#FDECEA',
    flexDirection: 'row',
    gap: space.md,
    alignItems: 'center',
  },
  noticeText: { flex: 1, fontSize: font.body, color: colors.text },
  noticeDismiss: { fontWeight: '700', color: colors.text },
  sectionHeader: { fontSize: font.title, fontWeight: '800', color: colors.text, marginTop: space.xl, marginBottom: space.md },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.lg,
    gap: space.xs,
  },
  cardCurrent: { borderColor: colors.text, borderWidth: 2 },
  cardDone: { opacity: 0.55 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.sm },
  time: { fontSize: font.time, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] },
  timeEnd: { fontSize: font.body + 2, fontWeight: '600', color: colors.textMuted },
  tags: { flexDirection: 'row', gap: space.xs },
  place: { fontSize: font.body + 2, fontWeight: '600', color: colors.text },
  meta: { fontSize: font.body, color: colors.textMuted },
  cardBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.sm },
  relative: { fontSize: font.body, fontWeight: '700', color: colors.text },
  footer: { marginTop: 40, gap: space.md },
  debug: { gap: space.sm, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border },
  debugTitle: { fontSize: font.caption, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 1 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 },
  switchLabel: { fontSize: font.body, fontWeight: '600', color: colors.text },
  debugResult: { fontSize: font.caption, color: colors.textMuted },
});
