import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { biometrics } from '../../../shared/lib/biometrics';
import { DISPATCH_FALLBACK_PHONE } from '../../../shared/config/env';
import { userMessage } from '../../../shared/api/errors';
import { validateIdentifier } from '../../../shared/lib/identifier';
import { formatPhone } from '../../../shared/lib/phone';
import { actionCopy, callDispatchLabel, emptyCopy, formatMmSs, tryAgainIn } from '../../../shared/lib/copy';
import { LoginError, useAuth } from '../../../entities/session';
import { dialDispatch } from '../../../shared/ui/CallRow';
import { GhostButton } from '../../../shared/ui/components';
import { haptics } from '../../../shared/lib/haptics';
import { FaceIdGlyph } from '../../../shared/ui/icons/FaceIdGlyph';
import { useToast } from '../../../shared/ui/SheetHost';
import { ErrorScreen, useCountdownAnnouncements, useSecondsLeft } from '../../../shared/ui/states';
import { authMotion, cardChrome, easing, fonts, motion, radius, space, useTheme } from '../../../shared/ui/theme';
import { useShake } from '../../../shared/ui/useShake';
import { DEMO_ACCOUNT, iconSize, pressScale } from '../lib/constants';
import { announceLock, faceIdTint, greeting, lockedUntil as lockEnd } from '../lib/helpers';
import { LoginShell } from './LoginShell';
import { t } from '../i18n';

const DISPATCH_RESET = t('password.dispatchReset', { phone: formatPhone(DISPATCH_FALLBACK_PHONE) });

/** The card grows or shrinks when the inline error line comes and goes. */
const cardLayout = LinearTransition.duration(authMotion.cardResize);

type SubmitPhase = 'idle' | 'busy' | 'done';

