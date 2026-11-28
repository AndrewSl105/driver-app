import { useRouter } from 'expo-router';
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
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { parseWallClock } from '../domain/schedule';
import { STATUS_FLOW, STATUS_LABEL, statusIndex } from '../domain/status';
import type { AssignmentStatus } from '../domain/types';
import { OfflineShade } from './OfflineShade';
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

// ---------------------------------------------------------------- surfaces

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors, scheme } = useTheme();
  return <View style={[styles.card, { backgroundColor: colors.surface }, cardChrome(colors, scheme), style]}>{children}</View>;
}

/** Inner fact, two per row: "Passengers 42". */
export function Tile({ label, value, detail, tone }: { label: string; value: string; detail?: string; tone?: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.tile, { backgroundColor: colors.surface2 }]} accessible accessibilityLabel={`${label}: ${value}${detail ? `, ${detail}` : ''}`}>
      <Txt variant="caption" color={colors.inkMuted}>
        {label}
      </Txt>
      <Txt style={styles.tileValue}>{value}</Txt>
      {detail ? (
        <Txt variant="caption" color={tone ?? colors.inkMuted}>
          {detail}
        </Txt>
      ) : null}
    </View>
  );
}

export function Tiles({ children }: { children: ReactNode }) {
  return <View style={styles.tiles}>{children}</View>;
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
}: {
  color: string;
  diameter: number;
  delay?: number;
  maxScale?: number;
}) {
  const reduced = useReducedMotion();
  const p = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    p.set(withDelay(delay, withRepeat(withTiming(1, { duration: motion.pulse, easing: easing.out }), -1, false)));
    return () => cancelAnimation(p);
  }, [reduced, delay, p]);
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

// ---------------------------------------------------------------- status

const LIVE: readonly AssignmentStatus[] = ['on_the_way', 'arrived_at_pickup', 'in_progress'];

/** Surface-2 pill with a status-coloured dot; the dot pulses while the job is underway. */
export function StatusPill({ status }: { status: AssignmentStatus }) {
  const { colors } = useTheme();
  const c = colors.status[status];
  return (
    <View style={[styles.pill, { backgroundColor: colors.surface2 }]} accessible accessibilityLabel={`Status: ${STATUS_LABEL[status]}`}>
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

// ---------------------------------------------------------------- header + panel

/**
 * The coloured header that holds the status bar, a one-line sub and the title.
 * The content panel below overlaps it by 30 px with rounded top corners.
 */
export function ScreenHeader({
  title,
  sub,
  back,
  right,
  footer,
  titleVariant = 'display',
}: {
  title: string;
  sub?: ReactNode;
  back?: boolean;
  right?: ReactNode;
  footer?: ReactNode;
  titleVariant?: 'display' | 'title' | 'time';
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View style={{ backgroundColor: colors.headerBg, paddingTop: insets.top, paddingBottom: PANEL_OVERLAP + space[4] }}>
      <OfflineShade />
      <View style={styles.headerRow}>
        {back ? (
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            accessibilityRole="button"
            accessibilityLabel="Back"
            hitSlop={8}
            style={styles.back}
          >
            <Txt variant="title" color={colors.onHeader}>
              ←
            </Txt>
          </Pressable>
        ) : null}
        <View style={{ flex: 1 }}>
          {sub ? (
            typeof sub === 'string' ? (
              <Txt variant="caption" color={colors.onHeader} style={styles.sub} numberOfLines={1}>
                {sub}
              </Txt>
            ) : (
              sub
            )
          ) : null}
          <Txt
            variant={titleVariant === 'display' ? 'display' : 'title'}
            color={colors.onHeader}
            accessibilityRole="header"
            numberOfLines={2}
            style={titleVariant === 'title' ? styles.titleSm : undefined}
          >
            {title}
          </Txt>
        </View>
        {right}
      </View>
      {footer}
    </View>
  );
}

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

// ---------------------------------------------------------------- dispatcher change copy

export const CHANGE_LABEL: Record<string, string> = {
  'start.time': 'Pickup time',
  'start.place': 'Pickup place',
  'end.time': 'Drop-off time',
  'end.place': 'Drop-off place',
  passengers: 'Passengers',
  'bus.plate': 'Bus',
};

export function formatChangeValue(v: string): string {
  try {
    return parseWallClock(v).time; // ISO time -> "05:35"
  } catch {
    return v;
  }
}

const styles = StyleSheet.create({
  button: {
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space[4],
  },
  buttonText: { fontFamily: fonts[700], textAlign: 'center' },
  card: { borderRadius: radius.lg, padding: space[5] },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] + 2 },
  tile: { flexGrow: 1, flexBasis: '45%', borderRadius: radius.md, paddingVertical: space[2] + 2, paddingHorizontal: space[3] + 2, alignItems: 'center' },
  tileValue: { fontFamily: fonts[800], fontSize: 22, lineHeight: 28, marginTop: 2 },
  sectionLabel: { marginTop: space[5], marginBottom: space[2], marginHorizontal: space[1] },
  empty: { alignItems: 'center', paddingVertical: 64, paddingHorizontal: space[6] },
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
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[5], paddingTop: space[2] },
  back: { width: 44, height: 44, marginLeft: -space[3], alignItems: 'center', justifyContent: 'center' },
  sub: { opacity: 0.85, marginBottom: 2 },
  titleSm: { fontFamily: fonts[800], fontSize: 24, lineHeight: 28 },
});
