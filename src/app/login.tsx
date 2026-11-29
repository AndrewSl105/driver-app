import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { biometrics } from '../auth/biometrics';
import { initialLoginState, nextLoginStep, type LoginInput, type LoginState } from '../auth/loginFlow';
import { DISPATCH_FALLBACK_PHONE } from '../data/config';
import { userMessage } from '../data/errors';
import { validateIdentifier } from '../domain/identifier';
import { formatPhone } from '../domain/phone';
import { actionCopy, callDispatchLabel, emptyCopy, formatMmSs, tryAgainIn } from '../domain/stateCopy';
import { LoginError, useAuth } from '../state/AuthContext';
import { dialDispatch } from '../ui/CallRow';
import { Card, GhostButton, Txt } from '../ui/components';
import { ErrorScreen, RouteErrorBoundary, useCountdownAnnouncements, useSecondsLeft } from '../ui/states';
import { haptics } from '../ui/haptics';
import { BusMark } from '../ui/icons/BusMark';
import { FaceIdGlyph } from '../ui/icons/FaceIdGlyph';
import { useToast } from '../ui/SheetHost';
import { authMotion, cardChrome, easing, fonts, PANEL_OVERLAP, radius, space, useTheme } from '../ui/theme';
import { useShake } from '../ui/useShake';

const DEMO = { identifier: 'driver@49x.test', password: 'shuttle123' };
const DISPATCH_RESET = `Ask dispatch to reset it: ${formatPhone(DISPATCH_FALLBACK_PHONE)}`;

export { RouteErrorBoundary as ErrorBoundary };

/** The card grows or shrinks when the inline error line comes and goes. */
const cardLayout = LinearTransition.duration(200);

function greeting(d = new Date()): string {
  const h = d.getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?';
}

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

// ---------------------------------------------------------------- shared chrome

/**
 * The mark, a big greeting and one line under it. No fixed height: it hugs its content on an 8 px
 * rhythm (safe area + 8 · logo row 40 · 32 · title 38 · 8 · subtitle 22 · 32 visible + panel overlap).
 */
function LoginHeader({ title, sub, compact }: { title: string; sub: string; compact?: boolean }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { backgroundColor: colors.headerBg, paddingTop: insets.top + space[2] }]}>
      <View style={styles.markRow} accessible accessibilityLabel="Rukh for drivers">
        <View style={styles.markTile}>
          <BusMark size={30} />
        </View>
        <Text style={[styles.markText, { color: colors.onHeader }]}>Rukh · for drivers</Text>
      </View>
      <Text style={[styles.greeting, compact && styles.greetingCompact, { color: colors.onHeader }]} accessibilityRole="header">
        {title}
      </Text>
      {compact ? null : <Text style={[styles.headerSub, { color: colors.onHeader }]}>{sub}</Text>}
    </View>
  );
}

/**
 * Header + rounded panel. The form scrolls; the actions are a fixed block under it, so the
 * KeyboardAvoidingView lifts them straight above the keyboard and they sit in the thumb zone.
 */
