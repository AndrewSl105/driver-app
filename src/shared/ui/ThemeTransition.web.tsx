import { useCallback, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { resolveScheme, revealRadius, shouldAnimate } from '../lib/themeSwitch';
import { themeMotion, useTheme, type ThemePreference } from './theme';
import { ThemeTransitionContext, type RevealOrigin } from './themeTransitionContext';

export { useThemeTransition } from './themeTransitionContext';

/** theme.ts's easing.out (cubic-bezier 0.22, 1, 0.36, 1) as CSS. */
const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';
const STYLE_ID = 'theme-reveal';

/**
 * The circular theme reveal on the web build (native uses Skia, ThemeTransition.tsx). Same mechanics:
 * the browser's View Transitions API keeps a picture of the old page, the theme repaints underneath at
 * once, and the new page is revealed through a circle growing from the button. No Skia (and no
 * CanvasKit download) on the web.
 *
 * Reduce Motion: a crossfade over themeMotion.reducedFade. A browser without View Transitions, or a
 * repaint slower than themeMotion.snapshotBudget, just switches at once.
 */
export function ThemeTransitionProvider({ children }: { children: ReactNode }) {
  const { scheme, setPreference } = useTheme();
  const system = useColorScheme();
  const reduced = useReducedMotion();
  const busy = useRef(false);
  // Resolves the transition's update callback once React has committed the new theme.
  const committed = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    committed.current?.();
    committed.current = null;
  }, [scheme]);

  const run = useCallback(
    (next: ThemePreference, origin: RevealOrigin) => {
      if (busy.current) return;
      const doc = typeof document === 'undefined' ? null : document;
      if (!shouldAnimate(scheme, resolveScheme(next, system)) || !doc?.startViewTransition) {
        setPreference(next);
        return;
      }
      busy.current = true;
      ensureStyle(doc);
      const transition = doc.startViewTransition(
        () =>
          new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, themeMotion.snapshotBudget);
            committed.current = () => {
              clearTimeout(timer);
              resolve();
            };
            setPreference(next);
          }),
      );
      transition.ready
        .then(() => {
          const r = revealRadius(origin, window.innerWidth, window.innerHeight);
          const at = `at ${origin.x}px ${origin.y}px`;
          doc.documentElement.animate(
            reduced ? { opacity: [0, 1] } : { clipPath: [`circle(0px ${at})`, `circle(${r}px ${at})`] },
            {
              duration: reduced ? themeMotion.reducedFade : themeMotion.reveal,
              easing: EASE_OUT,
              pseudoElement: '::view-transition-new(root)',
            },
          );
        })
        .catch(() => {});
      transition.finished.finally(() => {
        busy.current = false;
      });
    },
    [scheme, system, setPreference, reduced],
  );

  const api = useMemo(() => ({ run }), [run]);
  return <ThemeTransitionContext.Provider value={api}>{children}</ThemeTransitionContext.Provider>;
}

/** The browser's default view transition is a crossfade; the circle replaces it. */
function ensureStyle(doc: Document) {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = '::view-transition-old(root),::view-transition-new(root){animation:none;mix-blend-mode:normal}';
  doc.head.appendChild(style);
}
