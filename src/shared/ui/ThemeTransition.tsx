import {
  Canvas,
  FillType,
  Group,
  Image as SkiaImage,
  makeImageFromView,
  rect,
  usePathValue,
  type SkImage,
} from '@shopify/react-native-skia';
import { useCallback, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { StyleSheet, useColorScheme, useWindowDimensions, View, type HostInstance } from 'react-native';
import { useDerivedValue, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { resolveScheme, revealRadius, shouldAnimate } from '../lib/themeSwitch';
import { easing, functional, themeMotion, useTheme, type ThemePreference } from './theme';
import { ThemeTransitionContext, type RevealOrigin } from './themeTransitionContext';

export { useThemeTransition } from './themeTransitionContext';

/**
 * The circular theme reveal (iOS, Android, Expo Go; the web build has ThemeTransition.web.tsx).
 *
 * 1. Snapshot the whole app in the OLD theme (Skia's makeImageFromView on the root view).
 * 2. Cover the screen with that snapshot, then switch the theme underneath: the real UI repaints at
 *    once, as it always has (theme.ts), hidden by the picture of the old one.
 * 3. Cut a growing circular hole in the snapshot from the button, so the new theme spreads from it.
 *
 * Reduce Motion: no circle, the snapshot fades out over themeMotion.reducedFade. If the snapshot fails or
 * takes longer than themeMotion.snapshotBudget, the theme simply switches at once: never an error, never a hang.
 */
export function ThemeTransitionProvider({ children }: { children: ReactNode }) {
  const { scheme, setPreference } = useTheme();
  const system = useColorScheme();
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const rootRef = useRef<HostInstance>(null);
  const busy = useRef(false);
  const imageRef = useRef<SkImage | null>(null);
  const progress = useSharedValue(0);
  const [overlay, setOverlay] = useState<{ image: SkImage; origin: RevealOrigin; radius: number; fade: boolean } | null>(null);

  const finish = useCallback(() => {
    setOverlay(null);
    // Dispose after the overlay has unmounted, so its last frame never draws a released image.
    const image = imageRef.current;
    imageRef.current = null;
    requestAnimationFrame(() => image?.dispose());
    busy.current = false;
  }, []);

  const run = useCallback(
    async (next: ThemePreference, origin: RevealOrigin) => {
      if (busy.current) return;
      if (!shouldAnimate(scheme, resolveScheme(next, system))) {
        setPreference(next);
        return;
      }
      busy.current = true;
      const image = await snapshot(rootRef);
      if (!image) {
        setPreference(next);
        busy.current = false;
        return;
      }
      imageRef.current = image;
      progress.set(0);
      setOverlay({ image, origin, radius: revealRadius(origin, width, height), fade: reduced });
      // One frame for the overlay to draw the old theme, then repaint underneath it and open the hole.
      requestAnimationFrame(() => {
        setPreference(next);
        progress.set(
          withTiming(1, { duration: reduced ? themeMotion.reducedFade : themeMotion.reveal, easing: easing.out, ...functional }, (done) => {
            if (done) scheduleOnRN(finish);
          }),
        );
      });
    },
    [scheme, system, setPreference, width, height, reduced, progress, finish],
  );

  const api = useMemo(() => ({ run }), [run]);

  return (
    <ThemeTransitionContext.Provider value={api}>
      <View ref={rootRef} collapsable={false} style={styles.root}>
        {children}
      </View>
      {overlay ? <RevealOverlay {...overlay} width={width} height={height} progress={progress} /> : null}
    </ThemeTransitionContext.Provider>
  );
}

/** The old theme's picture, or null when it can't be had in time (the caller then switches at once). */
async function snapshot(ref: RefObject<HostInstance | null>): Promise<SkImage | null> {
  let late = false;
  const budget = new Promise<null>((resolve) =>
    setTimeout(() => {
      late = true;
      resolve(null);
    }, themeMotion.snapshotBudget),
  );
  // Skia's typing predates React Native's host-instance refs; it accepts any view ref at runtime.
  const shot = makeImageFromView(ref as unknown as Parameters<typeof makeImageFromView>[0]).then(
    (image) => {
      if (late) {
        image?.dispose();
        return null;
      }
      return image;
    },
    () => null,
  );
  return Promise.race([shot, budget]);
}

/** The snapshot over everything (sheets and toasts included), with a hole growing from the origin. */
function RevealOverlay({
  image,
  origin,
  radius,
  fade,
  width,
  height,
  progress,
}: {
  image: SkImage;
  origin: RevealOrigin;
  radius: number;
  fade: boolean;
  width: number;
  height: number;
  progress: SharedValue<number>;
}) {
  // The full screen minus a circle: even-odd makes the circle a hole in the rectangle.
  const clip = usePathValue((path) => {
    'worklet';
    path.addRect(rect(0, 0, width, height));
    if (!fade) path.addCircle(origin.x, origin.y, radius * progress.get());
    path.setFillType(FillType.EvenOdd);
  });
  const opacity = useDerivedValue(() => (fade ? 1 - progress.get() : 1));
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Canvas style={StyleSheet.absoluteFill}>
        <Group clip={clip} opacity={opacity}>
          <SkiaImage image={image} x={0} y={0} width={width} height={height} fit="fill" />
        </Group>
      </Canvas>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
