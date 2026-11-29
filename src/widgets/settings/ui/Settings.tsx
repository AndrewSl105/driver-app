import { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { biometrics } from '../../../shared/lib/biometrics';
import { useAuth } from '../../../entities/session';
import { Button, Txt } from '../../../shared/ui/components';
import { keepAwakeSetting, useKeepAwakeSetting } from '../../../features/keep-awake';
import { useToast } from '../../../shared/ui/SheetHost';
import { space, useTheme, type ThemePreference } from '../../../shared/ui/theme';
import { useSpeakReplies, voiceReplies } from '../../../features/voice-control';
import { Segmented } from '../../../shared/ui/Segmented';

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'day', label: 'Day' },
  { value: 'night', label: 'Night' },
];

/**
 * The driver's settings, in one order everywhere they appear (the avatar's sheet and the foot of the
 * list): theme, Face ID unlock, keep screen on, spoken voice replies.
 */
export function SettingsRows() {
  const { colors, preference, setPreference } = useTheme();
  return (
    <>
      <View style={styles.themeRow}>
        <Txt variant="label" color={colors.inkMuted}>
          Theme
        </Txt>
        <Segmented options={THEME_OPTIONS} value={preference} onChange={setPreference} label="Theme" />
      </View>
      <FaceIdSetting />
      <KeepAwakeSetting />
      <SpeakRepliesSetting />
    </>
  );
}

/** The avatar's sheet: who is signed in, the settings, log out. */
export function SettingsSheet({ driverName, onLogout }: { driverName: string; onLogout: () => void }) {
  return (
    <View style={styles.sheet}>
      {driverName ? (
        <Txt variant="title" accessibilityRole="header">
          {driverName}
        </Txt>
      ) : null}
      <SettingsRows />
      <Button label="Log out" variant="secondary" onPress={onLogout} />
    </View>
  );
}

/** Settings: simulated Face ID unlock. Turning it on runs one (simulated) scan first. */
function FaceIdSetting() {
  const { colors } = useTheme();
  const { account, setBiometricEnabled } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const on = !!account?.biometricEnabled;
  const change = async (next: boolean) => {
    if (!next) {
      await setBiometricEnabled(false);
      toast({ text: 'Face ID unlock is off' });
      return;
    }
    setBusy(true);
    const r = await biometrics.authenticate();
    setBusy(false);
    if (r.success) {
      await setBiometricEnabled(true);
      toast({ text: 'Face ID unlock is on' });
    }
  };
  return (
    <View style={styles.switchRow}>
      <Txt variant="bodyLg">Unlock with Face ID</Txt>
      <Switch
        value={on || busy}
        onValueChange={change}
        disabled={busy}
        trackColor={{ true: colors.brand, false: colors.line }}
        accessibilityLabel="Unlock with Face ID"
        accessibilityHint="Simulated in this demo. Skips the password at the start of a shift"
      />
    </View>
  );
}

/** Keep the screen on while a trip is under way (expo-keep-awake). On by default, per device. */
function KeepAwakeSetting() {
  const { colors } = useTheme();
  const on = useKeepAwakeSetting();
  return (
    <View style={styles.switchRow}>
      <Txt variant="bodyLg">Keep screen on during trips</Txt>
      <Switch
        value={on}
        onValueChange={keepAwakeSetting.set}
        trackColor={{ true: colors.brand, false: colors.line }}
        accessibilityLabel="Keep screen on during trips"
        accessibilityHint="The screen won't dim or lock while a trip is under way"
      />
    </View>
  );
}

/** Read voice replies aloud with expo-speech. Off by default; the reply is always shown as text. */
function SpeakRepliesSetting() {
  const { colors } = useTheme();
  const on = useSpeakReplies();
  return (
    <View style={styles.switchRow}>
      <Txt variant="bodyLg">Speak voice replies</Txt>
      <Switch
        value={on}
        onValueChange={voiceReplies.set}
        trackColor={{ true: colors.brand, false: colors.line }}
        accessibilityLabel="Speak voice replies"
        accessibilityHint="Reads the voice command replies aloud"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    gap: space[3],
    paddingHorizontal: space[5],
    paddingBottom: space[4],
  },
  themeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
  },
});
