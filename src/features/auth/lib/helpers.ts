import { userMessage } from '../../../shared/api/errors';
import { formatMmSs } from '../../../shared/lib/copy';
import { AFTERNOON_FROM_HOUR, DEFAULT_LOCKOUT_SEC, EVENING_FROM_HOUR, FACE_ID_TINT_NIGHT, MS_PER_SECOND } from './constants';
import { t } from '../i18n';

/**
 * Small pure helpers shared by the auth screens. No React or RN imports: the node tests load this file.
 */

export function greeting(d = new Date()): string {
  const h = d.getHours();
  if (h < AFTERNOON_FROM_HOUR) return t('greeting.morning');
  if (h < EVENING_FROM_HOUR) return t('greeting.afternoon');
  return t('greeting.evening');
}

/** "Not {first}? Switch account": the first word of the name, or the whole name if it has no spaces. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

/** When a rate-limited sign-in may be tried again (epoch ms). */
export function lockedUntil(retryAfterSec: number | null, now = Date.now()): number {
  return now + (retryAfterSec ?? DEFAULT_LOCKOUT_SEC) * MS_PER_SECOND;
}

/** The screen-reader line for the "Too many attempts" countdown. */
export function announceLock(sec: number): string {
  const m = userMessage('rate_limited', { what: 'sign-in', lockFor: formatMmSs(sec) });
  return t('password.lockAnnounce', { title: m.title, body: m.body });
}

/** The Face ID glyph colour: the brand colour by day, a lighter tint at night. */
export function faceIdTint(scheme: 'day' | 'night', brand: string): string {
  return scheme === 'night' ? FACE_ID_TINT_NIGHT : brand;
}

/** The glyph's phases (FaceIdGlyph) plus the prompt's own "Too many attempts". */
export type FaceIdPromptPhase = 'idle' | 'scanning' | 'success' | 'failed' | 'lockout';

/** The caption under the glyph in the simulated Face ID prompt. */
export function faceIdCaption(phase: FaceIdPromptPhase): string {
  if (phase === 'lockout') return t('faceIdPrompt.lockout');
  if (phase === 'failed') return t('faceIdPrompt.failed');
  return t('faceIdPrompt.scanning');
}
