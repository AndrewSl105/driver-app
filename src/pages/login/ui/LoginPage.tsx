import { useCallback, useRef, useState } from 'react';
import { biometrics } from '../../../shared/lib/biometrics';
import { initialLoginState, type LoginInput, type LoginState, nextLoginStep, PasswordForm, WelcomeBack } from '../../../features/auth';
import { useAuth, useAuthFlow } from '../../../entities/session';
import { useToast } from '../../../shared/ui/SheetHost';
import { t } from '../i18n';


/**
 * Sign in. Two faces:
 *  - the password form (first login, "Use password", after a Face ID lockout);
 *  - "Welcome back" when the saved session is locked and simulated Face ID is on; the prompt opens
 *    by itself 600 ms after mount. The step logic is nextLoginStep() (src/auth/loginFlow.ts).
 */
export function LoginPage() {
  const auth = useAuth();
  const authFlow = useAuthFlow();
  const { session, account } = auth;
  const { locked } = authFlow;
  const toast = useToast();

  // After "Sign in" on the session-expired sheet the driver chose the password: no Welcome back.
  const canUnlock = locked && !!session && !!account?.biometricEnabled && !authFlow.passwordOnly;
  const [flow, setFlow] = useState<LoginState>(() => initialLoginState(canUnlock ? 'welcome' : 'password'));
  const flowRef = useRef(flow);
  const step = (input: LoginInput) => {
    flowRef.current = nextLoginStep(flowRef.current, input);
    setFlow(flowRef.current);
    return flowRef.current;
  };

  const [identifier, setIdentifier] = useState(() => (locked ? (account?.identifier ?? '') : ''));
  const [focusPassword, setFocusPassword] = useState(locked && !canUnlock);

  const showPassword = (prefill: boolean) => {
    if (prefill && account?.identifier) setIdentifier(account.identifier);
    setFocusPassword(true);
  };

  const scan = useCallback(async () => {
    if (flowRef.current.step !== 'welcome') return;
    step({ type: 'scan' });
    const r = await biometrics.authenticate();
    if (r.success) {
      step({ type: 'success' });
      authFlow.unlock();
    } else if (r.error === 'cancelled') {
      step({ type: 'cancel' });
    } else {
      // not_recognised (the driver chose "Use password") or lockout (second miss)
      step({ type: 'use_password' });
      showPassword(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authFlow.unlock, account?.identifier]);

  if (flow.step === 'welcome' || flow.step === 'scanning') {
    return (
      <WelcomeBack
        name={session?.driver.name ?? t('welcome.nameFallback')}
        identifier={account?.identifier ?? ''}
        onUnlock={scan}
        onUsePassword={() => {
          step({ type: 'use_password' });
          showPassword(true);
        }}
        onSwitch={async () => {
          const name = session?.driver.name;
          step({ type: 'switch_account' });
          setIdentifier('');
          setFocusPassword(false);
          await auth.switchAccount();
          if (name) toast({ text: t('welcome.signedOut', { name }) });
        }}
      />
    );
  }

  return (
    <PasswordForm
      identifier={identifier}
      onIdentifier={setIdentifier}
      autoFocusPassword={focusPassword}
    />
  );
}
