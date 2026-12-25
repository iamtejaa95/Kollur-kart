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
  // While the device is connected to any network (Wi-Fi / 4G / 5G), never falsely show "No Connection".
  // Treat temporary server slowness or cold-starts as soft reconnecting/waking state.
  return 'server_waking';
}
