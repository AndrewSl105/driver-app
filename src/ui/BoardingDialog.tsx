import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from './components';
import { colors, font, radius, space, tapTarget } from './theme';

/**
 * Head count on "Start trip". For factory shuttles, "40 of 42 boarded" is the number the client
 * pays for and the one dispatch asks about, so it's captured at the moment it's known.
 * Defaults to the expected count: the common case is one tap.
 * Mounted only while open, so every opening starts from the expected count.
 */
export function BoardingDialog({
  expected,
  seats,
  onConfirm,
  onCancel,
}: {
  expected: number;
  seats: number;
  onConfirm: (boarded: number) => void;
  onCancel: () => void;
}) {
  const [count, setCount] = useState(expected);

  const max = Math.max(seats, expected);
  const step = (d: number) => setCount((c) => Math.min(max, Math.max(0, c + d)));
  const missing = expected - count;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>How many passengers boarded?</Text>

          <View style={styles.counter}>
            <Stepper label="−" onPress={() => step(-1)} disabled={count <= 0} a11y="One fewer" />
            <View style={styles.value} accessibilityLiveRegion="polite">
              <Text style={styles.count}>{count}</Text>
              <Text style={styles.of}>of {expected} expected</Text>
            </View>
            <Stepper label="+" onPress={() => step(1)} disabled={count >= max} a11y="One more" />
          </View>

          <Text style={[styles.diff, missing > 0 && { color: colors.danger }]}>
            {missing === 0 ? 'Everyone on board' : missing > 0 ? `${missing} missing` : `${-missing} more than expected`}
          </Text>

          {count !== expected ? (
            <Button label={`Reset to ${expected}`} variant="secondary" onPress={() => setCount(expected)} />
          ) : null}
          <Button label={`Start trip · ${count} on board`} size="large" onPress={() => onConfirm(count)} />
          <Button label="Cancel" variant="secondary" onPress={onCancel} />
        </View>
      </View>
    </Modal>
  );
}

function Stepper({ label, onPress, disabled, a11y }: { label: string; onPress: () => void; disabled: boolean; a11y: string }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      hitSlop={8}
      style={({ pressed }) => [styles.stepper, disabled && { opacity: 0.35 }, pressed && { opacity: 0.7 }]}
    >
      <Text style={styles.stepperText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.md,
    borderTopRightRadius: radius.md,
    padding: space.xl,
    paddingBottom: 40,
    gap: space.md,
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  title: { fontSize: font.title, fontWeight: '800', color: colors.text, textAlign: 'center' },
  counter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: space.md },
  stepper: {
    width: tapTarget.primary + 8,
    height: tapTarget.primary + 8,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperText: { fontSize: 40, fontWeight: '700', color: colors.text, lineHeight: 44 },
  value: { alignItems: 'center' },
  count: { fontSize: 64, fontWeight: '900', color: colors.text, fontVariant: ['tabular-nums'] },
  of: { fontSize: font.body, color: colors.textMuted },
  diff: { textAlign: 'center', fontSize: font.body, fontWeight: '700', color: colors.ok },
});
