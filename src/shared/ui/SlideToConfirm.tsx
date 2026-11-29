import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';
import { haptics } from '../lib/haptics';
import { BUS_TAILPIPE, BUS_VIEWBOX, BusSideIcon } from './icons/BusSideIcon';
import { easing, fonts, functional, motion, radius, size, space, useTheme } from './theme';
import { t } from '../i18n';

const THUMB = 60;
const INSET = (size.tapPrimary - THUMB) / 2;
/** Released past this share of the track, the slide confirms. */
const CONFIRM_AT = 0.85;
/** How long the confirmed state (green, "On the way ✓", exhaust) stays before the slider re-arms. */
const CONFIRMED_MS = 1500;

/**
 * The label starts 8 px past the resting thumb's circle (the 72 px fill), so the first letter is never
 * under it. "Slide · Arrived at pickup ›››" is ~224 px at 18/700: it fits a 390 pt phone and shrinks
 * a little (both layers alike) on a 360 dp one.
 */
const LABEL_LEFT = THUMB + INSET * 2 + space[2];

const ARROW = 28;
const BUS = 38;
/** Arrow → bus morph: a spring with a slight overshoot, about 320 ms. Reduce Motion: a 150 ms cross-fade. */
const MORPH_SPRING = { duration: 320, dampingRatio: 0.62, ...functional } as const;
const FADE = { duration: 150, ...functional } as const;
/** Wheel rotation per px dragged. */
const WHEEL_DEG_PER_PX = 3.2;
const BOB = { px: -0.6, ms: 280 } as const;
/** The rev: ±1 px shakes, 5 steps over 450 ms. */
const REV: readonly [number, number][] = [
  [-1, 0.5],
  [1, -0.5],
  [-1, 0],
  [1, 0.5],
  [0, 0],
];
const REV_STEP_MS = 450 / REV.length;

const PUFFS = 4;
const PUFF = 14;
const PUFF_DELAY = 180;
const PUFF_GAP = 90;
const PUFF_MS = 900;
/** The tailpipe inside the thumb (the bus is centred in it and faces right, so this is its rear left). */
const BUS_SCALE = BUS / BUS_VIEWBOX;
const PIPE_X = (THUMB - BUS) / 2 + BUS_TAILPIPE.x * BUS_SCALE;
const PIPE_Y = (THUMB - BUS) / 2 + BUS_TAILPIPE.y * BUS_SCALE;

interface PuffPath {
  dx: number;
  dy: number;
  scale: number;
}

/** Each puff drifts further back and up, and grows bigger, than the one before. */
function puffPaths(): PuffPath[] {
  return Array.from({ length: PUFFS }, (_, k) => ({
    dx: -26 - k * 10 - Math.random() * 6,
    dy: -8 - k * 6 - Math.random() * 3,
    scale: 1.4 + (k * 1) / (PUFFS - 1),
  }));
}

/**
 * Slide-to-confirm for reversible status steps: a tap in a moving bus can't change the status,
 * a deliberate drag can. Released early, the thumb springs back and nothing happens.
 *
 * Grabbing turns the arrow into a bus whose wheels roll with the finger. Confirming snaps it to the
 * end, turns the track green, revs the bus and puffs exhaust from its tailpipe, then re-arms.
 * The label is drawn twice (dark on the track, light inside the fill and clipped by it), so it stays
 * readable at every position. Every frame runs on the UI thread: React state only changes on confirm.
 */
