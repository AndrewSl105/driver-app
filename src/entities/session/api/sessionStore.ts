import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { readJson, writeJson } from '../../../shared/lib/storage/kv';
import { storageKeys } from '../../../shared/lib/storage/keys';
import { isSession } from '../model/guards';
import type { Session } from '../model/types';

const keys = storageKeys;

/** Per driver: how they signed in last and their (simulated) Face ID choice. */
export interface AccountPrefs {
  /** The phone or email last used to sign in, to pre-fill the form after a failed unlock. */
  identifier: string;
  /** The "Unlock with Face ID next time?" sheet was shown once: never ask again. */
  biometricOffered: boolean;
  biometricEnabled: boolean;
}

function parseAccount(v: unknown): AccountPrefs | null {
  if (typeof v !== 'object' || v === null) return null;
  const p = v as Partial<Record<keyof AccountPrefs, unknown>>;
  return {
    identifier: typeof p.identifier === 'string' ? p.identifier : '',
    biometricOffered: p.biometricOffered === true,
    biometricEnabled: p.biometricEnabled === true,
  };
}

// ---------------------------------------------------------------- session (holds the bearer token)

/**
 * iOS / Android: the keychain / keystore (expo-secure-store), readable only while the device is
 * unlocked and never restored onto another device. Web has no such store, so the session stays in
 * AsyncStorage (localStorage) there: acceptable for the demo, not for a production web build, which
 * should use an httpOnly cookie instead.
 */
const SECURE = Platform.OS !== 'web';
const SECURE_OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

function parseSession(raw: string | null): Session | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return isSession(v) ? v : null;
  } catch {
    return null;
  }
}

async function loadSession(): Promise<Session | null> {
  if (!SECURE) return parseSession(await AsyncStorage.getItem(keys.session).catch(() => null));
  const secure = parseSession(await SecureStore.getItemAsync(keys.secureSession, SECURE_OPTIONS).catch(() => null));
  if (secure) return secure;
  // One-time move for installs that still have the session in AsyncStorage (plain text on disk).
  const legacy = await AsyncStorage.getItem(keys.session).catch(() => null);
  if (legacy === null) return null;
  const session = parseSession(legacy);
  try {
    if (session) await SecureStore.setItemAsync(keys.secureSession, JSON.stringify(session), SECURE_OPTIONS);
  } catch {
    return session; // keychain refused: keep the old copy rather than sign the driver out
  }
  await AsyncStorage.removeItem(keys.session).catch(() => {});
  return session;
}

async function saveSession(s: Session): Promise<void> {
  if (!SECURE) return AsyncStorage.setItem(keys.session, JSON.stringify(s));
  await SecureStore.setItemAsync(keys.secureSession, JSON.stringify(s), SECURE_OPTIONS);
  await AsyncStorage.removeItem(keys.session).catch(() => {});
}

async function clearSession(): Promise<void> {
  // Both homes, always: a token must not outlive a sign-out because one of the two deletes failed first.
  const results = await Promise.allSettled([
    SECURE ? SecureStore.deleteItemAsync(keys.secureSession, SECURE_OPTIONS) : Promise.resolve(),
    AsyncStorage.removeItem(keys.session),
  ]);
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) throw (failed as PromiseRejectedResult).reason;
}

export const sessionStore = {
  loadSession,
  saveSession,
  clearSession,
  loadAccount: async (driverId: string) => parseAccount(await readJson<unknown>(keys.account(driverId))),
  saveAccount: (driverId: string, prefs: AccountPrefs) => writeJson(keys.account(driverId), prefs),
};
