import { useIsFocused } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedProps,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';
import type { AssignmentStatus } from '../domain/types';
import { PulseRing } from './components';
import { busMotion, easing, motion, radius, useTheme } from './theme';

/**
 * "Bus on the border". On the current job's card the border becomes a road and a little top-down bus
 * drives it: parked (road faded) before the job starts, driving while On the way (slowing to 55 % in
 * corners), braking to the pickup pin on Arrived with its hazards blinking, and driving again once the
 * trip is underway. Position is analytic (four straights + four quarter arcs), computed in a UI-thread
 * frame callback; nothing is measured. Reduce Motion parks the bus. It only runs while the screen is focused.
 */

/** The road runs this far inside the card edge; the SVG overflows the card by PAD on every side. */
const INSET = 1.5;
const PAD = 12;
const BUS_W = 40;
const BUS_H = 24;
/** Pickup pin: on the top edge, 78 % of the way along. */
const PIN_AT = 0.78;

const AnimatedPath = Animated.createAnimatedComponent(Path);

type Mode = 0 | 1 | 2; // 0 parked, 1 driving, 2 pulling in to the pin

const modeFor = (s: AssignmentStatus): Mode => (s === 'arrived_at_pickup' ? 2 : s === 'not_started' || s === 'completed' ? 0 : 1);

function perimeter(W: number, H: number, r: number) {
  'worklet';
  return 2 * (W - 2 * r) + 2 * (H - 2 * r) + 2 * Math.PI * r;
}

/** Distance s along the loop (clockwise from the top-left end of the top edge) → x, y, heading°, on a corner. */
function pointAt(s: number, W: number, H: number, r: number): [number, number, number, boolean] {
  'worklet';
  const sw = W - 2 * r;
  const sh = H - 2 * r;
  const q = (Math.PI * r) / 2;
  const P = 2 * sw + 2 * sh + 4 * q;
  let d = ((s % P) + P) % P;
  // straights: start x, start y, dx, dy | arcs: centre x, centre y, start angle
  const lines = [
    [r, 0, 1, 0],
    [W, r, 0, 1],
    [W - r, H, -1, 0],
    [0, H - r, 0, -1],
  ];
  const arcs = [
    [W - r, r, -Math.PI / 2],
    [W - r, H - r, 0],
    [r, H - r, Math.PI / 2],
    [r, r, Math.PI],
  ];
  for (let i = 0; i < 4; i++) {
    const len = i % 2 === 0 ? sw : sh;
    if (d <= len) {
      const [x0, y0, dx, dy] = lines[i];
      return [x0 + dx * d, y0 + dy * d, (Math.atan2(dy, dx) * 180) / Math.PI, false];
    }
    d -= len;
    if (d <= q) {
      const [cx, cy, a0] = arcs[i];
      const th = a0 + d / r;
      return [cx + r * Math.cos(th), cy + r * Math.sin(th), (th * 180) / Math.PI + 90, true];
    }
    d -= q;
  }
  return [r, 0, 0, false];
}

/** Where the bus waits when not driving. */
function parkedAt(mode: Mode, pickS: number, P: number) {
  'worklet';
  return mode === 2 ? pickS : mode === 0 ? pickS - P * 0.55 : pickS - P * 0.12;
}

