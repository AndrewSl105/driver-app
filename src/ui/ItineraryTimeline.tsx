import { StyleSheet, Text, View } from 'react-native';
import {
  canCheckIn,
  formatPunctuality,
  nextStopIndex,
  punctuality,
  scheduleStatus,
  stopDelayMinutes,
  type Punctuality,
} from '../domain/itinerary';
import { formatClockAt, parseWallClock } from '../domain/schedule';
import type { Assignment } from '../domain/types';
import { Button, DirectionsButton } from './components';
import { colors, font, radius, space, statusColor } from './theme';

const toneColor = (p: Punctuality) => (p.kind === 'late' ? colors.danger : colors.ok);

/**
 * Stops as a vertical timeline. While the trip is in progress the next stop has a big
 * "Passed" button; each passed stop shows when and how far off the plan it was.
 */
export function ItineraryTimeline({
  assignment: a,
  now,
  onCheckIn,
}: {
  assignment: Assignment;
  now: number;
  onCheckIn: (index: number) => void;
}) {
  const active = a.status === 'in_progress';
  const next = nextStopIndex(a);
  const overall = active ? scheduleStatus(a, now) : null;
  const { offsetMinutes } = parseWallClock(a.start.time);

  return (
    <View>
      {overall ? (
        <View style={[styles.overall, { backgroundColor: toneColor(overall) }]} accessibilityLiveRegion="polite">
          <Text style={styles.overallText}>{overall.kind === 'on_time' ? 'On schedule' : `Running ${formatPunctuality(overall)}`}</Text>
        </View>
      ) : null}

      {a.itinerary.map((s, i) => {
        const passed = !!s.passedAt;
        const isNext = active && i === next;
        const delay = stopDelayMinutes(a, i);
        const p = delay === null ? null : punctuality(delay);
        const last = i === a.itinerary.length - 1;
        return (
          <View key={`${i}-${s.stop}`} style={styles.row}>
            <View style={styles.rail}>
              <View
                style={[
                  styles.dot,
                  passed && { backgroundColor: statusColor.completed, borderColor: statusColor.completed },
                  isNext && { borderColor: statusColor.in_progress, borderWidth: 4 },
                ]}
              >
                {passed ? <Text style={styles.check}>✓</Text> : null}
              </View>
              {!last ? <View style={[styles.line, passed && { backgroundColor: statusColor.completed }]} /> : null}
            </View>

            <View style={[styles.body, !last && { paddingBottom: space.lg }]}>
              <View style={styles.head}>
                <Text style={[styles.time, passed && styles.muted]}>{s.time}</Text>
                <Text style={[styles.stop, isNext && styles.stopNext, passed && styles.muted]}>{s.stop}</Text>
              </View>
              {passed && s.passedAt ? (
                <Text style={styles.passed}>
                  Passed {formatClockAt(s.passedAt, offsetMinutes)}
                  {p ? <Text style={{ color: toneColor(p), fontWeight: '800' }}>{`  ·  ${formatPunctuality(p)}`}</Text> : null}
                </Text>
              ) : null}
              {isNext ? (
                <>
                  <Button
                    label={i === 0 ? 'Departed this stop' : 'Passed this stop'}
                    size="large"
                    onPress={() => onCheckIn(i)}
                    disabled={!canCheckIn(a, i)}
                    accessibilityHint={`Marks ${s.stop} as passed now`}
                    style={{ marginTop: space.sm }}
                  />
                  <DirectionsButton place={s.stop} location={s.location} />
                </>
              ) : null}
            </View>
          </View>
        );
      })}

      {active && next === -1 ? <Text style={styles.allDone}>All stops passed. Complete the trip when everyone is off.</Text> : null}
      {!active && a.status !== 'completed' ? <Text style={styles.hint}>Check off stops here once the trip has started.</Text> : null}
    </View>
  );
}

const DOT = 26;

const styles = StyleSheet.create({
  overall: { borderRadius: radius.sm, paddingVertical: space.sm, paddingHorizontal: space.md, marginBottom: space.lg },
  overallText: { color: '#FFF', fontWeight: '800', fontSize: font.body + 2, textAlign: 'center' },
  row: { flexDirection: 'row', gap: space.md },
  rail: { width: DOT, alignItems: 'center' },
  dot: {
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  check: { color: '#FFF', fontWeight: '800', fontSize: 14 },
  line: { flex: 1, width: 3, backgroundColor: colors.border, marginVertical: 2 },
  body: { flex: 1 },
  head: { flexDirection: 'row', gap: space.md, alignItems: 'baseline', minHeight: DOT },
  time: { width: 56, fontSize: font.body + 2, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] },
  stop: { flex: 1, fontSize: font.body + 2, color: colors.text },
  stopNext: { fontWeight: '800' },
  muted: { color: colors.textMuted },
  passed: { fontSize: font.body, color: colors.textMuted, marginTop: 2, marginLeft: 56 + space.md },
  allDone: { marginTop: space.md, fontSize: font.body, fontWeight: '700', color: colors.ok },
  hint: { marginTop: space.md, fontSize: font.caption, color: colors.textMuted },
});
