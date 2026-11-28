import { useEffect, useState } from 'react';
import Svg, { Circle } from 'react-native-svg';

/**
 * A ring that empties over `durationMs`, for Undo windows. Ticks in React state (10×/s) rather than
 * animated SVG props, so it behaves the same on web and native. Calls onEnd once when empty.
 */
export function CountdownRing({
  durationMs,
  size = 20,
  color,
  track,
  onEnd,
}: {
  durationMs: number;
  size?: number;
  color: string;
  track: string;
  onEnd?: () => void;
}) {
  const [started] = useState(() => Date.now());
  const [left, setLeft] = useState(1);
  useEffect(() => {
    const t = setInterval(() => {
      const l = Math.max(0, 1 - (Date.now() - started) / durationMs);
      setLeft(l);
      if (l === 0) {
        clearInterval(t);
        onEnd?.();
      }
    }, 100);
    return () => clearInterval(t);
    // onEnd is read when the window ends; restarting the countdown on a new callback would be wrong.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, durationMs]);
  const r = size / 2 - 2;
  const c = 2 * Math.PI * r;
  return (
    <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
      <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={2.5} fill="none" />
      <Circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        stroke={color}
        strokeWidth={2.5}
        fill="none"
        strokeDasharray={`${c} ${c}`}
        strokeDashoffset={c * (1 - left)}
        strokeLinecap="round"
      />
    </Svg>
  );
}
