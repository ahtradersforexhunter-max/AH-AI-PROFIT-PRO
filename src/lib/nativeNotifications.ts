export type NativeNotificationPermission = NotificationPermission | 'unsupported';

export interface NativeNotificationPayload {
  title: string;
  body: string;
  tag?: string;
  icon?: string;
  vibrate?: number[];
}

interface AhDesktopBridge {
  isDesktop?: boolean;
  platform?: string;
  version?: string;
  showNotification?: (payload: { title: string; body: string; tag?: string }) => void;
}

declare global {
  interface Window {
    ahDesktop?: AhDesktopBridge;
  }
}

export function isDesktopApp(): boolean {
  return typeof window !== 'undefined' && Boolean(window.ahDesktop?.isDesktop);
}

export function isNativeNotificationSupported(): boolean {
  if (isDesktopApp() && typeof window.ahDesktop?.showNotification === 'function') {
    return true;
  }
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermission(): NativeNotificationPermission {
  if (isDesktopApp() && typeof window.ahDesktop?.showNotification === 'function') {
    return 'granted';
  }
  if (!isNativeNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export function isIOSNonStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);
  if (!isIOS) return false;
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return !isStandalone;
}

export async function requestNativeNotificationPermission(): Promise<NativeNotificationPermission> {
  if (isDesktopApp() && typeof window.ahDesktop?.showNotification === 'function') {
    return 'granted';
  }
  if (!isNativeNotificationSupported()) return 'unsupported';
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

export async function showNativeSystemNotification(
  payload: NativeNotificationPayload
): Promise<boolean> {
  // Windows / Desktop Electron native toast notification
  if (isDesktopApp() && typeof window.ahDesktop?.showNotification === 'function') {
    try {
      window.ahDesktop.showNotification({
        title: payload.title,
        body: payload.body,
        tag: payload.tag,
      });
      return true;
    } catch {
      // Fall through to standard Web Notification API
    }
  }

  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
    return false;
  }

  const icon = payload.icon || '/pwa-192x192.png';
  const badge = '/pwa-192x192.png';

  // Prefer ServiceWorkerRegistration.showNotification so Android / mobile PWAs
  // display real OS system-tray notifications without Illegal constructor errors.
  if ('serviceWorker' in navigator) {
    try {
      const existingReg = await navigator.serviceWorker.getRegistration();
      const reg =
        existingReg ??
        (await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 900)),
        ]));

      if (reg && typeof reg.showNotification === 'function') {
        const swOptions: NotificationOptions & {
          renotify?: boolean;
          vibrate?: number[];
        } = {
          body: payload.body,
          icon,
          badge,
          tag: payload.tag,
          renotify: Boolean(payload.tag),
          vibrate: payload.vibrate ?? [180, 80, 180],
        };
        await reg.showNotification(payload.title, swOptions);
        return true;
      }
    } catch {
      // Fall through to standard Web Notification constructor for desktop browsers
    }
  }

  try {
    const n = new Notification(payload.title, {
      body: payload.body,
      icon,
      badge,
      tag: payload.tag,
    });
    n.onclick = () => {
      try {
        window.focus();
        n.close();
      } catch {
        // Ignore focus errors inside restricted frames
      }
    };
    return true;
  } catch {
    return false;
  }
}
