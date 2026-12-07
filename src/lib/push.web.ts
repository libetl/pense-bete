/**
 * Push notifications and icon badge, web version (browser / installed web app): Web Push through the
 * service worker (public/sw.js) and the Badging API. The native version is push.ts; both export the same API.
 */
import * as db from './db';

export type PushState = 'unsupported' | 'install-first' | 'denied' | 'off' | 'on';

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent);
const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

const supported = () =>
  typeof navigator !== 'undefined' && 'serviceWorker' in navigator &&
  typeof window !== 'undefined' && 'PushManager' in window && 'Notification' in window;

/** VAPID keys are base64url; the Push API wants raw bytes. */
function keyBytes(base64url: string) {
  const b64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
}

export async function pushState(): Promise<PushState> {
  // iOS only offers Web Push to web apps added to the home screen
  if (typeof navigator !== 'undefined' && isIos() && !isStandalone()) return 'install-first';
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

/** Must run from a user gesture (button press): asks permission, subscribes, registers the device. */
export async function enablePush(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  const key = await db.pushKey();
  if (!key) throw new Error('Notifications non configurées sur le serveur.');
  if ((await Notification.requestPermission()) !== 'granted') return 'denied';
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription())
    ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
  await db.savePushSubscription(sub.toJSON());
  return 'on';
}

export async function disablePush(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await db.deletePushSubscription(sub.endpoint).catch(() => {});
    await sub.unsubscribe();
  }
  return 'off';
}

/**
 * Re-attaches an existing subscription to the member currently signed in on this device (after a sign-in
 * or a household switch), so notifications follow the selected household. Silent and best effort.
 */
export async function syncPush() {
  if (!supported() || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) await db.savePushSubscription(sub.toJSON()).catch(() => {});
}

/** Calls `cb` when a push reaches this device while the app is open (relayed by the service worker). */
export function onPushReceived(cb: () => void): () => void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return () => {};
  const sw = navigator.serviceWorker;
  const listener = (e: MessageEvent) => { if (e.data?.type === 'pb-changed') cb(); };
  sw.addEventListener('message', listener);
  return () => sw.removeEventListener('message', listener);
}

type BadgeNavigator = Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };

/** Icon badge (Dock, taskbar, home screen) where the Badging API exists; also bridged by the macOS app. */
export function setBadge(n: number) {
  const nav = typeof navigator !== 'undefined' ? (navigator as BadgeNavigator) : null;
  if (!nav?.setAppBadge || !nav.clearAppBadge) return;
  (n > 0 ? nav.setAppBadge(n) : nav.clearAppBadge()).catch(() => {});
}
