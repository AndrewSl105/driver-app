import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import type { AssignmentChange } from '../model/types';
import { t } from '../i18n';
import { CHANGE_LABEL, formatChangeValue } from '../model/changeCopy';
import { easing, fonts, functional, motion, radius, space, useTheme } from '../../../shared/ui/theme';

/**
 * Old → new for each dispatcher change, played once: the row flashes, a strike draws across the old
 * value, the arrow and the new value arrive. Under reduced motion the end state shows at once.
 */
export function DiffHighlight({
  changes,
  play = true,
  startDelay = 0,
}: {
  changes: AssignmentChange[];
  play?: boolean;
  /** Wait for the sheet to arrive before playing. */
  startDelay?: number;
}) {
  return (
    <View style={{ gap: space[2] + 2 }}>
      {changes.map((c, i) => (
        <DiffRow key={c.field} change={c} delay={startDelay + i * motion.diffStagger} play={play} />
      ))}
    </View>
  );
}

function DiffRow({ change, delay, play }: { change: AssignmentChange; delay: number; play: boolean }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const animate = play && !reduced;

  const flash = useSharedValue(0);
  const strike = useSharedValue(animate ? 0 : 1);
  const arrow = useSharedValue(animate ? 0 : 1);
  const next = useSharedValue(animate ? 0 : 1);

  useEffect(() => {
    if (!animate) return;
    const ease = (to: number, duration: number) => withTiming(to, { duration, easing: easing.out, ...functional });
    // Flash: up fast, hold until ~70 %, ease back (1600 ms in all).
    flash.set(
      withDelay(
        delay,
        withSequence(ease(1, motion.flash * 0.12), withDelay(motion.flash * 0.58, ease(0, motion.flash * 0.3))),
      ),
    );
    strike.set(withDelay(delay + motion.strikeDelay, ease(1, motion.strike)));
    arrow.set(withDelay(delay + motion.arrowDelay, ease(1, motion.base)));
    next.set(withDelay(delay + motion.newValueDelay, ease(1, motion.newValue)));
  }, [animate, delay, flash, strike, arrow, next]);

  const s2 = colors.surface2;
  const fl = colors.flash;
  const rowStyle = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(flash.get(), [0, 1], [s2, fl]) }));
  const ringStyle = useAnimatedStyle(() => ({ opacity: flash.get() }));
  const strikeStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: strike.get() }] }));
  const arrowStyle = useAnimatedStyle(() => ({ opacity: arrow.get() }));
  const nextStyle = useAnimatedStyle(() => ({ opacity: next.get(), transform: [{ translateY: 10 * (1 - next.get()) }] }));

  const label = CHANGE_LABEL[change.field] ?? change.field;
  const from = formatChangeValue(change.from);
  const to = formatChangeValue(change.to);

  return (
    <Animated.View style={[styles.row, rowStyle]} accessible accessibilityLabel={t('diff.a11yLabel', { label, from, to })}>
      <Animated.View pointerEvents="none" style={[styles.ring, { borderColor: colors.warn }, ringStyle]} />
      <Text style={[styles.label, { color: colors.inkMuted }]}>{label}</Text>
      <View style={styles.values}>
        {/* One line, trimmed: a long address must not push the row wider than the sheet. */}
        <View style={styles.fromWrap}>
          <Text style={[styles.from, { color: colors.inkMuted }]} numberOfLines={1} ellipsizeMode="tail">
            {from}
          </Text>
          <Animated.View style={[styles.strike, { backgroundColor: colors.danger }, strikeStyle]} />
        </View>
        <Animated.Text style={[styles.arrow, { color: colors.inkMuted }, arrowStyle]}>→</Animated.Text>
        <Animated.Text style={[styles.to, { color: colors.ink }, nextStyle]}>{to}</Animated.Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { borderRadius: radius.md, paddingVertical: space[3], paddingHorizontal: space[4] },
  ring: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius.md, borderWidth: 2 },
  label: { fontFamily: fonts[700], fontSize: 13, lineHeight: 16, letterSpacing: 0.6, textTransform: 'uppercase' },
  values: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: space[2] + 2, marginTop: space[1] },
  fromWrap: { flexShrink: 1, maxWidth: '100%' },
  from: { fontFamily: fonts[600], fontSize: 20, lineHeight: 26, fontVariant: ['tabular-nums'] },
  strike: { position: 'absolute', left: -2, right: -2, top: '52%', height: 2.5, transformOrigin: 'left' },
  arrow: { fontFamily: fonts[600], fontSize: 20, lineHeight: 26 },
  to: { fontFamily: fonts[800], fontSize: 26, lineHeight: 30, fontVariant: ['tabular-nums'] },
});
