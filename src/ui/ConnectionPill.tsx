import { Pressable, StyleSheet, View } from 'react-native';
import { SYNC_INTERVAL_MS } from '../data/config';
import { CONNECTION_LABEL, connectionA11yLabel, connectionDetail, connectionState, type ConnectionState } from '../domain/connection';
import { useAssignments } from '../state/AssignmentsContext';
import { PulseRing, Txt, useNow } from './components';
import { useToast } from './SheetHost';
import { fonts, motion, radius, space, useTheme, type Colors } from './theme';

const DOT = 8;

const dotColor = (state: ConnectionState, colors: Colors) =>
  state === 'live' ? colors.success : state === 'offline' ? colors.danger : colors.accentSky;

/**
 * Header pill: Live / Syncing / Offline. The app polls every 15 s, so "Live" means "connected and
 * synced within the last two polls with nothing waiting to send", not push.
 * Tapping it shows the detail (the only place the last-sync time appears).
 */
export function ConnectionPill() {
  const { colors } = useTheme();
  const { offline, outbox, lastSyncedAt, serverTrouble } = useAssignments();
  const toast = useToast();
  // Re-evaluates between polls, so a stalled sync turns the pill from Live to Syncing on its own.
  const now = useNow(SYNC_INTERVAL_MS / 3);
  const input = { offline, outboxLength: outbox.length, lastSyncedAt, serverTrouble };
  const state = connectionState(input, now);
  const dot = dotColor(state, colors);

  return (
    <Pressable
      onPress={() => toast({ text: connectionDetail(state, input) })}
      accessibilityRole="button"
      accessibilityLabel={connectionA11yLabel(state, outbox.length)}
      accessibilityHint="Shows the last sync time and pending updates"
      accessibilityLiveRegion="polite"
      hitSlop={14}
      style={({ pressed }) => [styles.pill, pressed && { opacity: 0.7 }]}
    >
      <View style={styles.dotWrap}>
        {state === 'live' ? <PulseRing color={dot} diameter={DOT} maxScale={1.8} duration={motion.livePulse} /> : null}
        <View style={[styles.dot, { backgroundColor: dot }]} />
      </View>
      <Txt style={styles.text} color="#ffffff">
        {CONNECTION_LABEL[state]}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2] - 2,
    height: 28,
    paddingLeft: space[2] + 2,
    paddingRight: space[3],
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  dotWrap: { width: DOT, height: DOT, alignItems: 'center', justifyContent: 'center' },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
  text: { fontFamily: fonts[700], fontSize: 13, lineHeight: 16 },
});
