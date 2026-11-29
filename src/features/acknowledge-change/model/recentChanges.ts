import type { AssignmentChange } from '../../../entities/assignment/core';

/**
 * In-memory note of changes the driver just acknowledged. The server clears `changes` on ack, so
 * the job screen keeps them here to replay the diff once, the first time that job is opened.
 * Keyed by `id@version`; not persisted, on purpose: after a restart the moment has passed.
 */
const acked = new Map<string, AssignmentChange[]>();
const played = new Set<string>();

export const recentChanges = {
  remember(id: string, version: number, changes: AssignmentChange[]) {
    if (changes.length) acked.set(`${id}@${version}`, changes);
  },
  /** The changes to replay for this job version, or null once they have been played. Pure: safe in render. */
  peek(id: string, version: number): AssignmentChange[] | null {
    const key = `${id}@${version}`;
    return played.has(key) ? null : (acked.get(key) ?? null);
  },
  markPlayed(id: string, version: number) {
    played.add(`${id}@${version}`);
  },
};
