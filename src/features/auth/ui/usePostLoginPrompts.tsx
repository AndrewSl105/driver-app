import { useEffect } from 'react';
import { initialLoginState, nextLoginStep } from '../model/loginFlow';
import { useAuth, useAuthFlow } from '../../../entities/session';
import { useSheet, useToast } from '../../../shared/ui/SheetHost';
import { t } from '../i18n';
import { FaceIdOffer } from './FaceIdOffer';

const OFFER_ID = 'face-id-offer';

/**
 * Acts on the one-shot post-login signal from useAuthFlow:
 *  - after a password login on an account never asked before: opens the "Unlock with Face ID next time?" sheet;
 *  - after a Face ID unlock: shows the "Unlocked" toast.
 * Must run under the signed-in tree's SheetHost.
 */
export function usePostLoginPrompts() {
  const { account, markBiometricOffered, setBiometricEnabled } = useAuth();
  const { postLogin, consumePostLogin } = useAuthFlow();
  const { open, close } = useSheet();
  const toast = useToast();

  useEffect(() => {
    if (!postLogin) return;
    consumePostLogin();
    if (postLogin === 'unlocked') {
      toast({ text: t('offer.unlocked') });
      return;
    }
    if (!account) return;
    const next = nextLoginStep(initialLoginState('password'), { type: 'password_ok', alreadyOffered: account.biometricOffered });
    if (next.step !== 'offer') return;
    // Marked as soon as it's shown: a swipe-down or a pre-empting dispatcher change counts as "Not now".
    markBiometricOffered();
    open({
      id: OFFER_ID,
      accessibilityLabel: t('offer.title'),
      render: () => (
        <FaceIdOffer
          onEnable={() => {
            setBiometricEnabled(true);
            close(OFFER_ID);
            toast({ text: t('offer.enabled') });
          }}
          onLater={() => close(OFFER_ID)}
        />
      ),
    });
  }, [postLogin, consumePostLogin, account, markBiometricOffered, setBiometricEnabled, open, close, toast]);
}
