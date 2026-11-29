import { useContext } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import type { StateIconName } from '../icons/StateIcons';
import { fonts, radius, size, space, useThemeOptional, type Colors } from '../theme';
import { StateArt, type StateTone } from './StateArt';

export interface StateAction {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  accessibilityHint?: string;
}

export interface StateViewProps {
  icon: StateIconName;
  tone?: StateTone;
  title: string;
  body?: string;
  /** Full width, 56 px. One primary … */
  primary?: StateAction;
  /** … and an optional secondary. */
  secondary?: StateAction;
  /** The green "your work is safe" chip, e.g. "✓ 2 updates saved · they’ll send after sign-in". */
  safety?: string | null;
  /** A quiet line under the body, e.g. a countdown "Retrying in 12 s…". Not a live region. */
  note?: string | null;
  /** A small monospace line at the bottom (the crash screen's error code). */
  code?: string | null;
  /** 'center' fills the space and centres; 'top' sits at the top (the success state above other content). */
  align?: 'center' | 'top';
  /** Errors: the title is announced as an alert. */
  alert?: boolean;
  /** Outside ThemeProvider/font loading (the root crash screen): system font. */
  systemFont?: boolean;
  /** Add the bottom safe area (full-screen use outside a panel). */
  safeArea?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * The one layout behind EmptyState and ErrorScreen: art, title (22/800), body (15/500 muted, max 300),
 * an optional safety chip, then the actions. Uses no context it can't do without, so the crash screen
 * can render it even when the providers themselves failed.
 */
export function StateView({
  icon,
  tone = 'neutral',
  title,
  body,
  primary,
  secondary,
  safety,
  note,
  code,
  align = 'center',
  alert,
  systemFont,
  safeArea,
  style,
}: StateViewProps) {
  const { colors } = useThemeOptional();
  const insets = useContext(SafeAreaInsetsContext);
  const f = (w: keyof typeof fonts): TextStyle => (systemFont ? { fontWeight: String(w) as TextStyle['fontWeight'] } : { fontFamily: fonts[w] });
  return (
    <View
      style={[
        styles.wrap,
        align === 'center' ? styles.center : styles.top,
        safeArea && insets ? { paddingTop: insets.top + space[4], paddingBottom: insets.bottom + space[4] } : null,
        style,
      ]}
    >
      <StateArt icon={icon} tone={tone} colors={colors} />
      <Text style={[styles.title, f(800), { color: colors.ink }]} accessibilityRole={alert ? 'alert' : 'header'}>
        {title}
      </Text>
      {body ? <Text style={[styles.body, f(500), { color: colors.inkMuted }]}>{body}</Text> : null}
      {note ? <Text style={[styles.note, f(600), { color: colors.inkMuted }]}>{note}</Text> : null}
      {safety ? <SafetyChip text={safety} colors={colors} systemFont={systemFont} /> : null}
      {primary || secondary ? (
        <View style={styles.actions}>
          {primary ? <StateButton action={primary} kind="primary" colors={colors} systemFont={systemFont} /> : null}
          {secondary ? <StateButton action={secondary} kind="secondary" colors={colors} systemFont={systemFont} /> : null}
        </View>
      ) : null}
      {code ? (
        <Text style={[styles.code, { color: colors.inkMuted }]} selectable>
          {code}
        </Text>
      ) : null}
    </View>
  );
}

export function SafetyChip({ text, colors, systemFont }: { text: string; colors: Colors; systemFont?: boolean }) {
  return (
    <View style={[styles.safe, { backgroundColor: colors.successSoft }]}>
      <Text style={[styles.safeText, systemFont ? { fontWeight: '700' } : { fontFamily: fonts[700] }, { color: colors.success }]}>{text}</Text>
    </View>
  );
}

function StateButton({ action, kind, colors, systemFont }: { action: StateAction; kind: 'primary' | 'secondary'; colors: Colors; systemFont?: boolean }) {
  const primary = kind === 'primary';
  const off = action.disabled || action.loading;
  const fg = primary ? colors.onBrand : colors.ink;
  return (
    <Pressable
      onPress={action.onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={action.label}
      accessibilityHint={action.accessibilityHint}
      accessibilityState={{ disabled: !!action.disabled, busy: !!action.loading }}
      hitSlop={4}
      style={({ pressed }) => [
        styles.button,
        primary
          ? { backgroundColor: colors.brand }
          : { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.line },
        action.disabled && { opacity: 0.5 },
        pressed && !off && { opacity: 0.85, transform: [{ scale: 0.98 }] },
      ]}
    >
      {action.loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text style={[styles.buttonText, systemFont ? { fontWeight: '700' } : { fontFamily: fonts[700] }, { color: fg }]} numberOfLines={2}>
          {action.label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingHorizontal: space[4], width: '100%', maxWidth: 480, alignSelf: 'center' },
  center: { flexGrow: 1, justifyContent: 'center', paddingVertical: space[6] },
  top: { paddingTop: 28, paddingBottom: space[2] },
  title: { fontSize: 22, lineHeight: 28, letterSpacing: -0.3, textAlign: 'center', marginTop: 18, marginBottom: space[2], maxWidth: 340 },
  body: { fontSize: 15, lineHeight: 21, textAlign: 'center', maxWidth: 300 },
  note: { fontSize: 13, lineHeight: 18, textAlign: 'center', marginTop: space[3], fontVariant: ['tabular-nums'] },
  safe: { borderRadius: radius.pill, paddingVertical: 7, paddingHorizontal: 10, marginTop: space[4], maxWidth: '100%' },
  safeText: { fontSize: 13, lineHeight: 17, textAlign: 'center' },
  actions: { alignSelf: 'stretch', gap: 10, marginTop: 18 },
  button: { minHeight: size.tapMin, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space[4] },
  buttonText: { fontSize: 17, lineHeight: 22, textAlign: 'center' },
  code: { marginTop: 14, fontSize: 12, fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, Menlo, monospace' }), opacity: 0.8 },
});
