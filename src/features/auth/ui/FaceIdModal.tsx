import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { faceIdPrompt, type BiometricResult } from '../../../shared/lib/biometrics';
import { initialLoginState, nextLoginStep, type LoginState } from '../model/loginFlow';
import { haptics } from '../../../shared/lib/haptics';
import { FaceIdGlyph, type FaceIdPhase } from '../../../shared/ui/icons/FaceIdGlyph';
import { authMotion, fonts, functional, hudSpring, palettes, radius, space } from '../../../shared/ui/theme';
import { useShake } from '../../../shared/ui/useShake';
import { iconSize } from '../lib/constants';
import { faceIdCaption } from '../lib/helpers';
import { t } from '../i18n';

/** The debug tools read and set the simulated outcome of the next scan through this. */
export function useFaceIdPrompt() {
  return useSyncExternalStore(faceIdPrompt.subscribe, faceIdPrompt.get, faceIdPrompt.get);
}

type Phase = FaceIdPhase | 'lockout';

const FAIL_RED = '#ff6b6b';
const HUD_BG = 'rgba(30,30,34,0.88)';
/** Layered over the 0.25 backdrop, this makes it rgba(0,0,0,0.6) on failure. */
const FAIL_DIM = 'rgba(0,0,0,0.47)';
const NAVY = palettes.day.brand;
const HUD_TEXT = '#ffffff';
const HUD_BUTTON_DARK = '#2c2d33';
/** The HUD pops in from this scale. */
const HUD_START_SCALE = 0.9;
/** The retry / password buttons sit this far above the safe area. */
const HUD_ACTIONS_BOTTOM = 40;

/**
 * A SIMULATED Face ID prompt (see src/auth/biometrics.ts): a system-style dark HUD that "scans",
 * then reports what the debug tools set as the next outcome. Rendered by the root layout as a plain
 * absolute layer (not an RN Modal), so it sits above sheets and both navigation trees.
 *
 * Failure counting goes through nextLoginStep(): the first miss offers "Try Face ID again", the
 * second shows "Too many attempts" and only "Use password" (which resolves `lockout`).
 */
