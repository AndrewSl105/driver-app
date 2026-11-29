import { useEffect, useId } from 'react';
import { Platform } from 'react-native';
import Animated, { useAnimatedProps, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, G, Line, Mask, Rect } from 'react-native-svg';
import { easing, themeMotion, type Scheme } from '../../../shared/ui/theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedG = Animated.createAnimatedComponent(G);
const WEB = Platform.OS === 'web';
/** Native groups take `matrix`, web groups an SVG `transform` string (as in BusSideIcon). */
type GroupProps = { matrix?: number[]; transform?: string; opacity?: number };

/** 24-unit grid. Sun and moon share one shape: a core circle, a "bite" cut out of it, 8 rays. */
const SUN = { core: 5, biteX: 30, biteY: -6 } as const; // the bite waits off the canvas
const MOON = { core: 9, biteX: 17.5, biteY: 6.5 } as const;
const BITE_R = 7.5;
const RAYS = [0, 45, 90, 135, 180, 225, 270, 315];
const lerp = (a: number, b: number, p: number) => {
  'worklet';
  return a + (b - a) * p;
};

/**
 * The header theme button's glyph: a sun by day, a moon at night (what's on screen now). A theme change
 * morphs one into the other over themeMotion.icon: the core grows, the bite slides in, the rays turn
 * 45° and shrink away. Reduce Motion: it just switches.
 */
export function ThemeIcon({ scheme, color, size = 24 }: { scheme: Scheme; color: string; size?: number }) {
  const reduced = useReducedMotion();
  const target = scheme === 'night' ? 1 : 0;
  const p = useSharedValue(target);
  useEffect(() => {
    p.set(reduced ? target : withTiming(target, { duration: themeMotion.icon, easing: easing.out }));
  }, [target, reduced, p]);

  const coreProps = useAnimatedProps(() => ({ r: lerp(SUN.core, MOON.core, p.get()) }));
  const biteProps = useAnimatedProps(() => ({ cx: lerp(SUN.biteX, MOON.biteX, p.get()), cy: lerp(SUN.biteY, MOON.biteY, p.get()) }));
  const raysProps = useAnimatedProps((): GroupProps => {
    const k = p.get();
    const deg = 45 * k;
    const s = lerp(1, 0.3, k);
    if (WEB) return { transform: `rotate(${deg} 12 12) translate(12 12) scale(${s}) translate(-12 -12)`, opacity: 1 - k };
    // Rotate by deg and scale by s around (12, 12), as an SVG matrix [a b c d e f].
    const r = (deg * Math.PI) / 180;
    const a = s * Math.cos(r);
    const b = s * Math.sin(r);
    return { matrix: [a, b, -b, a, 12 - a * 12 + b * 12, 12 - b * 12 - a * 12], opacity: 1 - k };
  });

  // One mask per icon instance; SVG ids can't carry React's ":" characters.
  const maskId = `theme-bite-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Defs>
        <Mask id={maskId} maskUnits="userSpaceOnUse" x={-6} y={-6} width={36} height={36}>
          <Rect x={-6} y={-6} width={36} height={36} fill="#ffffff" />
          <AnimatedCircle animatedProps={biteProps} r={BITE_R} fill="#000000" />
        </Mask>
      </Defs>
      <AnimatedCircle animatedProps={coreProps} cx={12} cy={12} fill={color} mask={`url(#${maskId})`} />
      <AnimatedG animatedProps={raysProps}>
        {RAYS.map((deg) => (
          <Line key={deg} x1={12} y1={2.2} x2={12} y2={4.4} stroke={color} strokeWidth={2} strokeLinecap="round" transform={`rotate(${deg} 12 12)`} />
        ))}
      </AnimatedG>
    </Svg>
  );
}
