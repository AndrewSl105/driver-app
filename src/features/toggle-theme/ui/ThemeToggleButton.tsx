import { useRef } from 'react';
import { Pressable, StyleSheet, View, type HostInstance } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { haptics } from '../../../shared/lib/haptics';
import { nextScheme } from '../../../shared/lib/themeSwitch';
import { Txt } from '../../../shared/ui/components';
import { Segmented } from '../../../shared/ui/Segmented';
import { useSheet } from '../../../shared/ui/SheetHost';
import { easing, motion, space, themeMotion, useTheme, type ThemePreference } from '../../../shared/ui/theme';
import { useThemeTransition } from '../../../shared/ui/ThemeTransition';
import type { RevealOrigin } from '../../../shared/ui/themeTransitionContext';
import { t } from '../i18n';
import { ThemeIcon } from './ThemeIcon';

const SIZE = 44;
/** 44 + 2 × 6 = a 56 px target, the app's minimum. */
const HIT_SLOP = 6;
const THEME_SHEET = 'theme';
/** The same translucent chip as the header's connection pill. */
const CHIP = 'rgba(255,255,255,0.12)';

const OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'auto', label: t('sheet.auto') },
  { value: 'day', label: t('sheet.day') },
  { value: 'night', label: t('sheet.night') },
];

/**
 * The header's theme switch, left of the avatar. Tap: Day ↔ Night, the new theme spreading from the
 * button (ThemeTransition). Long-press: a sheet with Auto / Day / Night.
 */
export function ThemeToggleButton() {
  const { colors, scheme } = useTheme();
  const { run } = useThemeTransition();
  const { open, close } = useSheet();
  const ref = useRef<HostInstance>(null);
  const pressed = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: 1 - 0.08 * pressed.get() }] }));
  const press = (to: 0 | 1) => pressed.set(withTiming(to, { duration: motion.tap, easing: easing.out }));

  // The button's centre in window coordinates: where the circle starts.
  const origin = () =>
    new Promise<RevealOrigin>((resolve) => {
      if (!ref.current) return resolve({ x: 0, y: 0 });
      ref.current.measureInWindow((x, y, w, h) => resolve({ x: x + w / 2, y: y + h / 2 }));
    });

  const toggle = async () => {
    haptics.themeToggle();
    run(nextScheme(scheme), await origin());
  };

  // Close the sheet first, so the snapshot of the old theme doesn't carry it; then reveal from the button.
  const choose = (p: ThemePreference) => {
    close(THEME_SHEET);
    setTimeout(async () => run(p, await origin()), motion.sheetOut);
  };

  const openSheet = () => {
    haptics.themeToggle();
    open({ id: THEME_SHEET, accessibilityLabel: t('sheet.title'), render: () => <ThemeSheet onChoose={choose} /> });
  };

  return (
    <Pressable
      ref={ref}
      onPress={toggle}
      onLongPress={openSheet}
      delayLongPress={themeMotion.longPress}
      onPressIn={() => press(1)}
      onPressOut={() => press(0)}
      hitSlop={HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel={scheme === 'day' ? t('button.toNight') : t('button.toDay')}
      accessibilityHint={t('button.hint')}
      accessibilityActions={[{ name: 'longpress', label: t('button.options') }]}
      onAccessibilityAction={(e) => e.nativeEvent.actionName === 'longpress' && openSheet()}
    >
      <Animated.View style={[styles.button, style]}>
        <ThemeIcon scheme={scheme} color={colors.onHeader} />
      </Animated.View>
    </Pressable>
  );
}

/** Auto / Day / Night. Reads the live preference, so the selected segment is always the current one. */
function ThemeSheet({ onChoose }: { onChoose: (p: ThemePreference) => void }) {
  const { colors, preference } = useTheme();
  return (
    <View style={styles.sheet}>
      <Txt variant="title" accessibilityRole="header">
        {t('sheet.title')}
      </Txt>
      <Segmented options={OPTIONS} value={preference} onChange={onChoose} label={t('sheet.title')} stretch />
      <Txt variant="caption" color={colors.inkMuted}>
        {t('sheet.caption')}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: CHIP,
  },
  sheet: {
    gap: space[3],
    paddingHorizontal: space[5],
    paddingBottom: space[4],
  },
});
