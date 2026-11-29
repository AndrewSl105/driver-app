import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { initialLoginState, nextLoginStep } from '../model/loginFlow';
import { useAuth, useAuthFlow } from '../../../entities/session';
import { Button, GhostButton, Txt } from '../../../shared/ui/components';
import { FaceIdGlyph } from '../../../shared/ui/icons/FaceIdGlyph';
import { useSheet, useToast } from '../../../shared/ui/SheetHost';
import { fonts, space, useTheme } from '../../../shared/ui/theme';
import { iconSize } from '../lib/constants';
import { faceIdTint } from '../lib/helpers';

const OFFER_ID = 'face-id-offer';

/**
 * Runs once when the signed-in tree mounts (it has its own SheetHost):
 *  - after a password login on an account never asked before: the "Unlock with Face ID next time?" sheet;
 *  - after a Face ID unlock: the "Unlocked" toast.
 */
export function AuthPrompts() {
  const { account, markBiometricOffered, setBiometricEnabled } = useAuth();
  const { postLogin, consumePostLogin } = useAuthFlow();
  const { open, close } = useSheet();
  const toast = useToast();

  useEffect(() => {
    if (!postLogin) return;
    consumePostLogin();
    if (postLogin === 'unlocked') {
      toast({ text: 'Unlocked' });
      return;
    }
    if (!account) return;
    const next = nextLoginStep(initialLoginState('password'), { type: 'password_ok', alreadyOffered: account.biometricOffered });
    if (next.step !== 'offer') return;
    // Marked as soon as it's shown: a swipe-down or a pre-empting dispatcher change counts as "Not now".
    markBiometricOffered();
    open({
      id: OFFER_ID,
      accessibilityLabel: 'Unlock with Face ID next time?',
      render: () => (
        <FaceIdOffer
          onEnable={() => {
            setBiometricEnabled(true);
            close(OFFER_ID);
            toast({ text: 'Face ID unlock is on' });
          }}
          onLater={() => close(OFFER_ID)}
        />
      ),
    });
  }, [postLogin, consumePostLogin, account, markBiometricOffered, setBiometricEnabled, open, close, toast]);

  return null;
}

function FaceIdOffer({ onEnable, onLater }: { onEnable: () => void; onLater: () => void }) {
  const { colors, scheme } = useTheme();
  return (
    <View style={styles.offer}>
      <View style={styles.glyph}>
        <FaceIdGlyph size={iconSize.faceIdOffer} color={faceIdTint(scheme, colors.brand)} />
      </View>
      <Txt variant="title" accessibilityRole="header" style={styles.title}>
        Unlock with Face ID next time?
      </Txt>
      <Txt color={colors.inkMuted} style={styles.body}>
        Skip the password at the start of every shift. You can turn this off in Settings.
      </Txt>
      <Button label="Use Face ID" onPress={onEnable} style={styles.full} />
      <GhostButton label="Not now" onPress={onLater} />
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
