import { focusManager, QueryClient } from '@tanstack/react-query';
import { AppState } from 'react-native';

/**
 * The one cache for SERVER STATE (data whose source of truth is the server). Client state never goes
 * in here: it lives in plain stores (see shared/lib/store) next to the code that owns it.
 *
 * Retries and offline handling are the app's own (see the assignment entity's sync): requests fail
 * instead of pausing, so a dead connection is noticed and shown, and backoff follows errors.ts.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { networkMode: 'always', retry: false, staleTime: 0, gcTime: Infinity },
    mutations: { networkMode: 'always', retry: false },
  },
});

// React Native has no window focus events: refetch when the app comes back to the foreground.
focusManager.setEventListener((handleFocus) => {
  const sub = AppState.addEventListener('change', (state) => handleFocus(state === 'active'));
  return () => sub.remove();
});
