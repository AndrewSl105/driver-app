import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { directionsUrl, MAPS_APP_LABEL, type MapsApp } from '../domain/navigation';
import { STATUS_LABEL } from '../domain/status';
import { parseWallClock } from '../domain/schedule';
import type { AssignmentChange, AssignmentStatus, GeoPoint } from '../domain/types';
import { colors, font, radius, space, statusColor, tapTarget } from './theme';

/** Re-renders every `intervalMs` so relative times ("in 12 min") stay current. */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

type ButtonVariant = 'primary' | 'secondary' | 'warning';

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'normal',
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
  style?: ViewStyle;
}) {
  const v = buttonVariants[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      disabled={disabled || loading}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [
        styles.button,
        { minHeight: size === 'large' ? tapTarget.primary : tapTarget.min, backgroundColor: v.bg, borderColor: v.border },
        (disabled || loading) && styles.disabled,
        pressed && styles.pressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} />
      ) : (
        <Text style={[styles.buttonText, { color: v.fg, fontSize: size === 'large' ? font.title : font.body }]}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const buttonVariants: Record<ButtonVariant, { bg: string; fg: string; border: string }> = {
  primary: { bg: colors.primary, fg: colors.onPrimary, border: colors.primary },
  secondary: { bg: colors.surface, fg: colors.text, border: colors.border },
  warning: { bg: colors.warning, fg: colors.onWarning, border: colors.warning },
};

export function StatusPill({ status }: { status: AssignmentStatus }) {
  return (
    <View style={[styles.pill, { backgroundColor: statusColor[status] }]}>
      <Text style={styles.pillText}>{STATUS_LABEL[status]}</Text>
    </View>
  );
}

export function Tag({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'warning' }) {
  return (
    <View style={[styles.tag, tone === 'warning' && { backgroundColor: colors.warning, borderColor: colors.warning }]}>
      <Text style={styles.tagText}>{label}</Text>
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <Text style={styles.sectionTitle}>{children}</Text>;
}

export function InfoRow({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
      {detail ? <Text style={styles.infoDetail}>{detail}</Text> : null}
    </View>
  );
}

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

export function ChangeBanner({ changes, onAcknowledge }: { changes: AssignmentChange[]; onAcknowledge?: () => void }) {
  return (
    <View style={styles.banner} accessibilityRole="alert">
      <Text style={styles.bannerTitle}>Dispatch changed this job</Text>
      {changes.map((c) => (
        <Text key={c.field} style={styles.bannerLine}>
          {CHANGE_LABEL[c.field] ?? c.field}: <Text style={styles.strike}>{formatChangeValue(c.from)}</Text>
          {'  →  '}
          <Text style={styles.bold}>{formatChangeValue(c.to)}</Text>
        </Text>
      ))}
      {onAcknowledge ? (
        <Button label="Got it" onPress={onAcknowledge} variant="primary" style={{ marginTop: space.md }} />
      ) : null}
    </View>
  );
}

/**
 * Loud, full-width "no signal" strip. A muted status line is easy to miss; this one tells the driver
 * the thing they actually worry about: that their taps are not lost.
 */
export function OfflineBanner({ pending }: { pending: number }) {
  return (
    <View style={styles.offline} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Text style={styles.offlineTitle}>No connection</Text>
      <Text style={styles.offlineBody}>
        {pending > 0
          ? `${pending} update${pending > 1 ? 's are' : ' is'} saved on this phone and will be sent when the network is back.`
          : 'Your updates are saved on this phone and will be sent when the network is back.'}
      </Text>
    </View>
  );
}

const MAPS_APPS: MapsApp[] = Platform.OS === 'ios' ? ['apple', 'google', 'waze'] : ['google', 'waze'];

/** "Directions" opens a row of map apps inline (no sheet or modal, so it never stacks with one). */
export function DirectionsButton({ place, location }: { place: string; location?: GeoPoint }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.directions}>
      {open ? (
        <View style={styles.directionsRow}>
          {MAPS_APPS.map((app) => (
            <Button
              key={app}
              label={MAPS_APP_LABEL[app]}
              variant="secondary"
              accessibilityHint={`Opens directions to ${place}`}
              onPress={() => {
                setOpen(false);
                Linking.openURL(directionsUrl(app, place, location)).catch(() => {});
              }}
              style={styles.directionsApp}
            />
          ))}
        </View>
      ) : (
        <Button
          label="➤  Directions"
          variant="secondary"
          accessibilityHint={`Choose a maps app for directions to ${place}`}
          onPress={() => setOpen(true)}
        />
      )}
    </View>
  );
}

export function EmptyState({ title, body }: { title: string; body?: string }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>{title}</Text>
      {body ? <Text style={styles.emptyBody}>{body}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.lg,
  },
  buttonText: { fontWeight: '700' },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.8 },
  pill: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: space.md, paddingVertical: space.xs },
  pillText: { color: '#FFF', fontWeight: '700', fontSize: font.caption },
  tag: {
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
  },
  tagText: { fontSize: font.caption, fontWeight: '700', color: colors.text },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.lg,
  },
  sectionTitle: {
    fontSize: font.caption,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.textMuted,
    marginTop: space.xl,
    marginBottom: space.sm,
  },
  infoRow: { paddingVertical: space.sm },
  infoLabel: { fontSize: font.caption, color: colors.textMuted },
  infoValue: { fontSize: font.body + 2, fontWeight: '600', color: colors.text, marginTop: 2 },
  infoDetail: { fontSize: font.body, color: colors.text, marginTop: 2 },
  banner: { backgroundColor: '#FFF4C2', borderColor: colors.warning, borderWidth: 2, borderRadius: radius.md, padding: space.lg },
  bannerTitle: { fontSize: font.body + 2, fontWeight: '800', marginBottom: space.sm, color: colors.text },
  bannerLine: { fontSize: font.body, color: colors.text, marginTop: 2 },
  strike: { textDecorationLine: 'line-through', color: colors.textMuted },
  bold: { fontWeight: '800' },
  offline: {
    backgroundColor: colors.danger,
    borderRadius: radius.md,
    padding: space.md,
    marginTop: space.md,
  },
  offlineTitle: { color: '#FFF', fontWeight: '800', fontSize: font.body + 2 },
  offlineBody: { color: '#FFF', fontSize: font.body, marginTop: 2 },
  directions: { marginTop: space.sm },
  directionsRow: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  directionsApp: { flexGrow: 1, paddingHorizontal: space.md },
  empty: { alignItems: 'center', paddingVertical: 64, paddingHorizontal: space.xl },
  emptyTitle: { fontSize: font.title, fontWeight: '700', color: colors.text, textAlign: 'center' },
  emptyBody: { fontSize: font.body, color: colors.textMuted, marginTop: space.sm, textAlign: 'center' },
});
