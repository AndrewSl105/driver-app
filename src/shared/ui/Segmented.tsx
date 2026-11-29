import { Pressable, StyleSheet, View } from 'react-native';
import { Txt } from './components';
import { fonts, space, useTheme } from './theme';

/** Two or three options in a row; the selected one sits on a raised surface. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  stretch = false,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  /** Fill the row with equal segments (a sheet's main control), instead of hugging the labels. */
  stretch?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.segment, { backgroundColor: colors.surface2 }]} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = value === o.value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={[
              styles.segmentItem,
              stretch && styles.segmentItemStretch,
              on && {
                backgroundColor: colors.surface,
                boxShadow: '0px 1px 3px rgba(0,0,0,0.15)',
              },
            ]}
          >
            <Txt style={{ fontFamily: fonts[700] }}>{o.label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', borderRadius: 12, padding: 3, gap: 3 },
  segmentItem: {
    minHeight: 44,
    minWidth: 64,
    paddingHorizontal: space[3],
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentItemStretch: { flex: 1, minHeight: 52 },
});