export function SlideToConfirm({
  label,
  confirmedLabel,
  blockedReason,
  onConfirm,
}: {
  /** The next step, e.g. "I'm on the way". Shown as "Slide · …". */
  label: string;
  /** The new status, shown with " ✓" while the confirmed state plays, e.g. "On the way ✓". */
  confirmedLabel: string;
  /** When set, the thumb is hidden and the reason fills the track. */
  blockedReason?: string | null;
  onConfirm: () => void;
}) {
  const { colors, scheme } = useTheme();
  // Text on the success fill: white passes by day; the bright Night green needs the dark ink.
  const onSuccess = scheme === 'day' ? colors.onBrand : colors.onWarn;
  const puffColor = scheme === 'day' ? 'rgba(255,255,255,0.85)' : 'rgba(230,235,245,0.8)';
  const reduced = useReducedMotion();
  const [done, setDone] = useState(false);
  // The parent advances the status right on confirm, so by the next frame `confirmedLabel` already
  // names the step after. Keep the copy from the moment of confirming.
  const [shownConfirmed, setShownConfirmed] = useState(confirmedLabel);
  const doneRef = useRef(false);
  const [trackWidth, setTrackWidth] = useState(0);
  const [paths, setPaths] = useState<PuffPath[]>(puffPaths);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const x = useSharedValue(0);
  const max = useSharedValue(0);
  const ok = useSharedValue(0);
  const chev = useSharedValue(0);
  /** 0 = arrow, 1 = bus. */
  const grab = useSharedValue(0);
  const bob = useSharedValue(0);
  const revX = useSharedValue(0);
  const revY = useSharedValue(0);
  /** Set on the UI thread the moment a release confirms, so onFinalize doesn't morph back. */
  const fired = useSharedValue(0);
  const puff0 = useSharedValue(0);
  const puff1 = useSharedValue(0);
  const puff2 = useSharedValue(0);
  const puff3 = useSharedValue(0);
  const puffs = [puff0, puff1, puff2, puff3];

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // Re-arm when the step changes, unless the confirmed state is still playing: the parent advances
  // the status right on confirm, and only the visual reset waits.
  useEffect(() => {
    if (doneRef.current) return;
    x.set(0);
    ok.set(0);
    grab.set(0);
    fired.set(0);
  }, [label, x, ok, grab, fired]);

  useEffect(() => {
    if (reduced || done || blockedReason) return;
    chev.set(
      withRepeat(
        withSequence(
          withTiming(1, { duration: motion.chevron / 2, easing: easing.inOut }),
          withTiming(0, { duration: motion.chevron / 2, easing: easing.inOut }),
        ),
        -1,
      ),
    );
    return () => cancelAnimation(chev);
  }, [reduced, done, blockedReason, chev]);

  const confirm = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    setDone(true);
    setShownConfirmed(confirmedLabel);
    setPaths(puffPaths());
    fired.set(1);
    cancelAnimation(bob);
    bob.set(0);
    grab.set(reduced ? withTiming(1, FADE) : withSpring(1, MORPH_SPRING));
    x.set(withTiming(max.get(), { duration: motion.base, easing: easing.out, ...functional }));
    ok.set(withTiming(1, { duration: motion.base, ...functional }));
    haptics.slideConfirmed();
    if (!reduced) {
      revX.set(withSequence(...REV.map(([dx]) => withTiming(dx, { duration: REV_STEP_MS }))));
      revY.set(withSequence(...REV.map(([, dy]) => withTiming(dy, { duration: REV_STEP_MS }))));
      puffs.forEach((p, k) => {
        p.set(0);
        p.set(withDelay(PUFF_DELAY + k * PUFF_GAP, withTiming(1, { duration: PUFF_MS, easing: easing.out })));
      });
    }
    // After the gesture handler has finished with this pointer: the confirm usually re-renders the
    // parent (status change, a sheet opening), and on web Gesture Handler still releases pointer
    // capture on the element after this callback returns.
    setTimeout(onConfirm, 0);
    timer.current = setTimeout(() => {
      doneRef.current = false;
      setDone(false);
      x.set(0);
      ok.set(0);
      fired.set(0);
      grab.set(withTiming(0, FADE));
      puffs.forEach((p) => p.set(0));
    }, CONFIRMED_MS);
  };

  // The gesture worklet calls one stable function that always runs the latest `confirm`.
  const confirmRef = useRef(confirm);
  useLayoutEffect(() => {
    confirmRef.current = confirm;
  });
  const fire = useCallback(() => confirmRef.current(), []);

  const pan = usePanGesture({
    activeOffsetX: [-10, 10],
    failOffsetY: [-12, 12],
    onBegin: () => {
      if (fired.get()) return;
      grab.set(reduced ? withTiming(1, FADE) : withSpring(1, MORPH_SPRING));
      if (!reduced) {
        bob.set(
          withRepeat(
            withSequence(
              withTiming(BOB.px, { duration: BOB.ms / 2, easing: easing.inOut }),
              withTiming(0, { duration: BOB.ms / 2, easing: easing.inOut }),
            ),
            -1,
          ),
        );
      }
    },
    onUpdate: (e) => {
      if (fired.get()) return;
      x.set(Math.min(Math.max(e.translationX, 0), max.get()));
    },
    onDeactivate: () => {
      if (fired.get()) return;
      if (max.get() > 0 && x.get() >= max.get() * CONFIRM_AT) {
        fired.set(1);
        scheduleOnRN(fire);
      } else {
        x.set(withTiming(0, { duration: motion.snapBack, easing: easing.inOut, ...functional }));
      }
    },
    // Also runs after a touch that never became a drag: either way, back to the arrow.
    onFinalize: () => {
      cancelAnimation(bob);
      bob.set(0);
      if (fired.get()) return;
      grab.set(reduced ? withTiming(0, FADE) : withTiming(0, { duration: motion.snapBack, easing: easing.inOut, ...functional }));
    },
  });

  const brand = colors.brand;
  const success = colors.success;
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }],
    backgroundColor: interpolateColor(ok.get(), [0, 1], [brand, '#ffffff']),
  }));
  // The fill runs from the track's left edge to the thumb's right edge, and clips the light label.
  const fillStyle = useAnimatedStyle(() => ({
    width: x.get() + THUMB + INSET * 2,
    backgroundColor: interpolateColor(ok.get(), [0, 1], [brand, success]),
  }));
  const chevStyle = useAnimatedStyle(() => ({
    opacity: (0.25 + 0.45 * chev.get()) * Math.max(0, 1 - grab.get()),
    transform: [{ translateX: 6 * chev.get() }],
  }));
  const arrowStyle = useAnimatedStyle(() => {
    const g = grab.get();
    return {
      opacity: interpolate(g, [0, 1], [1, 0], 'clamp'),
      transform: reduced ? [] : [{ scale: interpolate(g, [0, 1], [1, 0.4]) }, { rotate: `${90 * g}deg` }],
    };
  });
  const busStyle = useAnimatedStyle(() => {
    const g = grab.get();
    return {
      opacity: interpolate(g, [0, 1], [0, 1], 'clamp'),
      transform: [
        { translateX: revX.get() },
        { translateY: revY.get() },
        ...(reduced ? [] : [{ scale: interpolate(g, [0, 1], [0.4, 1]) }, { rotate: `${-20 * (1 - g)}deg` }]),
      ],
    };
  });
  // Wheels roll with the distance dragged; Reduce Motion keeps them still.
  const wheelDeg = useDerivedValue(() => (reduced ? 0 : x.get() * WHEEL_DEG_PER_PX));

  const a11y = {
    accessible: true,
    accessibilityRole: 'adjustable' as const,
    accessibilityLabel: blockedReason && !done ? blockedReason : done ? t('slide.a11yDone', { label: shownConfirmed }) : t('slide.a11yLabel', { label }),
    accessibilityHint: blockedReason || done ? undefined : t('slide.a11yHint'),
    accessibilityState: { disabled: !!blockedReason },
    accessibilityActions: blockedReason ? [] : [{ name: 'activate' as const }],
    onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => {
      if (e.nativeEvent.actionName === 'activate' && !blockedReason) confirm();
    },
  };

  // While the confirmed state plays, stay mounted even if the parent already reports a block.
  if (blockedReason && !done) {
    return (
      <View style={[styles.track, styles.blocked, { backgroundColor: colors.surface2 }]} {...a11y}>
        <Text style={[styles.blockedText, { color: colors.inkMuted }]}>{blockedReason}</Text>
      </View>
    );
  }

  const text = done ? t('slide.done', { label: shownConfirmed }) : t('slide.label', { label });
  const labelLayer = (color: string) => (
    <>
      <Text style={[styles.label, { color }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
        {text}
      </Text>
      {!done ? <Animated.Text style={[styles.chevrons, { color }, chevStyle]}>›››</Animated.Text> : null}
    </>
  );

  return (
    <View
      style={[styles.track, { backgroundColor: colors.surface2 }]}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        setTrackWidth(w);
        max.set(Math.max(0, w - THUMB - INSET * 2));
      }}
      {...a11y}
    >
      {/* Layer A: the label on the track. */}
      <View style={[styles.labelLayer, done && styles.labelLayerDone, { right: 0 }]} pointerEvents="none">
        {labelLayer(colors.ink)}
      </View>

      <Animated.View style={[styles.fill, fillStyle]} pointerEvents="none">
        {/* Exhaust, under Layer B so the smoke never covers the label. */}
        {!reduced
          ? puffs.map((p, k) => <Puff key={k} progress={p} path={paths[k]} color={puffColor} max={max} />)
          : null}
        {/* Layer B: the same label, light, the track's full width from the fill's left edge. */}
        <View style={[styles.labelLayer, done && styles.labelLayerDone, { width: trackWidth }]}>{labelLayer(done ? onSuccess : colors.onBrand)}</View>
      </Animated.View>

      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.thumb, thumbStyle]}>
          <Animated.View style={[styles.icon, arrowStyle]} pointerEvents="none">
            <Svg width={ARROW} height={ARROW} viewBox="0 0 24 24">
              <Path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke={colors.onBrand} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
            </Svg>
          </Animated.View>
          <Animated.View style={[styles.icon, busStyle]} pointerEvents="none">
            <BusSideIcon size={BUS} color={done ? success : colors.onBrand} wheelDeg={wheelDeg} bob={bob} />
          </Animated.View>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

