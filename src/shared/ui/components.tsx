import { useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import {
  cardChrome,
  easing,
  fonts,
  motion,
  PANEL_OVERLAP,
  radius,
  size,
  space,
  type as typeScale,
  useTheme,
  type TypeVariant,
} from './theme';

/** Re-renders every `intervalMs` so relative times ("in 12 min") stay current. */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

// ---------------------------------------------------------------- text

export function Txt({
  variant = 'body',
  color,
  style,
  ...rest
}: TextProps & { variant?: TypeVariant; color?: string; style?: StyleProp<TextStyle> }) {
  const { colors } = useTheme();
  return <Text {...rest} style={[typeScale[variant], { color: color ?? colors.ink }, style]} />;
}

// ---------------------------------------------------------------- button

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'warn' | 'danger';

export function Button({
  label,
  onPress,
  variant = 'primary',
  size: sz = 'normal',
  disabled,
  loading,
  accessibilityHint,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: 'normal' | 'large';
  disabled?: boolean;
  loading?: boolean;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const scale = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  const v = {
    primary: { bg: colors.brand, fg: colors.onBrand, border: colors.brand },
    secondary: { bg: colors.surface2, fg: colors.ink, border: colors.surface2 },
    outline: { bg: colors.surface, fg: colors.ink, border: colors.line },
    warn: { bg: colors.warn, fg: colors.onWarn, border: colors.warn },
    danger: { bg: 'transparent', fg: colors.danger, border: colors.danger },
  }[variant];
  const off = disabled || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      disabled={off}
      onPress={onPress}
      onPressIn={() => scale.set(withTiming(0.97, { duration: motion.tap, easing: easing.out }))}
      onPressOut={() => scale.set(withTiming(1, { duration: motion.tap, easing: easing.out }))}
      hitSlop={6}
      style={style}
    >
      <Animated.View
        style={[
          styles.button,
          {
            minHeight: sz === 'large' ? size.tapPrimary : size.tapMin,
            backgroundColor: v.bg,
            borderColor: v.border,
            borderWidth: variant === 'secondary' || variant === 'primary' || variant === 'warn' ? 0 : 1.5,
          },
          disabled && { opacity: 0.4 },
          pressStyle,
        ]}
      >
        {loading ? (
          <ActivityIndicator color={v.fg} />
        ) : (
          <Text style={[styles.buttonText, { color: v.fg, fontSize: sz === 'large' ? 19 : 17 }]} numberOfLines={2}>
            {label}
          </Text>
        )}
      </Animated.View>
    </Pressable>
  );
}

/** A text-only button (52 px): secondary actions that shouldn't compete with the primary one. */
export function GhostButton({
  label,
  onPress,
  color,
  disabled,
  accessibilityHint,
}: {
  label: string;
  onPress: () => void;
  color?: string;
  disabled?: boolean;
  accessibilityHint?: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [styles.ghost, pressed && { backgroundColor: colors.surface2 }, disabled && { opacity: 0.4 }]}
    >
      <Text style={[styles.ghostText, { color: color ?? colors.ink }]} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

// ---------------------------------------------------------------- surfaces

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors, scheme } = useTheme();
  return <View style={[styles.card, { backgroundColor: colors.surface }, cardChrome(colors, scheme), style]}>{children}</View>;
}

export function SectionLabel({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <Txt variant="label" color={colors.inkMuted} style={styles.sectionLabel} accessibilityRole="header">
      {children}
    </Txt>
  );
}

export function EmptyState({ title, body }: { title: string; body?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.empty}>
      <Txt variant="title" style={{ textAlign: 'center' }}>
        {title}
      </Txt>
      {body ? (
        <Txt color={colors.inkMuted} style={{ textAlign: 'center', marginTop: space[2] }}>
          {body}
        </Txt>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- entrance

/**
 * Rise 24 px and fade in after `index` × 70 ms. Plain shared values rather than a Reanimated
 * `entering` layout animation: inside a virtualized list on web those can leave cells stuck at their
 * initial values and mis-measured. Items mounted while `enabled` is false appear as they are.
 */
export function Entrance({ index, enabled, children }: { index: number; enabled: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  const run = enabled && !reduced;
  const [startHidden] = useState(run);
  const p = useSharedValue(startHidden ? 0 : 1);
  useEffect(() => {
    if (!startHidden) return;
    p.set(withDelay(index * motion.stagger, withTiming(1, { duration: motion.sheet, easing: easing.out })));
  }, [startHidden, index, p]);
  const style = useAnimatedStyle(() => ({ opacity: p.get(), transform: [{ translateY: 24 * (1 - p.get()) }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

// ---------------------------------------------------------------- live pulse

/** A ring that grows and fades on a loop. Not rendered at all under reduced motion. */
export function PulseRing({
  color,
  diameter,
  delay = 0,
  maxScale = 2.4,
  duration = motion.pulse,
}: {
  color: string;
  diameter: number;
  delay?: number;
  maxScale?: number;
  duration?: number;
}) {
  const reduced = useReducedMotion();
  const p = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    p.set(withDelay(delay, withRepeat(withTiming(1, { duration, easing: easing.out }), -1, false)));
    return () => cancelAnimation(p);
  }, [reduced, delay, duration, p]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.7 * (1 - p.get()),
    transform: [{ scale: 1 + (maxScale - 1) * p.get() }],
  }));
  if (reduced) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: 'absolute', width: diameter, height: diameter, borderRadius: diameter / 2, borderWidth: 3, borderColor: color }, style]}
    />
  );
}

// ---------------------------------------------------------------- panel

/** Rounded content panel that sits over the header's lower edge. */
export function panelStyle(bg: string): ViewStyle {
  return {
    flex: 1,
    backgroundColor: bg,
    marginTop: -PANEL_OVERLAP,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    overflow: 'hidden',
  };
}

const styles = StyleSheet.create({
  button: {
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space[4],
  },
  buttonText: { fontFamily: fonts[700], textAlign: 'center' },
  ghost: { minHeight: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space[4] },
  ghostText: { fontFamily: fonts[700], fontSize: 16, textAlign: 'center' },
  card: { borderRadius: radius.lg, padding: space[5] },
  sectionLabel: { marginTop: space[5], marginBottom: space[2], marginHorizontal: space[1] },
  empty: { alignItems: 'center', paddingVertical: 64, paddingHorizontal: space[6] },
});
