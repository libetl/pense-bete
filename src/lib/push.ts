/**
 * Push notifications and icon badge, native version (Android app): Expo Push Service (FCM underneath)
 * through expo-notifications. The web version is push.web.ts; both export the same API.
 */
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import * as db from './db';

export type PushState = 'unsupported' | 'install-first' | 'denied' | 'off' | 'on';

/** Whether the user turned notifications on for this device (the OS permission alone isn't enough). */
const ENABLED_KEY = 'pb_push_enabled';

// Notifications arriving while the app is open are shown too (the screen also reloads, see onPushReceived)
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true }),
});

const projectId = () => Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;

async function expoToken() {
  return (await Notifications.getExpoPushTokenAsync({ projectId: projectId() })).data;
}

const isEnabled = async () => (await SecureStore.getItemAsync(ENABLED_KEY).catch(() => null)) === '1';

export async function pushState(): Promise<PushState> {
  if (Platform.OS !== 'android' || !projectId()) return 'unsupported';
  const perm = await Notifications.getPermissionsAsync();
  if (perm.status === 'denied' && !perm.canAskAgain) return 'denied';
  return perm.granted && (await isEnabled()) ? 'on' : 'off';
}

/** Asks the permission, gets this device's Expo push token and registers it for the signed-in member. */
export async function enablePush(): Promise<PushState> {
  if (Platform.OS !== 'android' || !projectId()) return 'unsupported';
  // Android 13+ only shows the permission prompt once a notification channel exists
  await Notifications.setNotificationChannelAsync('default', {
    name: 'Pense-Bête', importance: AndroidImportance.HIGH, lightColor: '#DB2777',
  });
  const perm = await Notifications.requestPermissionsAsync();
  if (!perm.granted) return 'denied';
  await db.savePushSubscription({ expoToken: await expoToken() });
  await SecureStore.setItemAsync(ENABLED_KEY, '1');
  return 'on';
}

export async function disablePush(): Promise<PushState> {
  if (Platform.OS !== 'android' || !projectId()) return 'unsupported';
  if (await isEnabled()) await db.deletePushSubscription(await expoToken()).catch(() => {});
  await SecureStore.deleteItemAsync(ENABLED_KEY).catch(() => {});
  return 'off';
}

/** Re-attaches this device's token to the member currently signed in (sign-in, household switch). */
export async function syncPush() {
  if ((await pushState()) !== 'on') return;
  await db.savePushSubscription({ expoToken: await expoToken() }).catch(() => {});
}

/** Calls `cb` when a notification arrives while the app is open. */
export function onPushReceived(cb: () => void): () => void {
  const sub = Notifications.addNotificationReceivedListener(() => cb());
  return () => sub.remove();
}

/** Launcher icon badge, where the Android launcher supports it. */
export function setBadge(n: number) {
  Notifications.setBadgeCountAsync(n).catch(() => {});
}
