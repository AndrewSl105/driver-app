import { StyleSheet, View } from 'react-native';
import { Button, GhostButton, Txt } from '../../../shared/ui/components';
import { FaceIdGlyph } from '../../../shared/ui/icons/FaceIdGlyph';
import { fonts, space, useTheme } from '../../../shared/ui/theme';
import { iconSize } from '../lib/constants';
import { faceIdTint } from '../lib/helpers';
import { t } from '../i18n';

/** The "Unlock with Face ID next time?" sheet body. */
export function FaceIdOffer({ onEnable, onLater }: { onEnable: () => void; onLater: () => void }) {
  const { colors, scheme } = useTheme();
  return (
    <View style={styles.offer}>
      <View style={styles.glyph}>
        <FaceIdGlyph size={iconSize.faceIdOffer} color={faceIdTint(scheme, colors.brand)} />
      </View>
      <Txt variant="title" accessibilityRole="header" style={styles.title}>
        {t('offer.title')}
      </Txt>
      <Txt color={colors.inkMuted} style={styles.body}>
        {t('offer.body')}
      </Txt>
      <Button label={t('offer.enable')} onPress={onEnable} style={styles.full} />
      <GhostButton label={t('offer.later')} onPress={onLater} />
    </View>
  );
}

const styles = StyleSheet.create({
  offer: { alignItems: 'stretch', gap: space[1] },
  title: { textAlign: 'center', fontFamily: fonts[800], marginTop: space[3] },
  body: { textAlign: 'center', fontFamily: fonts[500], fontSize: 15, lineHeight: 21, marginTop: space[1], marginBottom: space[5] },
  full: { alignSelf: 'stretch' },
  glyph: { alignSelf: 'center' },
});
