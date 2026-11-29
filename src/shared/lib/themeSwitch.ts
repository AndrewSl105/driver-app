/**
 * The theme switch's rules, pure so the node tests load them (no React, no React Native).
 * Mirrors theme.ts's types: a scheme is what's on screen, a preference is what the driver picked.
 */

export type SchemeName = 'day' | 'night';
export type PreferenceName = 'auto' | SchemeName;

/** What the header button switches to: the other scheme. */
export const nextScheme = (current: SchemeName): SchemeName => (current === 'day' ? 'night' : 'day');

/** The scheme a preference shows, given the phone's own setting (null when the system doesn't say). */
export const resolveScheme = (preference: PreferenceName, system: 'light' | 'dark' | null | undefined): SchemeName =>
  preference === 'auto' ? (system === 'dark' ? 'night' : 'day') : preference;

/** Only a change of what's on screen is animated: Auto → Day on a light phone just records the choice. */
export const shouldAnimate = (prev: SchemeName, next: SchemeName): boolean => prev !== next;

/** The circle's final radius: from the origin to the farthest corner, so it covers the whole screen. */
export function revealRadius(origin: { x: number; y: number }, width: number, height: number): number {
  const dx = Math.max(origin.x, width - origin.x);
  const dy = Math.max(origin.y, height - origin.y);
  return Math.hypot(dx, dy);
}
