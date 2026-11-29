import { t } from '../i18n';
/**
 * Biometric unlock, behind one interface.
 *
 * SIMULATED. This is a demo app, so `biometrics` is a mock: `authenticate()` opens the in-app
 * FaceIdModal (which imitates the system prompt) and resolves with what it reports. No device
 * biometric API is touched, so it behaves the same in Expo Go, on iOS, Android and web.
 *
 * To ship the real thing, replace `mockBiometrics` below with an implementation built on
 * expo-local-authentication (hasHardwareAsync + isEnrolledAsync for isAvailable, authenticateAsync
 * for authenticate). Nothing else in the app has to change.
 *
 * No React or RN imports here: the modal subscribes through `faceIdPrompt.subscribe`.
 */

export type BiometricResult = { success: true } | { success: false; error: 'not_recognised' | 'cancelled' | 'lockout' };

export interface BiometricService {
  isAvailable(): Promise<boolean>;
  /** What the device calls its biometric unlock, for button labels. */
  label: string;
  authenticate(): Promise<BiometricResult>;
}

export type ScanOutcome = 'success' | 'fail';

type Listener = () => void;

interface PromptState {
  /** Bumped per authenticate() call, so the modal restarts its sequence (and its failure count). */
  request: number;
  open: boolean;
  /** What the next simulated scan reports. Set from the debug tools. */
  nextOutcome: ScanOutcome;
}

let state: PromptState = { request: 0, open: false, nextOutcome: 'success' };
let pending: ((r: BiometricResult) => void) | null = null;
const listeners = new Set<Listener>();
const emit = () => listeners.forEach((l) => l());
const set = (patch: Partial<PromptState>) => {
  state = { ...state, ...patch };
  emit();
};

/** The tiny store the FaceIdModal and the debug tools read. */
export const faceIdPrompt = {
  subscribe(l: Listener) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
  get: () => state,
  setNextOutcome: (o: ScanOutcome) => set({ nextOutcome: o }),
  /** Called by the modal once, when it closes: resolves the waiting authenticate(). */
  finish(result: BiometricResult) {
    const resolve = pending;
    pending = null;
    set({ open: false });
    resolve?.(result);
  },
};

const mockBiometrics: BiometricService = {
  isAvailable: async () => true,
  label: t('faceId'),
  authenticate() {
    // Already showing: join the open prompt instead of stacking a second one.
    if (pending && state.open) {
      const first = pending;
      return new Promise<BiometricResult>((resolve) => {
        pending = (r) => {
          first(r);
          resolve(r);
        };
      });
    }
    return new Promise<BiometricResult>((resolve) => {
      pending = resolve;
      set({ open: true, request: state.request + 1 });
    });
  },
};

/** The single place to swap in expo-local-authentication later. */
export const biometrics: BiometricService = mockBiometrics;
