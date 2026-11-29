import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { palettes } from '../theme';

/** The mark sits on a white square in both themes, so its navy is fixed. */
export const BUS_MARK_INK = palettes.day.brand;

/**
 * The Rukh app mark: a side-view bus facing right (windows, windshield, body line, two wheels), the
 * same silhouette as the SlideToConfirm thumb, so the brand and the micro-animation match. 32-unit
 * grid, drawn at 30 px inside the 40 px white tile.
 */
export function BusMark({ size = 30, color = BUS_MARK_INK }: { size?: number; color?: string }) {
  const c = color;
  return (
    // Hidden from screen readers on the wrapper: react-native-svg passes <Svg> props straight to the web's
    // <svg> element, where React rejects these native-only names.
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} viewBox="0 0 32 32">
        <Path
          d="M3.5 10a3 3 0 013-3h16.8a4 4 0 013.8 2.7l1.6 4.8a3 3 0 01.3 1.3V21a2 2 0 01-2 2H5.5a2 2 0 01-2-2z"
          fill={c}
          fillOpacity={0.12}
          stroke={c}
          strokeWidth={2.2}
          strokeLinejoin="round"
        />
        {/* side windows */}
        <Path d="M7 11h4v4H7zM14 11h4v4h-4z" fill={c} />
        {/* windshield */}
        <Path d="M21 11h3.2l1.3 4H21z" fill={c} />
        {/* body line */}
        <Path d="M3.5 18h25" stroke={c} strokeWidth={2} strokeLinecap="round" opacity={0.45} />
        <Circle cx={9.5} cy={23} r={3} fill="#fff" stroke={c} strokeWidth={2.2} />
        <Circle cx={23} cy={23} r={3} fill="#fff" stroke={c} strokeWidth={2.2} />
      </Svg>
    </View>
  );
}
