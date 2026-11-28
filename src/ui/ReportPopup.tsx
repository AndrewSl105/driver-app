import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { formatClockAt } from '../domain/schedule';
import type { ReportCode } from '../domain/types';
import { useAssignments } from '../state/AssignmentsContext';
import { CountdownRing } from './CountdownRing';
import { haptics } from './haptics';
import { ReportIcon } from './icons/ReportIcons';
import type { ToastControl } from './SheetHost';
import { fonts, radius, space, tripMotion, useTheme } from './theme';

/**
 * Mock only: the server has no "seen" signal, so "Seen by dispatch ✓" is shown this long after the
 * report is delivered. Replace with a real read receipt when dispatch has one.
 */
export const MOCK_SEEN_DELAY_MS = 1700;

export const REPORT_TITLE: Record<ReportCode, string> = {
  delay_10: 'Running late',
  traffic: 'Stuck in traffic',
  passenger_issue: 'Passenger issue',
  breakdown: 'Breakdown',
};

/**
 * The popup after a report: what was sent, how far it got (Sending… → Delivered → Seen), and a
 * 5 s Undo. Follows the outbox live, so offline it says "Waiting for signal" until the op goes out.
 */
export function ReportPopup({
  control,
  code,
  reportId,
  offsetMinutes,
  onUndo,
}: {
  control: ToastControl;
  code: ReportCode;
  reportId: string;
  /** The job's UTC offset, for "Delivered · 15:41". */
  offsetMinutes: number;
  onUndo: () => void;
}) {
  const { colors } = useTheme();
  const { server, offline } = useAssignments();
  const breakdown = code === 'breakdown';
  // Delivered = the report is in the server-confirmed state, not merely absent from the queue
  // (right after sending, the queue may not show the op yet).
  const delivered = server.some((a) => a.reports?.some((r) => r.id === reportId));
  const pending = !delivered;

  const [deliveredAt, setDeliveredAt] = useState<string | null>(null);
  // Store the moment delivery was first observed (React's "adjust state while rendering" pattern).
  if (delivered && !deliveredAt) setDeliveredAt(new Date().toISOString());
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!deliveredAt) return;
    const t = setTimeout(() => setSeen(true), MOCK_SEEN_DELAY_MS);
    return () => clearTimeout(t);
  }, [deliveredAt]);

  const [undoOpen, setUndoOpen] = useState(true);
  const [cancelled, setCancelled] = useState(false);

  if (cancelled) {
    return (
      <View style={styles.row} accessibilityRole="alert">
        <View style={[styles.iconTile, { backgroundColor: colors.surface2 }]}>
          <Text style={[styles.undoGlyph, { color: colors.inkMuted }]}>↺</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.ink }]}>Report cancelled</Text>
          <Text style={[styles.line, { color: colors.inkMuted }]}>Dispatch was told to ignore it</Text>
        </View>
      </View>
    );
  }

  const at = deliveredAt ? formatClockAt(deliveredAt, offsetMinutes) : '';
  let dot = colors.inkMuted;
  let line: string;
  if (pending) {
    line = offline ? 'Waiting for signal' : 'Sending…';
    dot = offline ? colors.warn : colors.inkMuted;
  } else if (!seen) {
    line = `Delivered · ${at}`;
    dot = colors.accentSky;
  } else {
    line = breakdown ? 'Dispatch will call you within 2 min' : 'Seen by dispatch ✓';
    dot = breakdown ? colors.danger : colors.success;
  }

  return (
    <View style={styles.row} accessibilityRole="alert" accessibilityLabel={`${REPORT_TITLE[code]} reported. ${line}`}>
      <View style={[styles.iconTile, { backgroundColor: breakdown ? colors.danger : colors.warn }]}>
        <ReportIcon
          code={code}
          size={28}
          color={breakdown ? '#ffffff' : colors.onWarn}
          badgeInk={breakdown ? colors.danger : colors.warn}
          mode="live"
        />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.title, { color: colors.ink }]} numberOfLines={2}>
          {breakdown ? 'Breakdown reported' : `${REPORT_TITLE[code]} · sent to dispatch`}
        </Text>
        <View style={styles.status}>
          {pending && !offline ? (
            <ActivityIndicator size="small" color={colors.inkMuted} style={styles.spinner} />
          ) : (
            <View style={[styles.dot, { backgroundColor: dot }]} />
          )}
          <Text style={[styles.line, { color: seen && !breakdown ? colors.success : colors.inkMuted }]} numberOfLines={1}>
            {line}
          </Text>
        </View>
      </View>
      {undoOpen ? (
        <Pressable
          onPress={() => {
            haptics.selection();
            onUndo();
            setCancelled(true);
            control.holdFor(tripMotion.cancelledNotice);
          }}
          accessibilityRole="button"
          accessibilityLabel="Undo report"
          hitSlop={6}
          style={[styles.undo, { backgroundColor: colors.surface2 }]}
        >
          <CountdownRing
            durationMs={tripMotion.undoWindow}
            size={18}
            color={colors.ink}
            track={colors.line}
            onEnd={() => setUndoOpen(false)}
          />
          <Text style={[styles.undoText, { color: colors.ink }]}>Undo</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  iconTile: { width: 52, height: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  undoGlyph: { fontFamily: fonts[800], fontSize: 24 },
  title: { fontFamily: fonts[800], fontSize: 16, lineHeight: 20 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
  spinner: { transform: [{ scale: 0.7 }], width: 10, height: 10 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  line: { fontFamily: fonts[600], fontSize: 13, lineHeight: 17, flexShrink: 1 },
  undo: {
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: space[3],
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  undoText: { fontFamily: fonts[800], fontSize: 15 },
});
