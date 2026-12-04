import { router } from 'expo-router';

/**
 * Closes a modal screen. Falls back to the tiles screen when there is no history
 * (web page reloaded on /provision or /checklist, or opened from a direct link).
 */
export function closeModal() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
