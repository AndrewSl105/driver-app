import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import type { ReportCode } from '../../../entities/assignment/core';

/**
 * The report icons, drawn as one family: 24-unit grid rendered at 26 px, a live area about 18 wide
 * centred on (12, 12), stroke 2 with round caps and joins, and a 14 % tint fill on the main shapes.
 *
 * The moving part of each icon is its own layer (an Animated.View over the same 24-unit grid), so
 * it animates with transform/opacity on the UI thread, on web too, around the right pivot:
 * the clock hand around (12, 12), the passenger's "!" badge around (18.6, 6.4).
 *
 *  mode  'idle'   · still
 *        'send'   · the one-off move when the report is sent (hand spins, car dips and flashes, badge pops)
 *        'active' · a quiet loop while the report is open on its tile
 *        'live'   · a faster loop, inside the report popup
 *
 * Reduce Motion: no motion at all; colour and state still change.
 */
export type IconMode = 'idle' | 'send' | 'active' | 'live';

interface IconProps {
  /** Rendered size in px (the family is designed at 26). */
  size?: number;
  color: string;
  mode?: IconMode;
}

const VB = 24;
const STROKE = 2;
const TINT = 0.14;
/** Amber the car's lamps flash to when "stuck in traffic" is sent or active. */
const LAMP_AMBER = '#ff9f1a';
const inOut = Easing.inOut(Easing.quad);

/**
 * Starts `run(mode)` whenever the mode changes (and motion is allowed); stops and resets otherwise.
 * `run` is read when the mode changes, not on every render.
 */
function useModeAnimation(mode: IconMode, values: SharedValue<number>[], rest: number[], run: (mode: IconMode) => void) {
  const reduced = useReducedMotion();
  useEffect(() => {
    values.forEach((v, i) => {
      cancelAnimation(v);
      v.set(rest[i]);
    });
    if (reduced || mode === 'idle') return;
    run(mode);
    return () => values.forEach((v) => cancelAnimation(v));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, reduced]);
}

/** A layer over the whole 24-unit grid, so transforms pivot on grid coordinates. */
function Layer({ size, style, children }: { size: number; style?: object; children: ReactNode }) {
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, top: 0, width: size, height: size }, style]}>
      <Svg width={size} height={size} viewBox={`0 0 ${VB} ${VB}`}>
        {children}
      </Svg>
    </Animated.View>
  );
}

/** transformOrigin for a point on the 24-unit grid. */
const origin = (x: number, y: number) => `${(x / VB) * 100}% ${(y / VB) * 100}%`;

// ---------------------------------------------------------------- clock (running late)

