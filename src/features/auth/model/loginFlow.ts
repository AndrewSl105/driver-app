/**
 * The sign-in flow as a pure state machine, so it can be unit-tested without React or a device.
 *
 *   password ──password_ok──▶ offer (first login on this account) ──enable / not_now──▶ signedIn
 *            └─────────────────────────────▶ signedIn (already asked)
 *   signedIn ──lock──▶ welcome ──scan──▶ scanning ──success──▶ signedIn
 *                                         │ fail (1st) → stays scanning, failures = 1 (modal offers retry)
 *                                         │ fail (2nd) → password, lockedOut
 *                                         │ cancel     → welcome
 *                                         └ use_password → password
 *
 * Pure TypeScript with no React or RN imports: the unit tests compile it with plain tsc.
 */

export type LoginStep = 'password' | 'offer' | 'welcome' | 'scanning' | 'signedIn';

export interface LoginState {
  step: LoginStep;
  /** Failed scans since the last scan request from the welcome screen. */
  failures: number;
  /** Set when the last transition was the second failed scan. */
  lockedOut?: boolean;
}

export type LoginInput =
  | { type: 'password_ok'; alreadyOffered: boolean }
  | { type: 'enable' }
  | { type: 'not_now' }
  | { type: 'lock' }
  | { type: 'scan' }
  | { type: 'retry' }
  | { type: 'success' }
  | { type: 'fail' }
  | { type: 'cancel' }
  | { type: 'use_password' }
  | { type: 'switch_account' };

/** The second failed scan in a row locks Face ID out and falls back to the password. */
export const MAX_FACE_ID_ATTEMPTS = 2;

export const initialLoginState = (step: LoginStep = 'password'): LoginState => ({ step, failures: 0 });

export function nextLoginStep(state: LoginState, input: LoginInput): LoginState {
  const { step, failures } = state;
  switch (input.type) {
    case 'password_ok':
      return step === 'password' ? { step: input.alreadyOffered ? 'signedIn' : 'offer', failures: 0 } : state;
    case 'enable':
    case 'not_now':
      return step === 'offer' ? { step: 'signedIn', failures: 0 } : state;
    case 'lock':
      return { step: 'welcome', failures: 0 };
    case 'scan':
      return step === 'welcome' ? { step: 'scanning', failures: 0 } : state;
    case 'retry':
      return step === 'scanning' && failures > 0 && failures < MAX_FACE_ID_ATTEMPTS ? { step, failures } : state;
    case 'success':
      return step === 'scanning' ? { step: 'signedIn', failures: 0 } : state;
    case 'fail': {
      if (step !== 'scanning') return state;
      const n = failures + 1;
      return n >= MAX_FACE_ID_ATTEMPTS ? { step: 'password', failures: n, lockedOut: true } : { step, failures: n };
    }
    case 'cancel':
      return step === 'scanning' ? { step: 'welcome', failures } : state;
    case 'use_password':
      return step === 'scanning' || step === 'welcome' ? { step: 'password', failures } : state;
    case 'switch_account':
      return { step: 'password', failures: 0 };
  }
}
