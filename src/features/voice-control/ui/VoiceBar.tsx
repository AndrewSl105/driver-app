import { useEffect, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Rect } from 'react-native-svg';
import { fonts, functional, motion, space, useTheme } from '../../../shared/ui/theme';
import { t } from '../i18n';

/** Rotating examples under "Say a command". */
const EXAMPLES = [t('bar.examples.arrived'), t('bar.examples.late'), t('bar.examples.next')];
const EXAMPLE_EVERY_MS = 3000;
/** Bar height before onLayout reports the real one: 12 + 60 + 12, plus the safe area. */
export const VOICE_BAR_ESTIMATE = space[3] * 2 + 60;
const TEXT_MAX_SCALE = 1.3;

/**
 * Voice commands' entry point on the job screen: an opaque bar fixed to the bottom (solid bg, top
 * hairline) holding one full-width button. The screen pads its scroll content by the measured
 * height reported through onHeight, so nothing ever renders under the bar. The listening sheet
 * opens above it (SheetHost draws over the whole screen); the bar hides while a keyboard is up.
 */
export function VoiceBar({ onPress, onHeight }: { onPress: () => void; onHeight: (h: number) => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardVisible();
  if (keyboard) return null;
  return (
    <View
      style={[styles.bar, { backgroundColor: colors.bg, borderTopColor: colors.line, paddingBottom: space[3] + insets.bottom }]}
      onLayout={(e: LayoutChangeEvent) => onHeight(e.nativeEvent.layout.height)}
    >
      <VoiceButton onPress={onPress} />
    </View>
  );
}

export function VoiceButton({ onPress }: { onPress: () => void }) {
  const { colors, scheme } = useTheme();
  const scale = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const press = (to: number) => scale.set(withTiming(to, { duration: motion.tap, ...functional }));

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => press(0.98)}
      onPressOut={() => press(1)}
      accessibilityRole="button"
      accessibilityLabel={t('bar.a11yLabel')}
      accessibilityHint={t('bar.a11yHint')}
    >
      <Animated.View
        style={[
          styles.button,
          { backgroundColor: colors.surface, borderColor: colors.line },
          scheme === 'day' ? styles.shadow : null,
          pressStyle,
        ]}
      >
        <View style={[styles.mic, { backgroundColor: colors.brand }]}>
          <MicIcon color={colors.onBrand} />
        </View>
        <View style={styles.texts}>
          <Text style={[styles.label, { color: colors.ink }]} numberOfLines={1} maxFontSizeMultiplier={TEXT_MAX_SCALE}>
            {t('bar.label')}
          </Text>
          <RotatingExample color={colors.inkMuted} />
        </View>
      </Animated.View>
    </Pressable>
  );
}

/** One example at a time, cross-fading every 3 s. Reduce Motion: swaps without the fade. */
function RotatingExample({ color }: { color: string }) {
  const reduced = useReducedMotion();
  const [i, setI] = useState(0);
  const opacity = useSharedValue(1);
  const fade = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  useEffect(() => {
    const half = motion.base / 2;
    let swap: ReturnType<typeof setTimeout> | undefined;
    const tick = setInterval(() => {
      if (reduced) {
        setI((n) => (n + 1) % EXAMPLES.length);
        return;
      }
      opacity.set(withSequence(withTiming(0, { duration: half }), withTiming(1, { duration: half })));
      swap = setTimeout(() => setI((n) => (n + 1) % EXAMPLES.length), half);
    }, EXAMPLE_EVERY_MS);
    return () => {
      clearInterval(tick);
      if (swap) clearTimeout(swap);
    };
  }, [reduced, opacity]);

  return (
    <Animated.Text
      style={[styles.example, { color }, fade]}
      numberOfLines={1}
      maxFontSizeMultiplier={TEXT_MAX_SCALE}
      importantForAccessibility="no"
      accessibilityElementsHidden
    >
      {EXAMPLES[i]}
    </Animated.Text>
  );
}

/** Microphone in the report-icon family: 24-unit grid, stroke 2, round caps and joins. */
function MicIcon({ color, size = 24 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={9} y={3} width={6} height={11} rx={3} stroke={color} strokeWidth={2} />
      <Path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function useKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    // iOS has will* events (hide before the keyboard covers anything); Android only did*.
    const show = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hide = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const subs = [Keyboard.addListener(show, () => setVisible(true)), Keyboard.addListener(hide, () => setVisible(false))];
    return () => subs.forEach((s) => s.remove());
  }, []);
  return visible;
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: 1,
    paddingTop: space[3],
    paddingHorizontal: space[4],
  },
  button: {
    height: 60,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: space[2],
    maxWidth: 640 - space[4] * 2,
    width: '100%',
    alignSelf: 'center',
  },
  shadow: { boxShadow: '0px 2px 8px rgba(20,30,80,0.08)' },
  mic: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  texts: { flex: 1, minWidth: 0 },
  label: { fontFamily: fonts[700], fontSize: 16, lineHeight: 20 },
  example: { fontFamily: fonts[500], fontSize: 13, lineHeight: 17 },
});
