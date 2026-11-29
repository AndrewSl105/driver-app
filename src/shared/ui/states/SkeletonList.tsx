import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { emptyCopy } from '../../lib/copy';
import { fonts, space, useTheme } from '../theme';
import { t } from '../../i18n';

/** After this long, the skeleton says so: "Taking longer than usual…". */
export const SLOW_LOAD_MS = 8_000;
const SHIMMER_MS = 1300;
const HEIGHTS = [118, 118, 80];

/**
 * First load with nothing saved: three cards in the real layout with a shimmer (static under Reduce
 * Motion). Never a lone spinner.
 */
export function SkeletonList({ count = 3 }: { count?: number }) {
  const { colors } = useTheme();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), SLOW_LOAD_MS);
    return () => clearTimeout(t);
  }, []);
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={slow ? emptyCopy.slowLoad : t('loadingSchedule')}>
      {HEIGHTS.slice(0, count).map((h, i) => (
        <SkeletonCard key={i} height={h} color={colors.surface} />
      ))}
      {slow ? <Text style={[styles.slow, { color: colors.inkMuted }]}>{emptyCopy.slowLoad}</Text> : null}
    </View>
  );
}

function SkeletonCard({ height, color }: { height: number; color: string }) {
  const reduced = useReducedMotion();
  const [w, setW] = useState(0);
  const p = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    p.set(withRepeat(withTiming(1, { duration: SHIMMER_MS }), -1, false));
    return () => cancelAnimation(p);
  }, [reduced, p]);
  // A soft band sweeps from off the left edge to off the right edge.
  const sweep = useAnimatedStyle(() => ({ transform: [{ translateX: -w * 0.45 + p.get() * w * 1.45 }] }));
  return (
    <View style={[styles.card, { height, backgroundColor: color }]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {!reduced && w > 0 ? (
        <Animated.View style={[styles.band, { width: w * 0.45 }, sweep]} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 22, marginBottom: space[3], overflow: 'hidden' },
  band: { position: 'absolute', top: 0, bottom: 0, left: 0, backgroundColor: 'rgba(127,127,127,0.10)' },
  slow: { textAlign: 'center', fontFamily: fonts[600], fontSize: 13, lineHeight: 18, marginTop: space[1] },
});
