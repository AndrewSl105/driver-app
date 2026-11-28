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
  completedExpanded: (driverId: string) => `driver-app/${SCHEMA}/${driverId}/completed-expanded`,
};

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

  /** The day (YYYY-MM-DD) on which the driver last expanded the completed jobs, or null. */
  loadCompletedExpandedDay: (driverId: string) => readJson<string>(keys.completedExpanded(driverId)),
  saveCompletedExpandedDay: (driverId: string, day: string | null) =>
    day
      ? AsyncStorage.setItem(keys.completedExpanded(driverId), JSON.stringify(day))
      : AsyncStorage.removeItem(keys.completedExpanded(driverId)),
};
