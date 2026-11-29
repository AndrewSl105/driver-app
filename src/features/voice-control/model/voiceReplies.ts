import * as Speech from 'expo-speech';
import { useSyncExternalStore } from 'react';
import { preferences } from '../../../shared/lib/storage/preferences';

/**
 * Spoken voice replies (expo-speech, which ships in Expo Go), behind the "Speak replies" setting.
 * Off by default: the reply is always shown as a caption in the listening sheet anyway.
 */
let enabled = false;
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  preferences
    .loadSpeakReplies()
    .then((on) => {
      enabled = on;
      emit();
    })
    .catch(() => {});
}

export const voiceReplies = {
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
    if (!on) Speech.stop().catch(() => {});
    preferences.saveSpeakReplies(on).catch(() => {});
  },
  /** Says the reply if enabled. Stops whatever was still being said, so replies never queue up. */
  say(text: string) {
    ensureLoaded();
    if (!enabled) return;
    Speech.stop()
      .catch(() => {})
      .finally(() => Speech.speak(text, { language: /[а-яіїєґ]/i.test(text) ? 'uk-UA' : 'en-GB' }));
  },
  stop() {
    Speech.stop().catch(() => {});
  },
};

export function useSpeakReplies(): boolean {
  return useSyncExternalStore(voiceReplies.subscribe, voiceReplies.get, voiceReplies.get);
}
