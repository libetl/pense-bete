import { Platform } from 'react-native';

/** Signed Android APK (phone and Google TV), set at web build time; download links are hidden until then. */
export const APK_URL = process.env.EXPO_PUBLIC_APK_URL;

/**
 * True in a web browser running on Android: phones, tablets and Android / Google TV
 * (their browsers all report "Android" in the user agent). False in the native app, which is already installed.
 */
export function isAndroidBrowser() {
  return Platform.OS === 'web' && typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
}
