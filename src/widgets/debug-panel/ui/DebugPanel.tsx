import { useRouter } from 'expo-router';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { faceIdPrompt, type ScanOutcome } from '../../../shared/lib/biometrics';
import { debugApi, type DebugFailKind, type DebugScenario } from '../api/debugApi';
import { isSimulatingOffline, setSimulateOffline, slowDownNextRequest, subscribeSimulateOffline } from '../../../shared/api/debugSwitches';
import { useAssignments, useSyncStatus } from '../../../entities/assignment';
import { useAuthFlow } from '../../../entities/session';
import { DEMO_PHRASES, demoQueue, PhraseChip, voiceAvailable } from '../../../features/voice-control';
import { Button, Txt } from '../../../shared/ui/components';
import { useFaceIdPrompt } from '../../../features/auth';
import { simulateMapsFailure } from '../../../features/navigate';
import { Segmented } from '../../../shared/ui/Segmented';
import { fonts, radius, space, useTheme } from '../../../shared/ui/theme';

const FACE_ID_OPTIONS: { value: ScanOutcome; label: string }[] = [
  { value: 'success', label: 'Success' },
  { value: 'fail', label: 'Fail' },
];

interface Props {
  token: string;
  onRefresh: () => Promise<void>;
}

/**
 * Demo tools: play dispatch, break the network, force each empty and error state. Everything that
 * talks to the mock server's /debug routes lives in this file, so the driver's screens carry none
 * of it. The caller decides whether to render it (DEBUG_TOOLS in data/config).
 */
export function DebugPanel({ token, onRefresh }: Props) {
  const { colors } = useTheme();
  const { lock } = useAuthFlow();
  const { assignments } = useAssignments();
  const { forgetCache } = useSyncStatus();
  // Client state (a debug switch): read from its own store, not from the server state.
  const simulateOffline = useSyncExternalStore(subscribeSimulateOffline, isSimulatingOffline, isSimulatingOffline);
  const onSimulateOffline = (on: boolean) => {
    setSimulateOffline(on);
    // Going offline: the failed sync shows the banner at once. Back online: the outbox flushes now.
    onRefresh();
  };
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
            onPress={() => run('change', () => debugApi.dispatcherChange(token), 'Change sent. It pops up as soon as the app syncs.')}
          />
          <Button
            label="Reset mock data"
            variant="outline"
            loading={busy === 'reset'}
            onPress={() => run('reset', () => debugApi.reset(), 'Server data reset to seed.')}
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
                onPress={() => run(d.label, () => debugApi.scenario(token, d.name), d.done)}
              />
            ))}
            {DEBUG_FAILURES.map((d) => (
              <DebugChip
                key={d.label}
                label={d.label}
                busy={busy === d.label}
                onPress={() => run(d.label, () => debugApi.fail(token, d.kind, d.times), d.done)}
              />
            ))}
            <DebugChip
              label="Reassign next job in 10 s (404)"
              onPress={() => {
                setResult('Open the next job now: dispatch reassigns it in 10 s.');
                setTimeout(() => {
                  debugApi
                    .fail(token, '404')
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
  themeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
  },
});
