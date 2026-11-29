import { View } from 'react-native';
import { StateIcon, type StateIconName } from '../icons/StateIcons';
import type { Colors } from '../theme';

/** How loud a state is. red = can't proceed · yellow = check this · muted = just empty · green = a good empty. */
export type StateTone = 'neutral' | 'danger' | 'warn' | 'success' | 'sky';

export function toneColors(tone: StateTone, c: Colors): { bg: string; fg: string } {
  switch (tone) {
    case 'danger':
      return { bg: c.dangerSoft, fg: c.danger };
    case 'warn':
      return { bg: c.warnSoft, fg: c.warnInk };
    case 'success':
      return { bg: c.successSoft, fg: c.success };
    case 'sky':
      return { bg: c.skySoft, fg: c.accentSky };
    default:
      return { bg: c.surface, fg: c.ink };
  }
}

/** The 108 px rounded square (radius 34) with a 56 px icon, tinted by tone. Smaller sizes keep the ratio. */
export function StateArt({ icon, tone, colors, size = 108 }: { icon: StateIconName; tone: StateTone; colors: Colors; size?: number }) {
  const { bg, fg } = toneColors(tone, colors);
  const neutralBg = tone === 'neutral' && size < 108 ? colors.surface2 : bg;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: Math.round((size * 34) / 108),
        backgroundColor: neutralBg,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <StateIcon name={icon} size={Math.round((size * 56) / 108)} color={fg} />
    </View>
  );
}
