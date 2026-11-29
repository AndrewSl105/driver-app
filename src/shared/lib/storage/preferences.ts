import { readJson, writeJson } from './kv';
import { storageKeys as keys } from './keys';

type ThemePreference = 'auto' | 'day' | 'night';

/** Device-wide app preferences (not tied to a driver). */
export const preferences = {
  loadTheme: async (): Promise<ThemePreference | null> => {
    const v = await readJson<string>(keys.theme);
    return v === 'auto' || v === 'day' || v === 'night' ? v : null;
  },
  saveTheme: (p: ThemePreference) => writeJson(keys.theme, p),

  /** Voice: read replies aloud (expo-speech). Off unless the driver turned it on. */
  loadSpeakReplies: async () => (await readJson<boolean>(keys.speakReplies)) === true,
  saveSpeakReplies: (on: boolean) => writeJson(keys.speakReplies, on),
  /** Default on: only an explicit `false` turns it off. */
  loadKeepAwake: async () => (await readJson<boolean>(keys.keepAwake)) !== false,
  saveKeepAwake: (on: boolean) => writeJson(keys.keepAwake, on),
};
