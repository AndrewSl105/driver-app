import { readJson, writeJson } from '../../../shared/lib/storage/kv';
import { storageKeys as keys } from '../../../shared/lib/storage/keys';
import { parseSnapshot, type StoredSnapshot } from '../model/guards';

export type AssignmentsSnapshot = StoredSnapshot;

/** The driver's last confirmed schedule plus their unsent outbox, per driver. */
export const snapshotStorage = {
  loadAssignments: async (driverId: string) => parseSnapshot(await readJson<unknown>(keys.assignments(driverId))),
  saveAssignments: (driverId: string, snap: AssignmentsSnapshot) => writeJson(keys.assignments(driverId), snap),
};
