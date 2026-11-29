import { useSyncExternalStore } from 'react';
import { preferences } from '../../../shared/lib/storage/preferences';

/**
 * "Keep screen on during trips", per device. On by default (also until the saved value has loaded),
 * so a first trip never dims.
 */
let enabled = true;
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  preferences
    .loadKeepAwake()
    .then((on) => {
      enabled = on;
      emit();
    })
    .catch(() => {});
}

export const keepAwakeSetting = {
  subscribe(l: () => void) {
    ensureLoaded();
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
  get: () => enabled,
  set(on: boolean) {
    enabled = on;
    emit();
    preferences.saveKeepAwake(on).catch(() => {});
  },
};

export function useKeepAwakeSetting(): boolean {
  return useSyncExternalStore(keepAwakeSetting.subscribe, keepAwakeSetting.get, keepAwakeSetting.get);
}
