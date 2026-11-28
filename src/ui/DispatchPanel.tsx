import { Linking, StyleSheet, Text, View } from 'react-native';
import { REPORT_CODES, REPORT_COOLDOWN_MS, REPORT_LABEL } from '../domain/reports';
import { formatClockAt, parseWallClock } from '../domain/schedule';
import type { Assignment, PendingOp, ReportCode } from '../domain/types';
import { Button } from './components';
import { colors, font, radius, space } from './theme';

/**
 * Talk to dispatch without typing: a big call button plus one-tap reports.
 * Reports go through the same offline queue as status updates, so a "breakdown" sent from a
 * dead zone still reaches dispatch once the bus has signal again.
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
  const reports = a.reports ?? [];
  const pendingIds = new Set(outbox.filter((o) => o.kind === 'report').map((o) => o.opId));
  const recentlySent = (code: ReportCode) =>
    reports.some((r) => r.code === code && now - Date.parse(r.at) < REPORT_COOLDOWN_MS);
  const brokeDown = reports.some((r) => r.code === 'breakdown');
  const { offsetMinutes } = parseWallClock(a.start.time);

  return (
    <View style={styles.wrap}>
      {dispatchPhone ? (
        <Button
          label="📞  Call dispatch"
          size="large"
          variant={brokeDown ? 'warning' : 'primary'}
          onPress={() => Linking.openURL(`tel:${dispatchPhone}`).catch(() => {})}
          accessibilityHint={`Calls ${dispatchPhone}`}
        />
      ) : null}

      <Text style={styles.caption}>Or tell dispatch in one tap</Text>
      <View style={styles.grid}>
        {REPORT_CODES.map((code) => {
          const sent = recentlySent(code);
          return (
            <Button
              key={code}
              label={sent ? `✓ ${REPORT_LABEL[code]}` : REPORT_LABEL[code]}
              variant={code === 'breakdown' && !sent ? 'warning' : 'secondary'}
              disabled={sent}
              onPress={() => onReport(code)}
              style={styles.report}
            />
          );
        })}
      </View>

      {reports.length > 0 ? (
        <View style={styles.log}>
          {[...reports].reverse().map((r) => (
            <Text key={r.id} style={styles.logLine}>
              {formatClockAt(r.at, offsetMinutes)}  {REPORT_LABEL[r.code]}
              <Text style={{ color: pendingIds.has(r.id) ? colors.danger : colors.ok, fontWeight: '700' }}>
                {pendingIds.has(r.id) ? '  · waiting for signal' : '  · sent ✓'}
              </Text>
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm },
  caption: { fontSize: font.caption, color: colors.textMuted, marginTop: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  report: { flexBasis: '47%', flexGrow: 1, paddingHorizontal: space.sm },
  log: { marginTop: space.sm, padding: space.md, borderRadius: radius.sm, backgroundColor: colors.bg, gap: 2 },
  logLine: { fontSize: font.body, color: colors.text, fontVariant: ['tabular-nums'] },
});
