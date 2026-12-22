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