export function FaceIdModal() {
  const { open, request } = useFaceIdPrompt();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  const [phase, setPhase] = useState<Phase>('scanning');
  const flow = useRef<LoginState>(initialLoginState('scanning'));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { shake, style: shakeStyle } = useShake();

  const backdrop = useSharedValue(0);
  const dim = useSharedValue(0);
  const box = useSharedValue(HUD_START_SCALE);

  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  /** Starts the simulated scan. State changes only in the timer callbacks; callers set phase 'scanning'. */
  const startScanTimer = useCallback(() => {
    clear();
    dim.set(withTiming(0, { duration: authMotion.backdrop, ...functional }));
    timer.current = setTimeout(() => {
      if (faceIdPrompt.get().nextOutcome === 'success') {
        flow.current = nextLoginStep(flow.current, { type: 'success' });
        setPhase('success');
        haptics.faceIdSuccess();
        timer.current = setTimeout(() => faceIdPrompt.finish({ success: true }), authMotion.checkDraw + authMotion.successHold);
      } else {
        flow.current = nextLoginStep(flow.current, { type: 'fail' });
        setPhase(flow.current.lockedOut ? 'lockout' : 'failed');
        haptics.faceIdFail();
        shake();
        dim.set(withTiming(1, { duration: authMotion.backdrop, ...functional }));
      }
    }, authMotion.scan);
  }, [dim, shake]);

  // A new authenticate() call mounts the layer and restarts at "scanning" (render-time adjustment).
  const [shownRequest, setShownRequest] = useState(0);
  if (open && shownRequest !== request) {
    setShownRequest(request);
    setMounted(true);
    setPhase('scanning');
  }

  // ...then: fresh failure count, fade + spring in, start the scan timer.
  useEffect(() => {
    if (!open) return;
    flow.current = initialLoginState('scanning');
    backdrop.set(0);
    box.set(HUD_START_SCALE);
    backdrop.set(withTiming(1, { duration: authMotion.backdrop, ...functional }));
    box.set(reduced ? withTiming(1, { duration: authMotion.backdrop, ...functional }) : withSpring(1, { ...hudSpring, ...functional }));
    startScanTimer();
    return clear;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, request]);

  // Closed (resolved): fade out, then unmount.
  useEffect(() => {
    if (open || !mounted) return;
    clear();
    backdrop.set(
      withTiming(0, { duration: authMotion.backdrop, ...functional }, (done) => {
        if (done) scheduleOnRN(setMounted, false);
      }),
    );
  }, [open, mounted, backdrop]);

  const finish = useCallback((r: BiometricResult) => {
    clear();
    faceIdPrompt.finish(r);
  }, []);

  const cancel = useCallback(() => {
    if (phase === 'scanning') finish({ success: false, error: 'cancelled' });
  }, [phase, finish]);

  const toPassword = () => finish({ success: false, error: phase === 'lockout' ? 'lockout' : 'not_recognised' });
  const retry = () => {
    flow.current = nextLoginStep(flow.current, { type: 'retry' });
    setPhase('scanning');
    startScanTimer();
  };

  // Android back: cancels a scan; otherwise the buttons decide.
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      cancel();
      return true;
    });
    return () => sub.remove();
  }, [open, cancel]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdrop.get() }));
  const dimStyle = useAnimatedStyle(() => ({ opacity: dim.get() }));
  const boxStyle = useAnimatedStyle(() => ({ transform: [{ scale: box.get() }] }));

  if (!mounted) return null;

  const failed = phase === 'failed' || phase === 'lockout';
  const caption = faceIdCaption(phase);

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.layer, backdropStyle]} pointerEvents={open ? 'auto' : 'none'} accessibilityViewIsModal>
      <Pressable
        style={[StyleSheet.absoluteFill, styles.backdrop]}
        onPress={cancel}
        accessible={phase === 'scanning'}
        accessibilityRole="button"
        accessibilityLabel={t('faceIdPrompt.cancel')}
      />
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: FAIL_DIM }, dimStyle]} pointerEvents="none" />
      <View style={styles.center} pointerEvents="none">
        <Animated.View style={shakeStyle}>
          <Animated.View style={[styles.hud, styles.hudInner, boxStyle]} accessible accessibilityLiveRegion="polite" accessibilityLabel={t('faceIdPrompt.a11yLabel', { caption })}>
            <FaceIdGlyph size={iconSize.faceIdLarge} color={failed ? FAIL_RED : HUD_TEXT} phase={failed ? 'failed' : phase} />
            <Text style={[styles.caption, failed && { color: FAIL_RED }]} numberOfLines={2}>
              {caption}
            </Text>
            <Text style={styles.simulated}>{t('faceIdPrompt.simulated')}</Text>
          </Animated.View>
        </Animated.View>
      </View>
      {failed ? (
        <View style={[styles.actions, { bottom: insets.bottom + HUD_ACTIONS_BOTTOM }]}>
          {phase === 'failed' ? (
            <Pressable onPress={retry} accessibilityRole="button" style={[styles.action, { backgroundColor: HUD_TEXT }]}>
              <Text style={[styles.actionText, { color: NAVY }]}>{t('faceIdPrompt.retry')}</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={toPassword} accessibilityRole="button" style={[styles.action, { backgroundColor: HUD_BUTTON_DARK }]}>
            <Text style={[styles.actionText, { color: HUD_TEXT }]}>{t('faceIdPrompt.usePassword')}</Text>
          </Pressable>
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  /** Above SheetHost's sheets and toasts regardless of sibling order. */
  layer: { zIndex: 1000, elevation: 1000 },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.25)' },
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  hud: { width: 170, height: 170, borderRadius: 30, backgroundColor: HUD_BG, overflow: 'hidden' },
  hudInner: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: space[2] },
  caption: { marginTop: space[3], fontFamily: fonts[600], fontSize: 14, lineHeight: 18, color: '#ffffff', opacity: 0.9, textAlign: 'center' },
  simulated: { marginTop: 2, fontFamily: fonts[500], fontSize: 11, lineHeight: 14, color: '#ffffff', opacity: 0.5 },
  actions: { position: 'absolute', left: space[6], right: space[6], gap: 10 },
  action: { minHeight: 56, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontFamily: fonts[700], fontSize: 17 },
});
