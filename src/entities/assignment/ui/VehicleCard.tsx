import { useEffect, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { t } from '../i18n';
import { capacity, plateForSpeech } from '../model/capacity';
import type { Assignment } from '../model/types';
import { BusFrontIcon, RouteIcon, SuitcaseIcon, UsersIcon } from '../../../shared/ui/icons/VehicleIcons';
import { cardChrome, easing, fonts, useTheme } from '../../../shared/ui/theme';

const TYPE = {
  shuttle: {
    label: t('vehicleCard.shuttle.label'),
    sub: t('vehicleCard.shuttle.sub'),
    a11yLabel: t('vehicleCard.shuttle.a11yLabel'),
    a11ySub: t('vehicleCard.shuttle.a11ySub'),
    Icon: RouteIcon,
  },
  transfer: {
    label: t('vehicleCard.transfer.label'),
    sub: t('vehicleCard.transfer.sub'),
    a11yLabel: t('vehicleCard.transfer.a11yLabel'),
    a11ySub: t('vehicleCard.transfer.a11ySub'),
    Icon: SuitcaseIcon,
  },
} as const;

/** EU-style plate colours: the same in Day and Night, like the real plate. */
const PLATE_INK = '#1d2030';
const PLATE_BLUE = '#1f4fbf';
const GAUGE_MS = 600;

/**
 * Bus and load, before the trip: row 1 is the plate and the job type, row 2 the passengers against
 * the seats with a gauge. Everything is left-aligned on the 40 px icon tiles (icons at x 20, text at 72).
 */
export function VehicleCard({ assignment: a }: { assignment: Pick<Assignment, 'bus' | 'type' | 'passengers' | 'boarded'> }) {
  const { colors, scheme } = useTheme();
  const type = TYPE[a.type];
  const load = capacity(a);

  return (
    <View style={[styles.card, { backgroundColor: colors.surface }, cardChrome(colors, scheme)]}>
      <View
        style={styles.row}
        accessible
        accessibilityLabel={t('vehicleCard.a11yLabel', { plate: plateForSpeech(a.bus.plate), type: type.a11yLabel, sub: type.a11ySub })}
      >
        <IconTile>
          <BusFrontIcon color={colors.ink} />
        </IconTile>
        <Plate text={a.bus.plate} />
        <View style={styles.type}>
          <View style={styles.typeLine}>
            <type.Icon size={18} color={colors.ink} />
            <Text style={[styles.typeText, { color: colors.ink }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              {type.label}
            </Text>
          </View>
          <Text style={[styles.sub, { color: colors.inkMuted, textAlign: 'right' }]} numberOfLines={2}>
            {type.sub}
          </Text>
        </View>
      </View>

      <View style={[styles.row, styles.second, { borderTopColor: colors.line }]} accessible accessibilityLabel={load.accessibilityLabel}>
        <IconTile>
          <UsersIcon color={colors.ink} />
        </IconTile>
        <View style={{ flex: 1 }}>
          <Text style={[styles.value, { color: colors.ink }]}>
            {load.value}
            <Text style={styles.unit}> {load.unit}</Text>
          </Text>
          <Text style={[styles.sub, { color: colors.inkMuted }]}>{load.sub}</Text>
          <Gauge
            track={colors.surface2}
            expected={load.expectedFraction}
            boarded={load.boardedFraction}
            expectedColor={load.overBy > 0 && load.boardedFraction === null ? colors.danger : colors.brand}
            boardedColor={load.overBy > 0 ? colors.danger : colors.success}
          />
          {load.warning ? <Text style={[styles.warning, { color: colors.danger }]}>{load.warning}</Text> : null}
        </View>
      </View>
    </View>
  );
}

function IconTile({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return <View style={[styles.iconTile, { backgroundColor: colors.surface2 }]}>{children}</View>;
}

/** "ABC-123" on a white EU plate with the blue country strip. Decorative: the row label reads it out. */
function Plate({ text }: { text: string }) {
  return (
    <View style={styles.plate} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <View style={styles.plateStrip}>
        <Text style={styles.plateCountry} allowFontScaling={false}>
          D
        </Text>
      </View>
      <Text style={styles.plateText} numberOfLines={1} maxFontSizeMultiplier={1.3}>
        {text}
      </Text>
    </View>
  );
}

/**
 * The load gauge. Before boarding one segment (expected); after, the boarded count in success over a
 * 30 % brand segment for the expected. Widths grow from 0 on mount over 600 ms; Reduce Motion: no motion.
 */
function Gauge({
  track,
  expected,
  boarded,
  expectedColor,
  boardedColor,
}: {
  track: string;
  expected: number;
  boarded: number | null;
  expectedColor: string;
  boardedColor: string;
}) {
  const reduced = useReducedMotion();
  const exp = useSharedValue(reduced ? expected : 0);
  const brd = useSharedValue(reduced ? (boarded ?? 0) : 0);
  useEffect(() => {
    const to = (v: SharedValue<number>, target: number) =>
      v.set(reduced ? target : withTiming(target, { duration: GAUGE_MS, easing: easing.out }));
    to(exp, expected);
    to(brd, boarded ?? 0);
  }, [expected, boarded, reduced, exp, brd]);
  const expStyle = useAnimatedStyle(() => ({ width: `${exp.get() * 100}%` }));
  const brdStyle = useAnimatedStyle(() => ({ width: `${brd.get() * 100}%` }));
  return (
    <View style={[styles.track, { backgroundColor: track }]}>
      <Animated.View style={[styles.fill, { backgroundColor: expectedColor, opacity: boarded === null ? 1 : 0.3 }, expStyle]} />
      {boarded !== null ? <Animated.View style={[styles.fill, { backgroundColor: boardedColor }, brdStyle]} /> : null}
    </View>
  );
}

const ICON_TILE = 40;

const styles = StyleSheet.create({
  card: { borderRadius: 24, padding: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  second: { marginTop: 16, paddingTop: 16, borderTopWidth: 1, alignItems: 'flex-start' },
  iconTile: { width: ICON_TILE, height: ICON_TILE, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  plate: {
    flexDirection: 'row',
    height: 34,
    borderWidth: 1.5,
    borderColor: PLATE_INK,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    overflow: 'hidden',
    flexShrink: 0,
  },
  plateStrip: { width: 12, backgroundColor: PLATE_BLUE, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 3 },
  plateCountry: { color: '#ffffff', fontFamily: fonts[800], fontSize: 9, lineHeight: 10 },
  plateText: {
    alignSelf: 'center',
    paddingHorizontal: 10,
    color: PLATE_INK,
    fontFamily: fonts[800],
    fontSize: 18,
    letterSpacing: 1,
    fontVariant: ['tabular-nums'],
  },
  // Measured at 360 dp: "ABC-123" leaves ~3 px; a longer plate or 1.3x text squeezes this column, so it
  // shrinks (label scales down, sub wraps to two lines) instead of pushing the plate out.
  type: { flex: 1, minWidth: 0, alignItems: 'flex-end' },
  typeLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  typeText: { fontFamily: fonts[700], fontSize: 16, lineHeight: 20, flexShrink: 1 },
  sub: { fontFamily: fonts[500], fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] },
  value: { fontFamily: fonts[800], fontSize: 20, lineHeight: 24, fontVariant: ['tabular-nums'] },
  unit: { fontFamily: fonts[600], fontSize: 16 },
  track: { height: 8, borderRadius: 4, marginTop: 10, overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 4 },
  warning: { marginTop: 8, fontFamily: fonts[700], fontSize: 13, lineHeight: 18 },
});