export function ClockIcon({ size = 26, color: c, mode = 'idle' }: IconProps) {
  const hand = useSharedValue(0);
  useModeAnimation(mode, [hand], [0], (m) => {
    if (m === 'send') hand.set(withTiming(360, { duration: 700, easing: inOut }));
    else hand.set(withRepeat(withTiming(360, { duration: m === 'live' ? 1200 : 4000, easing: Easing.linear }), -1));
  });
  const handStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${hand.get()}deg` }] }));
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox={`0 0 ${VB} ${VB}`}>
        <Circle cx={12} cy={12} r={9} fill={c} fillOpacity={TINT} stroke={c} strokeWidth={STROKE} />
        <Path d="M12 12l3.4 2.2" stroke={c} strokeWidth={STROKE} strokeLinecap="round" />
      </Svg>
      {/* The minute hand: the layer is the full grid, so it rotates around its centre (12, 12). */}
      <Layer size={size} style={handStyle}>
        <Path d="M12 12V6.8" stroke={c} strokeWidth={STROKE} strokeLinecap="round" />
      </Layer>
      <Layer size={size}>
        <Circle cx={12} cy={12} r={1.2} fill={c} />
      </Layer>
    </View>
  );
}

// ---------------------------------------------------------------- car front (stuck in traffic)

export function TrafficIcon({ size = 26, color: c, mode = 'idle' }: IconProps) {
  const dip = useSharedValue(0);
  const amber = useSharedValue(0);
  useModeAnimation(mode, [dip, amber], [0, 0], (m) => {
    if (m === 'send') {
      dip.set(withSequence(withTiming(1, { duration: 120 }), withSpring(0, { damping: 7, stiffness: 240 })));
      // 4 flashes, 350 ms each.
      const flash = () => withSequence(withTiming(1, { duration: 175 }), withTiming(0, { duration: 175 }));
      amber.set(withSequence(flash(), flash(), flash(), flash()));
    } else {
      amber.set(withRepeat(withSequence(withTiming(1, { duration: 300 }), withTiming(0, { duration: 300 }), withTiming(0, { duration: 600 })), -1));
    }
  });
  const unit = size / VB;
  const carStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: 1.5 * unit * dip.get() }, { scaleY: 1 - 0.04 * dip.get() }],
  }));
  const lampStyle = useAnimatedStyle(() => ({ opacity: amber.get() }));
  return (
    <Animated.View style={[{ width: size, height: size }, carStyle]}>
      <Svg width={size} height={size} viewBox={`0 0 ${VB} ${VB}`}>
        <Path
          d="M4 11.5l1.7-4.4A2 2 0 017.6 5.8h8.8a2 2 0 011.9 1.3l1.7 4.4"
          fill="none"
          stroke={c}
          strokeWidth={STROKE}
          strokeLinejoin="round"
        />
        <Rect x={3} y={11} width={18} height={6.5} rx={2} fill={c} fillOpacity={TINT} stroke={c} strokeWidth={STROKE} />
        <Path d="M5.5 17.5v1.7M18.5 17.5v1.7" stroke={c} strokeWidth={2.4} strokeLinecap="round" />
        <Circle cx={7.3} cy={14.2} r={1.5} fill={c} />
        <Circle cx={16.7} cy={14.2} r={1.5} fill={c} />
      </Svg>
      {/* The lamps flash amber over their base colour. */}
      <Layer size={size} style={lampStyle}>
        <Circle cx={7.3} cy={14.2} r={1.5} fill={LAMP_AMBER} />
        <Circle cx={16.7} cy={14.2} r={1.5} fill={LAMP_AMBER} />
      </Layer>
    </Animated.View>
  );
}

// ---------------------------------------------------------------- passenger with "!" (passenger issue)

export function PassengerIcon({ size = 26, color: c, mode = 'idle', badgeInk }: IconProps & { badgeInk: string }) {
  const badge = useSharedValue(1);
  const hop = useSharedValue(0);
  useModeAnimation(mode, [badge, hop], [1, 0], (m) => {
    if (m === 'send') {
      badge.set(withSequence(withTiming(1.35, { duration: 140 }), withSpring(1, { damping: 7, stiffness: 260 })));
      hop.set(withSequence(withTiming(-5, { duration: 160, easing: Easing.out(Easing.quad) }), withSpring(0, { damping: 6, stiffness: 260 })));
      return;
    }
    badge.set(withRepeat(withSequence(withTiming(1.22, { duration: 550, easing: inOut }), withTiming(1, { duration: 550, easing: inOut })), -1));
    if (m === 'live') {
      hop.set(withRepeat(withSequence(withTiming(-4, { duration: 300, easing: inOut }), withTiming(0, { duration: 800, easing: inOut })), -1));
    }
  });
  const unit = size / VB;
  const figureStyle = useAnimatedStyle(() => ({ transform: [{ translateY: hop.get() * unit }] }));
  const badgeStyle = useAnimatedStyle(() => ({ transform: [{ scale: badge.get() }] }));
  return (
    <View style={{ width: size, height: size }}>
      <Layer size={size} style={figureStyle}>
        <Circle cx={10.5} cy={8} r={3.6} fill={c} fillOpacity={TINT} stroke={c} strokeWidth={STROKE} />
        <Path
          d="M3.8 20c.4-3.6 3.2-6 6.7-6s6.3 2.4 6.7 6"
          fill={c}
          fillOpacity={TINT}
          stroke={c}
          strokeWidth={STROKE}
          strokeLinecap="round"
        />
      </Layer>
      {/* The badge scales around its own centre (18.6, 6.4); "!" is cut out in the tile's colour. */}
      <Layer size={size} style={[{ transformOrigin: origin(18.6, 6.4) }, badgeStyle]}>
        <G>
          <Circle cx={18.6} cy={6.4} r={3.6} fill={c} />
          <Path d="M18.6 4.6v2.2" stroke={badgeInk} strokeWidth={1.7} strokeLinecap="round" />
          <Circle cx={18.6} cy={8.5} r={0.9} fill={badgeInk} />
        </G>
      </Layer>
    </View>
  );
}

// ---------------------------------------------------------------- wrench (breakdown, popup only)

export function WrenchIcon({ size = 26, color, mode = 'idle' }: IconProps) {
  const wobble = useSharedValue(0);
  useModeAnimation(mode, [wobble], [0], () => {
    wobble.set(
      withRepeat(
        withSequence(
          withTiming(-14, { duration: 140, easing: inOut }),
          withTiming(14, { duration: 280, easing: inOut }),
          withTiming(0, { duration: 140, easing: inOut }),
          withTiming(0, { duration: 400 }),
        ),
        -1,
      ),
    );
  });
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${wobble.get()}deg` }] }));
  return (
    <Animated.View style={[styles.center, { width: size, height: size }, style]}>
      <MaterialCommunityIcons name="wrench-outline" size={size} color={color} />
    </Animated.View>
  );
}

/** The icon for a report code. `badgeInk` is the colour of the tile behind the icon. */
export function ReportIcon({ code, badgeInk, ...props }: IconProps & { code: ReportCode; badgeInk: string }) {
  switch (code) {
    case 'delay_10':
      return <ClockIcon {...props} />;
    case 'traffic':
      return <TrafficIcon {...props} />;
    case 'passenger_issue':
      return <PassengerIcon {...props} badgeInk={badgeInk} />;
    case 'breakdown':
      return <WrenchIcon {...props} />;
  }
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
});