function LoginShell({ title, sub, children, actions }: { title: string; sub: string; children: ReactNode; actions: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboard(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return (
    <View style={{ flex: 1, backgroundColor: colors.headerBg }}>
      <LoginHeader title={title} sub={sub} compact={keyboard} />
      <KeyboardAvoidingView style={[styles.panel, { backgroundColor: colors.bg }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bounces={false}>
          {children}
        </ScrollView>
        <View style={[styles.actions, { paddingBottom: keyboard ? space[3] : insets.bottom + space[4] }]}>{actions}</View>
      </KeyboardAvoidingView>
    </View>
  );
}

// ---------------------------------------------------------------- password form

type SubmitPhase = 'idle' | 'busy' | 'done';

function PasswordForm({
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
    const t = setTimeout(() => passwordRef.current?.focus(), 400);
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
    if (!password) return fail('Enter your password.', 'pw');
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
        setLockedUntil(Date.now() + (err.retryAfterSec ?? 300) * 1000);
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
        onIdentifier(DEMO.identifier);
        setPassword('');
        await signInWith(DEMO.identifier, DEMO.password);
      } else if (r.error !== 'cancelled') {
        fail('Face ID didn’t recognise you. Enter your password.', 'pw');
        passwordRef.current?.focus();
      }
    } finally {
      faceBusy.current = false;
    }
  };

  const fillDemo = () => {
    onIdentifier(DEMO.identifier);
    setPassword(DEMO.password);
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
      sub="Sign in to see today's jobs."
      actions={
        <>
          <LoginButton phase={phase} onPress={submit} brand={colors.brand} success={colors.success} />
          <GhostButton label="Use demo account" onPress={fillDemo} accessibilityHint="Fills in the demo phone/email and password" />
          <Text style={[styles.hint, { color: colors.inkMuted }]}>
            Demo: {DEMO.identifier} · {DEMO.password}
          </Text>
        </>
      }
    >
      <Animated.View style={shakeStyle}>
        <Animated.View layout={cardLayout} style={[styles.card, { backgroundColor: colors.surface }, cardChrome(colors, scheme)]}>
          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.inkMuted }]} nativeID="id-label">
              Phone or email
            </Text>
            <TextInput
              value={identifier}
              onChangeText={(v) => {
                onIdentifier(v);
                if (error?.field === 'id') setError(null);
              }}
              onFocus={() => setFocused('id')}
              onBlur={() => setFocused(null)}
              placeholder="+49 151 … or name@company.com"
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
              accessibilityLabel="Phone number or email"
              accessibilityLabelledBy="id-label"
            />
          </View>

          <View style={[styles.field, { marginTop: space[4] }]}>
            <View style={styles.labelRow}>
              <Text style={[styles.label, { color: colors.inkMuted }]} nativeID="pw-label">
                Password
              </Text>
              <Pressable
                onPress={() => toast({ text: DISPATCH_RESET })}
                style={styles.forgot}
                accessibilityRole="button"
                accessibilityHint="Shows who can reset your password"
              >
                <Text style={[styles.forgotText, { color: colors.accentSky }]}>Forgot password?</Text>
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
                placeholder="Password"
                placeholderTextColor={colors.inkMuted}
                secureTextEntry={!reveal}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="current-password"
                textContentType="password"
                returnKeyType="go"
                onSubmitEditing={submit}
                style={input('pw')}
                accessibilityLabel="Password"
                accessibilityLabelledBy="pw-label"
              />
              <Pressable
                onPress={() => setReveal((r) => !r)}
                style={styles.eye}
                accessibilityRole="button"
                accessibilityLabel={reveal ? 'Hide password' : 'Show password'}
                hitSlop={4}
              >
                <EyeIcon color={colors.inkMuted} off={reveal} />
              </Pressable>
            </View>
          </View>

          {/* Not rendered when empty: no reserved blank row at the bottom of the card. */}
          {error ? (
            <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(120)} style={styles.errorBox}>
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
        accessibilityLabel="Sign in with Face ID"
        accessibilityHint="Demo: scans your face, then signs in to the demo account"
        accessibilityState={{ disabled: phase !== 'idle' }}
      >
        {({ pressed }) => (
          <>
            <View
              style={[
                styles.faceTile,
                { backgroundColor: colors.surface, borderColor: colors.line },
                pressed && { transform: [{ scale: 0.96 }] },
              ]}
            >
              <FaceIdGlyph size={36} color={scheme === 'night' ? '#7b93ff' : colors.brand} />
            </View>
            <Text style={[styles.faceLabel, { color: colors.ink }]}>Sign in with Face ID</Text>
          </>
        )}
      </Pressable>
    </LoginShell>
  );
}

const announceLock = (sec: number) => {
  const m = userMessage('rate_limited', { what: 'sign-in', lockFor: formatMmSs(sec) });
  return `${m.title}. ${m.body}`;
};

/**
 * Too many attempts: the form is replaced by a full-screen error with a live countdown. The ticking
 * text is not a live region; screen readers hear the start and the end only.
 */
