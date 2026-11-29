import { useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { activeReport as findActiveReport, type Assignment, formatClockAt, openBreakdown, parseWallClock, type ReportCode } from '../../../entities/assignment/core';
import { useAssignmentActions } from '../../../entities/assignment';
import { BreakdownSlide } from './BreakdownSlide';
import { CallRow } from '../../../shared/ui/CallRow';
import { haptics } from '../../../shared/lib/haptics';
import { REPORT_SHEET_ID, ReportSheet, reportTitle } from './ReportPopup';
import { ReportTile } from './ReportTile';
import { useSheet, useToast } from '../../../shared/ui/SheetHost';
import { space, useTheme } from '../../../shared/ui/theme';
import { t } from '../i18n';

const TILES: ReportCode[] = ['delay_10', 'traffic', 'passenger_issue'];

/**
 * "Need help?": a recessed panel with three one-tap reports, a breakdown slider and a quiet call row.
 * Every report goes out at once through the offline queue and opens the large bottom sheet with a 5 s Undo
 * (which withdraws the queued op, or tells dispatch to ignore it if it already went out). Tapping an
 * active tile again withdraws its report the same way.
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
  const { sendReport, cancelReport } = useAssignmentActions();
  const sheet = useSheet();
  const toast = useToast();
  /** The report whose Undo sheet is open, so withdrawing it from the tile can close that sheet. */
  const sheetReportId = useRef<string | null>(null);
  const offset = parseWallClock(a.start.time).offsetMinutes;

  const activeReport = (code: ReportCode) => findActiveReport(a.reports, code, now);
  const breakdown = openBreakdown(a.reports);

  const send = (code: ReportCode) => {
    const reportId = sendReport(a.id, code);
    if (!reportId) return;
    sheetReportId.current = reportId;
    const close = () => {
      if (sheetReportId.current === reportId) sheetReportId.current = null;
      sheet.close(REPORT_SHEET_ID);
    };
    // One report sheet at a time: a newer report replaces the open one (keyed, so it starts fresh).
    sheet.open({
      id: REPORT_SHEET_ID,
      accessibilityLabel: t('sheet.a11yLabel', { title: reportTitle(code) }),
      render: () => (
        <ReportSheet
          key={reportId}
          code={code}
          reportId={reportId}
          offsetMinutes={offset}
          onUndo={() => cancelReport(a.id, reportId)}
          onClose={close}
        />
      ),
    });
  };

  const withdraw = (code: ReportCode) => {
    const report = activeReport(code);
    if (!report) return;
    cancelReport(a.id, report.id);
    // Its Undo sheet would otherwise offer to cancel a report that's already gone.
    if (sheetReportId.current === report.id) {
      sheetReportId.current = null;
      sheet.close(REPORT_SHEET_ID);
    }
    toast({ text: t('panel.withdrawn', { title: reportTitle(code) }) });
  };

  const reportBreakdown = () => {
    haptics.breakdownReported();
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
            label={reportTitle(code)}
            active={!!activeReport(code)}
            animate={animate && !disabled}
            disabled={disabled}
            onSend={() => send(code)}
            onCancel={() => withdraw(code)}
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

