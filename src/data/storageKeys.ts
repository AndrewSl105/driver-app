/**
 * AsyncStorage keys. Pure (no RN imports) so the tests can check that a driver's outbox lives under
 * that driver's own key and survives a sign-out or an expired session.
 *
 * Versioned: bump SCHEMA if the stored shape changes, old data is then ignored instead of crashing
 * the app on startup.
 */
const SCHEMA = 'v1';

export const storageKeys = {
  session: `driver-app/${SCHEMA}/session`,
  // Per driver, so a pending update is never sent under another driver's account,
  // and a driver who logs out with unsynced updates gets them back on the next login.
  assignments: (driverId: string) => `driver-app/${SCHEMA}/${driverId}/assignments`,
  theme: `driver-app/${SCHEMA}/theme`,
  speakReplies: `driver-app/${SCHEMA}/voice-speak-replies`,
  account: (driverId: string) => `driver-app/${SCHEMA}/${driverId}/account`,
};
