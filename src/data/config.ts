import Constants from 'expo-constants';
import { Platform } from 'react-native';

const API_PORT = 4000;

/**
 * Where the mock API lives.
 * 1. EXPO_PUBLIC_API_URL if set (e.g. a tunnel URL).
 * 2. Same host as the Metro bundler, so a phone running Expo Go on the LAN just works.
 * 3. localhost (web, iOS simulator) / 10.0.2.2 (Android emulator).
 */
function resolveApiUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');

  if (Platform.OS === 'web') return `http://localhost:${API_PORT}`;

  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  if (host && host !== 'localhost' && host !== '127.0.0.1') return `http://${host}:${API_PORT}`;

  return Platform.OS === 'android' ? `http://10.0.2.2:${API_PORT}` : `http://localhost:${API_PORT}`;
}

export const API_URL = resolveApiUrl();
export const REQUEST_TIMEOUT_MS = 8_000;
export const SYNC_INTERVAL_MS = 15_000;
/** Debug tools (dispatcher simulation, reset). On by default because this is a mock app. */
export const DEBUG_TOOLS = process.env.EXPO_PUBLIC_DEBUG_TOOLS !== 'false';
