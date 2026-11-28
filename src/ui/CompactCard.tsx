import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { durationMinutes, endDayOffset, formatDuration, formatRelativeStart, parseWallClock } from '../domain/schedule';
import { hasUnacknowledgedChange } from '../domain/status';
import type { Assignment } from '../domain/types';
import { StatusPill, Txt } from './components';
import { easing, fonts, motion, space, useTheme } from './theme';

/**
 * Every open job that isn't the current one. Times are the big figures; each place appears once,
 * under its own time, and nowhere else on the card.
 */
export function CompactCard({ assignment: a, now, onPress }: { assignment: Assignment; now: number; onPress: () => void }) {
  const { colors, scheme } = useTheme();
  const scale = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  const start = parseWallClock(a.start.time).time;
  const end = parseWallClock(a.end.time).time;
  const plus = endDayOffset(a);
  const changed = hasUnacknowledgedChange(a);
  const late = Date.parse(a.start.time) < now && a.status === 'not_started';
  const rel = formatRelativeStart(a.start.time, now);
  const onAccent = scheme === 'day' ? colors.onBrand : colors.onWarn;

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => scale.set(withTiming(0.98, { duration: motion.tap, easing: easing.out }))}
      onPressOut={() => scale.set(withTiming(1, { duration: motion.tap, easing: easing.out }))}
      accessibilityRole="button"
      accessibilityLabel={`${changed ? 'Changed by dispatch. ' : ''}${start} ${a.start.place} to ${end}${plus ? ' next day' : ''} ${a.end.place}. ${a.passengers} passengers.`}
    >
      <Animated.View
        style={[
          styles.card,
          { backgroundColor: colors.surface },
          scheme === 'night' ? { borderWidth: 1, borderColor: colors.line } : { boxShadow: '0px 1px 2px rgba(20,30,80,0.06)' },
          pressStyle,
        ]}
      >
        <View style={styles.row}>
          <View style={styles.tags}>
            <Text style={[styles.plate, { color: colors.inkMuted }]}>{a.bus.plate}</Text>
            {a.type === 'transfer' ? (
              <View style={[styles.badge, { backgroundColor: colors.accentSky }]}>
                <Text style={[styles.badgeText, { color: onAccent }]}>TRANSFER</Text>
              </View>
            ) : null}
            {changed ? (
              <View style={[styles.badge, { backgroundColor: colors.warn }]}>
                <Text style={[styles.badgeText, { color: colors.onWarn }]}>CHANGED</Text>
              </View>
            ) : null}
          </View>
          <Text style={[styles.pax, { color: colors.inkMuted }]}>{a.passengers} pax</Text>
        </View>

        <View style={styles.legs}>
          <View style={styles.end}>
            <Text style={[styles.time, { color: colors.ink }]}>{start}</Text>
            <Text style={[styles.place, { color: colors.inkMuted }]} numberOfLines={1}>
              {a.start.place}
            </Text>
          </View>
          <View style={styles.mid}>
            <Text style={[styles.duration, { color: colors.inkMuted }]} numberOfLines={1}>
              {formatDuration(durationMinutes(a))}
            </Text>
            <View style={[styles.line, { backgroundColor: colors.line }]} />
          </View>
          <View style={[styles.end, { alignItems: 'flex-end' }]}>
            <Text style={[styles.time, { color: colors.ink }]}>
              {end}
              {plus > 0 ? <Text style={[styles.plus, { color: colors.accentSky }]}> +{plus}</Text> : null}
            </Text>
            <Text style={[styles.place, { color: colors.inkMuted, textAlign: 'right' }]} numberOfLines={1}>
              {a.end.place}
            </Text>
          </View>
        </View>

        <View style={[styles.row, { marginTop: space[3] }]}>
          <StatusPill status={a.status} />
          {a.status === 'not_started' ? (
            <Txt variant="caption" color={late ? colors.danger : colors.inkMuted} style={styles.rel}>
              {late ? `due ${rel}` : rel}
            </Txt>
          ) : null}
        </View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 22, paddingVertical: 18, paddingHorizontal: space[5] },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3] },
  tags: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexShrink: 1 },
  plate: { fontFamily: fonts[800], fontSize: 13, letterSpacing: 0.3, fontVariant: ['tabular-nums'] },
  badge: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3 },
  badgeText: { fontFamily: fonts[800], fontSize: 11, letterSpacing: 0.6 },
  pax: { fontFamily: fonts[700], fontSize: 14 },
  legs: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3], marginTop: space[3] },
  end: { flexShrink: 1, maxWidth: '38%' },
  mid: { flex: 1, minWidth: 48, paddingTop: 6, alignItems: 'center' },
  duration: { fontFamily: fonts[700], fontSize: 12, lineHeight: 14, marginBottom: 4 },
  line: { height: 2, alignSelf: 'stretch' },
  time: { fontFamily: fonts[800], fontSize: 28, lineHeight: 32, letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  plus: { fontFamily: fonts[800], fontSize: 12 },
  place: { fontFamily: fonts[500], fontSize: 14, lineHeight: 18 },
  rel: { fontFamily: fonts[700], fontSize: 14, flexShrink: 0 },
});

