/**
 * AsyncStorage keys. Pure (no RN imports) so the tests can check that a driver's outbox lives under
 * that driver's own key and survives a sign-out or an expired session.
 *
 * Versioned: bump SCHEMA if the stored shape changes, old data is then ignored instead of crashing
 * the app on startup.
 */
const SCHEMA = 'v1';

export const storageKeys = {
  /**
   * The session (it holds the bearer token) lives in the device keychain / keystore on iOS and
   * Android. SecureStore keys may only contain alphanumerics, ".", "-" and "_", hence the dots.
   */
  secureSession: `driver-app.${SCHEMA}.session`,
  /** Where the session lived before it moved to the keychain (still its home on web). */
  session: `driver-app/${SCHEMA}/session`,
  // Per driver, so a pending update is never sent under another driver's account,
  // and a driver who logs out with unsynced updates gets them back on the next login.
  assignments: (driverId: string) => `driver-app/${SCHEMA}/${driverId}/assignments`,
  theme: `driver-app/${SCHEMA}/theme`,
  speakReplies: `driver-app/${SCHEMA}/voice-speak-replies`,
  /** Per device: "Keep screen on during trips". */
  keepAwake: `driver-app/${SCHEMA}/keep-awake`,
  account: (driverId: string) => `driver-app/${SCHEMA}/${driverId}/account`,
};
