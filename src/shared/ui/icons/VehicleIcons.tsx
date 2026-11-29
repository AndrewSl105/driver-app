import Svg, { Circle, Path, Rect } from 'react-native-svg';

/**
 * Vehicle card icons, in the report-icon family: 24-unit grid, stroke 2 with round caps and joins,
 * and a 14 % tint fill on the main shapes.
 */
interface Props {
  size?: number;
  color: string;
}

const STROKE = 2;
const TINT = 0.14;
const line = { fill: 'none', strokeWidth: STROKE, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export function BusFrontIcon({ size = 24, color }: Props) {
  const tint = { fill: color, fillOpacity: TINT, stroke: color, strokeWidth: STROKE, strokeLinejoin: 'round' } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={5} y={3.5} width={14} height={15.5} rx={3} {...tint} />
      <Path d="M5 11h14" stroke={color} {...line} />
      <Circle cx={8.5} cy={15} r={1.2} fill={color} />
      <Circle cx={15.5} cy={15} r={1.2} fill={color} />
      <Path d="M7.5 19v1.8M16.5 19v1.8M9.5 6.5h5" stroke={color} {...line} />
    </Svg>
  );
}

export function UsersIcon({ size = 24, color }: Props) {
  const tint = { fill: color, fillOpacity: TINT, stroke: color, strokeWidth: STROKE, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={9} cy={8} r={3.4} {...tint} />
      <Path d="M3 19.5c.4-3.3 2.9-5.5 6-5.5s5.6 2.2 6 5.5" {...tint} />
      <Path d="M16 4.8a3.3 3.3 0 010 6.4M17.6 14.3c2 .6 3.2 2.5 3.4 5.2" stroke={color} {...line} />
    </Svg>
  );
}

/** Shuttle: a fixed route between two points. */
export function RouteIcon({ size = 24, color }: Props) {
  const tint = { fill: color, fillOpacity: TINT, stroke: color, strokeWidth: STROKE } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={6} cy={18} r={2.4} {...tint} />
      <Circle cx={18} cy={6} r={2.4} {...tint} />
      <Path d="M8.4 18H15a3 3 0 000-6H9a3 3 0 010-6h6.6" stroke={color} {...line} />
    </Svg>
  );
}

/** Transfer: a group with luggage. */
export function SuitcaseIcon({ size = 24, color }: Props) {
  const tint = { fill: color, fillOpacity: TINT, stroke: color, strokeWidth: STROKE, strokeLinejoin: 'round' } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={3.5} y={7} width={17} height={12.5} rx={2.5} {...tint} />
      <Path d="M9 7V5.5A1.5 1.5 0 0110.5 4h3A1.5 1.5 0 0115 5.5V7M3.5 12.5h17" stroke={color} {...line} />
    </Svg>
  );
}
