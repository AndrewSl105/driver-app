import { useState } from 'react';
import { Linking, Platform, StyleSheet, Text, View } from 'react-native';
import { directionsUrl, MAPS_APP_LABEL, type MapsApp } from '../model/navigation';
import { actionCopy, emptyCopy } from '../../../shared/lib/copy';
import type { GeoPoint } from '../../../entities/assignment/core';
import { useAuth } from '../../../entities/session';
import { dialDispatch } from '../../../shared/ui/CallRow';
import { Button, Txt } from '../../../shared/ui/components';
import { useSheet } from '../../../shared/ui/SheetHost';
import { StateArt } from '../../../shared/ui/states';
import { fonts, space, useTheme } from '../../../shared/ui/theme';
import { t } from '../i18n';

const MAPS_APPS: MapsApp[] = Platform.OS === 'ios' ? ['apple', 'google', 'waze'] : ['google', 'waze'];

/** Debug "Maps can't open": the next openURL is treated as failed, as if no maps app answered. */
let failNextOpen = false;
export const simulateMapsFailure = (on: boolean) => {
  failNextOpen = on;
};
export const isSimulatingMapsFailure = () => failNextOpen;

async function openMaps(url: string): Promise<void> {
  if (failNextOpen) {
    failNextOpen = false;
    throw new Error('simulated: no maps app');
  }
  await Linking.openURL(url);
}

/**
 * "Navigate" opens a small non-blocking sheet to pick the maps app (swipe down or tap outside to close).
 * If there's nowhere to navigate to, or the maps app doesn't open, the button turns into an inline card:
 * the address (selectable, to copy) and Call dispatch. Never a dead button.
 */
export function NavigateButton({ place, location, label = t('button.label') }: { place: string; location?: GeoPoint; label?: string }) {
  const sheet = useSheet();
  const [failed, setFailed] = useState(false);
  const id = `navigate:${place}`;
  const nowhere = !place.trim() && !location;
  if (failed || nowhere) return <MapsUnavailable place={place} />;
  return (
    <Button
      label={t('button.withIcon', { label })}
      variant="outline"
      accessibilityHint={t('button.hint', { place })}
      onPress={() =>
        sheet.open({
          id,
          accessibilityLabel: t('button.sheetA11y', { place }),
          render: () => (
            <MapsChooser
              place={place}
              location={location}
              onPick={(app) => {
                sheet.close(id);
                openMaps(directionsUrl(app, place, location)).catch((err) => {
                  console.warn('[maps] could not open', err);
                  setFailed(true);
                });
              }}
            />
          ),
        })
      }
    />
  );
}

/** expo-clipboard isn't a dependency: the address is selectable text instead of a Copy button. */
function MapsUnavailable({ place }: { place: string }) {
  const { colors } = useTheme();
  const { session } = useAuth();
  const phone = session?.dispatch.phone;
  const address = place.trim();
  return (
    // It replaces the button inside the place card, so it is an inset panel rather than a second card.
    <View style={[styles.card, { backgroundColor: colors.surface2 }]}>
      <View style={styles.row}>
        <StateArt icon="pin-off" tone="danger" colors={colors} size={52} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.ink }]} accessibilityRole="alert">
            {emptyCopy.mapsFailed}
          </Text>
          <Text style={[styles.address, { color: colors.inkMuted }]} selectable>
            {address || emptyCopy.noAddress}
          </Text>
        </View>
      </View>
      {address ? (
        <Txt variant="caption" color={colors.inkMuted}>
          {emptyCopy.mapsCopyHint}
        </Txt>
      ) : null}
      {phone ? <Button label={actionCopy.callDispatch} variant="outline" onPress={() => dialDispatch(phone)} /> : null}
    </View>
  );
}

function MapsChooser({ place, location, onPick }: { place: string; location?: GeoPoint; onPick: (app: MapsApp) => void }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space[2] + 2 }}>
      <Txt variant="title">{t('chooser.title')}</Txt>
      <Txt color={colors.inkMuted} style={{ marginBottom: space[2] }}>
        {place}
      </Txt>
      {MAPS_APPS.map((app, i) => (
        <Button key={app} label={MAPS_APP_LABEL[app]} variant={i === 0 ? 'primary' : 'secondary'} onPress={() => onPick(app)} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[3], padding: space[4], borderRadius: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  title: { fontFamily: fonts[700], fontSize: 16, lineHeight: 21 },
  address: { fontFamily: fonts[500], fontSize: 14, lineHeight: 19, marginTop: 2 },
});
