import { Pressable, StyleSheet, Text, View } from 'react-native';
import { StateIcon, type StateIconName } from '../icons/StateIcons';
import { fonts, radius, space, useTheme } from '../theme';
import { useAnnounce } from './useCountdown';
import { t } from '../../i18n';

/**
 * A degraded state while the data stays usable: it sits above the content and never blocks it.
 *   warn   — something is off, nothing is lost (dispatch has trouble, retrying)
 *   danger — the driver can't proceed from here
 *   info   — worth knowing, nothing to do
 * Announced once when it appears (`announce`); the ticking body is not a live region.
 */
export function InlineBanner({
  tone,
  title,
  body,
  icon = tone === 'info' ? 'calendar' : tone === 'warn' ? 'server' : 'warning',
  action,
  announce,
}: {
  tone: 'warn' | 'danger' | 'info';
  title: string;
  body?: string;
  icon?: StateIconName;
  action?: { label: string; onPress: () => void };
  /** Read out once when it appears (e.g. the body without the countdown). */
  announce?: string;
}) {
  const { colors } = useTheme();
  useAnnounce(announce ?? null);
  const look =
    tone === 'warn'
      ? { bg: colors.warnSoft, border: colors.warn, tileBg: colors.warn, tileFg: colors.onWarn, ink: colors.ink, muted: colors.inkMuted }
      : tone === 'danger'
        ? { bg: colors.dangerFill, border: colors.dangerFill, tileBg: 'rgba(255,255,255,0.2)', tileFg: '#ffffff', ink: '#ffffff', muted: 'rgba(255,255,255,0.88)' }
        : { bg: colors.skySoft, border: colors.skySoft, tileBg: colors.accentSky, tileFg: '#ffffff', ink: colors.ink, muted: colors.inkMuted };
  return (
    <View style={[styles.banner, { backgroundColor: look.bg, borderColor: look.border }]}>
      <View style={[styles.tile, { backgroundColor: look.tileBg }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <StateIcon name={icon} size={22} color={look.tileFg} />
      </View>
      <View style={styles.text} accessible accessibilityLabel={body ? t('joinTitleBody', { title, body }) : title}>
        <Text style={[styles.title, { color: look.ink }]}>{title}</Text>
        {body ? <Text style={[styles.body, { color: look.muted }]}>{body}</Text> : null}
      </View>
      {action ? (
        <Pressable onPress={action.onPress} accessibilityRole="button" accessibilityLabel={action.label} hitSlop={8} style={styles.action}>
          <Text style={[styles.actionText, { color: look.ink }]}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3], borderRadius: 18, borderWidth: 1.5, paddingVertical: space[3], paddingHorizontal: 14, marginBottom: space[3] },
  tile: { width: 32, height: 32, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1 },
  title: { fontFamily: fonts[700], fontSize: 15, lineHeight: 20 },
  body: { fontFamily: fonts[500], fontSize: 14, lineHeight: 19 },
  action: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: space[1] },
  actionText: { fontFamily: fonts[800], fontSize: 14, textDecorationLine: 'underline' },
});
