export type MobilePermissionStatus = 'granted' | 'prompt' | 'denied' | 'unsupported';

export interface MobilePermissionsState {
  location: MobilePermissionStatus;
  microphone: MobilePermissionStatus;
  notifications: MobilePermissionStatus;
}

export function isNativeCapacitorApp(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } };
  if (win.Capacitor?.isNativePlatform?.()) return true;
  return (
    window.location.protocol === 'capacitor:' ||
    (window.location.hostname === 'localhost' && /Android/i.test(navigator.userAgent || ''))
  );
}

async function queryPermission(name: 'geolocation' | 'microphone'): Promise<MobilePermissionStatus> {
  try {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
      return 'prompt';
    }
    const status = await navigator.permissions.query({ name: name as PermissionName });
    if (status.state === 'granted') return 'granted';
    if (status.state === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'prompt';
  }
}

export async function readMobilePermissions(): Promise<MobilePermissionsState> {
  const [location, microphone] = await Promise.all([
    typeof navigator !== 'undefined' && 'geolocation' in navigator
      ? queryPermission('geolocation')
      : Promise.resolve<MobilePermissionStatus>('unsupported'),
    typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function'
      ? queryPermission('microphone')
      : Promise.resolve<MobilePermissionStatus>('unsupported'),
  ]);

  let notifications: MobilePermissionStatus = 'unsupported';
  if (typeof window !== 'undefined' && 'Notification' in window) {
    if (Notification.permission === 'granted') notifications = 'granted';
    else if (Notification.permission === 'denied') notifications = 'denied';
    else notifications = 'prompt';
  }

  return { location, microphone, notifications };
}

export async function requestAllMobilePermissions(): Promise<MobilePermissionsState> {
  // 1. Location for Kollur Complex delivery pin & nearby shops
  if (typeof navigator !== 'undefined' && navigator.geolocation) {
    await new Promise<void>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        () => resolve(),
        () => resolve(),
        { enableHighAccuracy: false, timeout: 4000, maximumAge: 60000 }
      );
    });
  }

  // 2. Microphone for Voice Search
  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
    } catch {
      // User declined or unavailable
    }
  }

  // 3. Notifications for live order updates
  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
    try {
      await Notification.requestPermission();
    } catch {
      // Ignore unsupported prompt
    }
  }

  return readMobilePermissions();
}

/**
 * Requests Android camera permission strictly on demand when an authenticated
 * shopkeeper taps Take Photo / Upload inside the Shopkeeper Portal.
 * Never called on customer startup or browsing.
 */
export function requestShopkeeperCameraPermission(): 'granted' | 'prompt' | 'unsupported' {
  if (typeof window === 'undefined') return 'unsupported';
  try {
    const win = window as unknown as {
      KollurNative?: { requestCameraPermission?: () => string };
    };
    const res = win.KollurNative?.requestCameraPermission?.();
    if (res === 'granted') return 'granted';
    if (res === 'prompt') return 'prompt';
  } catch {
    // Fall back to standard OS file/camera intent chooser
  }
  return 'prompt';
}

export interface UpiListenerAlertEvent {
  title: string;
  text: string;
  packageName: string;
}

interface CapacitorUpiPlugin {
  checkAccess?: () => Promise<{ granted: boolean }>;
  openSettings?: () => Promise<{ opened: boolean }>;
  addListener?: (
    eventName: 'upiPaymentReceived',
    cb: (data: UpiListenerAlertEvent) => void
  ) => Promise<{ remove: () => Promise<void> }> | { remove: () => void };
}

function getUpiListenerPlugin(): CapacitorUpiPlugin | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    Capacitor?: { Plugins?: Record<string, CapacitorUpiPlugin | undefined> };
  };
  return win.Capacitor?.Plugins?.KollurUpiListener || null;
}

export async function checkUpiNotificationAccess(): Promise<{ supported: boolean; granted: boolean }> {
  const plugin = getUpiListenerPlugin();
  if (!plugin?.checkAccess) {
    return { supported: false, granted: false };
  }
  try {
    const res = await plugin.checkAccess();
    return { supported: true, granted: Boolean(res?.granted) };
  } catch {
    return { supported: true, granted: false };
  }
}

export async function openUpiNotificationSettings(): Promise<boolean> {
  const plugin = getUpiListenerPlugin();
  if (!plugin?.openSettings) return false;
  try {
    const res = await plugin.openSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

/**
 * Registers an in-memory-only listener for native Android UPI payment alerts inside the APK.
 * Zero notification history is saved or retained after forwarding to confirmation logic.
 */
export function subscribeUpiNotificationAlerts(
  onAlert: (event: UpiListenerAlertEvent) => void
): () => void {
  const plugin = getUpiListenerPlugin();
  if (!plugin?.addListener) {
    return () => {};
  }
  let handle: { remove: () => Promise<void> | void } | null = null;
  try {
    const maybePromise = plugin.addListener('upiPaymentReceived', onAlert);
    if (maybePromise && typeof (maybePromise as Promise<{ remove: () => Promise<void> }>).then === 'function') {
      void (maybePromise as Promise<{ remove: () => Promise<void> }>).then((h) => {
        handle = h;
      });
    } else if (maybePromise && 'remove' in maybePromise) {
      handle = maybePromise as { remove: () => void };
    }
  } catch {
    // Plugin unavailable in pure web context
  }
  return () => {
    try {
      void handle?.remove();
    } catch {
      // Ignore cleanup errors
    }
  };
}

