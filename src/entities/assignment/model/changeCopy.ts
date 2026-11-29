import { t } from '../i18n';
import { parseWallClock } from './schedule';

/** Dispatcher change copy: field labels and values for the diff views. */
export const CHANGE_LABEL: Record<string, string> = {
  'start.time': t('change.startTime'),
  'start.place': t('change.startPlace'),
  'end.time': t('change.endTime'),
  'end.place': t('change.endPlace'),
  passengers: t('change.passengers'),
  'bus.plate': t('change.busPlate'),
};

export function formatChangeValue(v: string): string {
  try {
    return parseWallClock(v).time; // ISO time -> "05:35"
  } catch {
    return v;
  }
}
