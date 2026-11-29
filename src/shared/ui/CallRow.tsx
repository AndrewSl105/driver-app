import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { formatPhone, telUrl } from '../lib/phone';
import { fonts, radius, space, useTheme } from './theme';
import { t } from '../i18n';

/** Opens the phone app on dispatch's number (the call row and the voice command "call dispatch"). */
export function dialDispatch(phone: string) {
  const url = telUrl(phone);
  if (url) Linking.openURL(url).catch(() => {});
}

/**
 * "Call dispatch" as a quiet row: on screen at all times, but never louder than the primary action.
 * After a breakdown report it turns urgent (yellow, phone wiggling) until the report is undone.
 */
export function CallRow({ phone, urgent, animate }: { phone: string; urgent: boolean; animate: boolean }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const wiggle = useSharedValue(0);
  useEffect(() => {
    cancelAnimation(wiggle);
    wiggle.set(0);
    if (!urgent || !animate || reduced) return;
    wiggle.set(
      withRepeat(
        withSequence(
          withTiming(-12, { duration: 90 }),
          withTiming(12, { duration: 180 }),
          withTiming(-12, { duration: 180 }),
          withTiming(0, { duration: 90 }),
          withTiming(0, { duration: 460 }),
        ),
        -1,
      ),
    );
    return () => cancelAnimation(wiggle);
  }, [urgent, animate, reduced, wiggle]);
  const iconStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${wiggle.get()}deg` }] }));

  const fg = urgent ? colors.onWarn : colors.ink;
  const pretty = formatPhone(phone);
  return (
    <Pressable
      onPress={() => dialDispatch(phone)}
      accessibilityRole="button"
      accessibilityLabel={t('callRow.a11yLabel', { phone: pretty })}
      style={({ pressed }) => [styles.row, { backgroundColor: urgent ? colors.warn : colors.surface }, pressed && { opacity: 0.85 }]}
    >
      <Animated.View style={[styles.icon, { backgroundColor: urgent ? 'rgba(35,37,47,0.12)' : colors.surface2 }, iconStyle]}>
        <MaterialCommunityIcons name="phone-outline" size={22} color={fg} />
      </Animated.View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.title, { color: fg }]}>{t('callRow.title')}</Text>
        <Text style={[styles.sub, { color: urgent ? colors.onWarn : colors.inkMuted }]} numberOfLines={1}>
          {urgent ? t('callRow.urgent') : pretty}
        </Text>
      </View>
      <Text style={[styles.chevron, { color: urgent ? colors.onWarn : colors.inkMuted }]}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 60, borderRadius: radius.md, paddingHorizontal: space[3], flexDirection: 'row', alignItems: 'center', gap: space[3] },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: fonts[700], fontSize: 16, lineHeight: 20 },
  sub: { fontFamily: fonts[600], fontSize: 13, lineHeight: 17 },
  chevron: { fontFamily: fonts[700], fontSize: 26, lineHeight: 28, paddingHorizontal: space[1] },
});
