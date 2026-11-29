import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { queryClient } from '../../../shared/api/queryClient';
import { sessionApi } from '../api/sessionApi';
import { setSimulateOffline } from '../../../shared/api/debugSwitches';
import { classify, HttpError, retryAfterSec, toastLine, userMessage } from '../../../shared/api/errors';
import { sessionStore, type AccountPrefs } from '../api/sessionStore';
import { isSessionRejected } from './sessionCheck';
import type { Session } from './types';

/**
 * Why a password login failed: the screen highlights the password field only for `credentials`, and
 * swaps the form for the "Too many attempts" screen on `rate_limited`. The message comes from userMessage.
 */
export class LoginError extends Error {
  constructor(
    message: string,
    readonly kind: 'credentials' | 'network' | 'rate_limited' | 'other',
    /** rate_limited: seconds until sign-in is allowed again. */
    readonly retryAfterSec: number | null = null,
  ) {
    super(message);
  }
}

/** On the login route a 401 means "wrong password", not "session expired". */
export function loginError(err: unknown): LoginError {
  const kind = classify(err);
  const code = err instanceof HttpError ? err.body.error : undefined;
  if (kind === 'unauthorized' || kind === 'validation' || code === 'invalid_credentials') {
    return new LoginError(userMessage('validation', { what: 'sign-in' }).title, 'credentials');
  }
  if (kind === 'rate_limited') {
    return new LoginError(userMessage('rate_limited', { what: 'sign-in' }).title, 'rate_limited', retryAfterSec(err) ?? 300);
  }
  if (kind === 'offline') return new LoginError(toastLine(userMessage('offline', { what: 'sign-in' })), 'network');
  return new LoginError(toastLine(userMessage(kind === 'server' ? 'server' : 'unknown', { what: 'sign-in' })), 'other');
}

/** Shown once by the signed-in tree right after it mounts (its SheetHost is a fresh one). */
export type PostLogin = 'password' | 'unlocked' | null;

/**
 * SERVER STATE (useAuth): the session the server issued, and the account prefs saved with it.
 * The session is a credential, so it lives in the keychain (sessionStore), never in the query cache.
 */
interface AuthValue {
  /** undefined while the stored session is being read */
  session: Session | null | undefined;
  /** The signed-in (or locked) driver's prefs. */
  account: AccountPrefs | null;
  /** Checks the credentials with the server. Doesn't sign in yet, so the button can show "✓ Signed in" first. */
  authenticate: (identifier: string, password: string) => Promise<Session>;
  signIn: (session: Session, identifier: string) => Promise<void>;
  logout: () => Promise<void>;
  /** "Not {name}? Switch account": clears the session and this driver's Face ID unlock. */
  switchAccount: () => Promise<void>;
  setBiometricEnabled: (on: boolean) => Promise<void>;
  markBiometricOffered: () => Promise<void>;
}

/** CLIENT STATE (useAuthFlow): where the driver is in the sign-in flow. Memory only, never sent anywhere. */
interface AuthFlowState {
  /**
   * A saved session exists but the app is "locked": the driver must unlock (simulated Face ID) or
   * type the password again. The assignments tree is not mounted while locked.
   */
  locked: boolean;
  postLogin: PostLogin;
  /**
   * The server stopped accepting the token (401). The signed-in tree stays mounted under a blocking
   * "Please sign in again" sheet; sync pauses; the outbox stays on disk, per driver, and flushes after sign-in.
   */
  sessionExpired: boolean;
  /** Face ID was used to renew this expired session once: if it failed, only the password is offered. */
  renewTried: boolean;
  /** Login screen: skip Welcome back (Face ID) and show the password form. */
  passwordOnly: boolean;
}

interface AuthFlowValue extends AuthFlowState {
  /** Debug "Lock app (simulate relaunch)": back to Welcome back without killing the app. */
  lock: () => void;
  /** After a successful (simulated) Face ID scan. */
  unlock: () => void;
  consumePostLogin: () => void;
  expireSession: () => void;
  /** After a (simulated) Face ID scan: try the saved session again. */
  resumeSession: () => void;
  /** "Sign in" on the expired sheet: the password form, identifier filled in. */
  reauthenticate: () => void;
  /** A sync succeeded: a Face ID renewal worked, so Face ID may be offered again next time. */
  confirmSession: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);
const AuthFlowContext = createContext<AuthFlowValue | null>(null);

const blankAccount = (identifier = ''): AccountPrefs => ({ identifier, biometricOffered: false, biometricEnabled: false });
const signedOutFlow: AuthFlowState = { locked: false, postLogin: null, sessionExpired: false, renewTried: false, passwordOnly: false };

