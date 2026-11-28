import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Assignment, PendingOp, Session } from '../domain/types';

/**
 * Versioned keys: bump SCHEMA if the stored shape changes, old data is then ignored
 * instead of crashing the app on startup.
 */
const SCHEMA = 'v1';
const keys = {
  session: `driver-app/${SCHEMA}/session`,
  // Per driver, so a pending update is never sent under another driver's account,
  // and a driver who logs out with unsynced updates gets them back on the next login.
  assignments: (driverId: string) => `driver-app/${SCHEMA}/${driverId}/assignments`,
  theme: `driver-app/${SCHEMA}/theme`,
  speakReplies: `driver-app/${SCHEMA}/voice-speak-replies`,
  account: (driverId: string) => `driver-app/${SCHEMA}/${driverId}/account`,
};

/** Per driver: how they signed in last and their (simulated) Face ID choice. */
export interface AccountPrefs {
  /** The phone or email last used to sign in, to pre-fill the form after a failed unlock. */
  identifier: string;
  /** The "Unlock with Face ID next time?" sheet was shown once: never ask again. */
  biometricOffered: boolean;
  biometricEnabled: boolean;
}

type ThemePreference = 'auto' | 'day' | 'night';

export interface AssignmentsSnapshot {
  server: Assignment[];
  outbox: PendingOp[];
  lastSyncedAt: string | null;
}

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null; // corrupt or unreadable: behave like a fresh install
  }
}

export const storage = {
  loadSession: () => readJson<Session>(keys.session),
  saveSession: (s: Session) => AsyncStorage.setItem(keys.session, JSON.stringify(s)),
  clearSession: () => AsyncStorage.removeItem(keys.session),

  loadAssignments: (driverId: string) => readJson<AssignmentsSnapshot>(keys.assignments(driverId)),
  saveAssignments: (driverId: string, snap: AssignmentsSnapshot) =>
    AsyncStorage.setItem(keys.assignments(driverId), JSON.stringify(snap)),

  loadTheme: async (): Promise<ThemePreference | null> => {
    const v = await readJson<string>(keys.theme);
    return v === 'auto' || v === 'day' || v === 'night' ? v : null;
  },
  saveTheme: (p: ThemePreference) => AsyncStorage.setItem(keys.theme, JSON.stringify(p)),

  /** Voice: read replies aloud (expo-speech). Off unless the driver turned it on. */
  loadSpeakReplies: async () => (await readJson<boolean>(keys.speakReplies)) === true,
  saveSpeakReplies: (on: boolean) => AsyncStorage.setItem(keys.speakReplies, JSON.stringify(on)),

  loadAccount: (driverId: string) => readJson<AccountPrefs>(keys.account(driverId)),
  saveAccount: (driverId: string, prefs: AccountPrefs) => AsyncStorage.setItem(keys.account(driverId), JSON.stringify(prefs)),
};