/** One exhaust puff, rising from the tailpipe of the thumb parked at the end of the track. */
function Puff({ progress, path, color, max }: { progress: SharedValue<number>; path: PuffPath; color: string; max: SharedValue<number> }) {
  const style = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      left: INSET + max.get() + PIPE_X - PUFF / 2,
      opacity: p <= 0 ? 0 : interpolate(p, [0, 0.6, 1], [0.9, 0.6, 0]),
      transform: [
        { translateX: path.dx * p },
        { translateY: path.dy * p },
        { scale: interpolate(p, [0, 1], [0.35, path.scale]) },
      ],
    };
  });
  return <Animated.View style={[styles.puff, { backgroundColor: color, top: INSET + PIPE_Y - PUFF / 2 }, style]} />;
}

const styles = StyleSheet.create({
  track: { height: size.tapPrimary, borderRadius: radius.pill, overflow: 'hidden', justifyContent: 'center' },
  blocked: { paddingHorizontal: space[5] },
  blockedText: { fontFamily: fonts[600], fontSize: 16, lineHeight: 20, textAlign: 'center' },
  fill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  // Both label layers share this exactly, so they line up pixel for pixel.
  labelLayer: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    paddingLeft: LABEL_LEFT,
    paddingRight: space[4],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Mirrored while confirmed, so "Arrived at pickup ✓" never runs under the thumb parked at the right end.
  labelLayerDone: { paddingLeft: space[4], paddingRight: LABEL_LEFT },
  label: { fontFamily: fonts[700], fontSize: 18, lineHeight: 22, flexShrink: 1 },
  chevrons: { fontFamily: fonts[700], fontSize: 18, marginLeft: space[2], letterSpacing: -3 },
  thumb: {
    position: 'absolute',
    left: INSET,
    top: INSET,
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0px 2px 6px rgba(0,0,0,0.2)',
  },
  icon: { position: 'absolute' },
  puff: { position: 'absolute', width: PUFF, height: PUFF, borderRadius: PUFF / 2 },
});
