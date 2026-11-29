import { Platform } from 'react-native';
import Animated, { useAnimatedProps, type DerivedValue } from 'react-native-reanimated';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

/**
 * A side-view bus facing right, on a 32-unit grid (readable at 38 px): body in `color`, three light
 * windows, a tailpipe at the rear bottom and two wheels with spokes so their rotation shows.
 *
 * Optional shared values drive it on the UI thread:
 *  - `wheelDeg`: wheel rotation in degrees, each wheel around its own centre;
 *  - `bob`: vertical offset of the body (not the wheels), in grid units.
 *
 * Native react-native-svg takes a `matrix` prop that Reanimated can write directly; on web the
 * same group takes an SVG `transform` string.
 */
const AnimatedG = Animated.createAnimatedComponent(G);
const WEB = Platform.OS === 'web';
/** Native groups take `matrix`, web groups an SVG `transform` string. */
type GroupTransform = { matrix?: number[]; transform?: string };

const WHEELS = [
  { cx: 10, cy: 23 },
  { cx: 23, cy: 23 },
] as const;
const WHEEL_R = 3.1;
const WHEEL_INK = '#1d2030';
const WINDOW = '#bcd3ff';

/** Tailpipe centre in grid units, for effects that start there (exhaust). */
export const BUS_TAILPIPE = { x: 3.7, y: 20.3 } as const;
export const BUS_VIEWBOX = 32;

export function BusSideIcon({
  size = 38,
  color,
  wheelDeg,
  bob,
}: {
  size?: number;
  color: string;
  wheelDeg?: DerivedValue<number>;
  bob?: DerivedValue<number>;
}) {
  const bodyProps = useAnimatedProps((): GroupTransform => {
    const y = bob ? bob.get() : 0;
    return WEB ? { transform: `translate(0 ${y})` } : { matrix: [1, 0, 0, 1, 0, y] };
  });

  return (
    <Svg width={size} height={size} viewBox={`0 0 ${BUS_VIEWBOX} ${BUS_VIEWBOX}`}>
      <AnimatedG animatedProps={bodyProps}>
        <Path
          d="M4 9.5a3 3 0 013-3h15.5c2.2 0 4.2 1.4 4.9 3.5l1.3 4a3 3 0 01.3 1.3V21a2 2 0 01-2 2H6a2 2 0 01-2-2z"
          fill={color}
        />
        <Path d="M7 10h4v4H7zM13 10h4v4h-4zM19 10h3.6a1 1 0 01.95.7L24.8 14H19z" fill={WINDOW} />
        <Rect x={2.4} y={19.4} width={2.6} height={1.8} rx={0.6} fill={color} />
      </AnimatedG>
      {WHEELS.map((w) => (
        <Wheel key={w.cx} cx={w.cx} cy={w.cy} deg={wheelDeg} />
      ))}
    </Svg>
  );
}

function Wheel({ cx, cy, deg }: { cx: number; cy: number; deg?: DerivedValue<number> }) {
  const props = useAnimatedProps((): GroupTransform => {
    const d = deg ? deg.get() : 0;
    if (WEB) return { transform: `rotate(${d} ${cx} ${cy})` };
    // Rotation by d around (cx, cy), as an SVG matrix [a b c d e f].
    const r = (d * Math.PI) / 180;
    const cos = Math.cos(r);
    const sin = Math.sin(r);
    return { matrix: [cos, sin, -sin, cos, cx - cos * cx + sin * cy, cy - sin * cx - cos * cy] };
  });
  return (
    <AnimatedG animatedProps={props}>
      <Circle cx={cx} cy={cy} r={WHEEL_R} fill={WHEEL_INK} stroke="#ffffff" strokeWidth={1.2} />
      <Path d={`M${cx} ${cy - 2.4}v4.8M${cx - 2.4} ${cy}h4.8`} stroke="#ffffff" strokeWidth={0.9} strokeLinecap="round" />
    </AnimatedG>
  );
}
