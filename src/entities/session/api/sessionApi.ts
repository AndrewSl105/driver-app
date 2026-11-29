import { malformed, request } from '../../../shared/api/client';
import { isSession } from '../model/guards';
import type { Session } from '../model/types';

export const sessionApi = {
  login: async (identifier: string, password: string): Promise<Session> => {
    const data = await request<unknown>('/auth/login', { method: 'POST', body: { identifier, password } });
    if (!isSession(data)) throw malformed();
    // Only the fields the app uses are kept (and later saved): nothing else the server may add.
    return { token: data.token, driver: { id: data.driver.id, name: data.driver.name }, dispatch: { name: data.dispatch.name, phone: data.dispatch.phone } };
  },

  /** Throws an HttpError 401 when the server no longer accepts this token. */
  check: (token: string) => request<{ ok: true }>('/auth/session', { token }),

  /** Ends the session on the server. Best effort: the caller signs out locally whatever happens. */
  logout: (token: string) => request<{ ok: true }>('/auth/logout', { method: 'POST', token, bypassOffline: true }),
};
