import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';
import { motion, tripMotion } from '../ui/theme';

/**
 * The haptics map in one place. Every call is fire-and-forget and a no-op on web,
 * where expo-haptics has nothing to drive.
 */
const on = Platform.OS !== 'web';
const run = (p: () => Promise<void>) => {
  if (on) p().catch(() => {});
};

export const haptics = {
  slideConfirmed: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  holdStart: () => run(() => Haptics.selectionAsync()),
  holdComplete: (tone: 'success' | 'danger' = 'success') =>
    run(() =>
      Haptics.notificationAsync(
        tone === 'danger' ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Success,
      ),
    ),
  stopCheckIn: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  /** Two warning buzzes, 400 ms apart. */
  dispatcherChange: () => {
    run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
    setTimeout(() => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)), motion.buzzGap);
  },
  acknowledged: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  reportSent: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  backOnline: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  selection: () => run(() => Haptics.selectionAsync()),
  /** Two warning buzzes: a breakdown was reported (slider or voice). */
  breakdownReported: () => {
    run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
    setTimeout(() => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)), tripMotion.breakdownBuzzGap);
  },
  /** Any action taken by a voice command. */
  voiceAction: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  tripCompleted: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  /** The simulated Face ID prompt: recognised / not recognised. */
  faceIdSuccess: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  faceIdFail: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
  /** The header's theme button: a tap, or the long-press that opens the theme sheet. */
  themeToggle: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  loginFailed: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
};
