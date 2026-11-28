import { Linking, Platform, View } from 'react-native';
import { directionsUrl, MAPS_APP_LABEL, type MapsApp } from '../domain/navigation';
import type { GeoPoint } from '../domain/types';
import { Button, Txt } from './components';
import { useSheet } from './SheetHost';
import { space, useTheme } from './theme';

const MAPS_APPS: MapsApp[] = Platform.OS === 'ios' ? ['apple', 'google', 'waze'] : ['google', 'waze'];

/** "Navigate" opens a small non-blocking sheet to pick the maps app (swipe down or tap outside to close). */
export function NavigateButton({ place, location, label = 'Navigate' }: { place: string; location?: GeoPoint; label?: string }) {
  const sheet = useSheet();
  const id = `navigate:${place}`;
  return (
    <Button
      label={`➤  ${label}`}
      variant="outline"
      accessibilityHint={`Choose a maps app for directions to ${place}`}
      onPress={() =>
        sheet.open({
          id,
          accessibilityLabel: `Directions to ${place}`,
          render: () => <MapsChooser place={place} location={location} onPick={() => sheet.close(id)} />,
        })
      }
    />
  );
}

function MapsChooser({ place, location, onPick }: { place: string; location?: GeoPoint; onPick: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space[2] + 2 }}>
      <Txt variant="title">Directions</Txt>
      <Txt color={colors.inkMuted} style={{ marginBottom: space[2] }}>
        {place}
      </Txt>
      {MAPS_APPS.map((app, i) => (
        <Button
          key={app}
          label={MAPS_APP_LABEL[app]}
          variant={i === 0 ? 'primary' : 'secondary'}
          onPress={() => {
            onPick();
            Linking.openURL(directionsUrl(app, place, location)).catch(() => {});
          }}
        />
      ))}
    </View>
  );
}
