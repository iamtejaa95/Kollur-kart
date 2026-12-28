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
  // When Wi-Fi/mobile reports connected (common in Android WebView) but BOTH our live server
  // and the public internet probe fail, treat the device as genuinely offline.
  if (input.internetProbeReachable === false && (input.consecutiveServerErrors ?? 0) >= 1) {
    return 'offline';
  }
  // Public internet works — backend container is simply cold-starting or restarting.
  return 'server_waking';
}