export function AuthProvider({ children }: { children: ReactNode }) {
  // Server state: the session and its prefs.
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [account, setAccount] = useState<AccountPrefs | null>(null);
  // Client state: the sign-in flow. Plain React state, not an external store, so a flag change and
  // the session change that goes with it (logout, sign-in) commit in the same render: the signed-in
  // tree must never mount for a session that is on its way out.
  const [flow, setFlowState] = useState<AuthFlowState>(signedOutFlow);
  const setFlow = useCallback((patch: Partial<AuthFlowState>) => setFlowState((f) => ({ ...f, ...patch })), []);

  const accountRef = useRef(account);
  const sessionRef = useRef(session);
  useEffect(() => {
    accountRef.current = account;
    sessionRef.current = session;
  });

  useEffect(() => {
    // Session and prefs land in the same render, so a Face ID user never sees one frame of the list.
    (async () => {
      const s = await sessionStore.loadSession();
      const prefs = s ? await sessionStore.loadAccount(s.driver.id) : null;
      const faceId = !!s && !!prefs?.biometricEnabled;
      // Face ID only unlocks a session the server still accepts. A rejected token goes straight to the
      // password (identifier filled in), so the driver identifies once, not Face ID and then the password.
      const rejected = s && faceId ? await isSessionRejected(() => sessionApi.check(s.token)) : false;
      setAccount(prefs);
      setFlow({ locked: faceId, passwordOnly: rejected });
      setSession(s);
    })();
  }, [setFlow]);

  const updateAccount = useCallback(async (patch: Partial<AccountPrefs>) => {
    const s = sessionRef.current;
    if (!s) return;
    const next = { ...(accountRef.current ?? blankAccount()), ...patch };
    accountRef.current = next;
    setAccount(next);
    await sessionStore.saveAccount(s.driver.id, next).catch(() => {});
  }, []);

  const authenticate = useCallback(async (identifier: string, password: string) => {
    try {
      return await sessionApi.login(identifier, password);
    } catch (err) {
      throw loginError(err);
    }
  }, []);

  const signIn = useCallback(
    async (s: Session, identifier: string) => {
      const prev = await sessionStore.loadAccount(s.driver.id);
      const prefs = { ...(prev ?? blankAccount()), identifier };
      await Promise.all([sessionStore.saveSession(s), sessionStore.saveAccount(s.driver.id, prefs)]);
      setAccount(prefs);
      setFlow({ ...signedOutFlow, postLogin: 'password' });
      setSession(s);
    },
    [setFlow],
  );

  const logout = useCallback(async () => {
    setSimulateOffline(false); // otherwise the debug switch would make logging back in impossible
    // End the session on the server too, so a copied token stops working. Best effort and not awaited:
    // signing out must work offline.
    const token = sessionRef.current?.token;
    if (token) sessionApi.logout(token).catch(() => {});
    // If the delete fails the driver is still signed out here; the next start retries nothing, so say so in the log.
    await sessionStore.clearSession().catch((err) => console.warn('[auth] could not remove the saved session', err));
    setFlow({ locked: false, sessionExpired: false, renewTried: false, passwordOnly: false });
    setAccount(null);
    // Server data cached in memory belongs to the driver who just left (their copy stays on disk).
    queryClient.clear();
    setSession(null);
  }, [setFlow]);

  const lock = useCallback(async () => {
    const s = sessionRef.current;
    if (!s) return;
    setSimulateOffline(false);
    // Same check as a real relaunch: no Face ID for a session the server has already ended.
    const rejected = await isSessionRejected(() => sessionApi.check(s.token));
    if (sessionRef.current !== s) return;
    setFlow({ postLogin: null, passwordOnly: rejected, locked: true });
  }, [setFlow]);

  const unlock = useCallback(() => setFlow({ postLogin: 'unlocked', locked: false, passwordOnly: false }), [setFlow]);

  const expireSession = useCallback(() => {
    if (!sessionRef.current) return;
    setFlow({ sessionExpired: true });
  }, [setFlow]);

  const resumeSession = useCallback(() => setFlow({ renewTried: true, sessionExpired: false }), [setFlow]);

  const confirmSession = useCallback(() => setFlow({ renewTried: false }), [setFlow]);

  // Back to the login route with the identifier filled in. The cached schedule and the outbox stay
  // on disk under this driver's id; signIn() remounts the signed-in tree, which hydrates and flushes them.
  const reauthenticate = useCallback(() => {
    if (!sessionRef.current) return;
    setSimulateOffline(false);
    setFlow({ postLogin: null, passwordOnly: true, locked: true });
  }, [setFlow]);

  const switchAccount = useCallback(async () => {
    await updateAccount({ biometricEnabled: false });
    await logout();
  }, [updateAccount, logout]);

  const setBiometricEnabled = useCallback((on: boolean) => updateAccount({ biometricEnabled: on, biometricOffered: true }), [updateAccount]);
  const markBiometricOffered = useCallback(() => updateAccount({ biometricOffered: true }), [updateAccount]);
  const consumePostLogin = useCallback(() => setFlow({ postLogin: null }), [setFlow]);

  const value = useMemo<AuthValue>(
    () => ({ session, account, authenticate, signIn, logout, switchAccount, setBiometricEnabled, markBiometricOffered }),
    [session, account, authenticate, signIn, logout, switchAccount, setBiometricEnabled, markBiometricOffered],
  );
  const flowValue = useMemo<AuthFlowValue>(
    () => ({ ...flow, lock, unlock, consumePostLogin, expireSession, resumeSession, reauthenticate, confirmSession }),
    [flow, lock, unlock, consumePostLogin, expireSession, resumeSession, reauthenticate, confirmSession],
  );
  return (
    <AuthContext.Provider value={value}>
      <AuthFlowContext.Provider value={flowValue}>{children}</AuthFlowContext.Provider>
    </AuthContext.Provider>
  );
}

/** Server state: the session and the account prefs saved with it. */
export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** Client state: where the driver is in the sign-in flow (locked, expired sheet, post-login prompts). */
export function useAuthFlow(): AuthFlowValue {
  const ctx = useContext(AuthFlowContext);
  if (!ctx) throw new Error('useAuthFlow must be used inside AuthProvider');
  return ctx;
}