function LoginPaused({ until, onDone }: { until: number; onDone: () => void }) {
  const left = useSecondsLeft(until) ?? 0;
  const m = userMessage('rate_limited', { what: 'sign-in', lockFor: formatMmSs(left) });
  useCountdownAnnouncements(until, left, announceLock, emptyCopy.signInAgainAvailable);
  return (
    <LoginShell title={greeting()} sub="Sign in to see today's jobs." actions={null}>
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
  const label = phase === 'done' ? '✓ Signed in' : 'Log in';
  return (
    <Pressable
      onPress={onPress}
      disabled={phase !== 'idle'}
      onPressIn={() => scale.set(withTiming(0.97, { duration: 120, easing: easing.out }))}
      onPressOut={() => scale.set(withTiming(1, { duration: 120, easing: easing.out }))}
      accessibilityRole="button"
      accessibilityLabel={phase === 'busy' ? 'Signing in' : label}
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
    <Svg width={22} height={22} viewBox="0 0 24 24">
      <Path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
      <Circle cx={12} cy={12} r={3} fill="none" stroke={color} strokeWidth={2} />
      {off ? <Path d="M4 4l16 16" stroke={color} strokeWidth={2} strokeLinecap="round" /> : null}
    </Svg>
  );
}

// ---------------------------------------------------------------- welcome back

function WelcomeBack({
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

  const glyphColor = scheme === 'night' ? '#7b93ff' : colors.brand;
  const first = name.split(/\s+/)[0] || name;

  return (
    <LoginShell
      title="Welcome back"
      sub="Your shift data is waiting."
      actions={
        <>
          <GhostButton label="Use password instead" onPress={onUsePassword} />
          <GhostButton label={`Not ${first}? Switch account`} onPress={onSwitch} color={colors.inkMuted} />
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

      <Pressable onPress={onUnlock} style={styles.bio} accessibilityRole="button" accessibilityLabel="Unlock with Face ID">
        {({ pressed }) => (
          <>
            <View
              style={[
                styles.bioTile,
                { backgroundColor: colors.surface, borderColor: colors.line },
                pressed && { transform: [{ scale: 0.96 }] },
              ]}
            >
              <FaceIdGlyph size={64} color={glyphColor} />
            </View>
            <Text style={[styles.bioLabel, { color: colors.ink }]}>Unlock with Face ID</Text>
          </>
        )}
      </Pressable>
    </LoginShell>
  );
}

const styles = StyleSheet.create({
  // 8 px rhythm; paddingBottom is 32 visible + the panel overlap (62).
  header: { paddingHorizontal: space[6], paddingBottom: space[8] + PANEL_OVERLAP },
  markRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], opacity: 0.92 },
  markTile: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center' },
  markText: { fontFamily: fonts[700], fontSize: 15 },
  greeting: { fontFamily: fonts[800], fontSize: 34, lineHeight: 38, letterSpacing: -0.8, marginTop: space[8], marginBottom: space[2] },
  greetingCompact: { fontSize: 26, lineHeight: 30, marginTop: space[4], marginBottom: 0 },
  headerSub: { fontFamily: fonts[500], fontSize: 16, lineHeight: 22, opacity: 0.8 },
  panel: {
    flex: 1,
    marginTop: -PANEL_OVERLAP,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    overflow: 'hidden',
  },
  scroll: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: space[4], paddingTop: 22, paddingBottom: space[4], maxWidth: 520, width: '100%', alignSelf: 'center' },
  actions: { paddingHorizontal: space[4], paddingTop: space[2], maxWidth: 520, width: '100%', alignSelf: 'center' },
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
  who: { alignItems: 'center', paddingVertical: space[6] },
  avatar: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: space[3] },
  avatarText: { fontFamily: fonts[800], fontSize: 26, color: '#ffffff' },
  whoName: { fontFamily: fonts[800], fontSize: 24, lineHeight: 28, textAlign: 'center' },
  whoId: { fontFamily: fonts[600], marginTop: space[1], textAlign: 'center' },
  bio: { alignSelf: 'center', alignItems: 'center', gap: space[3], marginTop: 26, minWidth: 160 },
  bioTile: { width: 104, height: 104, borderRadius: 30, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  bioLabel: { fontFamily: fonts[700], fontSize: 17 },
});
