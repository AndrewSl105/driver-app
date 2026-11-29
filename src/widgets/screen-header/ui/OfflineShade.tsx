import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { userMessage } from '../../../shared/api/errors';
import { formatSyncTime, shouldShowOfflineShade } from '../../../entities/assignment/core';
import { useAssignments, useSyncStatus } from '../../../entities/assignment';
import { haptics } from '../../../shared/lib/haptics';
import { t as sharedT } from '../../../shared/i18n';
import { plural } from '../../../shared/lib/i18n';
import { easing, fonts, motion, space, useTheme } from '../../../shared/ui/theme';
import { t } from '../i18n';

type Phase = { kind: 'hidden' } | { kind: 'offline'; peak: number } | { kind: 'back'; sent: number };

const ShadeContext = createContext<{ phase: Phase; pending: number; savedAt: string | null; hasCache: boolean } | null>(null);

/**
 * Decides when the "No signal" shade shows (see shouldShowOfflineShade) and when it turns green.
 * One instance for the whole app, so the "back online" haptic fires once even with two screens mounted.
 */
export function OfflineShadeProvider({ children }: { children: ReactNode }) {
  const { outbox, hasCache } = useAssignments();
  const { offline, failedSyncs, lastSyncedAt } = useSyncStatus();
  const pending = outbox.length;
  const [phase, setPhase] = useState<Phase>({ kind: 'hidden' });

  // Stay red until what was stuck has actually gone out, then turn green.
  const wantOffline = shouldShowOfflineShade({ offline, failedSyncs, outbox }) || (phase.kind === 'offline' && pending > 0);
  // Adjusting state while rendering (React's "store information from previous renders" pattern).
  if (wantOffline && (phase.kind !== 'offline' || pending > phase.peak)) {
    setPhase({ kind: 'offline', peak: Math.max(phase.kind === 'offline' ? phase.peak : 0, pending) });
  } else if (!wantOffline && phase.kind === 'offline') {
    setPhase({ kind: 'back', sent: phase.peak });
  }

  const back = phase.kind === 'back';
  useEffect(() => {
    if (!back) return;
    haptics.backOnline();
    const t = setTimeout(() => setPhase((p) => (p.kind === 'back' ? { kind: 'hidden' } : p)), motion.backOnline);
    return () => clearTimeout(t);
  }, [back]);

  const savedAt = lastSyncedAt ? formatSyncTime(lastSyncedAt) : null;
  return <ShadeContext.Provider value={{ phase, pending, savedAt, hasCache }}>{children}</ShadeContext.Provider>;
}

/** Rendered in the flow of each screen header, so it pushes content down and never covers controls. */
export function OfflineShade() {
  const ctx = useContext(ShadeContext);
  if (!ctx || ctx.phase.kind === 'hidden') return null;
  // Nothing saved yet: the list shows the full-screen "Can't reach dispatch" instead.
  if (ctx.phase.kind === 'offline' && !ctx.hasCache) return null;
  return <Shade phase={ctx.phase} pending={ctx.pending} savedAt={ctx.savedAt} />;
}

function Shade({ phase, pending, savedAt }: { phase: Exclude<Phase, { kind: 'hidden' }>; pending: number; savedAt: string | null }) {
  const { colors, scheme } = useTheme();
  // White passes 4.5:1 on the Day danger/success; the brighter Night ones need the dark ink instead.
  const fg = { color: scheme === 'day' ? WHITE : colors.onWarn };
  const ok = phase.kind === 'back';
  const p = useSharedValue(ok ? 1 : 0);
  useEffect(() => {
    p.set(withTiming(ok ? 1 : 0, { duration: motion.base, easing: easing.inOut }));
  }, [ok, p]);
  const danger = colors.danger;
  const success = colors.success;
  const bg = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(p.get(), [0, 1], [danger, success]) }));

  // Drop in from under the status bar; once green, retract just before the provider hides it.
  // (Shared values, not `entering`/`exiting` layout animations, which misbehave on web.)
  const shown = useSharedValue(0);
  useEffect(() => {
    shown.set(withTiming(1, { duration: motion.sheet, easing: easing.out }));
  }, [shown]);
  useEffect(() => {
    if (!ok) return;
    shown.set(
      withSequence(
        withTiming(1, { duration: 0 }),
        withDelay(motion.backOnline - motion.sheetOut, withTiming(0, { duration: motion.sheetOut, easing: easing.in })),
      ),
    );
  }, [ok, shown]);
  const drop = useAnimatedStyle(() => ({ opacity: shown.get(), transform: [{ translateY: -24 * (1 - shown.get()) }] }));

  const offline = userMessage('offline', { hasCache: true, savedAt: savedAt ?? undefined, pending });
  const title = ok ? t('offlineShade.backTitle') : offline.title;
  const body = ok
    ? phase.sent > 0
      ? t('offlineShade.sent', { updates: sharedT(`updates${plural(phase.sent)}`, { n: phase.sent }) })
      : t('offlineShade.reconnected')
    : offline.body;

  return (
    <Animated.View
      style={[styles.shade, bg, drop]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      accessibilityLabel={sharedT('joinTitleBody', { title, body })}
    >
      <View style={styles.icon}>
        <Text style={[styles.iconText, fg]}>{ok ? '✓' : '!'}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.title, fg]}>{title}</Text>
        <Text style={[styles.body, fg]}>{body}</Text>
      </View>
      {!ok ? (
        <View style={styles.count}>
          <Text style={[styles.countText, fg]}>{pending}</Text>
        </View>
      ) : null}
    </Animated.View>
  );
}

const WHITE = '#ffffff';

const styles = StyleSheet.create({
  shade: {
    marginHorizontal: 10,
    marginTop: space[2],
    marginBottom: space[1],
    borderRadius: 22,
    paddingVertical: space[3],
    paddingHorizontal: space[4],
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
  },
  icon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconText: { color: WHITE, fontFamily: fonts[800], fontSize: 16 },
  title: { color: WHITE, fontFamily: fonts[700], fontSize: 16, lineHeight: 20 },
  body: { color: WHITE, fontFamily: fonts[500], fontSize: 13, lineHeight: 17 },
  count: {
    minWidth: 28,
    height: 28,
    borderRadius: 14,
    paddingHorizontal: space[2],
    backgroundColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: { color: WHITE, fontFamily: fonts[800], fontSize: 14, fontVariant: ['tabular-nums'] },
});