/** Phone/email and password, the demo shortcuts, and the 'Too many attempts' pause. */
export function PasswordForm({
  identifier,
  onIdentifier,
  autoFocusPassword,
}: {
  identifier: string;
  onIdentifier: (v: string) => void;
  autoFocusPassword: boolean;
}) {
  const { authenticate, signIn } = useAuth();
  const { colors, scheme } = useTheme();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [reveal, setReveal] = useState(false);
  const [error, setError] = useState<{ text: string; field: 'id' | 'pw' | null } | null>(null);
  const [phase, setPhase] = useState<SubmitPhase>('idle');
  const [focused, setFocused] = useState<'id' | 'pw' | null>(null);
  /** Too many attempts: sign-in is paused until then (epoch ms). */
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  /** The Face ID prompt is open: a second tap must not start another sign-in. */
  const faceBusy = useRef(false);
  const { shake, style: shakeStyle } = useShake();

  // After "Use password" / a lockout: identifier filled, cursor in the password field.
  useEffect(() => {
    if (!autoFocusPassword) return;
    const t = setTimeout(() => passwordRef.current?.focus(), authMotion.focusPassword);
    return () => clearTimeout(t);
  }, [autoFocusPassword]);

  const fail = (text: string, field: 'id' | 'pw' | null) => {
    setError({ text, field });
    haptics.loginFailed();
    shake();
  };

  const submit = async () => {
    if (phase !== 'idle') return;
    const id = identifier.trim();
    const idProblem = validateIdentifier(id);
    if (idProblem) return fail(idProblem, 'id');
    if (!password) return fail(t('password.enterPassword'), 'pw');
    await signInWith(id, password);
  };

  /** The request and the "✓ Signed in" hand-off, shared by the password and the Face ID demo paths. */
  const signInWith = async (id: string, pw: string) => {
    setError(null);
    setPhase('busy');
    try {
      const s = await authenticate(id, pw);
      setPhase('done');
      haptics.slideConfirmed();
      await new Promise((r) => setTimeout(r, authMotion.signedInHold));
      // The protected stack switches as soon as the session is set; AuthPrompts then decides on the offer.
      await signIn(s, id);
    } catch (e) {
      setPhase('idle');
      const err = e instanceof LoginError ? e : new LoginError(userMessage('unknown', { what: 'sign-in' }).title, 'other');
      if (err.kind === 'rate_limited') {
        setError(null);
        setPassword('');
        haptics.loginFailed();
        setLockedUntil(lockEnd(err.retryAfterSec));
        return;
      }
      fail(err.message, err.kind === 'credentials' ? 'pw' : null);
    }
  };

  /**
   * Demo: the simulated Face ID prompt, then a normal sign-in to the demo account (a fresh session,
   * so it also works when the saved one has expired). A miss falls back to the password field.
   */
  const faceSignIn = async () => {
    if (phase !== 'idle' || faceBusy.current) return;
    faceBusy.current = true;
    setError(null);
    try {
      const r = await biometrics.authenticate();
      if (r.success) {
        onIdentifier(DEMO_ACCOUNT.identifier);
        setPassword('');
        await signInWith(DEMO_ACCOUNT.identifier, DEMO_ACCOUNT.password);
      } else if (r.error !== 'cancelled') {
        fail(t('password.faceIdMissed'), 'pw');
        passwordRef.current?.focus();
      }
    } finally {
      faceBusy.current = false;
    }
  };

  const fillDemo = () => {
    onIdentifier(DEMO_ACCOUNT.identifier);
    setPassword(DEMO_ACCOUNT.password);
    setError(null);
  };

  if (lockedUntil !== null) return <LoginPaused until={lockedUntil} onDone={() => setLockedUntil(null)} />;

  const border = (which: 'id' | 'pw') =>
    error?.field === which ? colors.danger : focused === which ? colors.brand : colors.line;
  const input = (which: 'id' | 'pw') => [
    styles.input,
    { backgroundColor: colors.surface, color: colors.ink, borderColor: border(which) },
    which === 'pw' && styles.inputWithEye,
  ];

  return (
    <LoginShell
      title={greeting()}
      sub={t('password.sub')}
      actions={
        <>
          <LoginButton phase={phase} onPress={submit} brand={colors.brand} success={colors.success} />
          <GhostButton label={t('password.useDemo')} onPress={fillDemo} accessibilityHint={t('password.useDemoHint')} />
          <Text style={[styles.hint, { color: colors.inkMuted }]}>
            {t('password.demoLine', DEMO_ACCOUNT)}
          </Text>
        </>
      }
    >
      <Animated.View style={shakeStyle}>
        <Animated.View layout={cardLayout} style={[styles.card, { backgroundColor: colors.surface }, cardChrome(colors, scheme)]}>
          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.inkMuted }]} nativeID="id-label">
              {t('password.idLabel')}
            </Text>
            <TextInput
              value={identifier}
              onChangeText={(v) => {
                onIdentifier(v);
                if (error?.field === 'id') setError(null);
              }}
              onFocus={() => setFocused('id')}
              onBlur={() => setFocused(null)}
              placeholder={t('password.idPlaceholder')}
              placeholderTextColor={colors.inkMuted}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              textContentType="username"
              keyboardType="email-address"
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => passwordRef.current?.focus()}
              style={input('id')}
              accessibilityLabel={t('password.idA11yLabel')}
              accessibilityLabelledBy="id-label"
            />
          </View>

          <View style={[styles.field, { marginTop: space[4] }]}>
            <View style={styles.labelRow}>
              <Text style={[styles.label, { color: colors.inkMuted }]} nativeID="pw-label">
                {t('password.pwLabel')}
              </Text>
              <Pressable
                onPress={() => toast({ text: DISPATCH_RESET })}
                style={styles.forgot}
                accessibilityRole="button"
                accessibilityHint={t('password.forgotHint')}
              >
                <Text style={[styles.forgotText, { color: colors.accentSky }]}>{t('password.forgot')}</Text>
              </Pressable>
            </View>
            <View>
              <TextInput
                ref={passwordRef}
                value={password}
                onChangeText={(v) => {
                  setPassword(v);
                  if (error?.field === 'pw') setError(null);
                }}
                onFocus={() => setFocused('pw')}
                onBlur={() => setFocused(null)}
                placeholder={t('password.pwPlaceholder')}
                placeholderTextColor={colors.inkMuted}
                secureTextEntry={!reveal}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="current-password"
                textContentType="password"
                returnKeyType="go"
                onSubmitEditing={submit}
                style={input('pw')}
                accessibilityLabel={t('password.pwLabel')}
                accessibilityLabelledBy="pw-label"
              />
              <Pressable
                onPress={() => setReveal((r) => !r)}
                style={styles.eye}
                accessibilityRole="button"
                accessibilityLabel={reveal ? t('password.hide') : t('password.show')}
                hitSlop={4}
              >
                <EyeIcon color={colors.inkMuted} off={reveal} />
              </Pressable>
            </View>
          </View>

          {/* Not rendered when empty: no reserved blank row at the bottom of the card. */}
          {error ? (
            <Animated.View entering={FadeIn.duration(authMotion.errorIn)} exiting={FadeOut.duration(authMotion.errorOut)} style={styles.errorBox}>
              <Text style={[styles.error, { color: colors.danger }]} accessibilityRole="alert" accessibilityLiveRegion="assertive">
                {error.text}
              </Text>
            </Animated.View>
          ) : null}
        </Animated.View>
      </Animated.View>

      <Pressable
        onPress={faceSignIn}
        disabled={phase !== 'idle'}
        style={styles.faceBtn}
        accessibilityRole="button"
        accessibilityLabel={t('password.faceIdButton')}
        accessibilityHint={t('password.faceIdButtonHint')}
        accessibilityState={{ disabled: phase !== 'idle' }}
      >
        {({ pressed }) => (
          <>
            <View
              style={[
                styles.faceTile,
                { backgroundColor: colors.surface, borderColor: colors.line },
                pressed && { transform: [{ scale: pressScale.tile }] },
              ]}
            >
              <FaceIdGlyph size={iconSize.faceIdButton} color={faceIdTint(scheme, colors.brand)} />
            </View>
            <Text style={[styles.faceLabel, { color: colors.ink }]}>{t('password.faceIdButton')}</Text>
          </>
        )}
      </Pressable>
    </LoginShell>
  );
}

