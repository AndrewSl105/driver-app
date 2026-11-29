import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { Store } from '../../../shared/lib/store';
import { snapshotStorage } from '../api/snapshotStorage';
import { hasCache as cacheExists, type OutboxState, type ServerCache } from './sync';

/**
 * Reads the driver's saved snapshot from disk once per driver: seeds the query cache (unless a list is
 * already in memory) and the outbox store. Same per-driver snapshot as before: no migration.
 * Returns true once the read has finished; until then nothing is known.
 */
export function useHydrateSnapshot(driverId: string, queryKey: QueryKey, outboxStore: Store<OutboxState>): boolean {
  const queryClient = useQueryClient();
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    let cancelled = false;
    snapshotStorage.loadAssignments(driverId).then((snap) => {
      if (cancelled) return;
      const saved: ServerCache = { assignments: snap?.server ?? [], syncedAt: snap?.lastSyncedAt ?? null };
      // A list already in memory (the app was locked, not killed) is at least as new as the saved one.
      if (cacheExists(saved) && queryClient.getQueryData(queryKey) === undefined) {
        queryClient.setQueryData<ServerCache>(queryKey, saved, { updatedAt: 0 });
      }
      outboxStore.set((s) => ({ ...s, outbox: snap?.outbox ?? [] }));
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, [driverId, queryClient, queryKey, outboxStore]);
  return hydrated;
}
