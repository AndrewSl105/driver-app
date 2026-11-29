/**
 * Named values for the auth feature. Timings live in shared/ui/theme (authMotion); layout numbers stay
 * in each component's StyleSheet. Pure, so the node tests can load it.
 */

/** greeting(): the hour (0–23, local time) at which each part of the day starts. */
export const AFTERNOON_FROM_HOUR = 12;
export const EVENING_FROM_HOUR = 18;

/** The demo account the "Use demo account" and Face ID demo shortcuts sign in to. */
export const DEMO_ACCOUNT = { identifier: 'driver@49x.test', password: 'shuttle123' } as const;

/** "Too many attempts" with no Retry-After from the server: pause sign-in this long. */
export const DEFAULT_LOCKOUT_SEC = 300;
export const MS_PER_SECOND = 1000;

/** The Face ID glyph at night: the brand navy is too dark on black, so a lighter tint of it. */
export const FACE_ID_TINT_NIGHT = '#7b93ff';

/** Glyph and logo sizes (px). */
export const iconSize = {
  busMark: 30,
  /** The small Face ID tile under the password form. */
  faceIdButton: 36,
  /** The HUD of the simulated Face ID prompt, and the Welcome back tile. */
  faceIdLarge: 64,
  /** The "Unlock with Face ID next time?" sheet. */
  faceIdOffer: 88,
  passwordEye: 22,
} as const;

/** Press feedback: buttons shrink to this scale while held. */
export const pressScale = { primary: 0.97, tile: 0.96 } as const;
