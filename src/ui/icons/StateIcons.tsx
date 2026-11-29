import Svg, { Circle, Path, Rect } from 'react-native-svg';

/**
 * Illustrations for the empty and error states, from the "Empty and error states" reference.
 * Drawn on a 48-unit grid in the app's icon family: round caps, one stroke weight, a 12% tint fill.
 * At the standard 56 px they render with a ~3.5 px stroke, matching the 2 px family at 24 px icons.
 */

export type StateIconName =
  | 'calendar'
  | 'calendar-check'
  | 'cloud-off'
  | 'server'
  | 'lock'
  | 'swap-document'
  | 'route'
  | 'warning'
  | 'pin-off';

const W = 3;
const FILL = 0.12;

export function StateIcon({ name, size = 56, color }: { name: StateIconName; size?: number; color: string }) {
  const stroke = { stroke: color, strokeWidth: W, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const tint = { fill: color, fillOpacity: FILL };
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" accessible={false}>
      {name === 'calendar' || name === 'calendar-check' ? (
        <>
          <Rect x={7} y={10} width={34} height={31} rx={7} {...tint} {...stroke} />
          <Path d="M7 19h34M16 6v8M32 6v8" fill="none" {...stroke} />
          {name === 'calendar' ? (
            <Path d="M18 29h12" fill="none" {...stroke} opacity={0.5} />
          ) : (
            <Path d="M17 29.5l5 5 9-10" fill="none" {...stroke} strokeWidth={3.2} />
          )}
        </>
      ) : null}
      {name === 'cloud-off' ? (
        <>
          <Path d="M14 36h20a8 8 0 001.4-15.9A11 11 0 0014.6 17 9.5 9.5 0 0014 36z" {...tint} {...stroke} />
          <Path d="M8 8l32 32" fill="none" {...stroke} strokeWidth={3.2} />
        </>
      ) : null}
      {name === 'server' ? (
        <>
          <Rect x={9} y={8} width={30} height={13} rx={4} {...tint} {...stroke} />
          <Rect x={9} y={27} width={30} height={13} rx={4} {...tint} {...stroke} />
          <Circle cx={16} cy={14.5} r={2} fill={color} />
          <Circle cx={16} cy={33.5} r={2} fill={color} />
          <Path d="M26 14.5h7M26 33.5h7" fill="none" {...stroke} />
        </>
      ) : null}
      {name === 'lock' ? (
        <>
          <Rect x={10} y={21} width={28} height={20} rx={6} {...tint} {...stroke} />
          <Path d="M16 21v-5a8 8 0 0116 0v5" fill="none" {...stroke} />
          <Path d="M24 29v5" fill="none" {...stroke} strokeWidth={3.2} />
        </>
      ) : null}
      {name === 'swap-document' ? (
        <>
          <Rect x={8} y={9} width={24} height={26} rx={6} {...tint} {...stroke} />
          <Path d="M14 17h12M14 24h8" fill="none" {...stroke} />
          <Path d="M30 30l6 6 6-6M36 36V22" fill="none" {...stroke} strokeWidth={3.2} />
        </>
      ) : null}
      {name === 'route' ? (
        <>
          <Circle cx={12} cy={36} r={4.5} {...tint} {...stroke} />
          <Circle cx={36} cy={12} r={4.5} {...tint} {...stroke} />
          <Path d="M16.5 36H30a6 6 0 000-12H18a6 6 0 010-12h13.5" fill="none" {...stroke} strokeDasharray="1 6" />
        </>
      ) : null}
      {name === 'warning' ? (
        <>
          <Path d="M24 6l19 34H5z" {...tint} {...stroke} />
          <Path d="M24 19v10" fill="none" {...stroke} strokeWidth={3.4} />
          <Circle cx={24} cy={34.5} r={2.2} fill={color} />
        </>
      ) : null}
      {name === 'pin-off' ? (
        <>
          <Path d="M24 42s-12-11.3-12-20.4a12 12 0 0124 0C36 30.7 24 42 24 42z" {...tint} {...stroke} />
          <Path d="M19 17l10 10M29 17L19 27" fill="none" {...stroke} />
        </>
      ) : null}
    </Svg>
  );
}
