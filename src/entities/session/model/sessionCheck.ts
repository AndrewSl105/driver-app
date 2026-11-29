import { classify } from '../../../shared/api/errors';

/** How long the launch check may hold the splash before the app falls back to offering Face ID. */
export const SESSION_CHECK_TIMEOUT_MS = 2500;

/**
 * Has the server stopped accepting the saved session? Asked on launch, before "Welcome back" offers
 * Face ID: unlocking a token the server already rejects would only lead to "Please sign in again",
 * so the driver would identify twice.
 *
 * Only a clear 401/403 counts as rejected. No signal, a server problem or no answer in time means
 * "can't tell": the app stays local-first and offers Face ID as before.
 */
export async function isSessionRejected(check: () => Promise<unknown>, timeoutMs = SESSION_CHECK_TIMEOUT_MS): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  const answer = check().then(
    () => false,
    (err: unknown) => classify(err) === 'unauthorized',
  );
  try {
    return await Promise.race([answer, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
