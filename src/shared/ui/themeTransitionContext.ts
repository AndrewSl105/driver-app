import { createContext, useContext } from 'react';
import type { ThemePreference } from './theme';

/** Window coordinates of the point the new theme spreads from (the theme button's centre). */
export interface RevealOrigin {
  x: number;
  y: number;
}

export interface ThemeTransitionApi {
  /**
   * Switch to `next` with the circular reveal from `origin`. A no-op while a reveal runs. When the
   * scheme on screen doesn't change (Auto on a phone already in that mode) it only records the choice.
   */
  run: (next: ThemePreference, origin: RevealOrigin) => void;
}

export const ThemeTransitionContext = createContext<ThemeTransitionApi | null>(null);

export function useThemeTransition(): ThemeTransitionApi {
  const ctx = useContext(ThemeTransitionContext);
  if (!ctx) throw new Error('useThemeTransition must be used inside ThemeTransitionProvider');
  return ctx;
}
