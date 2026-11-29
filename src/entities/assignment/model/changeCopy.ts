import { parseWallClock } from './schedule';

/** Dispatcher change copy: field labels and values for the diff views. */
export const CHANGE_LABEL: Record<string, string> = {
  'start.time': 'Pickup time',
  'start.place': 'Pickup place',
  'end.time': 'Drop-off time',
  'end.place': 'Drop-off place',
  passengers: 'Passengers',
  'bus.plate': 'Bus',
};

export function formatChangeValue(v: string): string {
  try {
    return parseWallClock(v).time; // ISO time -> "05:35"
  } catch {
    return v;
  }
}
