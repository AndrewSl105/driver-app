import { usePostLoginPrompts } from './usePostLoginPrompts';

/**
 * Runs once when the signed-in tree mounts (it has its own SheetHost):
 *  - after a password login on an account never asked before: the "Unlock with Face ID next time?" sheet;
 *  - after a Face ID unlock: the "Unlocked" toast.
 */
export function AuthPrompts() {
  usePostLoginPrompts();
  return null;
}
