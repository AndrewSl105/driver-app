import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { OfflineShade } from './OfflineShade';
import { useToast } from '../../../shared/ui/SheetHost';
import { strings } from '../../../shared/i18n';
import { fonts, useTheme } from '../../../shared/ui/theme';
import { t } from '../i18n';

/** How far the job screen's content panel overlaps this header. */
export const JOB_PANEL_OVERLAP = 24;

const BUTTON = 48;
const PRESS_MS = 120;

/**
 * The job screen header: a back button and the client name, nothing else. Status, passengers and
 * punctuality live in the Now card and the stops below, so the header doesn't repeat them.
 */
export function JobHeader({ title, awake }: { title: string; /** The screen is being kept on (useTripKeepAwake). */ awake?: boolean }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ backgroundColor: colors.headerBg, paddingTop: insets.top, paddingBottom: JOB_PANEL_OVERLAP + 12 }}>
      <OfflineShade />
      <View style={styles.row}>
        <BackButton />
        <Text style={[styles.title, { color: colors.onHeader }]} numberOfLines={2} accessibilityRole="header">
          {title}
        </Text>
        {awake ? <AwakeHint /> : null}
      </View>
    </View>
  );
}

/**
 * Pops back to the list, so the native pop animation runs: this screen leaves to the right and the
 * list returns from the left. Only without history (a cold deep link) does it replace with the list.
 * Never push '/': a push animates the list in from the right, the wrong direction.
 */
function BackButton() {
  const router = useRouter();
  const reduced = useReducedMotion();
  const pressed = useSharedValue(0);
  const press = (to: 0 | 1) => pressed.set(withTiming(to, { duration: reduced ? 0 : PRESS_MS }));
  const style = useAnimatedStyle(() => ({
    backgroundColor: `rgba(255,255,255,${0.12 + 0.1 * pressed.get()})`,
    transform: [{ scale: 1 - 0.06 * pressed.get() }],
  }));

  return (
    <Pressable
      onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      onPressIn={() => press(1)}
      onPressOut={() => press(0)}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={strings.actions.backToList}
    >
      <Animated.View style={[styles.button, style]}>
        <ChevronLeft />
      </Animated.View>
    </Pressable>
  );
}

/** A small sun at the header's right edge while the screen is kept on. Tap: what it means. No animation. */
function AwakeHint() {
  const toast = useToast();
  return (
    <Pressable
      onPress={() => toast({ text: t('jobHeader.awakeToast') })}
      hitSlop={14}
      accessibilityRole="button"
      accessibilityLabel={t('jobHeader.awakeA11yLabel')}
      style={styles.awake}
    >
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
        <Circle cx={12} cy={12} r={4} stroke="#ffffff" strokeWidth={2.2} />
        <Path
          d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"
          stroke="#ffffff"
          strokeWidth={2.2}
          strokeLinecap="round"
        />
      </Svg>
    </Pressable>
  );
}

/** 28 px chevron, drawn on a 28-unit grid so the 2.5 stroke stays 2.5 px. */
function ChevronLeft() {
  return (
    <Svg width={28} height={28} viewBox="0 0 28 28" fill="none">
      <Path d="M17.5 6 L9.5 14 L17.5 22" stroke="#ffffff" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  // The 8 px sits on the row, not the container, so the offline shade drops in right under the status bar.
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingTop: 8, gap: 12, paddingLeft: 12, paddingRight: 20 },
  button: { width: BUTTON, height: BUTTON, borderRadius: BUTTON / 2, alignItems: 'center', justifyContent: 'center' },
  awake: { opacity: 0.7, padding: 2 },
  title: { flex: 1, fontFamily: fonts[800], fontSize: 22, lineHeight: 26, letterSpacing: -0.3 },
});
