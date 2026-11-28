import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { REPORT_CODES, REPORT_COOLDOWN_MS, REPORT_LABEL } from '../domain/reports';
import { formatClockAt, parseWallClock } from '../domain/schedule';
import type { Assignment, PendingOp, ReportCode } from '../domain/types';
import { Button, Card, Txt } from './components';
import { haptics } from './haptics';
import { HoldToConfirm } from './HoldToConfirm';
import { useToast } from './SheetHost';
import { radius, space, useTheme } from './theme';

const SHORT_LABEL: Record<ReportCode, string> = {
  delay_10: 'Running late',
  traffic: 'Stuck in traffic',
  breakdown: 'Breakdown',
  passenger_issue: 'Passenger issue',
};

/**
 * Tell dispatch without typing. Three reports are one tap with a 5 s Undo (the send waits for the
 * toast, which commits even if the driver leaves the screen); a breakdown is alarming, so it's a hold,
 * goes out at once, and turns the call button yellow. Everything rides the offline queue.
 */
export function DispatchPanel({
  assignment: a,
  outbox,
  dispatchPhone,
  now,
  onReport,
}: {
  assignment: Assignment;
  outbox: readonly PendingOp[];
  dispatchPhone?: string;
  now: number;
  onReport: (code: ReportCode) => void;
}) {
  const { colors } = useTheme();
  const toast = useToast();
  const [undoable, setUndoable] = useState<ReportCode | null>(null);

  const reports = a.reports ?? [];
  const pendingIds = new Set(outbox.filter((o) => o.kind === 'report').map((o) => o.opId));
  const recentlySent = (code: ReportCode) =>
    reports.some((r) => r.code === code && now - Date.parse(r.at) < REPORT_COOLDOWN_MS);
  const brokeDown = reports.some((r) => r.code === 'breakdown');
  const { offsetMinutes } = parseWallClock(a.start.time);

  const tapReport = (code: ReportCode) => {
    haptics.reportSent();
    setUndoable(code);
    toast({
      text: `Sending “${REPORT_LABEL[code]}”`,
      action: { label: 'Undo', onPress: () => setUndoable(null) },
      onExpire: () => {
        onReport(code);
        setUndoable(null);
      },
    });
  };

  const call = () => dispatchPhone && Linking.openURL(`tel:${dispatchPhone}`).catch(() => {});

  return (
    <View style={{ gap: space[2] }}>
      <View style={styles.grid}>
        {REPORT_CODES.filter((c) => c !== 'breakdown').map((code) => {
          const sent = recentlySent(code);
          const waiting = undoable === code;
          return (
            <Button
              key={code}
              label={sent ? `✓ ${SHORT_LABEL[code]}` : waiting ? 'Sending…' : SHORT_LABEL[code]}
              variant="outline"
              disabled={sent || waiting}
              onPress={() => tapReport(code)}
              accessibilityHint={`Tells dispatch: ${REPORT_LABEL[code]}`}
              style={styles.cell}
            />
          );
        })}
        <View style={[styles.cell, styles.holdCell, { borderColor: colors.danger, backgroundColor: colors.surface }]}>
          {recentlySent('breakdown') ? (
            <Txt variant="bodyLg" color={colors.danger} style={{ paddingVertical: space[3] }}>
              ✓ Breakdown reported
            </Txt>
          ) : (
            <HoldToConfirm
              compact
              tone="danger"
              title="Breakdown"
              onConfirm={() => {
                onReport('breakdown');
                toast({ text: 'Breakdown reported. Call dispatch now.' });
              }}
            />
          )}
        </View>
      </View>

      {dispatchPhone ? (
        <Button
          label={`Call dispatch · ${dispatchPhone}`}
          variant={brokeDown ? 'warn' : 'primary'}
          size={brokeDown ? 'large' : 'normal'}
          onPress={call}
          accessibilityHint={`Calls ${dispatchPhone}`}
          style={{ marginTop: space[1] }}
        />
      ) : null}

      {reports.length > 0 ? (
        <Card style={{ padding: space[4], gap: 2 }}>
          {[...reports].reverse().map((r) => {
            const waiting = pendingIds.has(r.id);
            return (
              <Txt key={r.id}>
                {formatClockAt(r.at, offsetMinutes)}  {REPORT_LABEL[r.code]}
                <Txt color={waiting ? colors.danger : colors.success}>
                  {waiting ? '  · waiting for signal' : '  · sent ✓'}
                </Txt>
              </Txt>
            );
          })}
        </Card>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  cell: { flexBasis: '47%', flexGrow: 1 },
  holdCell: {
    minHeight: 80,
    borderWidth: 1.5,
    borderRadius: radius.md,
    paddingHorizontal: space[2],
    paddingVertical: space[2],
    justifyContent: 'center',
  },
});
