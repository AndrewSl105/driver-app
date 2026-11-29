import { useCallback, useRef, useState } from 'react';
import { biometrics } from '../auth/biometrics';
import { initialLoginState, nextLoginStep, type LoginInput, type LoginState } from '../auth/loginFlow';
import { useAuth } from '../state/AuthContext';
import { PasswordForm } from '../ui/login/PasswordForm';
import { WelcomeBack } from '../ui/login/WelcomeBack';
import { useToast } from '../ui/SheetHost';
import { RouteErrorBoundary } from '../ui/states';

export { RouteErrorBoundary as ErrorBoundary };

/**
 * Sign in. Two faces:
 *  - the password form (first login, "Use password", after a Face ID lockout);
 *  - "Welcome back" when the saved session is locked and simulated Face ID is on; the prompt opens
 *    by itself 600 ms after mount. The step logic is nextLoginStep() (src/auth/loginFlow.ts).
 */
export default function LoginScreen() {
  const auth = useAuth();
  const { session, locked, account } = auth;
  const toast = useToast();

  // After "Sign in" on the session-expired sheet the driver chose the password: no Welcome back.
  const canUnlock = locked && !!session && !!account?.biometricEnabled && !auth.passwordOnly;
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
      auth.unlock();
    } else if (r.error === 'cancelled') {
      step({ type: 'cancel' });
    } else {
      // not_recognised (the driver chose "Use password") or lockout (second miss)
      step({ type: 'use_password' });
      showPassword(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.unlock, account?.identifier]);

  if (flow.step === 'welcome' || flow.step === 'scanning') {
    return (
      <WelcomeBack
        name={session?.driver.name ?? 'Driver'}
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
          if (name) toast({ text: `Signed out of ${name}` });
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
