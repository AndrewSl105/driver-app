import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { t } from '../i18n';
import { cardChrome, fonts, space, useTheme } from '../../../shared/ui/theme';

/** Notes from dispatch: a small card with a note icon, between Route and Vehicle on the job screen. */
export function DispatchNote({ text }: { text: string }) {
  const { colors, scheme } = useTheme();
  return (
    <View
      style={[styles.card, { backgroundColor: colors.surface }, cardChrome(colors, scheme)]}
      accessible
      accessibilityLabel={t('dispatchNote.a11yLabel', { text })}
    >
      <View style={[styles.icon, { backgroundColor: colors.surface2 }]}>
        <NoteIcon color={colors.inkMuted} />
      </View>
      <Text style={[styles.text, { color: colors.ink }]}>{text}</Text>
    </View>
  );
}

function NoteIcon({ color }: { color: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path
        d="M6 3h9l4 4v13a1 1 0 01-1 1H6a1 1 0 01-1-1V4a1 1 0 011-1z"
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <Path d="M9 12h6M9 16h4" stroke={color} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3], borderRadius: 20, padding: space[4], marginTop: space[3] },
  icon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, fontFamily: fonts[500], fontSize: 15, lineHeight: 21, paddingTop: 7 },
});