/**
 * Too many attempts: the form is replaced by a full-screen error with a live countdown. The ticking
 * text is not a live region; screen readers hear the start and the end only.
 */
function LoginPaused({ until, onDone }: { until: number; onDone: () => void }) {
  const left = useSecondsLeft(until) ?? 0;
  const m = userMessage('rate_limited', { what: 'sign-in', lockFor: formatMmSs(left) });
  useCountdownAnnouncements(until, left, announceLock, emptyCopy.signInAgainAvailable);
  return (
    <LoginShell title={greeting()} sub={t('password.sub')} actions={null}>
      <ErrorScreen
        icon="lock"
        tone="danger"
        title={m.title}
        body={m.body}
        primary={{ label: callDispatchLabel(formatPhone(DISPATCH_FALLBACK_PHONE)), onPress: () => dialDispatch(DISPATCH_FALLBACK_PHONE) }}
        secondary={{ label: left > 0 ? tryAgainIn(left) : actionCopy.tryAgain, onPress: onDone, disabled: left > 0 }}
      />
    </LoginShell>
  );
}

/** 64 px primary: "Log in" → spinner → green "✓ Signed in". */
function LoginButton({ phase, onPress, brand, success }: { phase: SubmitPhase; onPress: () => void; brand: string; success: string }) {
  const scale = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const label = phase === 'done' ? t('password.signedIn') : t('password.logIn');
  return (
    <Pressable
      onPress={onPress}
      disabled={phase !== 'idle'}
      onPressIn={() => scale.set(withTiming(pressScale.primary, { duration: motion.tap, easing: easing.out }))}
      onPressOut={() => scale.set(withTiming(1, { duration: motion.tap, easing: easing.out }))}
      accessibilityRole="button"
      accessibilityLabel={phase === 'busy' ? t('password.signingIn') : label}
      accessibilityState={{ busy: phase === 'busy', disabled: phase !== 'idle' }}
    >
      <Animated.View style={[styles.primary, { backgroundColor: phase === 'done' ? success : brand }, pressStyle]}>
        {phase === 'busy' ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.primaryText}>{label}</Text>}
      </Animated.View>
    </Pressable>
  );
}

function EyeIcon({ color, off }: { color: string; off: boolean }) {
  return (
    <Svg width={iconSize.passwordEye} height={iconSize.passwordEye} viewBox="0 0 24 24">
      <Path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
      <Circle cx={12} cy={12} r={3} fill="none" stroke={color} strokeWidth={2} />
      {off ? <Path d="M4 4l16 16" stroke={color} strokeWidth={2} strokeLinecap="round" /> : null}
    </Svg>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 24, padding: 20 },
  field: { gap: 6 },
  label: { fontFamily: fonts[700], fontSize: 14, lineHeight: 18 },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  input: {
    minHeight: 58,
    borderRadius: radius.md,
    borderWidth: 1.5,
    paddingHorizontal: space[4],
    fontFamily: fonts[500],
    fontSize: 18,
  },
  inputWithEye: { paddingRight: 56 },
  eye: { position: 'absolute', right: 7, top: 7, width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  errorBox: { marginTop: 10 },
  error: { fontFamily: fonts[600], fontSize: 15, lineHeight: 20 },
  // 44 px touch target; the negative margins keep the row as tall as the 18 px label.
  forgot: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[2], marginVertical: -13, marginRight: -space[2] },
  forgotText: { fontFamily: fonts[700], fontSize: 14, lineHeight: 18 },
  faceBtn: { alignSelf: 'center', alignItems: 'center', gap: space[2], marginTop: space[6], minWidth: 160, paddingVertical: space[1] },
  faceTile: { width: 64, height: 64, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  faceLabel: { fontFamily: fonts[700], fontSize: 15, lineHeight: 20 },
  primary: { minHeight: 64, borderRadius: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space[4] },
  primaryText: { fontFamily: fonts[700], fontSize: 19, color: '#ffffff' },
  hint: { textAlign: 'center', fontFamily: fonts[500], fontSize: 13, lineHeight: 18, marginTop: space[2] },
});
