import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Button, Txt } from '../../../shared/ui/components';
import { haptics } from '../../../shared/lib/haptics';
import { easing, fonts, motion, radius, space, useTheme } from '../../../shared/ui/theme';
import { t } from '../i18n';

export const BOARDING_SHEET_ID = 'boarding';
export const BOARDING_SHEET_PRIORITY = 10;

/**
 * Head count on "Start trip", shown in a blocking sheet. For factory shuttles "40 of 42 boarded"
 * is the number the client pays for, so it's captured the moment it's known. Defaults to the
 * expected count: the common case is one tap. Mounted per opening, so it always starts from there.
 */
export function BoardingSheet({
  expected,
  seats,
  onConfirm,
  onCancel,
}: {
  expected: number;
  seats: number;
  onConfirm: (boarded: number) => void;
  onCancel: () => void;
}) {
  const { colors } = useTheme();
  const [count, setCount] = useState(expected);
  const max = Math.max(seats, expected);
  const step = (d: number) => {
    haptics.selection();
    setCount((c) => Math.min(max, Math.max(0, c + d)));
  };
  const missing = expected - count;

  return (
    <View>
      <Txt variant="title" style={{ textAlign: 'center' }} accessibilityRole="header">
        {t('sheet.title')}
      </Txt>

      <View style={styles.counter}>
        <Stepper label="−" a11y={t('sheet.fewer')} disabled={count <= 0} onPress={() => step(-1)} />
        <View style={styles.value} accessible accessibilityLiveRegion="polite" accessibilityLabel={t('sheet.countA11y', { count, expected })}>
          <Text style={[styles.count, { color: colors.ink }]}>{count}</Text>
          <Txt variant="caption" color={colors.inkMuted}>
            {t('sheet.ofExpected', { expected })}
          </Txt>
        </View>
        <Stepper label="+" a11y={t('sheet.more')} disabled={count >= max} onPress={() => step(1)} />
      </View>

      <Txt
        variant="bodyLg"
        color={missing === 0 ? colors.success : colors.danger}
        style={{ textAlign: 'center', marginBottom: space[4] }}
      >
        {missing === 0 ? t('sheet.everyone') : missing > 0 ? t('sheet.missing', { n: missing }) : t('sheet.extra', { n: -missing })}
      </Txt>

      <View style={{ gap: space[2] + 2 }}>
        <Button label={t('sheet.start', { n: count })} size="large" onPress={() => onConfirm(count)} />
        <Button label={t('sheet.cancel')} variant="secondary" onPress={onCancel} />
      </View>
    </View>
  );
}

function Stepper({ label, onPress, disabled, a11y }: { label: string; onPress: () => void; disabled: boolean; a11y: string }) {
  const { colors } = useTheme();
  const scale = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => scale.set(withTiming(0.95, { duration: motion.tap, easing: easing.out }))}
      onPressOut={() => scale.set(withTiming(1, { duration: motion.tap, easing: easing.out }))}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled }}
      hitSlop={6}
    >
      <Animated.View style={[styles.stepper, { backgroundColor: colors.surface2 }, disabled && { opacity: 0.4 }, style]}>
        <Text style={[styles.stepperText, { color: colors.ink }]}>{label}</Text>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  counter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: space[4] },
  stepper: { width: 76, height: 76, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  stepperText: { fontFamily: fonts[600], fontSize: 36, lineHeight: 42 },
  value: { alignItems: 'center' },
  count: { fontFamily: fonts[800], fontSize: 60, lineHeight: 64, fontVariant: ['tabular-nums'] },
});
