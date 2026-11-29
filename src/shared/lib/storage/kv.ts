import AsyncStorage from '@react-native-async-storage/async-storage';

/** JSON values in AsyncStorage. A missing, corrupt or unreadable value reads as null (a fresh install). */
export async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null; // corrupt or unreadable: behave like a fresh install
  }
}

export function writeJson(key: string, value: unknown): Promise<void> {
  return AsyncStorage.setItem(key, JSON.stringify(value));
}
