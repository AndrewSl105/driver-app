import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { ROUTE_STOPS_VISIBLE, type RoutePlan, type RoutePoint } from '../../../entities/assignment/core';
import { NavigateButton } from '../../../features/navigate';
import { plural } from '../../../shared/lib/i18n';
import { cardChrome, fonts, space, useTheme } from '../../../shared/ui/theme';
import { t } from '../i18n';

/**
 * Pickup → stops → drop-off on one vertical rail (the job screen before the trip). Columns: time
 * (60), rail with nodes (20), content. Pickup is a brand ring with Navigate attached; drop-off is a
 * filled brand square; stops in between are hollow dots, collapsed after four.
 *
 * Every row's first line sits in a LINE-high box, so the time, the node and the name share one centre
 * line. Rail segments run from node centre to the next node's centre; nodes are opaque and drawn on top.
 */

const LINE = 24;
const ROW_GAP = 20;
const RAIL = 3;
/** "HH:mm" at 16/700 tabular is ~46 px; 60 px holds it at 130 %, adjustsFontSizeToFit backs it up. */
const TIME_MAX_SCALE = 1.3;

export function RouteCard({
  route,
  pickupPlace,
  showNavigate,
}: {
  route: RoutePlan;
  /** The full pickup place as dispatch wrote it, for the maps search. */
  pickupPlace: string;
  showNavigate: boolean;
}) {
  const { colors, scheme } = useTheme();
  const { fontScale } = useWindowDimensions();
  const [expanded, setExpanded] = useState(false);
  // Text line boxes grow with the font scale; the node boxes follow so they stay centred on the first line.
  const line = LINE * Math.max(1, fontScale);
  const center = line / 2;

  const hidden = expanded ? 0 : Math.max(0, route.stops.length - ROUTE_STOPS_VISIBLE);
  const stops = hidden > 0 ? route.stops.slice(0, ROUTE_STOPS_VISIBLE) : route.stops;

  /** Rail segment from this row to the next node's centre (the next row draws its node over the end). */
  const segment = (fromTop: number | null) => (
    <View
      style={[
        styles.segment,
        { backgroundColor: colors.line, bottom: -(ROW_GAP + center) },
        fromTop === null ? { height: ROW_GAP + center } : { top: fromTop },
      ]}
    />
  );

  return (
    <View style={[styles.card, { backgroundColor: colors.surface }, cardChrome(colors, scheme)]}>
      {/* Pickup: the rail starts below Navigate (or at the node when there's no button). */}
      <Row
        line={line}
        point={route.pickup}
        label={t('card.pickup')}
        node={<View style={[styles.ring, { borderColor: colors.brand, backgroundColor: colors.surface }]} />}
        rail={segment(showNavigate ? null : center)}
        strong
      >
        {showNavigate ? (
          <View style={styles.navigate}>
            <NavigateButton place={pickupPlace} location={route.pickup.location} label={t('card.navigate')} />
          </View>
        ) : null}
      </Row>

      {stops.map((s, i) => (
        <Row
          key={`${i}-${s.time}-${s.name}`}
          line={line}
          point={s}
          label={t('card.stop')}
          node={<View style={[styles.dot, { borderColor: colors.inkMuted, backgroundColor: colors.surface }]} />}
          rail={segment(center)}
        />
      ))}

      {hidden > 0 ? (
        <View style={[styles.row, { paddingBottom: ROW_GAP }]}>
          <View style={styles.timeCol} />
          <View style={styles.railCol}>{segment(0)}</View>
          <Pressable
            onPress={() => setExpanded(true)}
            style={[styles.content, styles.more]}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={t(`card.showMore${plural(hidden)}`, { n: hidden })}
          >
            <Text style={[styles.moreText, { color: colors.accentSky }]}>
              {t(`card.more${plural(hidden)}`, { n: hidden })}
            </Text>
          </Pressable>
        </View>
      ) : null}

      <Row
        line={line}
        point={route.dropoff}
        label={t('card.dropoff')}
        node={<View style={[styles.square, { backgroundColor: colors.brand }]} />}
        rail={null}
        strong
        last
      />
    </View>
  );
}

function Row({
  line,
  point,
  label,
  node,
  rail,
  strong,
  last,
  children,
}: {
  line: number;
  point: RoutePoint;
  /** "Pickup", "Stop", "Drop-off": spoken, and shown after the detail on pickup/drop-off. */
  label: string;
  node: ReactNode;
  rail: ReactNode;
  /** Pickup and drop-off: larger name and a "detail · label" line. */
  strong?: boolean;
  last?: boolean;
  children?: ReactNode;
}) {
  const { colors } = useTheme();
  const next = point.dayOffset > 0 ? t('row.nextDay', { n: point.dayOffset }) : null;
  const sub = strong ? (point.detail ? t('row.sub', { detail: point.detail, label }) : label) : null;
  const spoken = t('row.spoken', {
    label,
    time: point.time,
    nextDay: next ? t('row.spokenNextDay') : '',
    name: point.name,
    detail: point.detail ? t('row.spokenDetail', { detail: point.detail }) : '',
  });

  return (
    <View style={[styles.row, !last && { paddingBottom: ROW_GAP }]}>
      <View style={styles.timeCol} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={{ height: line, justifyContent: 'center' }}>
          <Text
            style={[styles.time, { color: strong ? colors.ink : colors.inkMuted }]}
            numberOfLines={1}
            maxFontSizeMultiplier={TIME_MAX_SCALE}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
          >
            {point.time}
          </Text>
        </View>
        {next ? (
          <Text style={[styles.plus, { color: colors.accentSky }]} numberOfLines={1} maxFontSizeMultiplier={TIME_MAX_SCALE}>
            {next}
          </Text>
        ) : null}
      </View>

      <View style={styles.railCol}>
        {rail}
        <View style={[styles.nodeBox, { height: line }]}>{node}</View>
      </View>

      <View style={styles.content}>
        <View accessible accessibilityLabel={spoken}>
          <View style={{ minHeight: line, justifyContent: 'center' }}>
            <Text style={[strong ? styles.nameStrong : styles.name, { color: colors.ink }]}>{point.name}</Text>
          </View>
          {sub ? <Text style={[styles.sub, { color: colors.inkMuted }]}>{sub}</Text> : null}
        </View>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 24, padding: 20 },
  row: { flexDirection: 'row' },
  timeCol: { width: 60, flexShrink: 0 },
  time: { fontFamily: fonts[700], fontSize: 16, lineHeight: 22, fontVariant: ['tabular-nums'] },
  plus: { fontFamily: fonts[800], fontSize: 12, lineHeight: 16 },
  railCol: { width: 20, flexShrink: 0, alignItems: 'center' },
  segment: { position: 'absolute', width: RAIL, borderRadius: RAIL / 2 },
  nodeBox: { justifyContent: 'center', alignItems: 'center' },
  ring: { width: 14, height: 14, borderRadius: 7, borderWidth: 3 },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  square: { width: 14, height: 14, borderRadius: 3 },
  content: { flex: 1, paddingLeft: space[3] },
  nameStrong: { fontFamily: fonts[700], fontSize: 18, lineHeight: LINE },
  name: { fontFamily: fonts[600], fontSize: 16, lineHeight: 22 },
  sub: { fontFamily: fonts[500], fontSize: 13, lineHeight: 18 },
  navigate: { marginTop: space[3] },
  more: { minHeight: LINE, justifyContent: 'center' },
  moreText: { fontFamily: fonts[700], fontSize: 14, lineHeight: 18 },
});
