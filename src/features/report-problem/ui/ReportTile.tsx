import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import type { ReportCode } from '../../../entities/assignment/core';
import { haptics } from '../../../shared/lib/haptics';
import { ReportIcon } from './ReportIcons';
import { fonts, radius, tripMotion, useTheme } from '../../../shared/ui/theme';
import { t } from '../i18n';

/**
 * One report in the Need help panel. Tap: the icon plays its "send" animation, then the report goes
 * out. Sent and still active: the tile turns YELLOW (dispatch knows, the problem is still open;
 * green stays for finished things), a ✓ badge springs in and the icon keeps a quiet loop.
 * A second tap while active withdraws the report (the tile goes back to plain). A tap while the first
 * one is still sending only shakes the tile, so a double tap with gloves neither sends twice nor undoes.
 */
export function ReportTile({
  code,
  label,
  active,
  animate,
  disabled,
  onSend,
  onCancel,
}: {
  code: ReportCode;
  label: string;
  /** Sent and still within its cooldown. */
  active: boolean;
  /** Loops run only while the screen is focused. */
  animate: boolean;
  disabled?: boolean;
  onSend: () => void;
  /** Second tap on an active tile: withdraw the report. */
  onCancel: () => void;
}) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  // The icon's "send" move plays while this is set (from the tap until the report shows as active).
  const [sendingIcon, setSendingIcon] = useState(false);
  // Set on the first press until the report shows as active: a double tap with gloves must not send twice.
  const [sending, setSending] = useState(false);
  if (sending && active) setSending(false);
  if (sendingIcon && active) setSendingIcon(false);
  const mode = sendingIcon ? 'send' : active && animate ? 'active' : 'idle';

  const shake = useSharedValue(0);
  const badge = useSharedValue(active ? 1 : 0);
  useEffect(() => {
    badge.set(
      active
        ? reduced
          ? 1
          : withSpring(1, { damping: 9, stiffness: 260, overshootClamping: false })
        : withTiming(0, { duration: tripMotion.badgePop / 2 }),
    );
  }, [active, reduced, badge]);

  const press = () => {
    if (active && !sending) {
      haptics.reportSent();
      onCancel();
      return;
    }
    if (sending) {
      if (!reduced) {
        const q = tripMotion.shake / 6;
        shake.set(
          withSequence(
            withTiming(-6, { duration: q }),
            withTiming(6, { duration: q * 2 }),
            withTiming(-4, { duration: q * 2 }),
            withTiming(0, { duration: q }),
          ),
        );
      }
      return;
    }
    haptics.reportSent();
    setSending(true);
    setSendingIcon(true);
    // Let the icon finish its one-off "send" move, then send (the popup rises at that point).
    setTimeout(onSend, reduced ? 0 : tripMotion.sendIcon);
  };

  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.get() }] }));
  const badgeStyle = useAnimatedStyle(() => ({ transform: [{ scale: badge.get() }], opacity: Math.min(1, badge.get() * 2) }));

  return (
    // Stretch: the three tiles in a row are always the same height.
    <Animated.View style={[{ flex: 1, alignSelf: 'stretch' }, shakeStyle]}>
      <Pressable
        onPress={press}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: !!disabled, selected: active }}
        accessibilityHint={active ? t('tile.hintActive') : t('tile.hint')}
        style={({ pressed }) => [
          styles.tile,
          {
            backgroundColor: active ? colors.warnSoft : colors.surface,
            borderColor: active ? colors.warn : 'transparent',
          },
          pressed && { transform: [{ scale: 0.97 }] },
        ]}
      >
        <View style={[styles.iconTile, { backgroundColor: active ? colors.warn : colors.surface2 }]}>
          <ReportIcon
            code={code}
            size={26}
            color={active ? colors.onWarn : colors.ink}
            badgeInk={active ? colors.warn : colors.surface2}
            mode={mode}
          />
        </View>
        <Text style={[styles.label, { color: active ? colors.warnInk : colors.ink }]} numberOfLines={2} textBreakStrategy="balanced">
          {label}
        </Text>
        <Animated.View style={[styles.badge, { backgroundColor: colors.warn }, badgeStyle]} pointerEvents="none">
          <Text style={[styles.badgeText, { color: colors.onWarn }]}>✓</Text>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Top-aligned, so the icons sit on one line whatever the label length.
  tile: {
    flex: 1,
    minHeight: 112,
    borderRadius: radius.md,
    borderWidth: 1.5,
    paddingTop: 16,
    paddingHorizontal: 8,
    paddingBottom: 12,
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 10,
  },
  iconTile: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  label: { fontFamily: fonts[700], fontSize: 14, lineHeight: 18, textAlign: 'center' },
  badge: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontFamily: fonts[800], fontSize: 12, lineHeight: 14 },
});
