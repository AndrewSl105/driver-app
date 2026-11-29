import { useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';
import { lapLength, pointAt, type Checkpoint, type RoadBox, type RouteProgress } from '../model/routeProgress';
import { PulseRing } from '../../../shared/ui/components';
import { easing, functional, motion, routeMotion, useTheme } from '../../../shared/ui/theme';

/**
 * The hero card's edge drawn as the whole trip: one lap from the start (top edge) through the
 * pickup and stops to the drop-off flag near the top-left corner. Driven road is sky (on time),
 * red (late) or green (done); the dashed part is still ahead. The bus eases toward the position
 * routeProgress() computes and never passes a point that hasn't been checked in.
 *
 * Only the hero card draws this, and its frame callback runs only while `active`
 * (list focused and the card on screen).
 */

/** The road runs this far inside the card edge; the SVG overflows the card by PAD on each side. */
const INSET = 2;
const PAD = 14;
const BUS_W = 32;
const BUS_H = 15;
const BUS_BOX = 40;

const AnimatedPath = Animated.createAnimatedComponent(Path);
/** Animated SVG props are native-only here: on web the dash offset is mirrored into React state. */
const NATIVE = Platform.OS !== 'web';

/** SVG path for the road from s = 0 to s = end, built from the same segments as pointAt(). */
function partialRoadD(box: RoadBox, end: number): string {
  const { w, h, r } = box;
  const sw = w - 2 * r;
  const sh = h - 2 * r;
  const q = (Math.PI * r) / 2;
  const lens = [sw, q, sh, q, sw, q, sh, q];
  let d = `M${r},0`;
  let s = 0;
  for (let i = 0; i < lens.length && s < end; i++) {
    const len = Math.min(lens[i], end - s);
    s += len;
    const p = pointAt(s, box);
    d += i % 2 === 0 ? ` L${p.x},${p.y}` : ` A${r},${r} 0 0 1 ${p.x},${p.y}`;
  }
  return d;
}

export function RouteBorder({
  width,
  height,
  radius,
  checkpoints: cps,
  progress,
  active,
}: {
  width: number;
  height: number;
  /** The card's corner radius. */
  radius: number;
  checkpoints: Checkpoint[];
  progress: RouteProgress;
  active: boolean;
}) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();

  const box = useMemo<RoadBox>(() => ({ w: width - 2 * INSET, h: height - 2 * INSET, r: radius - INSET }), [width, height, radius]);
  const L = lapLength(box);
  const lapD = useMemo(() => partialRoadD(box, L), [box, L]);
  const target = progress.targetFraction * L;
  const late = progress.punctuality.kind === 'late';
  const tone = progress.completed ? colors.routeDone : late ? colors.routeLate : colors.routeOnTime;

  // ---- bus position: eases toward the target on the UI thread
  const boxSv = useSharedValue(box);
  const targetSv = useSharedValue(target);
  const pos = useSharedValue(target);
  const hazard = useSharedValue(0);
  const boarding = progress.boarding;

  useEffect(() => {
    boxSv.set(box);
  }, [box, boxSv]);
  useEffect(() => {
    targetSv.set(target);
    if (reduced) pos.set(target);
    hazard.set(reduced && boarding ? 1 : 0);
  }, [target, reduced, boarding, targetSv, pos, hazard]);

  const frame = useFrameCallback((f) => {
    'worklet';
    const dt = Math.min(0.1, (f.timeSincePreviousFrame ?? 16) / 1000);
    const t = targetSv.get();
    const p = pos.get();
    pos.set(Math.abs(t - p) < 0.05 ? t : p + (t - p) * (1 - Math.exp(-routeMotion.ease * dt)));
    hazard.set(boarding && Math.floor(f.timestamp / (motion.hazardBlink / 2)) % 2 === 0 ? 1 : 0);
  }, false);
  const run = active && !reduced;
  useEffect(() => {
    frame.setActive(run);
    return () => frame.setActive(false);
  }, [run, frame]);

  // ---- driven colour: ease between the previous and the new tone (numbers, not colour strings)
  const [tones, setTones] = useState({ from: tone, to: tone });
  if (tones.to !== tone) setTones({ from: tones.to, to: tone });
  const toneP = useSharedValue(1);
  useEffect(() => {
    toneP.set(0);
    toneP.set(withTiming(1, { duration: routeMotion.colorChange, easing: easing.inOut }));
  }, [tones, toneP]);

  const drivenProps = useAnimatedProps(() => ({
    strokeDashoffset: L - Math.min(pos.get(), L),
    stroke: interpolateColor(toneP.get(), [0, 1], [tones.from, tones.to]),
  }));

  // Web: mirror the eased position into state (rounded, so it re-renders only when it visibly moves).
  const [webPos, setWebPos] = useState(target);
  useAnimatedReaction(
    () => Math.round(pos.get()),
    (v, prev) => {
      if (!NATIVE && v !== prev) scheduleOnRN(setWebPos, v);
    },
  );

  const busStyle = useAnimatedStyle(() => {
    const p = pointAt(pos.get(), boxSv.get());
    return { transform: [{ translateX: p.x }, { translateY: p.y }, { rotate: `${p.headingDeg}deg` }] };
  });
  const hazardStyle = useAnimatedStyle(() => ({ opacity: hazard.get() }));

  // ---- check-in burst: once, when a new point is reached during this session
  const [seen, setSeen] = useState(progress.reachedIndex);
  const [burst, setBurst] = useState<{ index: number; key: number } | null>(null);
  if (progress.reachedIndex !== seen) {
    if (progress.reachedIndex > seen && progress.reachedIndex > 0) setBurst({ index: progress.reachedIndex, key: (burst?.key ?? 0) + 1 });
    setSeen(progress.reachedIndex);
  }

  const origin = PAD + INSET;
  const at = (c: Checkpoint) => pointAt(c.fraction * L, box);
  const next = progress.nextIndex;

  return (
    <View
      pointerEvents="none"
      style={[styles.layer, { width: width + 2 * PAD, height: height + 2 * PAD }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={width + 2 * PAD} height={height + 2 * PAD}>
        <G transform={`translate(${origin} ${origin})`}>
          <Path d={lapD} fill="none" stroke={colors.routeBase} strokeWidth={4} />
          <Path d={lapD} fill="none" stroke={colors.routeAhead} strokeWidth={1.5} strokeDasharray="3 7" />
          {NATIVE ? (
            <AnimatedPath
              d={lapD}
              fill="none"
              strokeWidth={4}
              strokeLinecap="round"
              strokeDasharray={`${L} ${L}`}
              animatedProps={drivenProps}
            />
          ) : (
            <Path
              d={lapD}
              fill="none"
              stroke={tone}
              strokeWidth={4}
              strokeLinecap="round"
              strokeDasharray={`${L} ${L}`}
              strokeDashoffset={L - Math.min(webPos, L)}
            />
          )}

          {cps.map((c, i) => {
            const p = at(c);
            const passed = i <= progress.reachedIndex;
            const isNext = i === next;
            if (c.kind === 'start') return <Circle key={i} cx={p.x} cy={p.y} r={4} fill={colors.heroInk} />;
            if (c.kind === 'dropoff') {
              const done = progress.completed;
              return (
                <G key={i} transform={`translate(${p.x} ${p.y})`}>
                  <Rect x={-8} y={-8} width={16} height={16} rx={3} fill={done ? colors.routeDone : colors.heroInk} stroke={done ? colors.routeDone : colors.heroBg} strokeWidth={2} />
                  {done ? null : <Path d="M-8 0h16M0 -8v16" stroke={colors.heroBg} strokeWidth={1.5} />}
                </G>
              );
            }
            const pickup = c.kind === 'pickup';
            const rr = pickup ? 7 : 5.5;
            const ring = pickup ? colors.routePickup : isNext ? colors.heroInk : colors.routeAhead;
            const fill = passed ? (pickup ? colors.routePickup : colors.heroInk) : colors.heroBg;
            return (
              <G key={i} transform={`translate(${p.x} ${p.y})`}>
                <Circle r={rr} fill={fill} stroke={passed && !pickup ? colors.heroInk : ring} strokeWidth={isNext ? 2.5 : 2} />
                {passed && !pickup ? <Path d="M-2.6 0l1.8 1.8 3.4-3.6" stroke={colors.heroBg} strokeWidth={1.8} fill="none" /> : null}
              </G>
            );
          })}
        </G>
      </Svg>

      {next !== null && cps[next] ? (
        <Marker x={origin + at(cps[next]).x} y={origin + at(cps[next]).y} size={cps[next].kind === 'pickup' ? 14 : cps[next].kind === 'dropoff' ? 16 : 11}>
          <PulseRing color={late ? colors.routeLate : colors.heroInk} diameter={cps[next].kind === 'pickup' ? 14 : cps[next].kind === 'dropoff' ? 16 : 11} maxScale={routeMotion.pulseScale} />
        </Marker>
      ) : null}

      {/* Check-ins happen on the job screen, so the burst waits until the hero is back on screen,
          plays once, then clears. (The check-in itself already gave the light haptic.) */}
      {burst && active && !reduced && cps[burst.index] ? (
        <Marker x={origin + at(cps[burst.index]).x} y={origin + at(cps[burst.index]).y} size={16}>
          <Burst key={burst.key} color={colors.routeDone} onDone={() => setBurst(null)} />
        </Marker>
      ) : null}

      <Animated.View style={[styles.bus, { left: origin - BUS_BOX / 2, top: origin - BUS_BOX / 2 }, busStyle]}>
        <Svg width={BUS_BOX} height={BUS_BOX} viewBox={`${-BUS_BOX / 2} ${-BUS_BOX / 2} ${BUS_BOX} ${BUS_BOX}`}>
          <Ellipse cx={0} cy={2} rx={17} ry={8} fill="rgba(0,0,0,0.28)" />
          <Rect x={-BUS_W / 2} y={-BUS_H / 2} width={BUS_W} height={BUS_H} rx={4} fill={colors.bus.body} />
          <Rect x={9} y={-6} width={5.5} height={12} rx={2} fill={colors.bus.glass} />
          <Rect x={-13} y={-4} width={18} height={8} rx={1.5} fill={colors.bus.roof} />
        </Svg>
        {HAZARDS.map(([cx, cy]) => (
          <Animated.View
            key={`${cx},${cy}`}
            style={[styles.hazard, { backgroundColor: colors.hazard, left: cx + BUS_BOX / 2 - 1.8, top: cy + BUS_BOX / 2 - 1.8 }, hazardStyle]}
          />
        ))}
      </Animated.View>
    </View>
  );
}

const HAZARDS: readonly [number, number][] = [
  [-15, -6],
  [-15, 6],
  [15, -6],
  [15, 6],
];

/** Centres its children on a point of the road. */
function Marker({ x, y, size, children }: { x: number; y: number; size: number; children: React.ReactNode }) {
  return (
    <View style={[styles.marker, { left: x - size / 2, top: y - size / 2, width: size, height: size }]}>{children}</View>
  );
}

/** A green ring bursting once from a point just checked in. */
function Burst({ color, onDone }: { color: string; onDone: () => void }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.set(
      withTiming(1, { duration: routeMotion.burst, easing: easing.out, ...functional }, (done) => {
        if (done) scheduleOnRN(onDone);
      }),
    );
    // Plays once per mount; onDone is only read when it finishes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p]);
  const style = useAnimatedStyle(() => ({
    opacity: 1 - p.get(),
    transform: [{ scale: 1 + (routeMotion.burstScale - 1) * p.get() }],
  }));
  return <Animated.View style={[styles.burst, { borderColor: color }, style]} />;
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: -PAD, top: -PAD },
  bus: { position: 'absolute', width: BUS_BOX, height: BUS_BOX },
  hazard: { position: 'absolute', width: 3.6, height: 3.6, borderRadius: 1.8 },
  marker: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  burst: { position: 'absolute', width: 16, height: 16, borderRadius: 8, borderWidth: 2.5 },
});
