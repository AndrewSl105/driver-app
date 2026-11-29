import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { formatClockAt, type ReportCode } from '../../../entities/assignment/core';
import { useAssignments, useSyncStatus } from '../../../entities/assignment';
import { Button } from '../../../shared/ui/components';
import { CountdownRing } from '../../../shared/ui/CountdownRing';
import { haptics } from '../../../shared/lib/haptics';
import { ReportIcon } from './ReportIcons';
import { fonts, radius, space, tripMotion, useTheme } from '../../../shared/ui/theme';
import { t } from '../i18n';

/**
 * Mock only: the server has no "seen" signal, so "Seen by dispatch ✓" is shown this long after the
 * report is delivered. Replace with a real read receipt when dispatch has one.
 */
export const MOCK_SEEN_DELAY_MS = 1700;

/** The short name of a report: tile label, sheet title, toast. */
export const reportTitle = (code: ReportCode) => t(`titles.${code}`);

/** Where a sent report stands (shown in the report sheet): Sending… / Waiting for signal → Delivered · 15:41 → Seen. */
function useReportStatus(code: ReportCode, reportId: string, offsetMinutes: number) {
  const { colors } = useTheme();
  const { server } = useAssignments();
  const { offline } = useSyncStatus();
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
    const timer = setTimeout(() => setSeen(true), MOCK_SEEN_DELAY_MS);
    return () => clearTimeout(timer);
  }, [deliveredAt]);

  const at = deliveredAt ? formatClockAt(deliveredAt, offsetMinutes) : '';
  let dot = colors.inkMuted;
  let line: string;
  if (pending) {
    line = offline ? t('status.waiting') : t('status.sending');
    dot = offline ? colors.warn : colors.inkMuted;
  } else if (!seen) {
    line = t('status.delivered', { time: at });
    dot = colors.accentSky;
  } else {
    line = breakdown ? t('status.breakdownCall') : t('status.seen');
    dot = breakdown ? colors.danger : colors.success;
  }
  return { breakdown, pending, offline, seen, line, dot };
}

export const REPORT_SHEET_ID = 'report';

/**
 * The feedback after a report, in the large bottom sheet: a big icon, what was sent, how far it got
 * (follows the outbox live, so offline it says "Waiting for signal"), a 5 s Undo and Done. It closes
 * by itself after 5.2 s (1.6 s once cancelled), so a driver never has to dismiss it.
 */
export function ReportSheet({
  code,
  reportId,
  offsetMinutes,
  onUndo,
  onClose,
}: {
  code: ReportCode;
  reportId: string;
  offsetMinutes: number;
  onUndo: () => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const { breakdown, pending, offline, seen, line, dot } = useReportStatus(code, reportId, offsetMinutes);
  const [undoOpen, setUndoOpen] = useState(true);
  const [cancelled, setCancelled] = useState(false);

  // Auto-close, restarted with the short "cancelled" time after an Undo.
  useEffect(() => {
    const timer = setTimeout(onClose, cancelled ? tripMotion.cancelledNotice : tripMotion.popupVisible);
    return () => clearTimeout(timer);
  }, [cancelled, onClose]);

  const tileBg = cancelled ? colors.surface2 : breakdown ? colors.danger : colors.warn;
  const title = cancelled ? t('sheet.cancelled') : breakdown ? t('sheet.breakdown') : t('sheet.sent', { title: reportTitle(code) });
  const status = cancelled ? t('sheet.ignored') : line;

  return (
    <View style={styles.sheet}>
      <View style={[styles.sheetIcon, { backgroundColor: tileBg }]}>
        {cancelled ? (
          <Text style={[styles.sheetUndoGlyph, { color: colors.inkMuted }]}>↺</Text>
        ) : (
          <ReportIcon code={code} size={48} color={breakdown ? '#ffffff' : colors.onWarn} badgeInk={breakdown ? colors.danger : colors.warn} mode="live" />
        )}
      </View>
      <Text style={[styles.sheetTitle, { color: colors.ink }]} accessibilityRole="header">
        {title}
      </Text>
      <View style={styles.sheetStatus} accessible accessibilityLiveRegion="polite" accessibilityLabel={status}>
        {!cancelled && pending && !offline ? (
          <ActivityIndicator size="small" color={colors.inkMuted} />
        ) : (
          <View style={[styles.sheetDot, { backgroundColor: cancelled ? colors.inkMuted : dot }]} />
        )}
        <Text style={[styles.sheetLine, { color: !cancelled && seen && !breakdown ? colors.success : colors.inkMuted }]}>{status}</Text>
      </View>

      <View style={styles.sheetActions}>
        {undoOpen && !cancelled ? (
          <Pressable
            onPress={() => {
              haptics.selection();
              onUndo();
              setCancelled(true);
            }}
            accessibilityRole="button"
            accessibilityLabel={t('sheet.undoA11y')}
            style={[styles.sheetUndo, { backgroundColor: colors.surface2 }]}
          >
            <CountdownRing durationMs={tripMotion.undoWindow} size={22} color={colors.ink} track={colors.line} onEnd={() => setUndoOpen(false)} />
            <Text style={[styles.sheetUndoText, { color: colors.ink }]}>{t('sheet.undo')}</Text>
          </Pressable>
        ) : null}
        <Button label={t('sheet.done')} size="large" onPress={onClose} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { alignItems: 'center', paddingTop: space[2] },
  sheetIcon: { width: 96, height: 96, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  sheetUndoGlyph: { fontFamily: fonts[800], fontSize: 40 },
  sheetTitle: { fontFamily: fonts[800], fontSize: 24, lineHeight: 30, letterSpacing: -0.3, textAlign: 'center', marginTop: space[4] },
  sheetStatus: { flexDirection: 'row', alignItems: 'center', gap: space[2], marginTop: space[2], minHeight: 24 },
  sheetDot: { width: 10, height: 10, borderRadius: 5 },
  sheetLine: { fontFamily: fonts[600], fontSize: 16, lineHeight: 22, textAlign: 'center', flexShrink: 1 },
  sheetActions: { flexDirection: 'row', alignSelf: 'stretch', gap: space[3], marginTop: space[6] },
  sheetUndo: {
    minHeight: 72,
    minWidth: 120,
    borderRadius: radius.md,
    paddingHorizontal: space[4],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[2],
  },
  sheetUndoText: { fontFamily: fonts[800], fontSize: 18 },
});
