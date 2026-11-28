import { StyleSheet, Text, View } from 'react-native';
import { canCheckIn, formatPunctuality, nextStopIndex, punctuality, stopDelayMinutes } from '../domain/itinerary';
import type { Assignment } from '../domain/types';
import { Button, PulseRing } from './components';
import { haptics } from './haptics';
import { fonts, space, useTheme } from './theme';

const NODE = 20;
/** "HH:mm" at 17/700 tabular is ~51 px (the old 52 px column wrapped it); 60 px holds it to ~1.17x. */
const TIME_MAX_SCALE = 1.15;

/**
 * Stops on a vertical rail. While the trip is in progress the current stop pulses and has an
 * inline "Check in"; passed stops show how far off the plan they were.
 */
export function ItineraryTimeline({ assignment: a, onCheckIn }: { assignment: Assignment; onCheckIn: (index: number) => void }) {
  const { colors } = useTheme();
  const active = a.status === 'in_progress';
  const next = nextStopIndex(a);
  const driving = colors.status.in_progress;

  return (
    <View>
      {a.itinerary.map((s, i) => {
        const passed = !!s.passedAt;
        const current = active && i === next;
        const upcoming = !passed && !current;
        const delay = stopDelayMinutes(a, i);
        const p = delay === null ? null : punctuality(delay);
        const last = i === a.itinerary.length - 1;
        return (
          <View
            key={`${i}-${s.stop}`}
            style={styles.row}
            accessible={!current}
            accessibilityLabel={`${s.time} ${s.stop}${passed ? `, passed${p ? `, ${formatPunctuality(p)}` : ''}` : current ? ', current stop' : ''}`}
          >
            <Text
              style={[styles.time, { color: upcoming ? colors.inkMuted : colors.ink }]}
              numberOfLines={1}
              maxFontSizeMultiplier={TIME_MAX_SCALE}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
            >
              {s.time}
            </Text>

            <View style={styles.rail}>
              {!last ? <View style={[styles.line, { backgroundColor: passed ? driving : colors.line }]} /> : null}
              <View style={styles.nodeWrap}>
                {current ? (
                  <>
                    <PulseRing color={driving} diameter={NODE} />
                    <PulseRing color={driving} diameter={NODE} delay={900} />
                  </>
                ) : null}
                <View
                  style={[
                    styles.node,
                    passed || current
                      ? { backgroundColor: driving, borderColor: driving }
                      : { backgroundColor: colors.surface, borderColor: colors.line },
                  ]}
                >
                  {passed ? <Text style={styles.check}>✓</Text> : null}
                </View>
              </View>
            </View>

            <View style={[styles.body, !last && { paddingBottom: space[4] }]}>
              <View style={{ flex: 1 }}>
                <Text style={[current ? styles.nameCurrent : styles.name, { color: upcoming ? colors.inkMuted : colors.ink }]}>{s.stop}</Text>
                {passed && p ? (
                  <Text style={[styles.punct, { color: p.kind === 'late' ? colors.danger : colors.success }]}>
                    ✓ {p.kind === 'on_time' ? 'on time' : formatPunctuality(p)}
                  </Text>
                ) : null}
              </View>
              {current ? (
                <Button
                  label="Check in"
                  disabled={!canCheckIn(a, i)}
                  accessibilityHint={`Marks ${s.stop} as passed now`}
                  onPress={() => {
                    haptics.stopCheckIn();
                    onCheckIn(i);
                  }}
                />
              ) : null}
            </View>
          </View>
        );
      })}
      {!active && a.status !== 'completed' ? (
        <Text style={[styles.hint, { color: colors.inkMuted }]}>Check in at each stop once the trip has started.</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', minHeight: 58 },
  time: { width: 60, flexShrink: 0, fontFamily: fonts[700], fontSize: 17, lineHeight: 24, fontVariant: ['tabular-nums'], paddingTop: 2 },
  rail: { width: 28, alignItems: 'center' },
  line: { position: 'absolute', top: 18, bottom: -4, width: 3 },
  nodeWrap: { marginTop: 4, width: NODE, height: NODE, alignItems: 'center', justifyContent: 'center' },
  node: { width: NODE, height: NODE, borderRadius: NODE / 2, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  check: { color: '#ffffff', fontFamily: fonts[800], fontSize: 10, lineHeight: 12 },
  body: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: space[2], paddingLeft: space[2] },
  name: { fontFamily: fonts[600], fontSize: 17, lineHeight: 24, paddingTop: 2 },
  nameCurrent: { fontFamily: fonts[800], fontSize: 17, lineHeight: 24, paddingTop: 2 },
  punct: { fontFamily: fonts[600], fontSize: 13, lineHeight: 18 },
  hint: { fontFamily: fonts[500], fontSize: 13, lineHeight: 18, marginTop: space[2] },
});
