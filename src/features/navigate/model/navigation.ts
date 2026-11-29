import type { GeoPoint } from '../../../entities/assignment/core';
import { t } from '../i18n';

export type MapsApp = 'google' | 'apple' | 'waze';

export const MAPS_APP_LABEL: Record<MapsApp, string> = {
  google: t('apps.google'),
  apple: t('apps.apple'),
  waze: t('apps.waze'),
};

/**
 * Turn-by-turn directions to a place. Universal https links only: they open the app when it is
 * installed and the website otherwise, and need no URL-scheme allowlist (which Expo Go can't add).
 * Coordinates win over the address text, which is often ambiguous ("Gate 2").
 */
export function directionsUrl(app: MapsApp, place: string, location?: GeoPoint): string {
  // Coordinates come from the server: only real numbers in range go into the link.
  const valid = !!location && Number.isFinite(location.lat) && Number.isFinite(location.lng) && Math.abs(location.lat) <= 90 && Math.abs(location.lng) <= 180;
  const ll = valid ? `${location.lat},${location.lng}` : null;
  const q = encodeURIComponent(place);
  switch (app) {
    case 'google':
      return `https://www.google.com/maps/dir/?api=1&destination=${ll ?? q}&travelmode=driving`;
    case 'apple':
      return `https://maps.apple.com/?daddr=${ll ?? q}&dirflg=d`;
    case 'waze':
      return ll ? `https://waze.com/ul?ll=${ll}&navigate=yes` : `https://waze.com/ul?q=${q}&navigate=yes`;
  }
}
