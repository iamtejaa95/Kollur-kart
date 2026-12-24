export type ConnectivityState = 'online' | 'server_waking' | 'offline';

export interface ConnectivityInput {
  navigatorOnline: boolean;
  serverReachable: boolean;
  internetProbeReachable?: boolean;
  consecutiveServerErrors?: number;
}

/**
 * Classifies true device connectivity separately from a sleeping/restarting backend container.
 * Prevents false "No Internet Connection" blocking overlays when the phone actually has Wi-Fi/5G.
 */
export function classifyConnectivityState(input: ConnectivityInput): ConnectivityState {
  if (!input.navigatorOnline) {
    return 'offline';
  }
  if (input.serverReachable) {
    return 'online';
  }
  // If an independent internet probe succeeded, the phone definitely has internet — backend is just waking up
  if (input.internetProbeReachable === true) {
    return 'server_waking';
  }
  // If probe explicitly failed while server is unreachable across multiple tries, treat as offline
  if (input.internetProbeReachable === false && (input.consecutiveServerErrors ?? 0) >= 2) {
    return 'offline';
  }
  // Default on transient cold-start/timeout while navigator.onLine is true: wake softly, don't block
  return 'server_waking';
}
