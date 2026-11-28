import { StyleSheet, View } from 'react-native';
import { REPORT_COOLDOWN_MS } from '../domain/reports';
import { formatClockAt, parseWallClock } from '../domain/schedule';
import type { Assignment, ReportCode } from '../domain/types';
import { useAssignments } from '../state/AssignmentsContext';
import { BreakdownSlide } from './BreakdownSlide';
import { CallRow } from './CallRow';
import { haptics } from './haptics';
import { ReportPopup, REPORT_TITLE } from './ReportPopup';
import { ReportTile } from './ReportTile';
import { useToast } from './SheetHost';
import { space, tripMotion, useTheme } from './theme';

const TILES: ReportCode[] = ['delay_10', 'traffic', 'passenger_issue'];

/**
 * "Need help?": a recessed panel with three one-tap reports, a breakdown slider and a quiet call row.
 * Every report goes out at once through the offline queue and raises a popup with a 5 s Undo
 * (which withdraws the queued op, or tells dispatch to ignore it if it already went out).
 */
export function DispatchPanel({
  assignment: a,
  dispatchPhone,
  now,
  animate,
  disabled,
}: {
  assignment: Assignment;
  dispatchPhone?: string;
  now: number;
  /** Loops run only while the screen is focused. */
  animate: boolean;
  /** After the trip is completed the panel dims and stops taking input. */
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  const { sendReport, cancelReport } = useAssignments();
  const toast = useToast();
  const offset = parseWallClock(a.start.time).offsetMinutes;

  const reports = a.reports ?? [];
  const activeReport = (code: ReportCode) =>
    reports.find((r) => r.code === code && now - Date.parse(r.at) < REPORT_COOLDOWN_MS);
  // A breakdown stays active until it's undone (or, later, resolved by dispatch).
  const breakdown = [...reports].reverse().find((r) => r.code === 'breakdown');

  const send = (code: ReportCode) => {
    const reportId = sendReport(a.id, code);
    if (!reportId) return;
    toast({
      durationMs: tripMotion.popupVisible,
      render: (control) => (
        <ReportPopup
          control={control}
          code={code}
          reportId={reportId}
          offsetMinutes={offset}
          onUndo={() => cancelReport(a.id, reportId)}
        />
      ),
    });
  };

  const reportBreakdown = () => {
    haptics.holdComplete('danger');
    setTimeout(() => haptics.holdComplete('danger'), tripMotion.breakdownBuzzGap);
    send('breakdown');
  };

  return (
    <View
      style={[styles.panel, { backgroundColor: colors.surface2 }, disabled && styles.dim]}
      pointerEvents={disabled ? 'none' : 'auto'}
      accessibilityElementsHidden={disabled}
      importantForAccessibility={disabled ? 'no-hide-descendants' : 'auto'}
    >
      <View style={styles.tiles}>
        {TILES.map((code) => (
          <ReportTile
            key={code}
            code={code}
            label={REPORT_TITLE[code]}
            active={!!activeReport(code)}
            animate={animate && !disabled}
            disabled={disabled}
            onSend={() => send(code)}
          />
        ))}
      </View>
      <BreakdownSlide
        reportedAt={breakdown ? formatClockAt(breakdown.at, offset) : null}
        disabled={disabled}
        animate={animate && !disabled}
        onConfirm={reportBreakdown}
      />
      {dispatchPhone ? <CallRow phone={dispatchPhone} urgent={!!breakdown} animate={animate && !disabled} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderRadius: 22, padding: 10, gap: space[2] },
  tiles: { flexDirection: 'row', alignItems: 'stretch', gap: space[2], paddingTop: 6, paddingRight: 6 },
  dim: { opacity: 0.35 },
});

