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
import { t } from '../i18n';

const FACE_ID_OPTIONS: { value: ScanOutcome; label: string }[] = [
  { value: 'success', label: t('faceId.success') },
  { value: 'fail', label: t('faceId.fail') },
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
      setResult(t('voice.needsTrip'));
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
      setResult(t('actions.serverDown'));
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
        accessibilityLabel={t('header.a11yLabel', { offline: simulateOffline ? t('header.a11yOfflineOn') : '' })}
        hitSlop={8}
        style={styles.debugHeader}
      >
        <Txt variant="label" color={colors.inkMuted} style={{ flex: 1 }}>
          {t('header.title')}
          {!debugOpen && simulateOffline ? t('header.offlineOn') : ''}
        </Txt>
        <Txt variant="label" color={colors.inkMuted} style={{ transform: [{ rotate: debugOpen ? '180deg' : '0deg' }] }}>
          ▾
        </Txt>
      </Pressable>
      {debugOpen ? (
        <>
          <Button
            label={t('actions.dispatcherChange')}
            variant="outline"
            loading={busy === 'change'}
            onPress={() => run('change', () => debugApi.dispatcherChange(token), t('actions.dispatcherChangeDone'))}
          />
          <Button
            label={t('actions.reset')}
            variant="outline"
            loading={busy === 'reset'}
            onPress={() => run('reset', () => debugApi.reset(), t('actions.resetDone'))}
          />
          <Txt variant="label" color={colors.inkMuted} style={{ marginTop: space[2] }}>
            {t('states.title')}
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
              label={t('states.reassign')}
              onPress={() => {
                setResult(t('states.reassignDone'));
                setTimeout(() => {
                  debugApi
                    .fail(token, '404')
                    .then(onRefresh)
                    .catch(() => {});
                }, 10_000);
              }}
            />
            <DebugChip
              label={t('states.firstLaunchOffline')}
              onPress={() => {
                forgetCache(); // the outbox is kept
                onSimulateOffline(true);
                setResult(t('states.firstLaunchOfflineDone'));
              }}
            />
            <DebugChip
              label={t('states.slowLoad')}
              onPress={() => {
                forgetCache();
                slowDownNextRequest(12_000);
                onRefresh();
                setResult(t('states.slowLoadDone'));
              }}
            />
            <DebugChip
              label={t('states.mapsFail')}
              onPress={() => {
                simulateMapsFailure(true);
                setResult(t('states.mapsFailDone'));
              }}
            />
            <DebugChip label={t('states.crash')} onPress={() => setCrash(true)} />
          </View>
          {crash ? <Crash /> : null}
          <View style={styles.switchRow}>
            <Txt variant="bodyLg">{t('offline.title')}</Txt>
            <Switch
              value={simulateOffline}
              onValueChange={onSimulateOffline}
              trackColor={{ true: colors.brand, false: colors.line }}
              accessibilityLabel={t('offline.title')}
              accessibilityHint={t('offline.hint')}
            />
          </View>
          <View style={styles.themeRow}>
            <Txt variant="bodyLg">{t('faceId.title')}</Txt>
            <Segmented options={FACE_ID_OPTIONS} value={nextFaceId} onChange={faceIdPrompt.setNextOutcome} label={t('faceId.label')} />
          </View>
          <Button label={t('actions.lock')} variant="outline" onPress={lock} />
          <Txt variant="label" color={colors.inkMuted} style={{ marginTop: space[2] }}>
            {t('voice.title')}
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
  { label: t('scenarios.empty'), name: 'empty', done: t('scenarios.emptyDone') },
  { label: t('scenarios.noToday'), name: 'no-today', done: t('scenarios.noTodayDone') },
  { label: t('scenarios.allDone'), name: 'all-done', done: t('scenarios.allDoneDone') },
];

const DEBUG_FAILURES: { label: string; kind: DebugFailKind; times?: number; done: string }[] = [
  { label: t('failures.server'), kind: '500', times: 3, done: t('failures.serverDone') },
  { label: t('failures.session'), kind: '401', times: 1, done: t('failures.sessionDone') },
  { label: t('failures.rejected'), kind: '409', times: 1, done: t('failures.rejectedDone') },
  { label: t('failures.rateLimit'), kind: '429', times: 2, done: t('failures.rateLimitDone') },
  { label: t('failures.drop'), kind: 'off', times: 3, done: t('failures.dropDone') },
  { label: t('failures.clear'), kind: 'clear', done: t('failures.clearDone') },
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
