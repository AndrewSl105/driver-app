import { StyleSheet, Text, View } from 'react-native';
import { cardChrome, fonts, space, useTheme } from '../theme';
import { StateArt } from './StateArt';
import type { StateIconName } from '../icons/StateIcons';
import { t } from '../../i18n';

/**
 * One day or zone is empty but the screen isn't. Without a title: a calm one-liner card
 * ("No jobs today · enjoy the day off"). With a title and icon: an inline card ("Direct transfer").
 */
export function SectionEmpty({ text, title, icon }: { text: string; title?: string; icon?: StateIconName }) {
  const { colors, scheme } = useTheme();
  if (!title) {
    return (
      <View style={[styles.card, styles.line, { backgroundColor: colors.surface }, cardChrome(colors, scheme)]}>
        <Text style={[styles.lineText, { color: colors.inkMuted }]}>{text}</Text>
      </View>
    );
  }
  return (
    <View
      style={[styles.card, styles.row, { backgroundColor: colors.surface }, cardChrome(colors, scheme)]}
      accessible
      accessibilityLabel={t('joinTitleBody', { title, body: text })}
    >
      {icon ? <StateArt icon={icon} tone="neutral" colors={colors} size={56} /> : null}
      <View style={{ flex: 1 }}>
        <Text style={[styles.title, { color: colors.ink }]}>{title}</Text>
        <Text style={[styles.body, { color: colors.inkMuted }]}>{text}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 22 },
  line: { paddingVertical: 22, paddingHorizontal: space[5] },
  lineText: { fontFamily: fonts[600], fontSize: 16, lineHeight: 22, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 18, paddingHorizontal: space[5] },
  title: { fontFamily: fonts[700], fontSize: 16, lineHeight: 21 },
  body: { fontFamily: fonts[500], fontSize: 14, lineHeight: 19, marginTop: 2 },
});
