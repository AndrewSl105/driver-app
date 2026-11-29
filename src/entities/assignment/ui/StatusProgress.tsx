import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { PulseRing, Txt } from '../../../shared/ui/components';
import { easing, fonts, motion, radius, space, useTheme } from '../../../shared/ui/theme';
import { t } from '../i18n';
import { STATUS_FLOW, STATUS_LABEL, statusIndex } from '../model/status';
import type { AssignmentStatus } from '../model/types';

const LIVE: readonly AssignmentStatus[] = ['on_the_way', 'arrived_at_pickup', 'in_progress'];

/** Surface-2 pill with a status-coloured dot; the dot pulses while the job is underway. */
export function StatusPill({ status }: { status: AssignmentStatus }) {
  const { colors } = useTheme();
  const c = colors.status[status];
  return (
    <View style={[styles.pill, { backgroundColor: colors.surface2 }]} accessible accessibilityLabel={t('statusPill.a11yLabel', { status: STATUS_LABEL[status] })}>
      <View style={styles.dotWrap}>
        {LIVE.includes(status) ? <PulseRing color={c} diameter={10} maxScale={2.6} /> : null}
        <View style={[styles.dot, { backgroundColor: c }]} />
      </View>
      <Txt style={styles.pillText}>{STATUS_LABEL[status]}</Txt>
    </View>
  );
}

/** Pill plus a five-segment bar. Segments fill to the current step; changes ease over 240 ms. */
export function StatusProgress({ status }: { status: AssignmentStatus }) {
  const { colors } = useTheme();
  const current = statusIndex(status);
  return (
    <View accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: STATUS_FLOW.length, now: current + 1, text: STATUS_LABEL[status] }}>
      <StatusPill status={status} />
      <View style={styles.segments}>
        {STATUS_FLOW.map((s, i) => (
          <Segment key={s} on={i <= current} color={colors.status[status]} />
        ))}
      </View>
    </View>
  );
}

function Segment({ on, color }: { on: boolean; color: string }) {
  const { colors } = useTheme();
  // Animate a number, not a colour string, so a theme switch repaints instantly.
  const p = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    p.set(withTiming(on ? 1 : 0, { duration: motion.base, easing: easing.inOut }));
  }, [on, p]);
  const line = colors.line;
  const style = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(p.get(), [0, 1], [line, color]) }));
  return <Animated.View style={[styles.segment, style]} />;
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    height: 32,
    paddingLeft: space[2] + 2,
    paddingRight: space[3],
    borderRadius: radius.pill,
  },
  pillText: { fontFamily: fonts[700], fontSize: 14, lineHeight: 18 },
  dotWrap: { width: 10, height: 10, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 10, height: 10, borderRadius: 5 },
  segments: { flexDirection: 'row', gap: 6, marginTop: space[3] + 2, marginBottom: space[4] },
  segment: { flex: 1, height: 6, borderRadius: 3 },
});
