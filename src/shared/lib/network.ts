import * as Network from 'expo-network';

/**
 * What the phone's OS says about its connection (airplane mode, no Wi-Fi and no cellular).
 *
 * The app still learns about a dead connection when a request fails, but that can take a poll plus a
 * request timeout. The OS knows at once, so "offline" shows the moment the radio goes, requests fail
 * fast instead of waiting out the timeout, and the app syncs as soon as the connection is back.
 *
 * Only `isConnected` counts. `isInternetReachable` can be false on a Wi-Fi with no internet that
 * still reaches dispatch (the mock API on the LAN), and an unknown state keeps the last answer.
 */
type Listener = (offline: boolean) => void;

let deviceOffline = false;
let started = false;
const listeners = new Set<Listener>();

function apply(state: Network.NetworkState) {
  if (state.isConnected === undefined) return;
  const offline = !state.isConnected;
  if (offline === deviceOffline) return;
  deviceOffline = offline;
  listeners.forEach((l) => l(offline));
}

function start() {
  if (started) return;
  started = true;
  Network.addNetworkStateListener(apply);
  Network.getNetworkStateAsync()
    .then(apply)
    .catch(() => {});
}

/** True only when the OS says there is no connection at all. */
export function isDeviceOffline(): boolean {
  start();
  return deviceOffline;
}

/** Called with the new value whenever the OS connection goes or comes back. */
export function subscribeDeviceNetwork(listener: Listener): () => void {
  start();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
