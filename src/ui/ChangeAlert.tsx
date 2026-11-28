import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef } from 'react';
import { Platform, ScrollView, StyleSheet, Text, Vibration, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { parseWallClock, toEpoch } from '../domain/schedule';
import { hasUnacknowledgedChange } from '../domain/status';
import { useAssignments } from '../state/AssignmentsContext';
import { Button, CHANGE_LABEL, formatChangeValue } from './components';
import { colors, font, radius, space } from './theme';

/**
 * Full-screen interruption for a dispatcher change. A number that silently changes on screen is
 * easy to miss at 5 a.m., so this covers whatever the driver is looking at until they confirm.
 *
 * Driven by the merged (server + outbox) list: an acknowledgement still waiting for signal keeps it
 * hidden, and after a restart too, because the queued ack is on disk.
 *
 * Drawn as an overlay View, not a <Modal>: iOS can't present two modals at once, and the
 * passenger-count dialog may be open when a change arrives through polling.
 */
export function ChangeAlert() {
  const { assignments, acknowledge } = useAssignments();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const changed = useMemo(
    () =>
      assignments
        .filter((a) => a.status !== 'completed' && hasUnacknowledgedChange(a))
        .sort((a, b) => toEpoch(a.start.time) - toEpoch(b.start.time)),
    [assignments],
  );
  const job = changed[0];

  // Buzz once per new dispatcher version, not on every re-render.
  const lastBuzz = useRef<string | null>(null);
  const key = job ? `${job.id}@${job.version}` : null;
  useEffect(() => {
    if (!key || key === lastBuzz.current) return;
    lastBuzz.current = key;
    if (Platform.OS !== 'web') Vibration.vibrate([0, 400, 200, 400]);
  }, [key]);

  if (!job) return null;

  const confirm = (open: boolean) => {
    acknowledge(job.id);
    if (open) router.push(`/assignment/${job.id}`);
  };

  return (
    <View style={[styles.backdrop, { paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.lg }]}>
      <View style={styles.sheet} accessibilityRole="alert" accessibilityViewIsModal>
        <View style={styles.stripe}>
          <Text style={styles.stripeText}>⚠  DISPATCH CHANGED YOUR JOB</Text>
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.job}>
            {parseWallClock(job.start.time).time} · {job.client}
          </Text>
          {changed.length > 1 ? <Text style={styles.more}>1 of {changed.length} changed jobs</Text> : null}

          {job.changes.map((c) => (
            <View key={c.field} style={styles.change}>
              <Text style={styles.label}>{CHANGE_LABEL[c.field] ?? c.field}</Text>
              <View style={styles.values}>
                <Text style={styles.from}>{formatChangeValue(c.from)}</Text>
                <Text style={styles.arrow}>→</Text>
                <Text style={styles.to}>{formatChangeValue(c.to)}</Text>
              </View>
            </View>
          ))}
          {job.changes.length === 0 ? <Text style={styles.label}>Details were updated. Check the job.</Text> : null}
        </ScrollView>
        <View style={styles.actions}>
          <Button label="Got it" size="large" onPress={() => confirm(false)} accessibilityHint="Confirms you have seen the change" />
          <Button label="Got it · open job" variant="secondary" onPress={() => confirm(true)} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    paddingHorizontal: space.lg,
    zIndex: 100,
    elevation: 100,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    overflow: 'hidden',
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
    maxHeight: '100%',
    borderWidth: 3,
    borderColor: colors.warning,
  },
  stripe: { backgroundColor: colors.warning, paddingVertical: space.md, paddingHorizontal: space.lg },
  stripeText: { fontWeight: '900', fontSize: font.body, color: colors.onWarning, letterSpacing: 1 },
  body: { padding: space.lg, gap: space.md },
  job: { fontSize: font.title, fontWeight: '800', color: colors.text },
  more: { fontSize: font.caption, color: colors.textMuted },
  change: { backgroundColor: '#FFF4C2', borderRadius: radius.sm, padding: space.md },
  label: { fontSize: font.caption, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 1 },
  values: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: space.sm, marginTop: space.xs },
  from: { fontSize: font.title, color: colors.textMuted, textDecorationLine: 'line-through' },
  arrow: { fontSize: font.title, color: colors.text },
  to: { fontSize: font.time, fontWeight: '900', color: colors.text },
  actions: { padding: space.lg, paddingTop: 0, gap: space.sm },
});
