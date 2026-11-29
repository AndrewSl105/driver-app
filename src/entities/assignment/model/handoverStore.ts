import { useSyncExternalStore } from 'react';

/**
 * Jobs the driver has just completed, which the list still shows as a full card before folding them
 * into the "Completed" row. In memory only: after a restart, completed jobs are simply folded.
 *
 *  linger  → the card stays, green status, until the list has been on screen for a moment
 *  folding → the card is animating into the row
 *  (gone)  → it's counted in the row
 */
type Phase = 'linger' | 'folding';

const phases = new Map<string, Phase>();
/** Folded in this session and not yet greeted by the Completed fold's bump. */
const justFolded = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;
const emit = () => {
  version += 1;
  listeners.forEach((l) => l());
};

export const completedFold = {
  markCompleted(id: string) {
    phases.set(id, 'linger');
    emit();
  },
  startFolding(ids: readonly string[]) {
    let changed = false;
    for (const id of ids) {
      if (phases.get(id) === 'linger') {
        phases.set(id, 'folding');
        changed = true;
      }
    }
    if (changed) emit();
  },
  folded(id: string) {
    if (phases.delete(id)) {
      justFolded.add(id);
      emit();
    }
  },
  /** True (once) if any of these jobs has just been folded: the fold should bump its count. */
  takeJustFolded(ids: readonly string[]): boolean {
    let hit = false;
    for (const id of ids) if (justFolded.delete(id)) hit = true;
    return hit;
  },
  phase(id: string): Phase | undefined {
    return phases.get(id);
  },
  lingering(): string[] {
    return [...phases].filter(([, p]) => p === 'linger').map(([id]) => id);
  },
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Re-renders when any job's fold phase changes. */
export function useCompletedFold(): number {
  return useSyncExternalStore(subscribe, () => version, () => version);
}

const lingeringKey = () => completedFold.lingering().join(',');

/** Ids still lingering, as a stable comma-joined string (a primitive, so it's a safe snapshot). */
export function useLingeringIds(): string {
  return useSyncExternalStore(subscribe, lingeringKey, lingeringKey);
}
