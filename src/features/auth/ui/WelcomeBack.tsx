import { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { initials } from '../../../shared/lib/names';
import { Card, GhostButton, Txt } from '../../../shared/ui/components';
import { FaceIdGlyph } from '../../../shared/ui/icons/FaceIdGlyph';
import { authMotion, fonts, space, useTheme } from '../../../shared/ui/theme';
import { iconSize, pressScale } from '../lib/constants';
import { faceIdTint, firstName } from '../lib/helpers';
import { LoginShell } from './LoginShell';
import { t } from '../i18n';

/** A locked session with Face ID on: who is signed in, and the (simulated) unlock, which opens by itself. */
export function WelcomeBack({
  name,
  identifier,
  onUnlock,
  onUsePassword,
  onSwitch,
}: {
  name: string;
  identifier: string;
  onUnlock: () => void;
  onUsePassword: () => void;
  onSwitch: () => void;
}) {
  const { colors, scheme } = useTheme();
  const onUnlockRef = useRef(onUnlock);
  useEffect(() => {
    onUnlockRef.current = onUnlock;
  });

  // The prompt opens by itself shortly after the screen appears (once per mount).
  useEffect(() => {
    const t = setTimeout(() => onUnlockRef.current(), authMotion.autoPrompt);
    return () => clearTimeout(t);
  }, []);

  const first = firstName(name);

  return (
    <LoginShell
      title={t('welcome.title')}
      sub={t('welcome.sub')}
      actions={
        <>
          <GhostButton label={t('welcome.usePassword')} onPress={onUsePassword} />
          <GhostButton label={t('welcome.switchAccount', { name: first })} onPress={onSwitch} color={colors.inkMuted} />
        </>
      }
    >
      <Card style={[styles.card, styles.who]}>
        <View style={[styles.avatar, { backgroundColor: colors.brand }]}>
          <Text style={styles.avatarText}>{initials(name)}</Text>
        </View>
        <Text style={[styles.whoName, { color: colors.ink }]}>{name}</Text>
        {identifier ? <Txt color={colors.inkMuted} style={styles.whoId}>{identifier}</Txt> : null}
      </Card>

      <Pressable onPress={onUnlock} style={styles.bio} accessibilityRole="button" accessibilityLabel={t('welcome.unlock')}>
        {({ pressed }) => (
          <>
            <View
              style={[
                styles.bioTile,
                { backgroundColor: colors.surface, borderColor: colors.line },
                pressed && { transform: [{ scale: pressScale.tile }] },
              ]}
            >
              <FaceIdGlyph size={iconSize.faceIdLarge} color={faceIdTint(scheme, colors.brand)} />
            </View>
            <Text style={[styles.bioLabel, { color: colors.ink }]}>{t('welcome.unlock')}</Text>
          </>
        )}
      </Pressable>
    </LoginShell>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 24, padding: 20 },
  who: { alignItems: 'center', paddingVertical: space[6] },
  avatar: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: space[3] },
  avatarText: { fontFamily: fonts[800], fontSize: 26, color: '#ffffff' },
  whoName: { fontFamily: fonts[800], fontSize: 24, lineHeight: 28, textAlign: 'center' },
  whoId: { fontFamily: fonts[600], marginTop: space[1], textAlign: 'center' },
  bio: { alignSelf: 'center', alignItems: 'center', gap: space[3], marginTop: 26, minWidth: 160 },
  bioTile: { width: 104, height: 104, borderRadius: 30, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  bioLabel: { fontFamily: fonts[700], fontSize: 17 },
});
