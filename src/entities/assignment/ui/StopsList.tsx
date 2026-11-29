import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { t } from '../i18n';
import { nextStopIndex, ON_TIME_TOLERANCE_MIN, stopDelayMinutes } from '../model/itinerary';
import { formatClockAt, parseWallClock } from '../model/schedule';
import type { Assignment } from '../model/types';
import type { ReactNode } from 'react';
import { fonts, space, tripMotion, useTheme } from '../../../shared/ui/theme';

/**
 * The trip's stops, read-only: the check-in action lives only in the Now card above. Each row shows
 * the planned time, a node, the name, and what actually happened ("15:31 ✓" or "16:10 · +25").
 */
export function StopsList({ assignment: a, flash }: { assignment: Assignment; flash: { index: number; key: number } | null }) {
  const { colors } = useTheme();
  const next = a.status === 'in_progress' ? nextStopIndex(a) : -1;
  const offset = parseWallClock(a.start.time).offsetMinutes;

  return (
    <View style={[styles.card, { backgroundColor: colors.surface }]}>
      {a.itinerary.map((s, i) => {
        const passed = !!s.passedAt;
        const current = i === next;
        const delay = stopDelayMinutes(a, i);
        const late = delay !== null && delay > ON_TIME_TOLERANCE_MIN;
        const last = i === a.itinerary.length - 1;
        const node = passed ? colors.status.in_progress : current ? colors.brand : colors.line;
        let right: { text: string; color: string } | null = null;
        if (passed && s.passedAt) {
          const time = formatClockAt(s.passedAt, offset);
          right = late
            ? { text: t('stopsList.passedLate', { time, delay }), color: colors.danger }
            : { text: t('stopsList.passed', { time }), color: colors.success };
        } else if (current) right = { text: t('stopsList.next'), color: colors.inkMuted };

        return (
          <Row key={`${i}-${s.stop}`} flashKey={flash?.index === i ? flash.key : 0} band={current}>
            <Text
              style={[styles.time, { color: passed || current ? colors.ink : colors.inkMuted }]}
              numberOfLines={1}
              maxFontSizeMultiplier={TIME_MAX_SCALE}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
            >
              {s.time}
            </Text>
            <View style={styles.rail}>
              {!last ? <View style={[styles.line, { backgroundColor: passed ? colors.status.in_progress : colors.line }]} /> : null}
              <View
                style={[
                  styles.node,
                  last ? styles.nodeSquare : null,
                  passed ? { backgroundColor: node, borderColor: node } : { backgroundColor: colors.surface, borderColor: node },
                ]}
              >
                {passed ? <Text style={styles.check}>✓</Text> : null}
              </View>
            </View>
            <Text
              style={[styles.name, { color: passed || current ? colors.ink : colors.inkMuted }]}
              numberOfLines={1}
              ellipsizeMode="tail"
              maxFontSizeMultiplier={TEXT_MAX_SCALE}
            >
              {s.stop}
            </Text>
            {right ? (
              <Text style={[styles.actual, { color: right.color }]} numberOfLines={1} maxFontSizeMultiplier={TEXT_MAX_SCALE}>
                {right.text}
              </Text>
            ) : null}
          </Row>
        );
      })}
    </View>
  );
}

/** A row; the current stop sits on a surface-2 band, and a just-passed stop flashes green once. */
function Row({ band, flashKey, children }: { band: boolean; flashKey: number; children: ReactNode }) {
  const { colors } = useTheme();
  const f = useSharedValue(0);
  useEffect(() => {
    if (!flashKey) return;
    f.set(withSequence(withTiming(1, { duration: tripMotion.rowFlash * 0.2 }), withTiming(0, { duration: tripMotion.rowFlash * 0.8 })));
  }, [flashKey, f]);
  const base = band ? colors.surface2 : colors.surface;
  const soft = colors.successSoft;
  const style = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(f.get(), [0, 1], [base, soft]) }));
  return <Animated.View style={[styles.row, style]}>{children}</Animated.View>;
}

const NODE = 16;
/**
 * "HH:mm" in Onest 700 with tabular digits is 48.3 px at 16 px, so the 60 px column holds it up to a
 * 1.24x text scale. Capped at 1.2; adjustsFontSizeToFit is a backstop. Other row texts cap at 1.3.
 */
const TIME_MAX_SCALE = 1.2;
const TEXT_MAX_SCALE = 1.3;

const styles = StyleSheet.create({
  card: { borderRadius: 22, paddingVertical: space[2], overflow: 'hidden' },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space[3], paddingHorizontal: space[4] },
  time: { width: 60, flexShrink: 0, fontFamily: fonts[700], fontSize: 16, fontVariant: ['tabular-nums'] },
  rail: { width: NODE, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  line: { position: 'absolute', top: '50%', bottom: -26, width: 2 },
  node: { width: NODE, height: NODE, borderRadius: NODE / 2, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  nodeSquare: { borderRadius: 4 },
  check: { color: '#ffffff', fontFamily: fonts[800], fontSize: 9, lineHeight: 11 },
  name: { flex: 1, fontFamily: fonts[600], fontSize: 16 },
  actual: { flexShrink: 0, fontFamily: fonts[700], fontSize: 14, fontVariant: ['tabular-nums'] },
});