export function BusRoad({ status, width, height }: { status: AssignmentStatus; width: number; height: number }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const focused = useIsFocused();

  const W = width - 2 * INSET;
  const H = height - 2 * INSET;
  const r = radius.lg - INSET;
  const P = perimeter(W, H, r);
  const pickS = (W - 2 * r) * PIN_AT;
  const mode = modeFor(status);
  const showPin = status !== 'in_progress';

  const geo = useSharedValue({ W, H, r, P, pickS });
  const modeSv = useSharedValue<Mode>(mode);
  const s = useSharedValue(parkedAt(mode === 1 ? 0 : mode, pickS, P));
  const v = useSharedValue(0);
  const hazard = useSharedValue(0);
  const roadOpacity = useSharedValue(mode === 0 ? 0.35 : 1);

  useEffect(() => {
    geo.set({ W, H, r, P, pickS });
  }, [W, H, r, P, pickS, geo]);

  useEffect(() => {
    modeSv.set(mode);
    roadOpacity.set(withTiming(mode === 0 ? 0.35 : 1, { duration: motion.roadFade, easing: easing.out }));
    if (reduced) {
      s.set(parkedAt(mode, pickS, P));
      v.set(0);
      hazard.set(mode === 2 ? 1 : 0);
    }
  }, [mode, reduced, pickS, P, modeSv, roadOpacity, s, v, hazard]);

  const frame = useFrameCallback((f) => {
    'worklet';
    const dt = Math.min(0.05, (f.timeSincePreviousFrame ?? 16) / 1000);
    const g = geo.get();
    const m = modeSv.get();
    let speed = v.get();
    let pos = s.get();
    if (m === 1) {
      const ahead = pointAt(pos + busMotion.lookAhead, g.W, g.H, g.r);
      const target = busMotion.cruise * (ahead[3] ? busMotion.corner : 1);
      speed += Math.sign(target - speed) * Math.min(Math.abs(target - speed), busMotion.accel * dt);
    } else if (m === 2) {
      const left = (((g.pickS - pos) % g.P) + g.P) % g.P;
      // The fastest speed that can still stop exactly at the pin.
      speed = Math.min(speed, Math.sqrt(2 * busMotion.decel * Math.max(0, left)), busMotion.cruise);
      if (left < 0.6) {
        speed = 0;
        pos = g.pickS;
      }
    } else {
      speed = Math.max(0, speed - busMotion.decel * dt);
    }
    pos += speed * dt;
    s.set(pos);
    v.set(speed);
    const parked = m === 2 && speed === 0;
    hazard.set(parked && Math.floor(f.timestamp / (motion.hazardBlink / 2)) % 2 === 0 ? 1 : 0);
  }, false);

  const run = !reduced && focused;
  useEffect(() => {
    frame.setActive(run);
    return () => frame.setActive(false);
  }, [run, frame]);

  const busStyle = useAnimatedStyle(() => {
    const g = geo.get();
    const [x, y, a] = pointAt(s.get(), g.W, g.H, g.r);
    return { transform: [{ translateX: x }, { translateY: y }, { rotate: `${a}deg` }] };
  });
  const hazardStyle = useAnimatedStyle(() => ({ opacity: hazard.get() }));
  const roadStyle = useAnimatedStyle(() => ({ opacity: roadOpacity.get() }));
  const trailProps = useAnimatedProps(() => ({
    strokeDashoffset: busMotion.trail - s.get(),
    strokeOpacity: v.get() > 1 ? 1 : 0,
  }));

  const d = useMemo(
    () =>
      `M${r},0 H${W - r} A${r},${r} 0 0 1 ${W},${r} V${H - r} A${r},${r} 0 0 1 ${W - r},${H} ` +
      `H${r} A${r},${r} 0 0 1 0,${H - r} V${r} A${r},${r} 0 0 1 ${r},0 Z`,
    [W, H, r],
  );
  const pin = pointAt(pickS, W, H, r);
  const origin = PAD + INSET;
  const pickupColor = colors.status.arrived_at_pickup;

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.layer, { width: width + 2 * PAD, height: height + 2 * PAD }, roadStyle]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={width + 2 * PAD} height={height + 2 * PAD}>
        <G transform={`translate(${origin} ${origin})`}>
          <Path d={d} fill="none" stroke={colors.line} strokeWidth={3} />
          <Path d={d} fill="none" stroke={colors.surface} strokeWidth={1.2} strokeDasharray="6 8" opacity={0.9} />
          {/* Animated SVG props are native-only here; on web the bus drives without its trail. */}
          {Platform.OS !== 'web' ? (
            <AnimatedPath
              d={d}
              fill="none"
              stroke={colors.accentSky}
              strokeWidth={3.5}
              strokeLinecap="round"
              strokeDasharray={`${busMotion.trail} ${Math.max(1, P - busMotion.trail)}`}
              animatedProps={trailProps}
            />
          ) : null}
          {showPin ? (
            <>
              <Circle cx={pin[0]} cy={pin[1]} r={6} fill={pickupColor} />
              <Circle cx={pin[0]} cy={pin[1]} r={2.4} fill="#ffffff" />
            </>
          ) : null}
        </G>
      </Svg>

      {showPin ? (
        <View style={[styles.pinRing, { left: origin + pin[0] - 6, top: origin + pin[1] - 6 }]}>
          <PulseRing color={pickupColor} diameter={12} maxScale={2.6} />
        </View>
      ) : null}

      <Animated.View style={[styles.bus, { left: origin - BUS_W / 2, top: origin - BUS_H / 2 }, busStyle]}>
        <Svg width={BUS_W} height={BUS_H} viewBox={`${-BUS_W / 2} ${-BUS_H / 2} ${BUS_W} ${BUS_H}`}>
          <Ellipse cx={0} cy={2} rx={17} ry={8} fill="rgba(0,0,0,0.18)" />
          <Rect x={-16} y={-7.5} width={32} height={15} rx={4} fill={colors.bus.body} />
          <Rect x={9} y={-6} width={5.5} height={12} rx={2} fill={colors.bus.glass} />
          <Rect x={-13} y={-4} width={18} height={8} rx={1.5} fill={colors.bus.roof} />
          <Rect x={-9} y={-2.2} width={6} height={4.4} rx={1} fill={colors.bus.glass} opacity={0.55} />
          <Rect x={10} y={-9.2} width={2.6} height={2} rx={0.8} fill={colors.bus.body} />
          <Rect x={10} y={7.2} width={2.6} height={2} rx={0.8} fill={colors.bus.body} />
        </Svg>
        {HAZARDS.map(([cx, cy]) => (
          <Animated.View
            key={`${cx},${cy}`}
            style={[styles.hazard, { backgroundColor: colors.warn, left: cx + BUS_W / 2 - 1.8, top: cy + BUS_H / 2 - 1.8 }, hazardStyle]}
          />
        ))}
      </Animated.View>
    </Animated.View>
  );
}

const HAZARDS: readonly [number, number][] = [
  [-15, -6],
  [-15, 6],
  [15, -6],
  [15, 6],
];

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: -PAD, top: -PAD, zIndex: 2 },
  pinRing: { position: 'absolute', width: 12, height: 12, alignItems: 'center', justifyContent: 'center' },
  bus: { position: 'absolute', width: BUS_W, height: BUS_H },
  hazard: { position: 'absolute', width: 3.6, height: 3.6, borderRadius: 1.8 },
});
